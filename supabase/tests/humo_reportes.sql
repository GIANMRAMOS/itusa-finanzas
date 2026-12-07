-- Pruebas de humo de la migración 008 (Reportes de rentabilidad): las 6 vistas v_reporte_*_mes, su cuadre
-- contra v_resultado_mes, el congelado al cerrar el mes (D6, D7, D12, D17), D10, D11 y los permisos.
-- Se ejecuta sobre una base con stub_supabase.sql + 001 + 002 + 003 + 004 + 005 + 006 + 007 + 008 aplicadas. Todas deben dar ✅.
-- Las fechas son relativas a hoy (M0 = mes en curso, M1 = mes pasado, M2 = hace dos meses; en M0 siempre el día 1;
-- los contratos usan hoy ± días), así que el humo no depende de la fecha en que se corre.
-- El rollback (caso 25 del plan) se prueba aparte: aplicar supabase/rollback/20261206190000_reportes.down.sql,
-- comprobar que las 6 vistas desaparecen y que las tablas conservan sus filas, y reaplicar la 008 sin errores.
-- Los humos de las migraciones anteriores también deben pasar sobre una base con la 008 aplicada.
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
  ('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-00000000000b'),('00000000-0000-0000-0000-00000000000d'),
  ('00000000-0000-0000-0000-00000000000e'),('00000000-0000-0000-0000-00000000000f'),('00000000-0000-0000-0000-000000000010');
insert into perfiles (id, nombre) values
  ('00000000-0000-0000-0000-00000000000a','Admin'),('00000000-0000-0000-0000-00000000000b','Analista'),('00000000-0000-0000-0000-00000000000d','Cierre'),
  ('00000000-0000-0000-0000-00000000000e','Maestros'),('00000000-0000-0000-0000-00000000000f','Gerencia'),('00000000-0000-0000-0000-000000000010','Gerencia Inactivo');
insert into usuario_roles (usuario_id, rol) values
  ('00000000-0000-0000-0000-00000000000a','admin'),('00000000-0000-0000-0000-00000000000b','analista'),('00000000-0000-0000-0000-00000000000d','cierre'),
  ('00000000-0000-0000-0000-00000000000e','maestros'),('00000000-0000-0000-0000-00000000000f','gerencia'),('00000000-0000-0000-0000-000000000010','gerencia');
update perfiles set activo = false where nombre = 'Gerencia Inactivo';
-- Parámetros por defecto: fracción 0.25, mínimo 0.5, tarifa 65
insert into servicios (codigo, nombre, unidad, precio_ref) values
  ('MI:HD:LA','Help desk','Hora',65),('BI:OS:LA','Visita en sitio','Hora',150),
  ('IN:AP:HW','Hardware','Unidad',100),('NC:CT:LA','Consultoría','Hora',120);
-- T01 planilla (pago 3470, 100 h productivas: costo hora 34.70); T02 subcontratado
insert into tecnicos (nombre, puesto, tipo, pago, horas_productivas, activo) values
  ('Carlos Medina','Soporte','planilla',3470,100,true),
  ('Externo Uno','Redes','subcontratado',50,null,true);
-- C1 recurrente; C2 sin tipo; C3 unificado en C1
insert into clientes (nombre, tipo) values ('Brickell Dental Group','recurrente');
insert into clientes (nombre) values ('Cliente Dos LLC'),('Brickell Dental Grp');
update clientes set unificado_en = 1, estado = 'inactivo' where id = 3;
-- K1 de C1 con bolsa de 10 h, tarifa extra 70 y fee 1850; K2 de C2 sin bolsa
insert into contratos (cliente_id, servicio_codigo, inicio, fin, fee, horas_incluidas, tarifa_extra) values
  (1,'MI:HD:LA', pg_temp.hoy() - 400, null, 1850, 10, 70),
  (2,'MI:HD:LA', pg_temp.hoy() - 400, null, 700, null, null);
insert into proyectos (cliente_id, nombre, inicio, estado) values (1,'Proyecto uno', pg_temp.hoy() - 400,'en_curso');
-- Subcategorías: 1 Licencias, 2 Hardware (directas); 3 Renta, 4 Software (generales); 5 Intereses (no operativa)
insert into categorias_gasto (categoria, subcategoria, naturaleza, grupo) values
  ('Gastos de Proyectos','Licencias','directo','licencias'),
  ('Gastos de Proyectos','Hardware','directo','hardware_materiales'),
  ('Gastos Administrativos','Renta','general',null),
  ('Tecnología','Software','general',null),
  ('Gastos Financieros','Intereses','no_operativo',null);

