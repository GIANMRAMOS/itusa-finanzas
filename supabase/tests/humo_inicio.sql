-- Pruebas de humo de la migración 007 (Inicio y bitácora): v_pendientes_inicio, v_bitacora,
-- bitácora inmutable y permisos.
-- Se ejecuta sobre una base con stub_supabase.sql + 001 + 002 + 003 + 004 + 005 + 006 + 007 aplicadas. Todas deben dar ✅.
-- Las fechas son relativas a hoy (M0 = mes en curso, M1 = mes pasado, M2 = hace dos meses; los contratos usan
-- hoy ± días), así que el humo no depende de la fecha en que se corre.
-- El rollback (caso 28 del plan) se prueba aparte: aplicar supabase/rollback/20261206180000_inicio.down.sql,
-- comprobar que las vistas, el trigger y la función desaparecen, que bitacora conserva sus filas y reaplicar la 007
-- sin errores.
-- Los humos de las migraciones anteriores también deben pasar sobre una base con la 007 aplicada.
\set QUIET on
\pset tuples_only off

-- ---------- Ayudas de fechas (antes de la semilla) ----------
-- "Hoy" de la empresa, igual que interno.hoy().
create function pg_temp.hoy() returns date language sql as $f$ select (now() at time zone 'America/New_York')::date $f$;
-- Primer día del mes k meses antes del mes en curso (k = 0 es el mes en curso).
create function pg_temp.mes(k int) returns date language sql as
  $f$ select (date_trunc('month', pg_temp.hoy()::timestamp) - make_interval(months => k))::date $f$;
-- Texto 'YYYY-MM' del mes k.
create function pg_temp.ym(k int) returns text language sql as $f$ select to_char(pg_temp.mes(k), 'YYYY-MM') $f$;
-- Día n del mes k (en M0 se usa n = 1 para no caer en el futuro).
create function pg_temp.dia(k int, n int) returns date language sql as $f$ select pg_temp.mes(k) + (n - 1) $f$;
grant execute on function pg_temp.hoy(), pg_temp.mes(int), pg_temp.ym(int), pg_temp.dia(int, int) to public;

-- ---------- Datos semilla, como el script de migración ----------
set sifi.migracion = 'on';
insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-00000000000b'),('00000000-0000-0000-0000-00000000000c'),
  ('00000000-0000-0000-0000-00000000000d'),('00000000-0000-0000-0000-00000000000e'),('00000000-0000-0000-0000-00000000000f'),
  ('00000000-0000-0000-0000-000000000010');
insert into perfiles (id, nombre) values
  ('00000000-0000-0000-0000-00000000000a','Admin'),('00000000-0000-0000-0000-00000000000b','Analista'),('00000000-0000-0000-0000-00000000000c','Aprobador'),
  ('00000000-0000-0000-0000-00000000000d','Cierre'),('00000000-0000-0000-0000-00000000000e','Maestros'),('00000000-0000-0000-0000-00000000000f','Gerencia'),
  ('00000000-0000-0000-0000-000000000010','Gerencia Inactivo');
insert into usuario_roles (usuario_id, rol) values
  ('00000000-0000-0000-0000-00000000000a','admin'),('00000000-0000-0000-0000-00000000000b','analista'),('00000000-0000-0000-0000-00000000000c','aprobador'),
  ('00000000-0000-0000-0000-00000000000d','cierre'),('00000000-0000-0000-0000-00000000000e','maestros'),('00000000-0000-0000-0000-00000000000f','gerencia'),
  ('00000000-0000-0000-0000-000000000010','gerencia');
update perfiles set activo = false where nombre = 'Gerencia Inactivo';
-- Parámetros por defecto: fracción 0.25, mínimo 0.5, tarifa 65, umbral 1000, alerta 30 días
insert into servicios (codigo, nombre, unidad, precio_ref) values
  ('MI:HD:LA','Help desk','Hora',65),('BI:OS:LA','Visita en sitio','Hora',150);
-- T01 planilla con horas productivas; T02 planilla sin horas; T03 subcontratado sin horas; T04 planilla sin horas e inactivo
insert into tecnicos (nombre, puesto, tipo, pago, horas_productivas, activo) values
  ('Carlos Medina','Soporte','planilla',3470,100,true),
  ('Diana Soto','Soporte','planilla',3000,null,true),
  ('Externo Uno','Redes','subcontratado',50,null,true),
  ('Beto Inactivo','Soporte','planilla',2800,null,false);
