-- Pruebas de humo de la migración 006 (cierre de periodo): vistas, RPC, congelamiento, inmutabilidad y permisos.
-- Se ejecuta sobre una base con stub_supabase.sql + 001 + 002 + 003 + 004 + 005 + 006 aplicadas. Todas deben dar ✅.
-- Los meses son relativos al mes en curso (M0 = mes en curso, M1 = mes pasado, ... M4), así que el humo
-- no depende de la fecha en que se corre.
-- El rollback (caso 36 del plan) se prueba aparte: aplicar supabase/rollback/20261206170000_cierre.down.sql,
-- comprobar que periodos, los _cierre y la bitacora conservan sus filas, que v_bolsas_mes vuelve a la definición
-- de la 005 y reaplicar la 006 sin errores.
-- Los humos de las migraciones anteriores también deben pasar sobre una base con la 006 aplicada.
\set QUIET on
\pset tuples_only off

-- ---------- Ayudas de fechas (antes de la semilla) ----------
-- "Hoy" de la empresa, igual que interno.hoy().
create function pg_temp.hoy() returns date language sql as $f$ select (now() at time zone 'America/New_York')::date $f$;
-- Primer día del mes k meses antes del mes en curso (k = 0 es el mes en curso, k = -1 el siguiente).
create function pg_temp.mes(k int) returns date language sql as
  $f$ select (date_trunc('month', pg_temp.hoy()::timestamp) - make_interval(months => k))::date $f$;
-- Texto 'YYYY-MM' del mes k.
create function pg_temp.ym(k int) returns text language sql as $f$ select to_char(pg_temp.mes(k), 'YYYY-MM') $f$;
-- Día n del mes k.
create function pg_temp.dia(k int, n int) returns date language sql as $f$ select pg_temp.mes(k) + (n - 1) $f$;
grant execute on function pg_temp.hoy(), pg_temp.mes(int), pg_temp.ym(int), pg_temp.dia(int, int) to public;

-- ---------- Datos semilla, como el script de migración ----------
set sifi.migracion = 'on';
insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-00000000000b'),('00000000-0000-0000-0000-00000000000c'),
  ('00000000-0000-0000-0000-00000000000d'),('00000000-0000-0000-0000-00000000000e'),('00000000-0000-0000-0000-00000000000f');
insert into perfiles (id, nombre) values
  ('00000000-0000-0000-0000-00000000000a','Admin'),('00000000-0000-0000-0000-00000000000b','Analista'),('00000000-0000-0000-0000-00000000000c','Aprobador'),
  ('00000000-0000-0000-0000-00000000000d','Cierre'),('00000000-0000-0000-0000-00000000000e','Gerencia'),('00000000-0000-0000-0000-00000000000f','Cierre Inactivo');
insert into usuario_roles (usuario_id, rol) values
  ('00000000-0000-0000-0000-00000000000a','admin'),('00000000-0000-0000-0000-00000000000b','analista'),('00000000-0000-0000-0000-00000000000c','aprobador'),
  ('00000000-0000-0000-0000-00000000000d','cierre'),('00000000-0000-0000-0000-00000000000e','gerencia'),('00000000-0000-0000-0000-00000000000f','cierre');
update perfiles set activo = false where nombre = 'Cierre Inactivo';
-- Parámetros por defecto: fracción 0.25, mínimo 0.5, tarifa 65, umbral 1000
insert into servicios (codigo, nombre, unidad, precio_ref) values
  ('MI:HD:LA','Help desk','Hora',65),('BI:OS:LA','Visita en sitio','Hora',150);
insert into tecnicos (nombre, puesto, tipo, pago, horas_productivas, activo) values ('Carlos Medina','Soporte','planilla',3470,100,true);
insert into clientes (nombre) values ('Brickell Dental Group'),('Otro Cliente LLC');
-- CTR-001: bolsa de 10 h y extra $70
insert into contratos (cliente_id, servicio_codigo, inicio, fin, fee, horas_incluidas, tarifa_extra) values
  (1,'MI:HD:LA','2026-01-01','2027-12-31',1850,10,70);
insert into proyectos (cliente_id, nombre, inicio, estado) values (1,'Proyecto en curso','2026-01-01','en_curso');
-- Subcategorías: 1 directa (Licencias), 2 general (Renta), 3 no operativa (Intereses)
insert into categorias_gasto (categoria, subcategoria, naturaleza, grupo) values
  ('Gastos de Proyectos','Licencias','directo','licencias'),
  ('Gastos Administrativos','Renta','general',null),
  ('Gastos Financieros','Intereses','no_operativo',null);
insert into lotes (tipo, archivo, estado) values ('facturas','facturas.csv','contabilizado');

-- Facturas. M2: 2001 emitida. M1: 2010 borrador, 2011 emitida, 2013 emitida de carga. M0: 2020 emitida.
insert into facturas (num, fecha, cliente_id, estado, origen, emitida_en) values
  (2001, pg_temp.dia(2,10), 1, 'emitida', 'sistema', now()),
  (2011, pg_temp.dia(1,5), 1, 'emitida', 'sistema', now()),
  (2020, pg_temp.dia(0,1), 1, 'emitida', 'sistema', now());
insert into facturas (num, fecha, cliente_id, estado, origen) values (2010, pg_temp.dia(1,8), 1, 'borrador', 'sistema');
insert into facturas (num, fecha, cliente_id, estado, origen, lote_id, emitida_en) values (2013, pg_temp.dia(1,9), 1, 'emitida', 'carga', 1, now());
insert into factura_lineas (factura_id, n, servicio_codigo, descripcion, cantidad, precio)
select f.id, 1, 'BI:OS:LA', 'Servicio', 1, v.precio
from (values (2001, 1000), (2010, 150), (2011, 300), (2013, 50), (2020, 100)) as v(num, precio)
join facturas f on f.num = v.num;

-- Egresos. M2: directo $200 vinculado a 2001-1, general $300 y no operativo $50 (todos aprobados).
insert into egresos (fecha, proveedor, monto, subcategoria_id, factura_linea_id, estado, origen, aprobado_en)
select pg_temp.dia(2,12), 'M2-Directo', 200, 1, fl.id, 'aprobado', 'sistema', now()
from factura_lineas fl join facturas f on f.id = fl.factura_id where f.num = 2001 and fl.n = 1;
insert into egresos (fecha, proveedor, monto, subcategoria_id, estado, origen, aprobado_en) values
  (pg_temp.dia(2,13), 'M2-General', 300, 2, 'aprobado', 'sistema', now()),
  (pg_temp.dia(2,14), 'M2-NoOperativo', 50, 3, 'aprobado', 'sistema', now()),
  -- M1: 2 directos sin vínculo aprobados
  (pg_temp.dia(1,12), 'M1-Directo-1', 100, 1, 'aprobado', 'sistema', now()),
  (pg_temp.dia(1,13), 'M1-Directo-2', 120, 1, 'aprobado', 'sistema', now());