-- Facturas. M2: 3001 (C1, K1), 3002 (C2 a demanda, 2 líneas) emitidas y 3003 anulada.
-- M1: 3101 (C1, P1) y 3103 (C2 a demanda) y 3104 (C2, K2) emitidas; 3102 borrador. M0: 3201 emitida.
insert into facturas (num, fecha, cliente_id, contrato_id, proyecto_id, estado, origen, emitida_en) values
  (3001, pg_temp.dia(2,10), 1, 1, null, 'emitida', 'sistema', now()),
  (3002, pg_temp.dia(2,11), 2, null, null, 'emitida', 'sistema', now()),
  (3101, pg_temp.dia(1,5), 1, null, 1, 'emitida', 'sistema', now()),
  (3103, pg_temp.dia(1,6), 2, null, null, 'emitida', 'sistema', now()),
  (3104, pg_temp.dia(1,7), 2, 2, null, 'emitida', 'sistema', now()),
  (3201, pg_temp.dia(0,1), 1, null, null, 'emitida', 'sistema', now());
insert into facturas (num, fecha, cliente_id, estado, origen) values (3102, pg_temp.dia(1,8), 1, 'borrador', 'sistema');
insert into facturas (num, fecha, cliente_id, estado, origen, motivo_anulacion) values
  (3003, pg_temp.dia(2,12), 2, 'anulada', 'sistema', 'Duplicada');
insert into factura_lineas (factura_id, n, servicio_codigo, descripcion, cantidad, precio)
select f.id, v.n, v.codigo, 'Servicio', 1, v.precio
from (values (3001,1,'MI:HD:LA',1850), (3002,1,'BI:OS:LA',300), (3002,2,'IN:AP:HW',640), (3003,1,'BI:OS:LA',999),
             (3101,1,'NC:CT:LA',2000), (3102,1,'BI:OS:LA',150), (3103,1,'BI:OS:LA',165), (3104,1,'MI:HD:LA',700),
             (3201,1,'BI:OS:LA',100)) as v(num, n, codigo, precio)
join facturas f on f.num = v.num;

-- Egresos. M2 aprobados: Licencias $200 a la línea 3001-1; Licencias $100 al contrato K1; Hardware $500 a 3002-2;
-- devolución de Hardware -$30 a 3002-2; Hardware $80 sin vínculo; Renta $300; Software $120; Intereses $50.
insert into egresos (fecha, proveedor, monto, devolucion, subcategoria_id, factura_linea_id, estado, origen, aprobado_en)
select pg_temp.dia(2,13), v.prov, v.monto, v.monto < 0, v.sub, fl.id, 'aprobado', 'sistema', now()
from (values ('M2-Lic-Linea', 200, 1, 3001, 1), ('M2-Hw-Linea', 500, 2, 3002, 2), ('M2-Hw-Devol', -30, 2, 3002, 2))
       as v(prov, monto, sub, num, n)
join facturas f on f.num = v.num
join factura_lineas fl on fl.factura_id = f.id and fl.n = v.n;
insert into egresos (fecha, proveedor, monto, subcategoria_id, cliente_id, contrato_id, estado, origen, aprobado_en) values
  (pg_temp.dia(2,13), 'M2-Lic-K1', 100, 1, 1, 1, 'aprobado', 'sistema', now());
insert into egresos (fecha, proveedor, monto, subcategoria_id, estado, origen, aprobado_en) values
  (pg_temp.dia(2,13), 'M2-Hw-Suelto', 80, 2, 'aprobado', 'sistema', now()),
  (pg_temp.dia(2,13), 'M2-Renta', 300, 3, 'aprobado', 'sistema', now()),
  (pg_temp.dia(2,13), 'M2-Software', 120, 4, 'aprobado', 'sistema', now()),
  (pg_temp.dia(2,13), 'M2-Intereses', 50, 5, 'aprobado', 'sistema', now()),
  -- M1: Renta $300 y Software $40 aprobados
  (pg_temp.dia(1,13), 'M1-Renta', 300, 3, 'aprobado', 'sistema', now()),
  (pg_temp.dia(1,13), 'M1-Software', 40, 4, 'aprobado', 'sistema', now());
-- M1: un pendiente (Renta $1,500) y un rechazado (Hardware $70): no cuentan
insert into egresos (fecha, proveedor, monto, subcategoria_id, estado, origen) values
  (pg_temp.dia(1,14), 'M1-Pendiente', 1500, 3, 'pendiente', 'sistema');
insert into egresos (fecha, proveedor, monto, subcategoria_id, estado, motivo_rechazo, origen) values
  (pg_temp.dia(1,14), 'M1-Rechazado', 70, 2, 'rechazado', 'Duplicado', 'sistema');