insert into clientes (nombre) values ('Brickell Dental Group'),('Reardon Yacht'),('Reardon Yatch');
-- K1 vigente, K2 vencido, K3 por vencer, K4 sin fin (todo relativo a hoy)
insert into contratos (cliente_id, servicio_codigo, inicio, fin, fee, horas_incluidas, tarifa_extra) values
  (1,'MI:HD:LA', pg_temp.hoy() - 400, pg_temp.hoy() + 365, 1850, 10, 70),
  (1,'MI:HD:LA', pg_temp.hoy() - 400, pg_temp.hoy() - 10, 900, 5, 70),
  (2,'MI:HD:LA', pg_temp.hoy() - 400, pg_temp.hoy() + 10, 700, 5, 70),
  (2,'BI:OS:LA', pg_temp.hoy() - 400, null, 500, 5, 70);
-- P1 en curso con venta, P2 en curso sin venta, P3 en curso con venta 0, P4 cerrado sin venta, P5 suspendido sin venta
insert into proyectos (cliente_id, nombre, inicio, venta_presup, estado) values
  (1,'Proyecto con presupuesto', pg_temp.hoy() - 90, 5000, 'en_curso'),
  (1,'Proyecto sin presupuesto', pg_temp.hoy() - 90, null, 'en_curso'),
  (1,'Proyecto con presupuesto cero', pg_temp.hoy() - 90, 0, 'en_curso'),
  (1,'Proyecto cerrado', pg_temp.hoy() - 90, null, 'cerrado'),
  (1,'Proyecto suspendido', pg_temp.hoy() - 90, null, 'suspendido');
-- Subcategorías: 1 directa (Licencias), 2 general (Renta)
insert into categorias_gasto (categoria, subcategoria, naturaleza, grupo) values
  ('Gastos de Proyectos','Licencias','directo','licencias'),
  ('Gastos Administrativos','Renta','general',null);

-- Facturas: 2001 emitida en M2; 2101 emitida y 2102 borrador en M1; 2201 borrador en M0.
insert into facturas (num, fecha, cliente_id, estado, origen, emitida_en) values
  (2001, pg_temp.dia(2,10), 1, 'emitida', 'sistema', now()),
  (2101, pg_temp.dia(1,5), 1, 'emitida', 'sistema', now());
insert into facturas (num, fecha, cliente_id, estado, origen) values
  (2102, pg_temp.dia(1,8), 1, 'borrador', 'sistema'),
  (2201, pg_temp.dia(0,1), 1, 'borrador', 'sistema');
insert into factura_lineas (factura_id, n, servicio_codigo, descripcion, cantidad, precio)
select f.id, 1, 'BI:OS:LA', 'Servicio', 1, v.precio
from (values (2001, 1000), (2101, 300), (2102, 150), (2201, 100)) as v(num, precio)
join facturas f on f.num = v.num;

-- Egresos. Pendientes: M1 $1,500 y $2,000 (Renta), M0 $1,200 (Renta).
insert into egresos (fecha, proveedor, monto, subcategoria_id, estado, origen) values
  (pg_temp.dia(1,14), 'M1-Pend-1500', 1500, 2, 'pendiente', 'sistema'),
  (pg_temp.dia(1,15), 'M1-Pend-2000', 2000, 2, 'pendiente', 'sistema'),
  (pg_temp.dia(0,1),  'M0-Pend-1200', 1200, 2, 'pendiente', 'sistema');
-- Directos aprobados sin vínculo: M2 $100, M1 $200, M0 $300.
insert into egresos (fecha, proveedor, monto, subcategoria_id, estado, origen, aprobado_en) values
  (pg_temp.dia(2,12), 'M2-Directo', 100, 1, 'aprobado', 'sistema', now()),
  (pg_temp.dia(1,12), 'M1-Directo', 200, 1, 'aprobado', 'sistema', now()),
  (pg_temp.dia(0,1),  'M0-Directo', 300, 1, 'aprobado', 'sistema', now());
-- Directo rechazado sin vínculo en M0 ($50, con motivo).
insert into egresos (fecha, proveedor, monto, subcategoria_id, estado, motivo_rechazo, origen) values
  (pg_temp.dia(0,1), 'M0-Rechazado', 50, 1, 'rechazado', 'Duplicado', 'sistema');
-- Directo aprobado vinculado a la línea 1 de la factura 2101 (M1).
insert into egresos (fecha, proveedor, monto, subcategoria_id, factura_linea_id, estado, origen, aprobado_en)
select pg_temp.dia(1,12), 'M1-Vinculado', 80, 1, fl.id, 'aprobado', 'sistema', now()
from factura_lineas fl join facturas f on f.id = fl.factura_id where f.num = 2101 and fl.n = 1;