-- M1: un egreso general pendiente (bloqueo)
insert into egresos (fecha, proveedor, monto, subcategoria_id, estado, origen) values
  (pg_temp.dia(1,14), 'M1-Pendiente', 1500, 2, 'pendiente', 'sistema');

-- Tickets. M3: uno con valores de cierre cargados por la migración. M2: uno de proyecto de 2 h (costo 69.40).
-- M1: uno a demanda de 1.25 h y dos de la bolsa CTR-001 por 13.5 h (excedente 3.5 h × $70 = $245). M0: uno a demanda.
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, servicio_codigo, horas, descripcion,
                     horas_cobrar_cierre, tarifa_cierre, costo_hora_cierre) values
  ('T-M3', pg_temp.dia(3,10), 'ninjaone', 1, 1, 'MI:HD:LA', 1, 'Ticket migrado', 1, 65, 34.70);
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, proyecto_id, servicio_codigo, horas, descripcion) values
  ('T-M2', pg_temp.dia(2,10), 'proyecto', 1, 1, 1, 'MI:HD:LA', 2, 'Proyecto');
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, servicio_codigo, horas, descripcion) values
  ('T-M1-D', pg_temp.dia(1,10), 'ninjaone', 1, 1, 'MI:HD:LA', 1.25, 'A demanda');
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, contrato_id, servicio_codigo, horas, descripcion) values
  ('T-M1-B1', pg_temp.dia(1,11), 'ninjaone', 1, 1, 1, 'MI:HD:LA', 6, 'Bolsa'),
  ('T-M1-B2', pg_temp.dia(1,12), 'ninjaone', 1, 1, 1, 'MI:HD:LA', 7.5, 'Bolsa');
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, servicio_codigo, horas, descripcion) values
  ('T-M0', pg_temp.dia(0,1), 'ninjaone', 1, 1, 'MI:HD:LA', 1, 'Mes en curso');
-- Periodos como los deja la migración: M4 y M3 cerrados. M2, M1 y M0 sin fila (un mes sin fila está abierto).
insert into periodos (mes, estado, cerrado_en, justificacion) values
  (pg_temp.mes(4),'cerrado',now(),'Migración QuickBooks'),(pg_temp.mes(3),'cerrado',now(),'Migración QuickBooks');
reset sifi.migracion;

create temp table resultados (n serial, caso text, ok boolean, obtenido text);
grant all on resultados to public; grant all on resultados_n_seq to public;

-- Ejecuta una sentencia y compara el mensaje de error (o 'OK') con lo esperado.
create function pg_temp.probar(caso text, como text, sql text, espera text) returns void language plpgsql as $f$
declare got text := 'OK';
begin
  begin
    if como is not null then
      perform set_config('request.jwt.claim.sub', como, true);
      execute 'set local role authenticated';
    end if;
    execute sql;
    execute 'reset role';
  exception when others then
    got := sqlerrm; execute 'reset role';
  end;
  insert into resultados (caso, ok, obtenido) values (caso, got ilike '%' || espera || '%', got);
end $f$;

-- Ejecuta una consulta que devuelve un booleano; el caso pasa si es verdadero.
create function pg_temp.afirmar(caso text, como text, consulta text) returns void language plpgsql as $f$
declare got boolean; err text := '';
begin
  begin
    if como is not null then
      perform set_config('request.jwt.claim.sub', como, true);
      execute 'set local role authenticated';
    end if;
    execute consulta into got;
    execute 'reset role';
  exception when others then
    err := sqlerrm; execute 'reset role';
  end;
  insert into resultados (caso, ok, obtenido) values (caso, coalesce(got, false), coalesce(nullif(err, ''), got::text));
end $f$;

-- Devuelve el DETAIL del error que produce la sentencia (como el usuario indicado).
create function pg_temp.detalle(como text, sql text) returns text language plpgsql as $f$
declare d text;
begin
  perform set_config('request.jwt.claim.sub', como, true);
  execute 'set local role authenticated';
  begin
    execute sql;
    d := 'SIN_ERROR';
  exception when others then
    get stacked diagnostics d = pg_exception_detail;
  end;
  execute 'reset role';
  return d;
end $f$;

\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''
\set P '''00000000-0000-0000-0000-00000000000c'''
\set K '''00000000-0000-0000-0000-00000000000d'''
\set G '''00000000-0000-0000-0000-00000000000e'''
\set I '''00000000-0000-0000-0000-00000000000f'''

create temp table memo (k text primary key, v numeric);
grant all on memo to public;
-- Ticket válido de base (cliente 1, a demanda, T01); "sobre" se mezcla encima (jsonb || jsonb).
create function pg_temp.t(sobre text default '{}') returns jsonb language sql as $f$
  select (jsonb_build_object('codigo','NJ-B','fecha',pg_temp.hoy()::text,'tecnico_id',1,'cliente_id',1,'contrato_id',null,
                             'proyecto_id',null,'servicio_codigo','MI:HD:LA','horas','1','ajuste','','descripcion','Prueba',
                             'linea_factura','') || sobre::jsonb) $f$;
-- Egreso válido de base (directo, Licencias); "sobre" se mezcla encima.
create function pg_temp.e(sobre text default '{}') returns jsonb language sql as $f$
  select (jsonb_build_object('fecha',pg_temp.hoy()::text,'proveedor','Prov','descripcion','Compra','monto','100','devolucion',false,
                             'subcategoria_id',1,'categoria','Gastos de Proyectos') || sobre::jsonb) $f$;
-- Datos de factura a demanda del cliente 1; "sobre" se mezcla encima.
create function pg_temp.fd(num text, sobre text default '{}') returns jsonb language sql as $f$
  select (jsonb_build_object('num',num,'fecha',pg_temp.dia(0,1)::text,'cliente_id',1,'contrato_id',null,'proyecto_id',null,
                             'desde',null,'hasta',null) || sobre::jsonb) $f$;
-- Línea de factura con tickets opcionales (tickets es un texto json, ej. '[12]').
create function pg_temp.lin(descr text, tickets text default null, cant text default '1', precio text default '65') returns jsonb language sql as $f$
  select jsonb_build_object('servicio_codigo','MI:HD:LA','descripcion',descr,'cantidad',cant,'precio',precio)
         || case when tickets is null then '{}'::jsonb else jsonb_build_object('tickets', tickets::jsonb) end $f$;