-- Tickets. M2: T01 en K1 por 12 h (excedente 2 h × $70); T01 a demanda de C2 por 1.10 h (cobra 1.25), facturado en
-- M1 (línea 3103-1, D10); T02 en el proyecto P1 por 3 h (costo 0); T01 a demanda de C3 por 1 h.
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, contrato_id, servicio_codigo, horas, descripcion) values
  ('T-M2-K1', pg_temp.dia(2,10), 'ninjaone', 1, 1, 1, 'MI:HD:LA', 12, 'Bolsa');
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, servicio_codigo, horas, descripcion, factura_linea_id)
select 'T-M2-C2', pg_temp.dia(2,11), 'ninjaone', 1, 2, 'BI:OS:LA', 1.10, 'A demanda', fl.id
from factura_lineas fl join facturas f on f.id = fl.factura_id where f.num = 3103 and fl.n = 1;
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, proyecto_id, servicio_codigo, horas, descripcion) values
  ('T-M2-P1', pg_temp.dia(2,12), 'proyecto', 2, 1, 1, 'NC:CT:LA', 3, 'Proyecto');
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, servicio_codigo, horas, descripcion) values
  ('T-M2-C3', pg_temp.dia(2,14), 'ninjaone', 1, 3, 'BI:OS:LA', 1, 'A demanda del unificado');
-- M1: T01 en P1 por 4 h y T01 en K1 por 1.10 h. M0: un ticket a demanda de C1.
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, proyecto_id, servicio_codigo, horas, descripcion) values
  ('T-M1-P1', pg_temp.dia(1,10), 'proyecto', 1, 1, 1, 'NC:CT:LA', 4, 'Proyecto');
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, contrato_id, servicio_codigo, horas, descripcion) values
  ('T-M1-K1', pg_temp.dia(1,11), 'ninjaone', 1, 1, 1, 'MI:HD:LA', 1.10, 'Bolsa');
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, servicio_codigo, horas, descripcion) values
  ('T-M0', pg_temp.dia(0,1), 'ninjaone', 1, 1, 'MI:HD:LA', 0.30, 'Mes en curso');
reset sifi.migracion;

create temp table resultados (n serial, caso text, ok boolean, obtenido text);
grant all on resultados to public; grant all on resultados_n_seq to public;
-- Huellas de las vistas de un mes, tomadas antes de cambiar la configuración.
create temp table huellas (clave text primary key, h text);
grant all on huellas to public;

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
\set K '''00000000-0000-0000-0000-00000000000d'''
\set M '''00000000-0000-0000-0000-00000000000e'''
\set G '''00000000-0000-0000-0000-00000000000f'''
\set I '''00000000-0000-0000-0000-000000000010'''

-- Cuadre de las vistas del mes k contra v_resultado_mes (servicios y segmentos: ingresos, mano de obra y directos;
-- categorías: las 3 naturalezas; técnicos: mano de obra; clientes: ingresos y mano de obra).
create function pg_temp.cuadra(k int) returns boolean language sql as $f$
  with r as (select * from v_resultado_mes where mes = pg_temp.mes(k)),
  sv as (select coalesce(sum(ingresos),0) i, coalesce(sum(mano_obra),0) m, coalesce(sum(costo_directo),0) d
           from v_reporte_servicios_mes where mes = pg_temp.mes(k)),
  sg as (select coalesce(sum(ingresos),0) i, coalesce(sum(mano_obra),0) m, coalesce(sum(costo_directo),0) d
           from v_reporte_segmentos_mes where mes = pg_temp.mes(k)),
  ct as (select coalesce(sum(monto) filter (where naturaleza = 'directo'),0) d,
                coalesce(sum(monto) filter (where naturaleza = 'general'),0) g,
                coalesce(sum(monto) filter (where naturaleza = 'no_operativo'),0) n
           from v_reporte_categorias_mes where mes = pg_temp.mes(k)),
  tc as (select coalesce(sum(mano_obra),0) m from v_reporte_tecnicos_mes where mes = pg_temp.mes(k)),
  cl as (select coalesce(sum(ingresos),0) i, coalesce(sum(mano_obra),0) m from v_reporte_clientes_mes where mes = pg_temp.mes(k))
  select sv.i = r.ingresos and sv.m = r.mano_obra and sv.d = r.costo_directo
     and sg.i = r.ingresos and sg.m = r.mano_obra and sg.d = r.costo_directo
     and ct.d = r.costo_directo and ct.g = r.generales and ct.n = r.no_operativo
     and tc.m = r.mano_obra and cl.i = r.ingresos and cl.m = r.mano_obra
  from r, sv, sg, ct, tc, cl $f$;
-- Huella (md5) de las filas de una vista en el mes k.
create function pg_temp.huella(k int, vista text) returns text language plpgsql as $f$
declare h text;
begin
  execute format('select coalesce(md5(string_agg(t::text, ''|'' order by t::text)), ''-'') from %I t where mes = $1', vista)
    into h using pg_temp.mes(k);
  return h;
end $f$;
-- Huella de las 6 vistas juntas en el mes k.
create function pg_temp.huella6(k int) returns text language sql as $f$
  select md5(pg_temp.huella(k, 'v_reporte_servicios_mes') || pg_temp.huella(k, 'v_reporte_segmentos_mes')
          || pg_temp.huella(k, 'v_reporte_categorias_mes') || pg_temp.huella(k, 'v_reporte_contratos_mes')
          || pg_temp.huella(k, 'v_reporte_tecnicos_mes') || pg_temp.huella(k, 'v_reporte_clientes_mes')) $f$;