-- Tickets a demanda sin facturar: M2 1 h (con valores de cierre cargados), M1 1.10 h (cobra 1.25), M0 0.30 h (cobra 0.5).
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, servicio_codigo, horas, descripcion,
                     horas_cobrar_cierre, tarifa_cierre, costo_hora_cierre) values
  ('T-M2', pg_temp.dia(2,10), 'ninjaone', 1, 1, 'MI:HD:LA', 1, 'Ticket migrado', 1, 65, 34.70);
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, servicio_codigo, horas, descripcion) values
  ('T-M1-D', pg_temp.dia(1,10), 'ninjaone', 1, 1, 'MI:HD:LA', 1.10, 'A demanda'),
  ('T-M0-D', pg_temp.dia(0,1), 'ninjaone', 1, 1, 'MI:HD:LA', 0.30, 'A demanda');
-- A demanda ya facturado (vinculado a 2101-1) y uno del contrato K1.
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, servicio_codigo, horas, descripcion, factura_linea_id)
select 'T-M1-F', pg_temp.dia(1,11), 'ninjaone', 1, 1, 'MI:HD:LA', 2, 'Facturado', fl.id
from factura_lineas fl join facturas f on f.id = fl.factura_id where f.num = 2101 and fl.n = 1;
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, contrato_id, servicio_codigo, horas, descripcion) values
  ('T-M1-K', pg_temp.dia(1,12), 'ninjaone', 1, 1, 1, 'MI:HD:LA', 3, 'Bolsa');
-- M2 cerrado, como lo deja la migración (M1 y M0 sin fila: abiertos).
insert into periodos (mes, estado, cerrado_en, justificacion) values (pg_temp.mes(2),'cerrado',now(),'Migración QuickBooks');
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

\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''
\set P '''00000000-0000-0000-0000-00000000000c'''
\set K '''00000000-0000-0000-0000-00000000000d'''
\set M '''00000000-0000-0000-0000-00000000000e'''
\set G '''00000000-0000-0000-0000-00000000000f'''
\set I '''00000000-0000-0000-0000-000000000010'''

create temp table memo (k text primary key, v numeric);
grant all on memo to public;
-- Datos de factura a demanda del cliente 1 (en M0); "sobre" se mezcla encima.
create function pg_temp.fd(num text, sobre text default '{}') returns jsonb language sql as $f$
  select (jsonb_build_object('num',num,'fecha',pg_temp.dia(0,1)::text,'cliente_id',1,'contrato_id',null,'proyecto_id',null,
                             'desde',null,'hasta',null) || sobre::jsonb) $f$;
-- Línea de factura de help desk.
create function pg_temp.lin(descr text, cant text default '1', precio text default '65') returns jsonb language sql as $f$
  select jsonb_build_object('servicio_codigo','MI:HD:LA','descripcion',descr,'cantidad',cant,'precio',precio) $f$;
-- Egreso válido de base (general, Renta, $100); "sobre" se mezcla encima.
create function pg_temp.e(sobre text default '{}') returns jsonb language sql as $f$
  select (jsonb_build_object('fecha',pg_temp.hoy()::text,'proveedor','Prov','descripcion','Compra','monto','100','devolucion',false,
                             'subcategoria_id',2,'categoria','Gastos Administrativos') || sobre::jsonb) $f$;
create function pg_temp.vf(num text, n int) returns jsonb language sql as $f$
  select jsonb_build_object('modo', 'factura', 'factura_num', num, 'linea_n', n) $f$;
create function pg_temp.eid(prov text) returns bigint language sql as $f$ select id from public.egresos where proveedor = prov order by id limit 1 $f$;
create function pg_temp.fid(num int) returns bigint language sql as $f$ select id from public.facturas where facturas.num = $1 $f$;
-- Devuelve el DETAIL del error que produce la sentencia (como el dueño de las tablas).
create function pg_temp.detalle_op(sql text) returns text language plpgsql as $f$
declare d text;
begin
  begin
    execute sql;
    d := 'SIN_ERROR';
  exception when others then
    get stacked diagnostics d = pg_exception_detail;
  end;
  return d;
end $f$;
-- Fila más reciente de v_bitacora para una acción (el orden de la pantalla: ts desc, id desc).
create function pg_temp.ultima(acc text) returns bigint language sql as
  $f$ select id from public.bitacora where accion = acc order by ts desc, id desc limit 1 $f$;
grant execute on function pg_temp.fd(text, text), pg_temp.lin(text, text, text), pg_temp.e(text),
  pg_temp.vf(text, int), pg_temp.eid(text), pg_temp.fid(int), pg_temp.ultima(text), pg_temp.detalle_op(text) to public;

\o /dev/null
-- 1-2. v_pendientes_inicio: una fila, usuario inactivo y anónimo
select pg_temp.afirmar('1. Gerencia: 1 fila, hoy = fecha_hoy() y umbral 1000', :G,
  $$select count(*) = 1 and bool_and(hoy = public.fecha_hoy()) and bool_and(umbral = 1000) from v_pendientes_inicio$$);