create function pg_temp.vf(num text, n int) returns jsonb language sql as $f$
  select jsonb_build_object('modo', 'factura', 'factura_num', num, 'linea_n', n) $f$;
create function pg_temp.tid(cod text) returns bigint language sql as $f$ select id from public.tickets where codigo = cod $f$;
create function pg_temp.eid(prov text) returns bigint language sql as $f$ select id from public.egresos where proveedor = prov order by id limit 1 $f$;
create function pg_temp.fid(num int) returns bigint language sql as $f$ select id from public.facturas where facturas.num = $1 $f$;
grant execute on function pg_temp.t(text), pg_temp.e(text), pg_temp.fd(text, text), pg_temp.lin(text, text, text, text),
  pg_temp.vf(text, int), pg_temp.tid(text), pg_temp.eid(text), pg_temp.fid(int) to public;

\o /dev/null
-- 1. v_periodos: serie de M4 a M0, los meses abiertos no tienen fila
select pg_temp.afirmar('1a. v_periodos: 5 filas de M4 a M0, en orden y sin huecos', :A,
  $$select count(*) = 5 and min(mes) = pg_temp.mes(4) and max(mes) = pg_temp.mes(0) from v_periodos$$);
select pg_temp.afirmar('1b. M4 y M3 cerrados con nota Migración QuickBooks', :A,
  $$select count(*) = 2 and bool_and(nota = 'Migración QuickBooks') and bool_and(cerrado_en is not null and cerrado_el is not null)
      from v_periodos where mes in (pg_temp.mes(4), pg_temp.mes(3)) and estado = 'cerrado'$$);
select pg_temp.afirmar('1c. M2, M1 y M0 abiertos, sin fila en periodos y sin nota', :A,
  $$select count(*) = 3 and bool_and(nota is null) and bool_and(cerrado_en is null)
      and not exists (select 1 from periodos where mes >= pg_temp.mes(2))
      from v_periodos where mes >= pg_temp.mes(2) and estado = 'abierto'$$);
select pg_temp.afirmar('1d. en_curso solo en M0 y nada es futuro', :A,
  $$select count(*) filter (where en_curso) = 1 and bool_or(en_curso and mes = pg_temp.mes(0)) and not bool_or(futuro) from v_periodos$$);

-- 2. v_periodos con usuario inactivo y anónimo
select pg_temp.afirmar('2a. Un usuario inactivo no ve ningún mes', :I, $$select count(*) = 0 from v_periodos$$);
select pg_temp.probar('2b. Anon no lee v_periodos', null, $$set local role anon; select 1 from v_periodos$$, 'permission denied');

-- 3. v_resultado_mes de M2 (fórmulas del OnePage)
select pg_temp.afirmar('3a. M2: ingresos 1000, directos 200, mano de obra 69.40, generales 300, no operativo 50', :A,
  $$select ingresos = 1000 and costo_directo = 200 and mano_obra = 69.40 and generales = 300 and no_operativo = 50
      from v_resultado_mes where mes = pg_temp.mes(2)$$);
select pg_temp.afirmar('3b. M2: UB 730.60, GN 230.60, UO 500.00 y resultado 450.00', :A,
  $$select utilidad_bruta = 730.60 and generales_netos = 230.60 and utilidad_operativa = 500.00 and resultado = 450.00
      from v_resultado_mes where mes = pg_temp.mes(2)$$);
select pg_temp.afirmar('3c. Una fila por mes de v_periodos', :A,
  $$select (select count(*) from v_resultado_mes) = (select count(*) from v_periodos)$$);

-- 4-5. v_estado_cierre
select pg_temp.afirmar('4. M2: bloqueos 0 (M3 está cerrado) y observaciones 0', :A,
  $$select bloqueos = 0 and observaciones = 0 and not anterior_abierto and ingresos = 1000 and utilidad_operativa = 500
      from v_estado_cierre where mes = pg_temp.mes(2)$$);
select pg_temp.afirmar('5a. M1: borradores 1 por $150, pendientes 1 por $1,500, mes anterior abierto, bloqueos 3', :A,
  $$select borradores_n = 1 and borradores_monto = 150 and pendientes_n = 1 and pendientes_monto = 1500
      and anterior_abierto and bloqueos = 3 and primer_abierto = pg_temp.mes(2)
      from v_estado_cierre where mes = pg_temp.mes(1)$$);
select pg_temp.afirmar('5b. M1: directos sin vínculo 2 ($220), horas a demanda 1 ($81.25), excedentes 1 ($245), observaciones 4', :A,
  $$select directos_sin_vinculo_n = 2 and directos_sin_vinculo_monto = 220 and horas_demanda_n = 1 and horas_demanda_monto = 81.25
      and excedentes_n = 1 and excedentes_monto = 245 and observaciones = 4 and not posterior_cerrado
      from v_estado_cierre where mes = pg_temp.mes(1)$$);

-- 6. CP-07.1.2: los conteos coinciden con los listados de Facturación y Egresos
select pg_temp.afirmar('6a. Borradores de M1 = facturas en borrador del listado', :A,
  $$select (select borradores_n from v_estado_cierre where mes = pg_temp.mes(1))
         = (select count(*) from v_facturas_listado where mes = pg_temp.mes(1) and estado = 'borrador')$$);
select pg_temp.afirmar('6b. Pendientes de M1 = egresos pendientes del listado', :A,
  $$select (select pendientes_n from v_estado_cierre where mes = pg_temp.mes(1))
         = (select count(*) from v_egresos_listado where mes = pg_temp.mes(1) and estado = 'pendiente')$$);
select pg_temp.afirmar('6c. Directos sin vínculo de M1 = los del listado de egresos', :A,
  $$select (select directos_sin_vinculo_n from v_estado_cierre where mes = pg_temp.mes(1))
         = (select count(*) from v_egresos_listado where mes = pg_temp.mes(1) and estado <> 'rechazado' and directo_sin_vinculo)$$);

-- 7. Meses cerrados: bloqueos y observaciones nulos
select pg_temp.afirmar('7a. M3 cerrado: bloqueos y observaciones nulos, sin posterior cerrado', :A,
  $$select bloqueos is null and observaciones is null and not posterior_cerrado and estado = 'cerrado'
      from v_estado_cierre where mes = pg_temp.mes(3)$$);
select pg_temp.afirmar('7b. M4 cerrado con un mes posterior cerrado', :A,
  $$select bloqueos is null and posterior_cerrado from v_estado_cierre where mes = pg_temp.mes(4)$$);