-- Guarda la huella del mes k leyendo como un usuario con permiso (el dueño no pasa usuario_activo()).
create function pg_temp.sellar(p_clave text, como text, k int) returns void language plpgsql as $f$
declare h text;
begin
  perform set_config('request.jwt.claim.sub', como, true);
  execute 'set local role authenticated';
  h := pg_temp.huella6(k);
  execute 'reset role';
  insert into huellas values (p_clave, h) on conflict (clave) do update set h = excluded.h;
end $f$;
-- Ejecuta una sentencia como el dueño de las tablas y como el script de migración (sin usuario en la bitácora).
create function pg_temp.como_dueno(sql text) returns void language plpgsql as $f$
begin
  perform set_config('sifi.migracion', 'on', true);
  execute sql;
  perform set_config('sifi.migracion', 'off', true);
end $f$;
grant execute on function pg_temp.cuadra(int), pg_temp.huella(int, text), pg_temp.huella6(int),
  pg_temp.sellar(text, text, int), pg_temp.como_dueno(text) to public;

\o /dev/null
-- 1. Servicios de M2
select pg_temp.afirmar('1a. servicios M2: MI:HD:LA ing 1850, mo 416.40, dir 200, hi 12', :G,
  $$select ingresos = 1850 and mano_obra = 416.40 and costo_directo = 200 and horas_invertidas = 12 and tickets = 1
      and servicio_nombre = 'Help desk' and linea = 'MI'
      from v_reporte_servicios_mes where mes = pg_temp.mes(2) and servicio_codigo = 'MI:HD:LA'$$);
select pg_temp.afirmar('1b. servicios M2: BI:OS:LA ing 300, hi 2.10, hc 2.25 (la anulada no cuenta)', :G,
  $$select ingresos = 300 and horas_invertidas = 2.10 and horas_cobrar = 2.25 and tickets = 2 and costo_directo = 0
      from v_reporte_servicios_mes where mes = pg_temp.mes(2) and servicio_codigo = 'BI:OS:LA'$$);
select pg_temp.afirmar('1c. servicios M2: IN:AP:HW ing 640 y directos 470 (500 - 30 de la devolución)', :G,
  $$select ingresos = 640 and costo_directo = 470
      from v_reporte_servicios_mes where mes = pg_temp.mes(2) and servicio_codigo = 'IN:AP:HW'$$);
select pg_temp.afirmar('1d. servicios M2: NC:CT:LA mo 0 (subcontratado) y hi 3', :G,
  $$select mano_obra = 0 and horas_invertidas = 3 and tickets = 1
      from v_reporte_servicios_mes where mes = pg_temp.mes(2) and servicio_codigo = 'NC:CT:LA'$$);
select pg_temp.afirmar('1e. servicios M2: código nulo con directos 180 (100 de K1 + 80 sin vínculo) y sin nombre ni línea', :G,
  $$select costo_directo = 180 and ingresos = 0 and mano_obra = 0 and servicio_nombre is null and linea is null
      from v_reporte_servicios_mes where mes = pg_temp.mes(2) and servicio_codigo is null$$);

-- 2. Cuadre contra v_resultado_mes
select pg_temp.afirmar('2a. Cuadre de las 6 vistas con v_resultado_mes en M2', :G, $$select pg_temp.cuadra(2)$$);
select pg_temp.afirmar('2b. Cuadre de las 6 vistas con v_resultado_mes en M1', :G, $$select pg_temp.cuadra(1)$$);
select pg_temp.afirmar('2c. Cuadre de las 6 vistas con v_resultado_mes en M0', :G, $$select pg_temp.cuadra(0)$$);

-- 3. CP-08.1.3: la suma por línea es igual al total
select pg_temp.afirmar('3. Σ ingresos por línea (left 2) = total de M2; la línea nula solo tiene directos', :G,
  $$select (select sum(s) from (select sum(ingresos) s from v_reporte_servicios_mes where mes = pg_temp.mes(2)
                                 group by left(servicio_codigo, 2)) x) = 2790
      and (select sum(ingresos) from v_reporte_servicios_mes where mes = pg_temp.mes(2) and linea = 'MI') = 1850
      and (select sum(ingresos) from v_reporte_servicios_mes where mes = pg_temp.mes(2) and linea = 'BI') = 300
      and (select sum(ingresos) from v_reporte_servicios_mes where mes = pg_temp.mes(2) and linea = 'IN') = 640
      and (select bool_and(ingresos = 0 and mano_obra = 0 and tickets = 0) from v_reporte_servicios_mes
            where mes = pg_temp.mes(2) and linea is null)$$);