select pg_temp.afirmar('2a. Un usuario inactivo no ve filas de v_pendientes_inicio', :I, $$select count(*) = 0 from v_pendientes_inicio$$);
select pg_temp.probar('2b. Anon no lee v_pendientes_inicio', null, $$set local role anon; select 1 from v_pendientes_inicio$$, 'permission denied');

-- 3-9. CP-09.1.1: cada conteo coincide con su listado filtrado
select pg_temp.afirmar('3. Egresos por aprobar: 3 = pendientes del listado', :G,
  $$select (select egresos_por_aprobar_n from v_pendientes_inicio) = 3
      and (select egresos_por_aprobar_n from v_pendientes_inicio) = (select count(*) from v_egresos_listado where estado = 'pendiente')$$);
select pg_temp.afirmar('4. Facturas en borrador: 2 = borradores del listado', :G,
  $$select (select borradores_n from v_pendientes_inicio) = 2
      and (select borradores_n from v_pendientes_inicio) = (select count(*) from v_facturas_listado where estado = 'borrador')$$);
select pg_temp.afirmar('5. Directos sin vínculo en meses abiertos: 2 por $500 (sin M2 cerrado, sin el rechazado, sin el vinculado)', :G,
  $$select directos_sin_vinculo_n = 2 and directos_sin_vinculo_monto = 500
      and directos_sin_vinculo_n = (select count(*) from v_egresos_listado
            where estado <> 'rechazado' and not mes_cerrado and directo_sin_vinculo)
      from v_pendientes_inicio$$);
select pg_temp.afirmar('6. Horas a demanda: 3 tickets, 2.75 h, $178.75 = v_horas_a_demanda (incluye el de M2 cerrado, D10)', :G,
  $$select horas_demanda_tickets = 3 and horas_demanda_horas = 2.75 and horas_demanda_monto = 178.75
      and horas_demanda_tickets = (select sum(tickets) from v_horas_a_demanda)
      and horas_demanda_horas = (select sum(horas_cobrar) from v_horas_a_demanda)
      and horas_demanda_monto = (select sum(monto) from v_horas_a_demanda)
      from v_pendientes_inicio$$);
select pg_temp.afirmar('7. Contratos: 3 = estado distinto de vigente; existen vencido, por vencer y sin fecha de fin', :G,
  $$select (select contratos_atencion_n from v_pendientes_inicio) = 3
      and (select contratos_atencion_n from v_pendientes_inicio) = (select count(*) from v_contratos where estado <> 'vigente')
      and (select estado from v_contratos where codigo = 'CTR-001') = 'vigente'
      and (select estado from v_contratos where codigo = 'CTR-002') = 'vencido'
      and (select estado from v_contratos where codigo = 'CTR-003') = 'por_vencer'
      and (select estado from v_contratos where codigo = 'CTR-004') = 'sin_fecha_fin'$$);
select pg_temp.afirmar('8. Proyectos: 2 (P2 y P3) = en curso sin presupuesto del listado', :G,
  $$select (select proyectos_sin_presupuesto_n from v_pendientes_inicio) = 2
      and (select proyectos_sin_presupuesto_n from v_pendientes_inicio)
        = (select count(*) from v_proyectos where estado = 'en_curso' and coalesce(venta_presup, 0) = 0)$$);
select pg_temp.afirmar('9. Técnicos: 2 (T02 y T04, activo o no) = planilla sin costo hora', :G,
  $$select (select tecnicos_sin_costo_n from v_pendientes_inicio) = 2
      and (select tecnicos_sin_costo_n from v_pendientes_inicio)
        = (select count(*) from v_costo_hora where tipo = 'planilla' and costo_hora is null)$$);

-- 10. Meses abiertos
select pg_temp.afirmar('10. meses_abiertos = [M1, M0] = meses abiertos de v_periodos', :G,
  $$select meses_abiertos = array[pg_temp.mes(1), pg_temp.mes(0)]
      and meses_abiertos = (select array_agg(mes order by mes) from v_periodos where estado = 'abierto')
      from v_pendientes_inicio$$);

-- 11-12. v_bitacora con la semilla y con usuario inactivo
select pg_temp.afirmar('11a. v_bitacora: fecha_hora con formato YYYY-MM-DD HH24:MI; la semilla es de migración y sin usuario', :G,
  $$select count(*) > 0 and bool_and(fecha_hora ~ '^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$')
      and bool_and(origen = 'migracion' and usuario_nombre is null) from v_bitacora$$);
select pg_temp.afirmar('11b. v_bitacora: tiene una fila por entrada de bitacora', :G,
  $$select (select count(*) from v_bitacora) = (select count(*) from bitacora)$$);
select pg_temp.afirmar('11c. registro_texto de un rol de usuario es el nombre del perfil, no el uuid', :G,
  $$select exists (select 1 from v_bitacora where entidad = 'usuario_roles' and registro_texto = 'Analista' and registro <> 'Analista')$$);