-- 8. Permisos por rol
select pg_temp.probar('8a. Analista: cerrar_mes = SIN_PERMISO', :B, $$select public.cerrar_mes(pg_temp.ym(2))$$, 'SIN_PERMISO');
select pg_temp.probar('8b. Analista: reabrir_mes = SIN_PERMISO', :B, $$select public.reabrir_mes(pg_temp.ym(3), 'Motivo suficiente')$$, 'SIN_PERMISO');
select pg_temp.probar('8c. Gerencia: cerrar_mes = SIN_PERMISO', :G, $$select public.cerrar_mes(pg_temp.ym(2))$$, 'SIN_PERMISO');
select pg_temp.probar('8d. Gerencia: reabrir_mes = SIN_PERMISO', :G, $$select public.reabrir_mes(pg_temp.ym(3), 'Motivo suficiente')$$, 'SIN_PERMISO');
select pg_temp.probar('8e. Cierre inactivo: cerrar_mes = SIN_PERMISO', :I, $$select public.cerrar_mes(pg_temp.ym(2))$$, 'SIN_PERMISO');
select pg_temp.probar('8f. Cierre inactivo: reabrir_mes = SIN_PERMISO', :I, $$select public.reabrir_mes(pg_temp.ym(3), 'Motivo suficiente')$$, 'SIN_PERMISO');