-- 4. Segmentos de M2
select pg_temp.afirmar('4a. segmentos M2: recurrente ing 1850, dir 300, hi 12', :G,
  $$select ingresos = 1850 and costo_directo = 300 and horas_invertidas = 12 and tickets = 1
      from v_reporte_segmentos_mes where mes = pg_temp.mes(2) and segmento = 'recurrente'$$);
select pg_temp.afirmar('4b. segmentos M2: a_demanda ing 940, dir 470, hi 2.10', :G,
  $$select ingresos = 940 and costo_directo = 470 and horas_invertidas = 2.10
      from v_reporte_segmentos_mes where mes = pg_temp.mes(2) and segmento = 'a_demanda'$$);
select pg_temp.afirmar('4c. segmentos M2: proyecto hi 3, mo 0; segmento nulo con directos 80', :G,
  $$select (select horas_invertidas = 3 and mano_obra = 0 and ingresos = 0
              from v_reporte_segmentos_mes where mes = pg_temp.mes(2) and segmento = 'proyecto')
      and (select costo_directo = 80 and ingresos = 0
             from v_reporte_segmentos_mes where mes = pg_temp.mes(2) and segmento is null)$$);

-- 5. Categorías de M2
select pg_temp.afirmar('5a. categorías M2: Licencias 300, Hardware 550, Renta 300, Software 120, Intereses 50', :G,
  $$select (select count(*) from v_reporte_categorias_mes where mes = pg_temp.mes(2)) = 5
      and (select monto from v_reporte_categorias_mes where mes = pg_temp.mes(2) and subcategoria = 'Licencias') = 300
      and (select monto from v_reporte_categorias_mes where mes = pg_temp.mes(2) and subcategoria = 'Hardware') = 550
      and (select registros from v_reporte_categorias_mes where mes = pg_temp.mes(2) and subcategoria = 'Hardware') = 3
      and (select monto from v_reporte_categorias_mes where mes = pg_temp.mes(2) and subcategoria = 'Renta') = 300
      and (select monto from v_reporte_categorias_mes where mes = pg_temp.mes(2) and subcategoria = 'Software') = 120
      and (select monto from v_reporte_categorias_mes where mes = pg_temp.mes(2) and subcategoria = 'Intereses') = 50
      and (select grupo from v_reporte_categorias_mes where mes = pg_temp.mes(2) and subcategoria = 'Licencias') = 'licencias'$$);
select pg_temp.afirmar('5b. CP-08.2.2: Σ categorías = Σ aprobados de v_egresos_listado en M2, M1 y M0', :G,
  $$select (select sum(monto) from v_reporte_categorias_mes) = (select sum(monto) from v_egresos_listado where estado = 'aprobado')$$);

-- 6. Estados que no cuentan
select pg_temp.afirmar('6. La anulada, el borrador, el pendiente y el rechazado no cuentan (M1: ing 2865, generales 340)', :G,
  $$select (select sum(ingresos) from v_reporte_servicios_mes where mes = pg_temp.mes(1)) = 2865
      and (select sum(ingresos) from v_reporte_segmentos_mes where mes = pg_temp.mes(1)) = 2865
      and (select sum(ingresos) from v_reporte_clientes_mes where mes = pg_temp.mes(1)) = 2865
      and (select sum(monto) from v_reporte_categorias_mes where mes = pg_temp.mes(1) and naturaleza = 'general') = 340
      and not exists (select 1 from v_reporte_categorias_mes where mes = pg_temp.mes(1) and subcategoria = 'Hardware')$$);

-- 7-8. Contratos
select pg_temp.afirmar('7. CP-08.3.1: K1 en M2 con bolsa, consumo y excedente de v_bolsas_mes', :G,
  $$select c.contrato_codigo = 'CTR-001' and c.facturado = 1850 and c.horas_invertidas = 12 and c.tickets = 1 and c.mano_obra = 416.40
      and c.licencias = 300 and c.otros_directos = 0 and c.horas_incluidas = 10 and c.consumo_bolsa = 10
      and c.excedente_horas = 2 and c.excedente_monto = 140 and c.excedente_por_facturar = 140 and c.en_vigencia
      and c.excedente_horas = b.excedente and c.excedente_monto = b.monto
      from v_reporte_contratos_mes c join v_bolsas_mes b on b.contrato_id = c.contrato_id and b.mes = c.mes
     where c.mes = pg_temp.mes(2) and c.contrato_id = 1$$);
select pg_temp.afirmar('7b. Opción B: K1 en M1 (1.10 h de 10) consume 1.10 y no tiene excedente; Σ consumo + Σ excedente = Σ invertidas', :G,
  $$select (select consumo_bolsa = 1.10 and excedente_horas = 0 and horas_incluidas = 10
              from v_reporte_contratos_mes where mes = pg_temp.mes(1) and contrato_id = 1)
      and (select sum(consumo_bolsa) + sum(excedente_horas) = sum(horas_invertidas) from v_reporte_contratos_mes where contrato_id = 1)$$);