select pg_temp.afirmar('12a. Un usuario inactivo no ve filas de v_bitacora', :I, $$select count(*) = 0 from v_bitacora$$);
select pg_temp.probar('12b. Anon no lee v_bitacora', null, $$set local role anon; select 1 from v_bitacora$$, 'permission denied');

-- 13. CP-09.2.1: emitir factura
select pg_temp.probar('13a. El analista emite la factura 3001 en M0', :B,
  $$select public.emitir_factura(null, pg_temp.fd('3001'), jsonb_build_array(pg_temp.lin('Servicio')))$$, 'OK');
select pg_temp.afirmar('13b. Primera fila de la bitácora: Emitir factura, Factura 3001, cliente y total, usuario Analista', :G,
  $$select accion = 'Emitir factura' and registro = 'Factura 3001' and registro_texto = 'Factura 3001'
      and detalle like '%Brickell Dental Group%' and detalle like '%$%' and usuario_nombre = 'Analista'
      and origen = 'app' and fecha_hora ~ '^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$'
      from (select * from v_bitacora order by ts desc, id desc limit 1) x$$);

-- 14. CP-09.2.2: anular con motivo
select pg_temp.probar('14a. El analista anula la factura 3001 con motivo', :B,
  $$select public.anular_factura(pg_temp.fid(3001), 'Cliente pidió nota de crédito')$$, 'OK');
select pg_temp.afirmar('14b. Primera fila: Anular factura con el motivo como detalle', :G,
  $$select accion = 'Anular factura' and registro = 'Factura 3001' and detalle = 'Cliente pidió nota de crédito'
      from (select * from v_bitacora order by ts desc, id desc limit 1) x$$);

-- 15. Guardar y eliminar un borrador
select pg_temp.probar('15a. Memoria: borradores antes', :G,
  $$insert into memo select 'borradores', borradores_n from v_pendientes_inicio$$, 'OK');
select pg_temp.probar('15b. El analista guarda el borrador 2102', :B,
  $$select public.guardar_borrador(pg_temp.fid(2102), pg_temp.fd('2102', jsonb_build_object('fecha', pg_temp.dia(1,8))::text),
      jsonb_build_array(pg_temp.lin('Servicio editado')))$$, 'OK');
select pg_temp.probar('15c. El analista elimina el borrador 2102', :B, $$select public.eliminar_borrador(pg_temp.fid(2102))$$, 'OK');
select pg_temp.afirmar('15d. Entradas Guardar borrador y Eliminar borrador; borradores_n baja en 1', :G,
  $$select exists (select 1 from v_bitacora where accion = 'Guardar borrador' and registro = 'Factura 2102')
      and exists (select 1 from v_bitacora where accion = 'Eliminar borrador' and registro = 'Factura 2102')
      and (select borradores_n from v_pendientes_inicio) = (select v from memo where k = 'borradores') - 1$$);

-- 16. Egresos: registrar, aprobar, rechazar y corregir vínculo
select pg_temp.probar('16a. El analista registra un egreso general de $100', :B,
  $$select public.registrar_egreso(pg_temp.e('{"proveedor":"Registrado-B"}'), '{"modo":"ninguno"}')$$, 'OK');
select pg_temp.probar('16b. El aprobador aprueba el egreso de $1,500 de M1', :P, $$select public.aprobar_egreso(pg_temp.eid('M1-Pend-1500'))$$, 'OK');
select pg_temp.probar('16c. El aprobador rechaza el egreso de $2,000 de M1 con motivo', :P,
  $$select public.rechazar_egreso(pg_temp.eid('M1-Pend-2000'), 'Gasto no autorizado')$$, 'OK');
select pg_temp.probar('16d. El analista vincula el directo de M0 a la factura 2101-1', :B,
  $$select public.vincular_egreso(pg_temp.eid('M0-Directo'), pg_temp.vf('2101', 1))$$, 'OK');
select pg_temp.afirmar('16e. Entradas Registrar egreso, Aprobar egreso, Rechazar egreso (con motivo) y Corregir vínculo', :G,
  $$select exists (select 1 from v_bitacora where accion = 'Registrar egreso' and usuario_nombre = 'Analista')
      and exists (select 1 from v_bitacora where accion = 'Aprobar egreso' and usuario_nombre = 'Aprobador')
      and exists (select 1 from v_bitacora where accion = 'Rechazar egreso' and detalle like '%Gasto no autorizado%')
      and exists (select 1 from v_bitacora where accion = 'Corregir vínculo')$$);