-- 9. MES_INVALIDO
select pg_temp.probar('9a. Mes 2026-13: MES_INVALIDO', :K, $$select public.cerrar_mes('2026-13')$$, 'MES_INVALIDO');
select pg_temp.probar('9b. Mes "oct": MES_INVALIDO', :K, $$select public.cerrar_mes('oct')$$, 'MES_INVALIDO');
select pg_temp.probar('9c. Mes vacío: MES_INVALIDO', :K, $$select public.cerrar_mes('')$$, 'MES_INVALIDO');
select pg_temp.probar('9d. Mes anterior a M4 (fuera de la serie): MES_INVALIDO', :K, $$select public.cerrar_mes(pg_temp.ym(5))$$, 'MES_INVALIDO');
select pg_temp.probar('9e. Mes nulo: MES_INVALIDO', :K, $$select public.cerrar_mes(null)$$, 'MES_INVALIDO');
select pg_temp.probar('9f. reabrir_mes con un mes inválido: MES_INVALIDO', :K, $$select public.reabrir_mes('2026-1', 'Motivo suficiente')$$, 'MES_INVALIDO');
select pg_temp.afirmar('9g. El detail del texto vacío es (vacío) y el del mes fuera de la serie es YYYY-MM', null,
  format($$select pg_temp.detalle(%L, 'select public.cerrar_mes('''')') = '(vacío)'
      and pg_temp.detalle(%L, 'select public.cerrar_mes(pg_temp.ym(5))') = pg_temp.ym(5)$$, :K, :K));

-- 10. MES_FUTURO y MES_EN_CURSO (D16)
select pg_temp.probar('10a. Mes siguiente al en curso: MES_FUTURO', :K, $$select public.cerrar_mes(pg_temp.ym(-1))$$, 'MES_FUTURO');
select pg_temp.probar('10b. Mes en curso: MES_EN_CURSO', :K, $$select public.cerrar_mes(pg_temp.ym(0))$$, 'MES_EN_CURSO');
select pg_temp.afirmar('10c. Los detail son YYYY-MM', null,
  format($$select pg_temp.detalle(%L, 'select public.cerrar_mes(pg_temp.ym(-1))') = pg_temp.ym(-1)
      and pg_temp.detalle(%L, 'select public.cerrar_mes(pg_temp.ym(0))') = pg_temp.ym(0)$$, :K, :K));

-- 11-12. Orden de las validaciones
select pg_temp.probar('11. M3 ya cerrado: MES_YA_CERRADO', :K, $$select public.cerrar_mes(pg_temp.ym(3))$$, 'MES_YA_CERRADO');
select pg_temp.probar('12a. CP-07.2.5: cerrar M1 con M2 abierto (sin fila): MES_ANTERIOR_ABIERTO', :K, $$select public.cerrar_mes(pg_temp.ym(1))$$, 'MES_ANTERIOR_ABIERTO');
select pg_temp.afirmar('12b. El detail es el primer mes abierto (M2)', null,
  format($$select pg_temp.detalle(%L, 'select public.cerrar_mes(pg_temp.ym(1))') = pg_temp.ym(2)$$, :K));

-- 13-15. CP-07.2.1: cerrar M2 sin observaciones
select pg_temp.probar('13a. Cierre cierra M2 sin justificación', :K, $$select public.cerrar_mes(pg_temp.ym(2), '')$$, 'OK');
select pg_temp.afirmar('13b. Fila cerrado, cerrado_por K, cerrado_en no nulo y sin justificación', null,
  $$select estado = 'cerrado' and cerrado_por = '00000000-0000-0000-0000-00000000000d' and cerrado_en is not null and justificacion is null
      from periodos where mes = pg_temp.mes(2)$$);
select pg_temp.afirmar('13c. v_periodos: nota Sin observaciones y cerrado por Cierre', :A,
  $$select estado = 'cerrado' and nota = 'Sin observaciones' and cerrado_por_nombre = 'Cierre' and cerrado_el is not null
      from v_periodos where mes = pg_temp.mes(2)$$);
select pg_temp.afirmar('13d. v_estado_cierre de M2 cerrado: bloqueos y observaciones nulos', :A,
  $$select bloqueos is null and observaciones is null from v_estado_cierre where mes = pg_temp.mes(2)$$);
select pg_temp.afirmar('14. Bitácora Cerrar mes de M2: registro, detalle, utilidad operativa y tickets congelados', null,
  $$select exists (select 1 from bitacora b where b.accion = 'Cerrar mes' and b.entidad = 'periodos'
      and b.registro = interno.nombre_mes(pg_temp.mes(2)) and b.detalle = 'Sin observaciones'
      and b.datos ->> 'mes' = pg_temp.ym(2)
      and (b.datos ->> 'utilidad_operativa')::numeric = 500 and (b.datos ->> 'ingresos')::numeric = 1000
      and (b.datos ->> 'tickets_congelados')::int = 1 and (b.datos ->> 'egresos_congelados')::int = 3
      and b.datos -> 'justificacion' = 'null'::jsonb
      and b.usuario_id = '00000000-0000-0000-0000-00000000000d')$$);
select pg_temp.afirmar('15a. Los tickets de M2 quedaron congelados con los valores vivos de antes', null,
  $$select horas_cobrar_cierre = 2 and tarifa_cierre = 65 and costo_hora_cierre = 34.70 from tickets where codigo = 'T-M2'$$);
select pg_temp.afirmar('15b. Los egresos de M2 congelaron naturaleza y grupo de su subcategoría', null,
  $$select count(*) = 3
      and bool_and(naturaleza_cierre = cg.naturaleza and grupo_cierre is not distinct from cg.grupo)
      from egresos e join categorias_gasto cg on cg.id = e.subcategoria_id where e.mes = pg_temp.mes(2)$$);
select pg_temp.afirmar('15c. Los tickets y egresos de M1 siguen sin congelar', null,
  $$select not exists (select 1 from tickets where mes = pg_temp.mes(1) and horas_cobrar_cierre is not null)
      and not exists (select 1 from egresos where mes = pg_temp.mes(1) and naturaleza_cierre is not null)$$);

-- 16. D7: cambiar parámetros solo mueve lo abierto
set sifi.migracion = 'on';
update parametros set tarifa = 80, fraccion = 0.5 where id = 1;
reset sifi.migracion;
select pg_temp.afirmar('16a. D7: el ticket de M2 sigue con su tarifa 65 y 2 h', :A,
  $$select horas_cobrar = 2 and tarifa = 65 and valor = 130 from v_tickets where codigo = 'T-M2'$$);
select pg_temp.afirmar('16b. D7: el ticket a demanda de M1 pasa a 1.5 h × $80', :A,
  $$select horas_cobrar = 1.5 and tarifa = 80 and valor = 120 from v_tickets where codigo = 'T-M1-D'$$);

-- 17. D6: reclasificar una subcategoría no mueve un mes cerrado
set sifi.migracion = 'on';
update categorias_gasto set naturaleza = 'directo', grupo = 'otros_directos' where subcategoria = 'Renta';
reset sifi.migracion;
select pg_temp.afirmar('17a. D6: el egreso general de M2 sigue general y la utilidad operativa sigue en 500.00', :A,
  $$select (select naturaleza from v_egresos where proveedor = 'M2-General') = 'general'
      and (select utilidad_operativa from v_resultado_mes where mes = pg_temp.mes(2)) = 500.00
      and (select costo_directo from v_resultado_mes where mes = pg_temp.mes(2)) = 200$$);
set sifi.migracion = 'on';
update categorias_gasto set naturaleza = 'general', grupo = null where subcategoria = 'Renta';
reset sifi.migracion;

-- 18. CP-07.2.4: bloqueos
select pg_temp.probar('18a. Cerrar M1 con borrador y egreso pendiente, aunque haya justificación: MES_CON_BLOQUEOS', :K,
  $$select public.cerrar_mes(pg_temp.ym(1), 'Costos de Pax8 sin factura aún, se vinculan en Dic')$$, 'MES_CON_BLOQUEOS');
select pg_temp.afirmar('18b. El detail es la cantidad de bloqueos (2)', null,
  format($$select pg_temp.detalle(%L, 'select public.cerrar_mes(pg_temp.ym(1), ''Costos de Pax8 sin factura aún'')') = '2'$$, :K));

-- 19. Resolver los bloqueos
select pg_temp.probar('19a. El analista elimina el borrador 2010', :B, $$select public.eliminar_borrador(pg_temp.fid(2010))$$, 'OK');
select pg_temp.probar('19b. El aprobador aprueba el egreso pendiente', :P, $$select public.aprobar_egreso(pg_temp.eid('M1-Pendiente'))$$, 'OK');
select pg_temp.afirmar('19c. M1: bloqueos 0 y observaciones 4', :A,
  $$select bloqueos = 0 and observaciones = 4 and borradores_n = 0 and pendientes_n = 0
      from v_estado_cierre where mes = pg_temp.mes(1)$$);

-- 20-21. CP-07.2.3: justificación corta y atomicidad
select pg_temp.probar('20a. Justificación "ok": JUSTIFICACION_CORTA', :K, $$select public.cerrar_mes(pg_temp.ym(1), 'ok')$$, 'JUSTIFICACION_CORTA');
select pg_temp.probar('20b. Justificación de espacios y 5 letras: JUSTIFICACION_CORTA', :K, $$select public.cerrar_mes(pg_temp.ym(1), '   corta   ')$$, 'JUSTIFICACION_CORTA');
select pg_temp.probar('20c. Justificación nula: JUSTIFICACION_CORTA', :K, $$select public.cerrar_mes(pg_temp.ym(1), null)$$, 'JUSTIFICACION_CORTA');
select pg_temp.afirmar('20d. Los detail son los caracteres que faltan (8, 5 y 10)', null,
  format($$select pg_temp.detalle(%L, 'select public.cerrar_mes(pg_temp.ym(1), ''ok'')') = '8'
      and pg_temp.detalle(%L, 'select public.cerrar_mes(pg_temp.ym(1), ''   corta   '')') = '5'
      and pg_temp.detalle(%L, 'select public.cerrar_mes(pg_temp.ym(1), null)') = '10'$$, :K, :K, :K));
select pg_temp.afirmar('20e. Justificación de exactamente 9 caracteres: faltan 1', null,
  format($$select pg_temp.detalle(%L, 'select public.cerrar_mes(pg_temp.ym(1), ''123456789'')') = '1'$$, :K));
select pg_temp.afirmar('21. Atomicidad: M1 sin fila, sin congelar y sin bitácora de cierre', null,
  $$select not exists (select 1 from periodos where mes = pg_temp.mes(1))
      and not exists (select 1 from tickets where mes = pg_temp.mes(1) and horas_cobrar_cierre is not null)
      and not exists (select 1 from egresos where mes = pg_temp.mes(1) and naturaleza_cierre is not null)
      and not exists (select 1 from bitacora where accion = 'Cerrar mes' and datos ->> 'mes' = pg_temp.ym(1))$$);

-- 22. CP-07.2.2: cerrar M1 con observaciones y justificación
select pg_temp.probar('22a. Cierre cierra M1 con justificación de 10 o más caracteres', :K,
  $$select public.cerrar_mes(pg_temp.ym(1), '  Costos de Pax8 sin factura aún, se vinculan en Dic  ')$$, 'OK');
select pg_temp.afirmar('22b. La justificación se guarda recortada y v_periodos la muestra como nota', :A,
  $$select (select justificacion from periodos where mes = pg_temp.mes(1)) = 'Costos de Pax8 sin factura aún, se vinculan en Dic'
      and (select nota from v_periodos where mes = pg_temp.mes(1)) = 'Costos de Pax8 sin factura aún, se vinculan en Dic'$$);
select pg_temp.afirmar('22c. Bitácora: detalle con la justificación y 2 directos sin vínculo', null,
  $$select exists (select 1 from bitacora b where b.accion = 'Cerrar mes' and b.datos ->> 'mes' = pg_temp.ym(1)
      and b.detalle = 'Justificación: Costos de Pax8 sin factura aún, se vinculan en Dic'
      and (b.datos #>> '{observaciones,directos_sin_vinculo,n}')::int = 2
      and (b.datos #>> '{observaciones,horas_demanda,n}')::int = 1
      and (b.datos #>> '{observaciones,excedentes,monto}')::numeric = 245
      and (b.datos ->> 'tickets_congelados')::int = 3)$$);
select pg_temp.afirmar('22d. Los tickets de M1 quedaron congelados (bolsa a $70, demanda a $80)', null,
  $$select count(*) = 3 and bool_and(tarifa_cierre is not null)
      and (select tarifa_cierre from tickets where codigo = 'T-M1-D') = 80
      and (select tarifa_cierre from tickets where codigo = 'T-M1-B1') = 70
      from tickets where mes = pg_temp.mes(1)$$);
select pg_temp.afirmar('22e. v_bolsas_mes de M1 cerrado: excedente 3.5 × tarifa congelada 70 = $245', :A,
  $$select mes_cerrado and excedente = 3.5 and tarifa = 70 and monto = 245 from v_bolsas_mes where mes = pg_temp.mes(1)$$);
select pg_temp.afirmar('22f. D17: cambiar la tarifa del contrato y los parámetros no mueve la bolsa de M1 cerrado', :A,
  $$select tarifa = 70 and monto = 245 from v_bolsas_mes where mes = pg_temp.mes(1)$$);

-- Borrador en M1 ya cerrado, como si viniera de antes del cierre (se inserta sin trigger solo para la prueba)
alter table facturas disable trigger facturas_mes_abierto;
alter table factura_lineas disable trigger factura_lineas_mes_abierto;
insert into facturas (num, fecha, cliente_id, estado, origen) values (2012, pg_temp.dia(1,20), 1, 'borrador', 'sistema');
insert into factura_lineas (factura_id, n, servicio_codigo, descripcion, cantidad, precio)
select id, 1, 'BI:OS:LA', 'Borrador viejo', 1, 10 from facturas where num = 2012;
alter table facturas enable trigger facturas_mes_abierto;
alter table factura_lineas enable trigger factura_lineas_mes_abierto;

-- 23. CP-07.2.6 y 2.7: inmutabilidad con M1 cerrado (todos MES_CERRADO)
select pg_temp.probar('23a. emitir_factura con fecha de M1: MES_CERRADO', :B,
  $$select public.emitir_factura(null, pg_temp.fd('5001', jsonb_build_object('fecha', pg_temp.dia(1,10))::text), jsonb_build_array(pg_temp.lin('Servicio')))$$, 'MES_CERRADO');
select pg_temp.probar('23b. guardar_borrador con fecha de M1: MES_CERRADO', :B,
  $$select public.guardar_borrador(null, pg_temp.fd('5002', jsonb_build_object('fecha', pg_temp.dia(1,10))::text), jsonb_build_array(pg_temp.lin('Servicio')))$$, 'MES_CERRADO');
select pg_temp.probar('23c. registrar_egreso de M1: MES_CERRADO', :B,
  $$select public.registrar_egreso(pg_temp.e(jsonb_build_object('fecha', pg_temp.dia(1,15))::text), '{"modo":"ninguno"}')$$, 'MES_CERRADO');
select pg_temp.afirmar('23d. El detail del egreso es egresos: el mes YYYY-MM está cerrado.', null,
  format($$select pg_temp.detalle(%L, 'select public.registrar_egreso(pg_temp.e(jsonb_build_object(''fecha'', pg_temp.dia(1,15))::text), ''{"modo":"ninguno"}'')')
      = 'egresos: el mes ' || pg_temp.ym(1) || ' está cerrado.'$$, :B));
select pg_temp.probar('23e. registrar_horas de M1: MES_CERRADO', :B,
  $$select public.registrar_horas(pg_temp.t(jsonb_build_object('codigo','NJ-CERR','fecha', pg_temp.dia(1,15))::text))$$, 'MES_CERRADO');
select pg_temp.probar('23f. anular_factura emitida de M1: MES_CERRADO', :B,
  $$select public.anular_factura(pg_temp.fid(2011), 'Error de facturación')$$, 'MES_CERRADO');
select pg_temp.probar('23g. eliminar_borrador de un borrador de M1: MES_CERRADO', :B,
  $$select public.eliminar_borrador(pg_temp.fid(2012))$$, 'MES_CERRADO');
select pg_temp.probar('23h. Cambiar el estado de un egreso de M1 directamente: MES_CERRADO', null,
  $$update egresos set estado = 'rechazado', motivo_rechazo = 'prueba' where proveedor = 'M1-Directo-2'$$, 'MES_CERRADO');
select pg_temp.probar('23i. Borrar la factura de carga de M1 (lo que hará revertir_lote): MES_CERRADO', null,
  $$delete from facturas where num = 2013$$, 'MES_CERRADO');
select pg_temp.afirmar('23j. Nada de lo anterior dejó cambios en M1', null,
  $$select exists (select 1 from facturas where num = 2013) and exists (select 1 from facturas where num = 2012)
      and (select estado from facturas where num = 2011) = 'emitida'
      and (select estado from egresos where proveedor = 'M1-Directo-2') = 'aprobado'
      and not exists (select 1 from facturas where num in (5001, 5002))
      and not exists (select 1 from tickets where codigo = 'NJ-CERR')$$);

-- 24. D11: vincular un egreso directo de un mes cerrado a una factura de un mes abierto
select pg_temp.probar('24a. Memoria: utilidad operativa de M1', :A,
  $$insert into memo select 'uo_m1', utilidad_operativa from v_resultado_mes where mes = pg_temp.mes(1)$$, 'OK');
select pg_temp.probar('24b. D11: vincular M1-Directo-1 a la factura 2020 de M0', :B,
  $$select public.vincular_egreso(pg_temp.eid('M1-Directo-1'), pg_temp.vf('2020', 1))$$, 'OK');
select pg_temp.afirmar('24c. Monto, estado y congelado sin cambios; vinculado a 2020-1', null,
  $$select e.monto = 100 and e.estado = 'aprobado' and e.naturaleza_cierre = 'directo' and e.grupo_cierre = 'licencias'
      and e.factura_linea_id = (select fl.id from factura_lineas fl join facturas f on f.id = fl.factura_id where f.num = 2020 and fl.n = 1)
      from egresos e where e.proveedor = 'M1-Directo-1'$$);
select pg_temp.afirmar('24d. La utilidad operativa de M1 no cambió', :A,
  $$select utilidad_operativa = (select v from memo where k = 'uo_m1') from v_resultado_mes where mes = pg_temp.mes(1)$$);

-- 25. D10 y D15: facturar en un mes abierto horas y excedente de un mes cerrado
select pg_temp.probar('25a. D10: emitir en M0 una factura con el ticket a demanda de M1', :B,
  $$select public.emitir_factura(null, pg_temp.fd('5100'), jsonb_build_array(pg_temp.lin('Ticket T-M1-D', '[' || pg_temp.tid('T-M1-D') || ']', '1.5', '80')))$$, 'OK');
select pg_temp.probar('25b. D15: emitir en M0 una factura con el excedente de CTR-001 de M1', :B,
  $$select public.emitir_factura(null,
      pg_temp.fd('5101', jsonb_build_object('contrato_id', 1, 'desde', pg_temp.mes(1), 'hasta', pg_temp.mes(0) - 1,
                                            'excedente', jsonb_build_object('contrato_id', 1, 'mes', pg_temp.ym(1)))::text),
      jsonb_build_array(pg_temp.lin('Horas excedentes', null, '3.5', '70')))$$, 'OK');
select pg_temp.afirmar('25c. El ticket quedó facturado y sus valores de cierre no cambiaron', null,
  $$select t.factura_linea_id is not null and t.horas_cobrar_cierre = 1.5 and t.tarifa_cierre = 80 and t.costo_hora_cierre = 34.70
      from tickets t where t.codigo = 'T-M1-D'$$);
select pg_temp.afirmar('25d. El excedente de M1 quedó facturado en la factura 5101', :A,
  $$select facturado and factura_num = 5101 and mes_cerrado from v_bolsas_mes where mes = pg_temp.mes(1)$$);

-- 26-28. Errores de reabrir_mes
select pg_temp.probar('26. CP-07.3.3: motivo "error": MOTIVO_REAPERTURA_CORTO', :K, $$select public.reabrir_mes(pg_temp.ym(1), 'error')$$, 'MOTIVO_REAPERTURA_CORTO');
select pg_temp.probar('27. Reabrir M0 (sin cerrar): MES_NO_CERRADO', :K, $$select public.reabrir_mes(pg_temp.ym(0), 'Motivo suficiente')$$, 'MES_NO_CERRADO');
select pg_temp.probar('28a. CP-07.3.2: reabrir M2 con M1 cerrado: MES_POSTERIOR_CERRADO', :K, $$select public.reabrir_mes(pg_temp.ym(2), 'Motivo suficiente')$$, 'MES_POSTERIOR_CERRADO');
select pg_temp.afirmar('28b. El detail es el mes posterior cerrado más reciente (M1)', null,
  format($$select pg_temp.detalle(%L, 'select public.reabrir_mes(pg_temp.ym(2), ''Motivo suficiente'')') = pg_temp.ym(1)$$, :K));

-- 29. CP-07.3.1: reabrir M1
select pg_temp.probar('29a. Cierre reabre M1 con un motivo válido', :K, $$select public.reabrir_mes(pg_temp.ym(1), '  Corrección de egreso mal clasificado ')$$, 'OK');
select pg_temp.afirmar('29b. M1 abierto, sin cerrado_en ni cerrado_por, con el motivo como justificación', null,
  $$select estado = 'abierto' and cerrado_en is null and cerrado_por is null and justificacion = 'Corrección de egreso mal clasificado'
      from periodos where mes = pg_temp.mes(1)$$);
select pg_temp.afirmar('29c. v_periodos: abierto con nota Reabierto', :A,
  $$select estado = 'abierto' and nota = 'Reabierto: Corrección de egreso mal clasificado' and cerrado_el is null
      from v_periodos where mes = pg_temp.mes(1)$$);
select pg_temp.afirmar('29d. Bitácora Reabrir mes con el motivo, la justificación anterior y lo liberado', null,
  $$select exists (select 1 from bitacora b where b.accion = 'Reabrir mes' and b.entidad = 'periodos'
      and b.registro = interno.nombre_mes(pg_temp.mes(1)) and b.detalle = 'Corrección de egreso mal clasificado'
      and b.datos ->> 'justificacion_anterior' = 'Costos de Pax8 sin factura aún, se vinculan en Dic'
      and (b.datos ->> 'tickets_liberados')::int = 3 and (b.datos ->> 'egresos_liberados')::int = 3
      and b.usuario_id = '00000000-0000-0000-0000-00000000000d')$$);

-- 30. D12: reabrir vacía los _cierre de M1 y no toca los de M2
select pg_temp.afirmar('30a. Los tickets y egresos de M1 quedaron sin congelar', null,
  $$select not exists (select 1 from tickets where mes = pg_temp.mes(1) and (horas_cobrar_cierre is not null or tarifa_cierre is not null or costo_hora_cierre is not null))
      and not exists (select 1 from egresos where mes = pg_temp.mes(1) and (naturaleza_cierre is not null or grupo_cierre is not null))$$);
select pg_temp.afirmar('30b. v_tickets de M1 usa la tarifa vigente (80); los de M2 siguen congelados', :A,
  $$select (select tarifa from v_tickets where codigo = 'T-M1-D') = 80
      and (select tarifa_cierre from tickets where codigo = 'T-M2') = 65
      and (select naturaleza_cierre from egresos where proveedor = 'M2-General') = 'general'$$);

-- 31. Volver a cerrar M1: congela con los parámetros vigentes
delete from factura_lineas where factura_id = (select id from facturas where num = 2012);
delete from facturas where num = 2012;
set sifi.migracion = 'on';
update parametros set tarifa = 90 where id = 1;
reset sifi.migracion;
select pg_temp.probar('31a. Volver a cerrar M1 (queda 1 directo sin vínculo)', :K, $$select public.cerrar_mes(pg_temp.ym(1), 'Segundo cierre, queda un directo sin vínculo')$$, 'OK');
select pg_temp.afirmar('31b. Se congeló con la tarifa vigente (90) y la justificación nueva', :A,
  $$select (select tarifa_cierre from tickets where codigo = 'T-M1-D') = 90
      and (select tarifa_cierre from tickets where codigo = 'T-M1-B1') = 70
      and (select nota from v_periodos where mes = pg_temp.mes(1)) = 'Segundo cierre, queda un directo sin vínculo'$$);
select pg_temp.afirmar('31c. Hay dos bitácoras Cerrar mes de M1 y las observaciones del segundo cierre fueron 1', null,
  $$select (select count(*) from bitacora where accion = 'Cerrar mes' and datos ->> 'mes' = pg_temp.ym(1)) = 2
      and exists (select 1 from bitacora where accion = 'Cerrar mes' and datos ->> 'mes' = pg_temp.ym(1)
        and (datos #>> '{observaciones,directos_sin_vinculo,n}')::int = 1 and (datos #>> '{observaciones,horas_demanda,n}')::int = 0
        and (datos #>> '{observaciones,excedentes,n}')::int = 0)$$);

-- 32. Reabrir en cadena M1, M2 y M3 (migrado)
select pg_temp.probar('32a. Reabrir M1', :K, $$select public.reabrir_mes(pg_temp.ym(1), 'Reapertura en cadena 1')$$, 'OK');
select pg_temp.probar('32b. Reabrir M2', :K, $$select public.reabrir_mes(pg_temp.ym(2), 'Reapertura en cadena 2')$$, 'OK');
select pg_temp.probar('32c. Reabrir M3 (migrado)', :K, $$select public.reabrir_mes(pg_temp.ym(3), 'Reapertura en cadena 3')$$, 'OK');
select pg_temp.afirmar('32d. D12: los _cierre cargados por la migración en M3 se vaciaron y la bitácora lo cuenta', null,
  $$select (select horas_cobrar_cierre is null and tarifa_cierre is null and costo_hora_cierre is null from tickets where codigo = 'T-M3')
      and exists (select 1 from bitacora where accion = 'Reabrir mes' and datos ->> 'mes' = pg_temp.ym(3)
        and (datos ->> 'tickets_liberados')::int = 1 and datos ->> 'justificacion_anterior' = 'Migración QuickBooks')$$);
select pg_temp.afirmar('32e. M4 sigue cerrado y M3, M2 y M1 abiertos', :A,
  $$select (select estado from v_periodos where mes = pg_temp.mes(4)) = 'cerrado'
      and (select count(*) from v_periodos where mes between pg_temp.mes(3) and pg_temp.mes(0) and estado = 'abierto') = 4$$);
select pg_temp.afirmar('32f. M4 con mes posterior cerrado: ya no (M3 está abierto)', :A,
  $$select not posterior_cerrado and bloqueos is null from v_estado_cierre where mes = pg_temp.mes(4)$$);

-- 33. Permisos
select pg_temp.probar('33a. Anon no ejecuta cerrar_mes', null, $$set local role anon; select public.cerrar_mes('2026-01')$$, 'permission denied');
select pg_temp.probar('33b. Anon no ejecuta reabrir_mes', null, $$set local role anon; select public.reabrir_mes('2026-01', 'Motivo suficiente')$$, 'permission denied');
select pg_temp.probar('33c. Anon no lee v_resultado_mes', null, $$set local role anon; select 1 from v_resultado_mes$$, 'permission denied');
select pg_temp.probar('33d. Anon no lee v_estado_cierre', null, $$set local role anon; select 1 from v_estado_cierre$$, 'permission denied');
select pg_temp.probar('33e. Authenticated no inserta en periodos', :K, $$insert into periodos (mes, estado, cerrado_en) values ('2030-01-01', 'cerrado', now())$$, 'permission denied');
select pg_temp.probar('33f. Authenticated no actualiza periodos', :K, $$update periodos set estado = 'abierto'$$, 'permission denied');
select pg_temp.probar('33g. Authenticated no borra periodos', :K, $$delete from periodos$$, 'permission denied');
select pg_temp.probar('33h. Authenticated no ejecuta interno.nombre_mes', :K, $$select interno.nombre_mes('2026-10-01')$$, 'permission denied');
select pg_temp.probar('33i. Authenticated no ejecuta interno.leer_mes', :K, $$select interno.leer_mes('2026-10')$$, 'permission denied');
select pg_temp.afirmar('33j. Los usuarios sin rol activo no ven filas de v_resultado_mes ni v_estado_cierre', :I,
  $$select (select count(*) from v_resultado_mes) = 0 and (select count(*) from v_estado_cierre) = 0$$);
select pg_temp.afirmar('33k. Las vistas nuevas se calculan con los permisos de quien consulta (security_invoker)', null,
  $$select count(*) = 3 and bool_and(coalesce(c.reloptions, '{}') @> array['security_invoker=true'])
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname in ('v_periodos', 'v_resultado_mes', 'v_estado_cierre')$$);

-- 34. search_path de las funciones nuevas
select pg_temp.afirmar('34a. Las 4 funciones nuevas tienen search_path vacío', null,
  $$select count(*) = 4 and bool_and('search_path=""' = any (coalesce(p.proconfig, '{}')))
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where (n.nspname = 'public' and p.proname in ('cerrar_mes', 'reabrir_mes'))
        or (n.nspname = 'interno' and p.proname in ('nombre_mes', 'leer_mes'))$$);
select pg_temp.afirmar('34b. Toda función security definer tiene search_path vacío', null,
  $$select not exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where p.prosecdef and n.nspname in ('public', 'interno')
         and not ('search_path=""' = any (coalesce(p.proconfig, '{}'))))$$);

-- 35. Bloqueo de tablas (la concurrencia real se prueba a mano en staging con dos sesiones, H-C2)
select pg_temp.afirmar('35. cerrar_mes toma los lock table de periodos y de los movimientos', null,
  $$select d ilike '%lock table public.periodos in share row exclusive mode%'
      and d ilike '%lock table public.facturas, public.factura_lineas, public.egresos, public.tickets in share row exclusive mode%'
      from (select pg_get_functiondef('public.cerrar_mes(text, text)'::regprocedure) as d) f$$);

-- 36. Sin cambios de esquema: la 006 no tocó tablas ni triggers
select pg_temp.afirmar('36a. Los triggers de mes cerrado siguen siendo los 5 originales y periodos_validar existe', null,
  $$select (select count(*) from pg_trigger t join pg_proc p on p.oid = t.tgfoid
             where p.proname = 'exigir_mes_abierto' and not t.tgisinternal and t.tgenabled = 'O') = 5
      and (select count(*) from pg_trigger where tgname = 'periodos_validar' and tgenabled = 'O') = 1$$);
select pg_temp.afirmar('36b. periodos conserva sus 5 columnas', null,
  $$select count(*) = 5 from information_schema.columns where table_schema = 'public' and table_name = 'periodos'$$);

\o
\pset footer off
select n, case when ok then '✅' else '❌' end as r, caso, case when ok then '' else obtenido end as detalle from resultados order by n;
select count(*) filter (where ok) || ' de ' || count(*) || ' ✅' as resumen from resultados;