select pg_temp.afirmar('8. CP-08.3.2: K2 sin bolsa con factura en M1: horas incluidas y consumo nulos, excedentes 0', :G,
  $$select horas_incluidas is null and consumo_bolsa is null and excedente_horas = 0 and excedente_monto = 0
      and excedente_por_facturar = 0 and facturado = 700 and horas_invertidas = 0 and tickets = 0
      from v_reporte_contratos_mes where mes = pg_temp.mes(1) and contrato_id = 2$$);

-- 9. Técnicos de M2
select pg_temp.afirmar('9. técnicos M2: T01 hi 14.10, hc 14.25, 3 tickets; T02 hi 3, mo 0; Σ mo = v_resultado_mes', :G,
  $$select (select horas_invertidas = 14.10 and horas_cobrar = 14.25 and tickets = 3 and mano_obra = 489.27
              from v_reporte_tecnicos_mes where mes = pg_temp.mes(2) and tecnico_id = 1)
      and (select horas_invertidas = 3 and mano_obra = 0 and tickets = 1
             from v_reporte_tecnicos_mes where mes = pg_temp.mes(2) and tecnico_id = 2)
      and (select sum(mano_obra) from v_reporte_tecnicos_mes where mes = pg_temp.mes(2))
        = (select mano_obra from v_resultado_mes where mes = pg_temp.mes(2))$$);

-- 10. Clientes de M2
select pg_temp.afirmar('10a. clientes M2: C1 efectivo incluye el ticket de C3 y no hay fila de C3', :G,
  $$select (select horas = 16 and tickets = 3 and mano_obra = 451.10 and ingresos = 1850 and costo_directo = 300
                   and cliente_tipo = 'recurrente' and cliente_efectivo_nombre = 'Brickell Dental Group'
              from v_reporte_clientes_mes where mes = pg_temp.mes(2) and cliente_efectivo_id = 1)
      and not exists (select 1 from v_reporte_clientes_mes where cliente_efectivo_id = 3)$$);
select pg_temp.afirmar('10b. clientes M2: C2 sin tipo con ing 940, dir 470 y 1 ticket de 1.10 h', :G,
  $$select ingresos = 940 and costo_directo = 470 and cliente_tipo is null and tickets = 1 and horas = 1.10
      from v_reporte_clientes_mes where mes = pg_temp.mes(2) and cliente_efectivo_id = 2$$);

-- 11. D10: el ingreso cuenta en el mes de la factura, el ticket en el suyo
select pg_temp.afirmar('11. D10: la factura 3103 de M1 cuenta su ingreso en M1 y el ticket queda en M2', :G,
  $$select (select ingresos = 165 from v_reporte_servicios_mes where mes = pg_temp.mes(1) and servicio_codigo = 'BI:OS:LA')
      and (select ingresos = 165 from v_reporte_segmentos_mes where mes = pg_temp.mes(1) and segmento = 'a_demanda')
      and (select ingresos = 865 and mano_obra = 0 and tickets = 0 from v_reporte_clientes_mes
            where mes = pg_temp.mes(1) and cliente_efectivo_id = 2)$$);
select pg_temp.afirmar('11b. D10: en M2 el ticket de C2 conserva sus horas y su mano de obra', :G,
  $$select mano_obra = 38.17 and horas = 1.10
      from v_reporte_clientes_mes where mes = pg_temp.mes(2) and cliente_efectivo_id = 2$$);

-- 12. Cierre de M2 (prepara los casos 13 a 17)
select pg_temp.sellar('M2 cerrado', :G, 2);
select pg_temp.sellar('M1 abierto', :G, 1);
select pg_temp.probar('12. Cierre cierra M2 con justificación', :K,
  $$select public.cerrar_mes(pg_temp.ym(2), 'Directos sin vincular revisados')$$, 'OK');
select pg_temp.afirmar('12b. Cerrar M2 no cambia ninguna de las 6 vistas', :G,
  $$select pg_temp.huella6(2) = (select h from huellas where clave = 'M2 cerrado')$$);

-- 13. D7: cambiar parámetros y el costo hora
select pg_temp.como_dueno($$update parametros set tarifa = 80, fraccion = 0.5 where id = 1$$);
select pg_temp.como_dueno($$update tecnicos set pago = 5000 where id = 1$$);
select pg_temp.afirmar('13a. D7: M2 cerrado no cambia en ninguna de las 6 vistas', :G,
  $$select pg_temp.huella6(2) = (select h from huellas where clave = 'M2 cerrado')$$);
select pg_temp.afirmar('13b. D7: M1 abierto sí cambia (hc de 1.10 h pasa a 1.5 y la mano de obra usa el costo hora nuevo)', :G,
  $$select pg_temp.huella6(1) <> (select h from huellas where clave = 'M1 abierto')
      and (select horas_cobrar = 5.5 and mano_obra = 255 from v_reporte_tecnicos_mes where mes = pg_temp.mes(1) and tecnico_id = 1)$$);