select pg_temp.afirmar('16f. Por aprobar baja a 1 (solo M0 $1,200) y directos sin vínculo a 1 por $200', :G,
  $$select egresos_por_aprobar_n = 1 and directos_sin_vinculo_n = 1 and directos_sin_vinculo_monto = 200
      and egresos_por_aprobar_n = (select count(*) from v_egresos_listado where estado = 'pendiente')
      from v_pendientes_inicio$$);

-- 17. Registrar horas
select pg_temp.probar('17a. El analista registra horas', :B,
  $$select public.registrar_horas(jsonb_build_object('codigo','NJ-INI-1','fecha',pg_temp.hoy()::text,'tecnico_id',1,'cliente_id',1,
      'contrato_id',null,'proyecto_id',null,'servicio_codigo','MI:HD:LA','horas','1','ajuste','','descripcion','Prueba','linea_factura',''))$$, 'OK');
select pg_temp.afirmar('17b. Entrada Registrar horas del analista', :G,
  $$select exists (select 1 from v_bitacora where accion = 'Registrar horas' and usuario_nombre = 'Analista')$$);

-- 18. Clientes: crear, modificar y unificar
select pg_temp.probar('18a. Maestros crea el cliente Cliente Nuevo SA', :M,
  $$select public.guardar_cliente(null, '{"nombre":"Cliente Nuevo SA"}'::jsonb)$$, 'OK');
select pg_temp.probar('18b. Maestros modifica su industria', :M,
  $$select public.guardar_cliente((select id from clientes where nombre = 'Cliente Nuevo SA'),
      '{"nombre":"Cliente Nuevo SA","industria":"Salud"}'::jsonb)$$, 'OK');
select pg_temp.afirmar('18c. Crear cliente: registro_texto es el nombre; Modificar cliente: datos solo con la clave cambiada', :G,
  $$select exists (select 1 from v_bitacora where accion = 'Crear cliente' and registro_texto = 'Cliente Nuevo SA' and registro like 'C%')
      and exists (select 1 from v_bitacora where accion = 'Modificar cliente' and registro_texto = 'Cliente Nuevo SA'
                  and datos ? 'industria' and datos -> 'industria' ->> 'despues' = 'Salud' and not datos ? 'nombre')$$);
select pg_temp.probar('18d. Maestros unifica Reardon Yatch en Reardon Yacht', :M, $$select public.unificar_clientes(3, 2)$$, 'OK');
select pg_temp.afirmar('18e. Entrada Unificar clientes con ambos nombres', :G,
  $$select exists (select 1 from v_bitacora where accion = 'Unificar clientes' and registro_texto = 'Reardon Yatch → Reardon Yacht')$$);

-- 19. CP-09.2.4 / Esc. 3: los maestros escriben directo y el trigger deja la entrada
select pg_temp.probar('19a. Maestros inserta un contrato', :M,
  $$insert into contratos (cliente_id, servicio_codigo, inicio, fin, fee, horas_incluidas, tarifa_extra)
    values (1, 'MI:HD:LA', pg_temp.hoy() - 30, pg_temp.hoy() + 300, 500, 5, 70)$$, 'OK');
select pg_temp.probar('19b. Maestros cambia las horas productivas de T02', :M,
  $$update tecnicos set horas_productivas = 120 where codigo = 'T02'$$, 'OK');
select pg_temp.probar('19c. Maestros inserta un servicio', :M,
  $$insert into servicios (codigo, nombre, unidad, precio_ref) values ('MI:NW:LA', 'Servicio nuevo', 'Hora', 100)$$, 'OK');
select pg_temp.probar('19c2. Maestros modifica un servicio', :M, $$update servicios set precio_ref = 110 where codigo = 'MI:HD:LA'$$, 'OK');
select pg_temp.probar('19d. Maestros inserta un proyecto', :M,
  $$insert into proyectos (cliente_id, nombre, inicio, venta_presup, estado) values (1, 'Proyecto nuevo', pg_temp.hoy(), 1000, 'en_curso')$$, 'OK');
select pg_temp.probar('19e. Maestros modifica el proyecto nuevo', :M,
  $$update proyectos set venta_presup = 2000 where nombre = 'Proyecto nuevo'$$, 'OK');
select pg_temp.probar('19f. Maestros inserta una subcategoría', :M,
  $$insert into categorias_gasto (categoria, subcategoria, naturaleza, grupo) values ('Gastos Administrativos', 'Papelería', 'general', null)$$, 'OK');
select pg_temp.probar('19g. Maestros modifica la subcategoría', :M,
  $$update categorias_gasto set subcategoria = 'Papelería y útiles' where subcategoria = 'Papelería'$$, 'OK');
select pg_temp.afirmar('19h. Crear contrato (CTR-005) y Modificar técnico con el nombre de T02 y la clave horas_productivas', :G,
  $$select exists (select 1 from v_bitacora where accion = 'Crear contrato' and registro = 'CTR-005' and registro_texto = 'CTR-005')
      and exists (select 1 from v_bitacora where accion = 'Modificar técnico' and registro = 'T02'
                  and registro_texto = 'Diana Soto' and datos ? 'horas_productivas')$$);