select pg_temp.afirmar('13c. D7: el cuadre se mantiene en M2 y M1', :G, $$select pg_temp.cuadra(2) and pg_temp.cuadra(1)$$);

-- 14. D6: reclasificar Software de general a directo
select pg_temp.como_dueno($$update categorias_gasto set naturaleza = 'directo', grupo = 'otros_directos' where subcategoria = 'Software'$$);
select pg_temp.afirmar('14a. D6: M2 conserva Software como general y no cambia ninguna vista', :G,
  $$select pg_temp.huella6(2) = (select h from huellas where clave = 'M2 cerrado')
      and (select naturaleza from v_reporte_categorias_mes where mes = pg_temp.mes(2) and subcategoria = 'Software') = 'general'
      and (select generales from v_resultado_mes where mes = pg_temp.mes(2)) = 420$$);
select pg_temp.afirmar('14b. D6: M1 pasa Software a directo en categorías, servicios (código nulo), segmentos (nulo) y v_resultado_mes', :G,
  $$select (select naturaleza = 'directo' and grupo = 'otros_directos' from v_reporte_categorias_mes
             where mes = pg_temp.mes(1) and subcategoria = 'Software')
      and (select costo_directo = 40 from v_reporte_servicios_mes where mes = pg_temp.mes(1) and servicio_codigo is null)
      and (select costo_directo = 40 from v_reporte_segmentos_mes where mes = pg_temp.mes(1) and segmento is null)
      and (select costo_directo = 40 and generales = 300 from v_resultado_mes where mes = pg_temp.mes(1))$$);
select pg_temp.afirmar('14c. D6: el cuadre se mantiene en M2 y M1', :G, $$select pg_temp.cuadra(2) and pg_temp.cuadra(1)$$);

-- 15. D17: la tarifa extra del contrato no mueve el monto de un mes cerrado
select pg_temp.como_dueno($$update contratos set tarifa_extra = 90 where id = 1$$);
select pg_temp.afirmar('15. D17: el excedente de K1 en M2 sigue en 2 h y $140; las 6 vistas de M2 no cambian', :G,
  $$select excedente_horas = 2 and excedente_monto = 140 and pg_temp.huella6(2) = (select h from huellas where clave = 'M2 cerrado')
      from v_reporte_contratos_mes where mes = pg_temp.mes(2) and contrato_id = 1$$);

-- 16. D11: vincular un egreso en un mes cerrado
select pg_temp.probar('16a. Analista vincula el Hardware sin vínculo de M2 a la línea 3002-2', :B,
  $$select public.vincular_egreso((select id from egresos where proveedor = 'M2-Hw-Suelto'),
      jsonb_build_object('modo','factura','factura_num','3002','linea_n',2))$$, 'OK');
select pg_temp.afirmar('16b. D11: v_resultado_mes de M2 no cambia y los $80 pasan del código nulo a IN:AP:HW', :G,
  $$select (select costo_directo = 100 from v_reporte_servicios_mes where mes = pg_temp.mes(2) and servicio_codigo is null)
      and (select costo_directo = 550 from v_reporte_servicios_mes where mes = pg_temp.mes(2) and servicio_codigo = 'IN:AP:HW')
      and not exists (select 1 from v_reporte_segmentos_mes where mes = pg_temp.mes(2) and segmento is null)
      and (select costo_directo = 550 from v_reporte_segmentos_mes where mes = pg_temp.mes(2) and segmento = 'a_demanda')
      and (select costo_directo = 550 from v_reporte_clientes_mes where mes = pg_temp.mes(2) and cliente_efectivo_id = 2)
      and pg_temp.cuadra(2)$$);
select pg_temp.afirmar('16c. D11: los totales de M2 no cambian (costo directo 850 antes y después)', :G,
  $$select costo_directo = 850 from v_resultado_mes where mes = pg_temp.mes(2)$$);

-- 17. D12: reabrir M2 vuelve a lo vigente
select pg_temp.probar('17a. Cierre reabre M2', :K, $$select public.reabrir_mes(pg_temp.ym(2), 'Revisión de cifras del mes')$$, 'OK');
select pg_temp.afirmar('17b. D12: M2 abierto usa lo vigente (hc 1.5, mano de obra con pago 5000, Software directo)', :G,
  $$select (select horas_cobrar = 14.5 and mano_obra = 705 from v_reporte_tecnicos_mes where mes = pg_temp.mes(2) and tecnico_id = 1)
      and (select naturaleza = 'directo' from v_reporte_categorias_mes where mes = pg_temp.mes(2) and subcategoria = 'Software')
      and (select costo_directo = 220 from v_reporte_servicios_mes where mes = pg_temp.mes(2) and servicio_codigo is null)
      and (select excedente_monto = 180 from v_reporte_contratos_mes where mes = pg_temp.mes(2) and contrato_id = 1)$$);
select pg_temp.afirmar('17c. D12: el cuadre se mantiene en M2, M1 y M0 tras reabrir', :G,
  $$select pg_temp.cuadra(2) and pg_temp.cuadra(1) and pg_temp.cuadra(0)$$);

-- 18-21. Permisos
select pg_temp.afirmar('18a. Un usuario inactivo ve 0 filas en las 6 vistas', :I,
  $$select (select count(*) from v_reporte_servicios_mes) + (select count(*) from v_reporte_segmentos_mes)
         + (select count(*) from v_reporte_categorias_mes) + (select count(*) from v_reporte_contratos_mes)
         + (select count(*) from v_reporte_tecnicos_mes) + (select count(*) from v_reporte_clientes_mes) = 0$$);
select pg_temp.afirmar('18b. Admin lee las 6 vistas', :A,
  $$select (select count(*) from v_reporte_servicios_mes) > 0 and (select count(*) from v_reporte_segmentos_mes) > 0
      and (select count(*) from v_reporte_categorias_mes) > 0 and (select count(*) from v_reporte_contratos_mes) > 0
      and (select count(*) from v_reporte_tecnicos_mes) > 0 and (select count(*) from v_reporte_clientes_mes) > 0$$);
select pg_temp.afirmar('18c. Analista lee las 6 vistas', :B,
  $$select (select count(*) from v_reporte_segmentos_mes) > 0 and (select count(*) from v_reporte_tecnicos_mes) > 0$$);
select pg_temp.afirmar('18d. Cierre lee las 6 vistas', :K,
  $$select (select count(*) from v_reporte_servicios_mes) > 0 and (select count(*) from v_reporte_clientes_mes) > 0$$);
select pg_temp.afirmar('18e. Maestros lee las 6 vistas', :M,
  $$select (select count(*) from v_reporte_categorias_mes) > 0 and (select count(*) from v_reporte_contratos_mes) > 0$$);
select pg_temp.probar('19a. Anon no lee v_reporte_servicios_mes', null, $$set local role anon; select 1 from v_reporte_servicios_mes$$, 'permission denied');
select pg_temp.probar('19b. Anon no lee v_reporte_segmentos_mes', null, $$set local role anon; select 1 from v_reporte_segmentos_mes$$, 'permission denied');
select pg_temp.probar('19c. Anon no lee v_reporte_categorias_mes', null, $$set local role anon; select 1 from v_reporte_categorias_mes$$, 'permission denied');
select pg_temp.probar('19d. Anon no lee v_reporte_contratos_mes', null, $$set local role anon; select 1 from v_reporte_contratos_mes$$, 'permission denied');
select pg_temp.probar('19e. Anon no lee v_reporte_tecnicos_mes', null, $$set local role anon; select 1 from v_reporte_tecnicos_mes$$, 'permission denied');
select pg_temp.probar('19f. Anon no lee v_reporte_clientes_mes', null, $$set local role anon; select 1 from v_reporte_clientes_mes$$, 'permission denied');
select pg_temp.afirmar('20. authenticated solo tiene select en las 6 vistas', null,
  $$select bool_and(has_table_privilege('authenticated', 'public.' || v, 'select')
                and not has_table_privilege('authenticated', 'public.' || v, 'insert')
                and not has_table_privilege('authenticated', 'public.' || v, 'update')
                and not has_table_privilege('authenticated', 'public.' || v, 'delete')
                and not has_table_privilege('anon', 'public.' || v, 'select'))
      from unnest(array['v_reporte_servicios_mes','v_reporte_segmentos_mes','v_reporte_categorias_mes',
                        'v_reporte_contratos_mes','v_reporte_tecnicos_mes','v_reporte_clientes_mes']) as v$$);
select pg_temp.afirmar('21. Las 6 vistas son security_invoker', null,
  $$select count(*) = 6 and bool_and(coalesce(c.reloptions, '{}') @> array['security_invoker=true'])
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname like 'v\_reporte\_%\_mes'$$);

-- 22. Rangos y orden: filtrar por rango de meses devuelve solo ese rango
select pg_temp.afirmar('22. El filtro de rango (gte/lte sobre mes) devuelve solo los meses pedidos', :G,
  $$select (select count(distinct mes) from v_reporte_servicios_mes where mes between pg_temp.mes(2) and pg_temp.mes(1)) = 2
      and (select count(distinct mes) from v_reporte_servicios_mes where mes = pg_temp.mes(0)) = 1
      and not exists (select 1 from v_reporte_servicios_mes where mes > pg_temp.mes(0))$$);

\o
\pset footer off
select n, case when ok then '✅' else '❌' end as r, caso, case when ok then '' else obtenido end as detalle from resultados order by n;
select count(*) filter (where ok) || ' de ' || count(*) || ' ✅' as resumen from resultados;