select pg_temp.afirmar('19i. Crear y Modificar servicio, proyecto y subcategoría', :G,
  $$select exists (select 1 from v_bitacora where accion = 'Crear servicio' and registro = 'MI:NW:LA')
      and exists (select 1 from v_bitacora where accion = 'Modificar servicio' and registro = 'MI:HD:LA')
      and exists (select 1 from v_bitacora where accion = 'Crear proyecto' and registro_texto = registro)
      and exists (select 1 from v_bitacora where accion = 'Modificar proyecto' and datos ? 'venta_presup')
      and exists (select 1 from v_bitacora where accion = 'Crear subcategoría' and registro = 'Papelería')
      and exists (select 1 from v_bitacora where accion = 'Modificar subcategoría')$$);
select pg_temp.afirmar('19j. Técnicos sin costo hora baja a 1 y los contratos a revisar siguen en 3', :G,
  $$select tecnicos_sin_costo_n = 1 and contratos_atencion_n = 3 from v_pendientes_inicio$$);

-- 20. Una actualización sin cambios no deja entrada
select pg_temp.probar('20a. Memoria: filas de bitácora antes', null, $$insert into memo select 'bitacora', count(*) from bitacora$$, 'OK');
select pg_temp.probar('20b. Maestros actualiza un técnico sin cambiar nada', :M, $$update tecnicos set puesto = puesto where codigo = 'T01'$$, 'OK');
select pg_temp.afirmar('20c. No hay entrada nueva', null, $$select count(*) = (select v from memo where k = 'bitacora') from bitacora$$);

-- 21. Cambiar parámetros
select pg_temp.probar('21a. Maestros cambia la alerta de contratos', :M, $$update parametros set alerta_dias = 45, actualizado_en = now()$$, 'OK');
select pg_temp.afirmar('21b. Cambiar parámetros: registro_texto es Parámetros (el registro es 1)', :G,
  $$select exists (select 1 from v_bitacora where accion = 'Cambiar parámetros' and registro = '1' and registro_texto = 'Parámetros')$$);

-- 22. Cerrar M1 (ya sin bloqueos)
select pg_temp.probar('22a. Cierre cierra M1 con justificación', :K,
  $$select public.cerrar_mes(pg_temp.ym(1), 'Costos sin factura aún, se vinculan después')$$, 'OK');
select pg_temp.afirmar('22b. Entrada Cerrar mes con la justificación', :G,
  $$select exists (select 1 from v_bitacora where accion = 'Cerrar mes' and detalle = 'Justificación: Costos sin factura aún, se vinculan después'
      and usuario_nombre = 'Cierre')$$);
select pg_temp.afirmar('22c. El directo de M1 deja de contar (0) y solo M0 queda abierto', :G,
  $$select directos_sin_vinculo_n = 0 and directos_sin_vinculo_monto = 0 and meses_abiertos = array[pg_temp.mes(0)]
      and horas_demanda_tickets = 4 from v_pendientes_inicio$$);

-- 23. Reabrir M1
select pg_temp.probar('23a. Cierre reabre M1 con motivo', :K, $$select public.reabrir_mes(pg_temp.ym(1), 'Corrección de un egreso')$$, 'OK');
select pg_temp.afirmar('23b. Entrada Reabrir mes con el motivo', :G,
  $$select exists (select 1 from v_bitacora where accion = 'Reabrir mes' and detalle = 'Corrección de un egreso')$$);
select pg_temp.afirmar('23c. Los conteos vuelven a incluir M1', :G,
  $$select directos_sin_vinculo_n = 1 and directos_sin_vinculo_monto = 200
      and meses_abiertos = array[pg_temp.mes(1), pg_temp.mes(0)] from v_pendientes_inicio$$);

-- 24. CP-09.2.3 / Esc. 2: nadie con sesión modifica la bitácora
select pg_temp.probar('24a. Admin no actualiza bitacora', :A, $$update bitacora set detalle = 'x'$$, 'permission denied');
select pg_temp.probar('24b. Admin no borra de bitacora', :A, $$delete from bitacora$$, 'permission denied');
select pg_temp.probar('24c. Admin no inserta en bitacora', :A,
  $$insert into bitacora (accion, entidad, registro, usuario_id) values ('X', 'x', 'x', '00000000-0000-0000-0000-00000000000a')$$, 'permission denied');
select pg_temp.probar('24d. Admin no vacía bitacora', :A, $$truncate bitacora$$, 'permission denied');
select pg_temp.probar('24e. Analista no actualiza bitacora', :B, $$update bitacora set detalle = 'x'$$, 'permission denied');
select pg_temp.probar('24f. Analista no borra de bitacora', :B, $$delete from bitacora$$, 'permission denied');
select pg_temp.probar('24g. Analista no inserta en v_bitacora (vista no actualizable)', :B, $$insert into v_bitacora (accion) values ('x')$$, 'cannot insert into view');
select pg_temp.probar('24h. Analista no actualiza v_bitacora (vista no actualizable)', :B, $$update v_bitacora set detalle = 'x'$$, 'cannot update view');

-- 25. D18 (opción A): ni siquiera el dueño de la tabla modifica la bitácora
select pg_temp.probar('25a. Memoria: filas de bitácora', null, $$insert into memo select 'bitacora_total', count(*) from bitacora$$, 'OK');
select pg_temp.probar('25b. El dueño no actualiza bitacora: BITACORA_INMUTABLE', null, $$update bitacora set detalle = 'x'$$, 'BITACORA_INMUTABLE');
select pg_temp.probar('25c. El dueño no borra de bitacora: BITACORA_INMUTABLE', null, $$delete from bitacora$$, 'BITACORA_INMUTABLE');
select pg_temp.probar('25d. El dueño no vacía bitacora: BITACORA_INMUTABLE', null, $$truncate bitacora$$, 'BITACORA_INMUTABLE');
select pg_temp.afirmar('25e. El conteo de filas no cambió (el insert sigue funcionando: lo prueban los casos 13 a 23)', null,
  $$select count(*) = (select v from memo where k = 'bitacora_total') from bitacora$$);
select pg_temp.afirmar('25f. El detail del error es la operación (UPDATE, DELETE, TRUNCATE)', null,
  $$select pg_temp.detalle_op('update bitacora set detalle = detalle') = 'UPDATE'
      and pg_temp.detalle_op('delete from bitacora') = 'DELETE'
      and pg_temp.detalle_op('truncate bitacora') = 'TRUNCATE'$$);

-- 26. Permisos
select pg_temp.afirmar('26a. authenticated solo tiene select en las 2 vistas; anon nada', null,
  $$select bool_and(has_table_privilege('authenticated', 'public.' || v, 'select')
                and not has_table_privilege('authenticated', 'public.' || v, 'insert')
                and not has_table_privilege('authenticated', 'public.' || v, 'update')
                and not has_table_privilege('authenticated', 'public.' || v, 'delete')
                and not has_table_privilege('authenticated', 'public.' || v, 'truncate')
                and not has_table_privilege('anon', 'public.' || v, 'select'))
      from unnest(array['v_pendientes_inicio', 'v_bitacora']) v$$);
select pg_temp.afirmar('26b. authenticated y anon no ejecutan interno.bitacora_inmutable', null,
  $$select not has_function_privilege('authenticated', 'interno.bitacora_inmutable()', 'execute')
      and not has_function_privilege('anon', 'interno.bitacora_inmutable()', 'execute')$$);
select pg_temp.afirmar('26c. bitacora sigue sin permisos de escritura para authenticated', null,
  $$select not has_table_privilege('authenticated', 'public.bitacora', 'insert')
      and not has_table_privilege('authenticated', 'public.bitacora', 'update')
      and not has_table_privilege('authenticated', 'public.bitacora', 'delete')
      and not has_table_privilege('authenticated', 'public.bitacora', 'truncate')$$);
select pg_temp.afirmar('26d. Las vistas se calculan con los permisos de quien consulta (security_invoker)', null,
  $$select count(*) = 2 and bool_and(coalesce(c.reloptions, '{}') @> array['security_invoker=true'])
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname in ('v_pendientes_inicio', 'v_bitacora')$$);

-- 27. search_path y triggers
select pg_temp.afirmar('27a. interno.bitacora_inmutable tiene search_path vacío', null,
  $$select 'search_path=""' = any (coalesce(p.proconfig, '{}'))
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'interno' and p.proname = 'bitacora_inmutable'$$);
select pg_temp.afirmar('27b. Los 2 triggers de inmutabilidad existen y están activos', null,
  $$select count(*) = 2 from pg_trigger
     where tgrelid = 'public.bitacora'::regclass and tgname in ('bitacora_inmutable', 'bitacora_sin_truncate') and tgenabled = 'O'$$);
select pg_temp.afirmar('27c. Toda función security definer tiene search_path vacío', null,
  $$select not exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where p.prosecdef and n.nspname in ('public', 'interno')
         and not ('search_path=""' = any (coalesce(p.proconfig, '{}'))))$$);

\o
\pset footer off
select n, case when ok then '✅' else '❌' end as r, caso, case when ok then '' else obtenido end as detalle from resultados order by n;
select count(*) filter (where ok) || ' de ' || count(*) || ' ✅' as resumen from resultados;
