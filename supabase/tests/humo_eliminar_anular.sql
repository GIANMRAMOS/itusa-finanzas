-- Pruebas de humo de la migración 011 (eliminar maestros sin uso, eliminar y anular egresos): columnas y checks,
-- RPC eliminar_egreso, anular_egreso, uso_maestro y eliminar_maestro, vincular_egreso, vistas y permisos.
-- Se ejecuta sobre una BASE NUEVA con stub_supabase.sql + 001 a 011 aplicadas, desde la raíz del repositorio.
-- Todos los casos deben dar ✅:
--   psql -v ON_ERROR_STOP=1 -d <base> -f supabase/tests/humo_eliminar_anular.sql
-- Los meses son relativos al mes en curso (M0 = mes en curso, M1 = mes pasado, ... M4), así que el humo no depende
-- de la fecha en que se corre.
-- El rollback se prueba aparte, con esta misma base ya probada (tiene egresos anulados):
--   1. Aplicar supabase/rollback/20261207130000_eliminar_anular.down.sql: debe abortar con EGRESOS_ANULADOS_EXISTEN
--      y no cambiar nada.
--   2. Con una base 001 a 011 sin anulados: aplicar el rollback y comprobar con pg_get_viewdef y pg_get_functiondef que
--      v_egresos_listado (010), v_estado_cierre (006), v_pendientes_inicio (007) y vincular_egreso (004) quedan
--      idénticas a las de una base 001 a 010; que no existen las columnas, checks ni funciones nuevas; que vuelve
--      egresos_estado_check; reaplicar la 011 sin errores y correr humo_proveedores.sql sobre la base revertida.
-- La carrera de eliminar_maestro (foreign_key_violation → MAESTRO_EN_USO con detalle referencia_nueva) no se puede
-- provocar en una sola sesión: aquí solo se comprueba que el cuerpo la contempla (EA-M9); se prueba a mano en
-- staging con dos sesiones.
-- Los humos 001 a 009 NO se corren sobre la 011: sus semillas insertan egresos sin proveedor_id.
\set QUIET on
\pset tuples_only off

-- ---------- Ayudas de fechas (antes de la semilla) ----------
create function pg_temp.hoy() returns date language sql as $f$ select (now() at time zone 'America/New_York')::date $f$;
-- Primer día del mes k meses antes del mes en curso (k = 0 es el mes en curso).
create function pg_temp.mes(k int) returns date language sql as
  $f$ select (date_trunc('month', pg_temp.hoy()::timestamp) - make_interval(months => k))::date $f$;
create function pg_temp.ym(k int) returns text language sql as $f$ select to_char(pg_temp.mes(k), 'YYYY-MM') $f$;
create function pg_temp.dia(k int, n int) returns date language sql as $f$ select pg_temp.mes(k) + (n - 1) $f$;
grant execute on function pg_temp.hoy(), pg_temp.mes(int), pg_temp.ym(int), pg_temp.dia(int, int) to public;

-- ---------- Datos semilla, como el script de migración ----------
set sifi.migracion = 'on';
insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-00000000000b'),('00000000-0000-0000-0000-00000000000c'),
  ('00000000-0000-0000-0000-00000000000d'),('00000000-0000-0000-0000-00000000000e'),('00000000-0000-0000-0000-00000000000f'),
  ('00000000-0000-0000-0000-000000000010');
insert into perfiles (id, nombre) values
  ('00000000-0000-0000-0000-00000000000a','Admin'),('00000000-0000-0000-0000-00000000000b','Analista'),
  ('00000000-0000-0000-0000-00000000000c','Aprobador'),('00000000-0000-0000-0000-00000000000d','Maestros'),
  ('00000000-0000-0000-0000-00000000000e','Analista y Aprobador'),('00000000-0000-0000-0000-00000000000f','Inactivo'),
  ('00000000-0000-0000-0000-000000000010','Cierre');
insert into usuario_roles (usuario_id, rol) values
  ('00000000-0000-0000-0000-00000000000a','admin'),('00000000-0000-0000-0000-00000000000b','analista'),
  ('00000000-0000-0000-0000-00000000000c','aprobador'),('00000000-0000-0000-0000-00000000000d','maestros'),
  ('00000000-0000-0000-0000-00000000000e','analista'),('00000000-0000-0000-0000-00000000000e','aprobador'),
  ('00000000-0000-0000-0000-00000000000f','analista'),('00000000-0000-0000-0000-00000000000f','aprobador'),
  ('00000000-0000-0000-0000-00000000000f','maestros'),('00000000-0000-0000-0000-000000000010','cierre');
update perfiles set activo = false where nombre = 'Inactivo';

-- Servicios: MI:HD:LA y BI:OS:LA en uso; NC:CA:LA libre; IN:RE:LA migrado; AD:AP:LA para desactivar
insert into servicios (codigo, nombre, unidad, precio_ref) values
  ('MI:HD:LA','Help desk','Hora',65),('BI:OS:LA','Visita en sitio','Hora',150),
  ('NC:CA:LA','Cableado libre','Hora',90),('AD:AP:LA','Desarrollo desactivable','Hora',120);
insert into servicios (codigo, nombre, unidad, precio_ref, migrado) values ('IN:RE:LA','Redes migrado','Hora',80,true);
-- Técnicos: 1 con tickets, 2 libre, 3 para desactivar, 4 migrado
insert into tecnicos (nombre, puesto, tipo, pago, horas_productivas) values
  ('Carlos Medina','Soporte','planilla',3470,100),('Libre Tec','Soporte','planilla',3000,100),
  ('Tec Desactivable','Soporte','planilla',3000,100);
insert into tecnicos (nombre, puesto, tipo, pago, horas_productivas, migrado) values ('Tec Migrado','Soporte','planilla',3000,100,true);
-- Clientes: 1 en uso, 2 libre con alias, 3 destino de unificación, 4 unificado en 3, 5 migrado libre
insert into clientes (nombre) values ('Brickell Dental Group'),('Cliente Libre'),('Cliente Destino');
insert into clientes (nombre, estado, unificado_en) values ('Cliente Origen','inactivo',3);
insert into clientes (nombre, migrado) values ('Cliente Migrado', true);
insert into cliente_alias (cliente_id, alias) values (2, 'CL libre');
-- Contratos: 1 en uso, 2 libre, 3 migrado libre (todos del cliente 1)
insert into contratos (cliente_id, servicio_codigo, inicio, fin, fee, horas_incluidas, tarifa_extra) values
  (1,'MI:HD:LA','2026-01-01','2027-12-31',1850,10,70);
insert into contratos (cliente_id, servicio_codigo, inicio, fee) values (1,'BI:OS:LA','2026-01-01',500);
insert into contratos (cliente_id, servicio_codigo, inicio, fee, migrado) values (1,'BI:OS:LA','2026-01-01',500,true);
-- Proyectos: 1 en uso, 2 libre, 3 migrado libre (todos del cliente 1)
insert into proyectos (cliente_id, nombre, inicio, estado) values
  (1,'Proyecto en uso','2026-01-01','en_curso'),(1,'Proyecto libre','2026-01-01','en_curso');
insert into proyectos (cliente_id, nombre, inicio, estado, migrado) values (1,'Proyecto migrado','2026-01-01','en_curso',true);
-- Subcategorías: 1 directa, 2 general (en uso), 3 libre, 4 para desactivar, 5 migrada
insert into categorias_gasto (categoria, subcategoria, naturaleza, grupo) values
  ('Gastos de Proyectos','Licencias','directo','licencias'),('Gastos Administrativos','Renta','general',null),
  ('Gastos Administrativos','Subcategoría libre','general',null),('Gastos Administrativos','Subcategoría desactivable','general',null);
insert into categorias_gasto (categoria, subcategoria, naturaleza, grupo, migrado) values
  ('Gastos Administrativos','Subcategoría migrada','general',null,true);
-- Proveedores: 1 en uso, 2 libre, 3 migrado libre, 4 solo con un pendiente (cadena de limpieza),
-- 5 solo con un rechazado, 6 solo con un anulado
insert into proveedores (nombre) values ('Prov Uso'),('Prov Libre');
insert into proveedores (nombre, migrado) values ('Prov Migrado', true);
insert into proveedores (nombre) values ('Prov Cadena'),('Prov Rechazado'),('Prov Anulado');
insert into lotes (tipo, archivo, estado) values ('egresos','egresos.csv','contabilizado');

-- Facturas. 2001 emitida M2 (cliente 1); 2002 borrador M1 con el contrato 1; 2003 emitida M1 con el proyecto 1;
-- 2020 emitida M0 (cliente 1, a demanda).
insert into facturas (num, fecha, cliente_id, estado, origen, emitida_en) values
  (2001, pg_temp.dia(2,10), 1, 'emitida', 'sistema', now());
insert into facturas (num, fecha, cliente_id, contrato_id, estado, origen) values
  (2002, pg_temp.dia(1,8), 1, 1, 'borrador', 'sistema');
insert into facturas (num, fecha, cliente_id, proyecto_id, estado, origen, emitida_en) values
  (2003, pg_temp.dia(1,9), 1, 1, 'emitida', 'sistema', now());
insert into facturas (num, fecha, cliente_id, estado, origen, emitida_en) values
  (2020, pg_temp.dia(0,1), 1, 'emitida', 'sistema', now());
insert into factura_lineas (factura_id, n, servicio_codigo, descripcion, cantidad, precio)
select f.id, 1, v.servicio, 'Servicio', 1, v.precio
from (values (2001, 'BI:OS:LA', 1000), (2002, 'BI:OS:LA', 150), (2003, 'MI:HD:LA', 300), (2020, 'MI:HD:LA', 100)) as v(num, servicio, precio)
join facturas f on f.num = v.num;
insert into excedentes_facturados (contrato_id, mes, factura_id)
select 1, pg_temp.mes(1), f.id from facturas f where f.num = 2003;

-- Tickets: 2 de Carlos (T01) para el cliente 1; uno del contrato 1 y uno del proyecto 1, ambos con MI:HD:LA
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, contrato_id, servicio_codigo, horas, descripcion) values
  ('T-C1', pg_temp.dia(0,1), 'ninjaone', 1, 1, 1, 'MI:HD:LA', 1, 'Contrato');
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, proyecto_id, servicio_codigo, horas, descripcion) values
  ('T-P1', pg_temp.dia(0,1), 'proyecto', 1, 1, 1, 'MI:HD:LA', 2, 'Proyecto');

create function pg_temp.linea(p_num int) returns bigint language sql as
  $f$ select fl.id from public.factura_lineas fl join public.facturas f on f.id = fl.factura_id where f.num = p_num and fl.n = 1 $f$;
grant execute on function pg_temp.linea(int) to public;

-- Egresos (el id es el orden de esta lista). P = aprobador (…0c), B = analista (…0b), X = analista y aprobador (…0e).
--  1 M2 directo $200 aprobado vinculado a 2001-1            2 M2 general $300 aprobado
--  3 M3 general pendiente (mes cerrado)                      4 M3 general aprobado (mes cerrado)
--  5 M0 general pendiente (se elimina)                       6 M0 directo $120 aprobado vinculado a 2020-1
--  7 M0 directo $80 aprobado sin vínculo (control)           8 M0 directo rechazado sin vínculo (Prov Rechazado)
--  9 M0 directo $50 aprobado automáticamente (sin aprobador) vinculado al contrato 1
-- 10 M0 directo anulado sin vínculo (Prov Anulado)          11 M2 histórico general aprobado
-- 12 M0 de lote pendiente                                   13 M0 de lote aprobado
-- 14 M0 general pendiente (Prov Cadena)                     15 M0 general aprobado y registrado por X (autoaprobado)
-- 16 M0 directo $35 aprobado vinculado al proyecto 1
insert into egresos (fecha, proveedor, proveedor_id, monto, subcategoria_id, factura_linea_id, cliente_id, contrato_id, proyecto_id,
                     estado, motivo_rechazo, origen, lote_id, registrado_por, aprobado_por, aprobado_en,
                     motivo_anulacion, anulado_por, anulado_en) values
  (pg_temp.dia(2,12), 'Prov Uso', 1, 200, 1, pg_temp.linea(2001), null, null, null, 'aprobado', null, 'sistema', null,
     '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000c', now(), null, null, null),
  (pg_temp.dia(2,13), 'Prov Uso', 1, 300, 2, null, null, null, null, 'aprobado', null, 'sistema', null,
     '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000c', now(), null, null, null),
  (pg_temp.dia(3,12), 'Prov Uso', 1, 40, 2, null, null, null, null, 'pendiente', null, 'sistema', null,
     '00000000-0000-0000-0000-00000000000b', null, null, null, null, null),
  (pg_temp.dia(3,13), 'Prov Uso', 1, 60, 2, null, null, null, null, 'aprobado', null, 'sistema', null,
     '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000c', now(), null, null, null),
  (pg_temp.dia(0,1), 'Prov Uso', 1, 500, 2, null, null, null, null, 'pendiente', null, 'sistema', null,
     '00000000-0000-0000-0000-00000000000b', null, null, null, null, null),
  (pg_temp.dia(0,1), 'Prov Uso', 1, 120, 1, pg_temp.linea(2020), null, null, null, 'aprobado', null, 'sistema', null,
     '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000c', now(), null, null, null),
  (pg_temp.dia(0,1), 'Prov Uso', 1, 80, 1, null, null, null, null, 'aprobado', null, 'sistema', null,
     '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000c', now(), null, null, null),
  (pg_temp.dia(0,1), 'Prov Rechazado', 5, 30, 1, null, null, null, null, 'rechazado', 'Duplicado', 'sistema', null,
     '00000000-0000-0000-0000-00000000000b', null, null, null, null, null),
  (pg_temp.dia(0,1), 'Prov Uso', 1, 50, 1, null, 1, 1, null, 'aprobado', null, 'sistema', null,
     '00000000-0000-0000-0000-00000000000b', null, now(), null, null, null),
  (pg_temp.dia(0,1), 'Prov Anulado', 6, 25, 1, null, null, null, null, 'anulado', null, 'sistema', null,
     '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000c', now(),
     'Duplicado en el banco', '00000000-0000-0000-0000-00000000000c', now()),
  (pg_temp.dia(2,20), 'Prov Uso', 1, 10, 2, null, null, null, null, 'aprobado', null, 'historico', null,
     null, null, null, null, null, null),
  (pg_temp.dia(0,1), 'Prov Uso', 1, 15, 2, null, null, null, null, 'pendiente', null, 'carga', 1,
     null, null, null, null, null, null),
  (pg_temp.dia(0,1), 'Prov Uso', 1, 18, 2, null, null, null, null, 'aprobado', null, 'carga', 1,
     null, null, now(), null, null, null),
  (pg_temp.dia(0,1), 'Prov Cadena', 4, 20, 2, null, null, null, null, 'pendiente', null, 'sistema', null,
     '00000000-0000-0000-0000-00000000000b', null, null, null, null, null),
  (pg_temp.dia(0,1), 'Prov Uso', 1, 70, 2, null, null, null, null, 'aprobado', null, 'sistema', null,
     '00000000-0000-0000-0000-00000000000e', '00000000-0000-0000-0000-00000000000e', now(), null, null, null),
  (pg_temp.dia(0,1), 'Prov Uso', 1, 35, 1, null, 1, null, 1, 'aprobado', null, 'sistema', null,
     '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000c', now(), null, null, null);
-- M3 y M4 cerrados, como los deja la migración (se insertan después de los egresos de M3)
insert into periodos (mes, estado, cerrado_en, justificacion) values
  (pg_temp.mes(4),'cerrado',now(),'Migración QuickBooks'),(pg_temp.mes(3),'cerrado',now(),'Migración QuickBooks');
reset sifi.migracion;

create temp table resultados (n serial, caso text, ok boolean, obtenido text);
grant all on resultados to public; grant all on resultados_n_seq to public;
create temp table memo (k text primary key, v numeric);
grant all on memo to public;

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

-- Guarda en memo las cifras de costo directo del mes en curso (para comparar antes y después de anular).
create function pg_temp.foto(p text) returns void language plpgsql as $f$
begin
  insert into memo values
    (p || '.resultado',  (select coalesce(sum(costo_directo), 0) from v_resultado_mes where mes = pg_temp.mes(0))),
    (p || '.factura',    (select coalesce(sum(costo_directo), 0) from v_facturas where num = 2020)),
    (p || '.linea',      (select coalesce(sum(costo_directo), 0) from v_factura_lineas where factura_id = (select id from facturas where num = 2020))),
    (p || '.servicios',  (select coalesce(sum(costo_directo), 0) from v_reporte_servicios_mes where mes = pg_temp.mes(0))),
    (p || '.segmentos',  (select coalesce(sum(costo_directo), 0) from v_reporte_segmentos_mes where mes = pg_temp.mes(0))),
    (p || '.clientes',   (select coalesce(sum(costo_directo), 0) from v_reporte_clientes_mes where mes = pg_temp.mes(0))),
    (p || '.categorias', (select coalesce(sum(monto), 0) from v_reporte_categorias_mes where mes = pg_temp.mes(0) and naturaleza = 'directo')),
    (p || '.contratos',  (select coalesce(sum(licencias), 0) from v_reporte_contratos_mes where mes = pg_temp.mes(0)));
end $f$;
grant execute on function pg_temp.foto(text) to public;

\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''
\set P '''00000000-0000-0000-0000-00000000000c'''
\set M '''00000000-0000-0000-0000-00000000000d'''
\set X '''00000000-0000-0000-0000-00000000000e'''
\set I '''00000000-0000-0000-0000-00000000000f'''
\set G '''00000000-0000-0000-0000-000000000010'''

\o /dev/null
-- ---------- EA-0. Objetos y seguridad ----------
select pg_temp.afirmar('EA-0.1a. egresos tiene las 3 columnas y los 3 checks nuevos; ya no existe egresos_estado_check', null,
  $$select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'egresos'
              and column_name in ('motivo_anulacion', 'anulado_por', 'anulado_en')) = 3
      and (select count(*) from pg_constraint where conrelid = 'public.egresos'::regclass
              and conname in ('egresos_estado_valido', 'egresos_anulado_motivo', 'egresos_anulado_en')) = 3
      and not exists (select 1 from pg_constraint where conrelid = 'public.egresos'::regclass and conname = 'egresos_estado_check')$$);
select pg_temp.afirmar('EA-0.1b. Las 4 RPC públicas son security definer con search_path vacío', null,
  $$select count(*) = 4 and bool_and(p.prosecdef) and bool_and('search_path=""' = any (p.proconfig))
      from pg_proc p where p.pronamespace = 'public'::regnamespace
       and p.proname in ('eliminar_egreso', 'anular_egreso', 'eliminar_maestro', 'uso_maestro')$$);
select pg_temp.afirmar('EA-0.1c. anon no ejecuta ninguna de las 4; authenticated sí', null,
  $$select not has_function_privilege('anon', 'public.eliminar_egreso(bigint)', 'execute')
      and not has_function_privilege('anon', 'public.anular_egreso(bigint, text)', 'execute')
      and not has_function_privilege('anon', 'public.eliminar_maestro(text, text)', 'execute')
      and not has_function_privilege('anon', 'public.uso_maestro(text, text)', 'execute')
      and not has_function_privilege('anon', 'public.vincular_egreso(bigint, jsonb)', 'execute')
      and has_function_privilege('authenticated', 'public.eliminar_egreso(bigint)', 'execute')
      and has_function_privilege('authenticated', 'public.anular_egreso(bigint, text)', 'execute')
      and has_function_privilege('authenticated', 'public.eliminar_maestro(text, text)', 'execute')
      and has_function_privilege('authenticated', 'public.uso_maestro(text, text)', 'execute')
      and has_function_privilege('authenticated', 'public.vincular_egreso(bigint, jsonb)', 'execute')$$);
select pg_temp.afirmar('EA-0.1d. Las funciones interno.* nuevas no son ejecutables por authenticated ni anon', null,
  $$select not has_function_privilege('authenticated', 'interno.uso_maestro(text, text)', 'execute')
      and not has_function_privilege('anon', 'interno.uso_maestro(text, text)', 'execute')
      and not has_function_privilege('authenticated', 'interno.claves_uso_maestro(text)', 'execute')
      and not has_function_privilege('authenticated', 'interno.detalle_uso_maestro(text, jsonb)', 'execute')$$);
select pg_temp.afirmar('EA-0.2a. v_egresos_listado conserva proveedor en la posición 5 y suma 4 columnas AL FINAL', null,
  $$select (select array_agg(column_name::text order by ordinal_position) from (
             select column_name, ordinal_position from information_schema.columns
              where table_schema = 'public' and table_name = 'v_egresos_listado'
              order by ordinal_position desc limit 8) x)
        = array['proveedor_id', 'proveedor_codigo', 'proveedor_activo', 'proveedor_original',
                'motivo_anulacion', 'anulado_en', 'anulado_por', 'anulado_por_nombre']
      and (select column_name from information_schema.columns where table_schema = 'public' and table_name = 'v_egresos_listado' and ordinal_position = 5) = 'proveedor'$$);
select pg_temp.afirmar('EA-0.2b. v_estado_cierre (25 columnas) y v_pendientes_inicio (13) conservan sus columnas', null,
  $$select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'v_estado_cierre') = 25
      and (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'v_pendientes_inicio') = 13
      and (select column_name from information_schema.columns where table_schema = 'public' and table_name = 'v_pendientes_inicio' and ordinal_position = 13) = 'meses_abiertos'$$);
select pg_temp.afirmar('EA-0.2c. Las 3 vistas reemplazadas siguen siendo security_invoker y v_egresos no cambió', null,
  $$select count(*) = 3 and bool_and(coalesce(c.reloptions, '{}') @> array['security_invoker=true'])
      from pg_class c where c.oid in ('public.v_egresos_listado'::regclass, 'public.v_estado_cierre'::regclass, 'public.v_pendientes_inicio'::regclass)$$);
select pg_temp.afirmar('EA-0.2d. v_egresos no tiene columnas de anulación (se usa e.* de la 001 solo en esa vista)', null,
  $$select not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'v_egresos' and column_name = 'motivo_anulacion')$$);
select pg_temp.afirmar('EA-M9. El cuerpo de eliminar_maestro contempla la carrera (foreign_key_violation → referencia_nueva)', null,
  $$select prosrc like '%exception when foreign_key_violation%' and prosrc like '%referencia_nueva%' and prosrc like '%for update%'
      from pg_proc where proname = 'eliminar_maestro' and pronamespace = 'public'::regnamespace$$);
select pg_temp.afirmar('EA-0.3. Un egreso anulado (semilla) existe con motivo, quién y cuándo', null,
  $$select estado = 'anulado' and motivo_anulacion = 'Duplicado en el banco' and anulado_por is not null and anulado_en is not null
      from egresos where id = 10$$);

-- ---------- EA-M2/M3/M4/M5/M6. Maestros: en uso, unificados, migrados, tipos y permisos (antes de eliminar nada) ----------
select pg_temp.afirmar('EA-M2a. Cliente 1: conteos exactos (4 facturas con borrador, 2 egresos, 2 tickets, 3 contratos, 3 proyectos)', :B,
  $$select (u -> 'referencias') = '{"facturas":4,"egresos":2,"tickets":2,"contratos":3,"proyectos":3,"clientes_unificados":0,"unificado_en_otro":0}'::jsonb
      and (u ->> 'total')::int = 14 and not (u ->> 'eliminable')::boolean and u ->> 'motivo' = 'MAESTRO_EN_USO'
      and u ->> 'codigo' = 'C001' and u ->> 'nombre' = 'Brickell Dental Group' and u ->> 'tipo' = 'cliente' and u ->> 'clave' = '1'
      from (select public.uso_maestro('cliente', '1') as u) x$$);
select pg_temp.afirmar('EA-M2b. eliminar_maestro cliente 1: MAESTRO_EN_USO con detalle facturas=4,egresos=2,tickets=2,contratos=3,proyectos=3', null,
  format($$select pg_temp.detalle(%L, $q$select public.eliminar_maestro('cliente', '1')$q$) = 'facturas=4,egresos=2,tickets=2,contratos=3,proyectos=3'$$, :M));
select pg_temp.probar('EA-M2c. eliminar_maestro cliente 1: MAESTRO_EN_USO', :M, $$select public.eliminar_maestro('cliente', '1')$$, 'MAESTRO_EN_USO');
select pg_temp.afirmar('EA-M2d. Contrato 1 (solo un borrador de factura lo usa): 1 factura, 1 egreso, 1 ticket, 1 excedente', :B,
  $$select (u -> 'referencias') = '{"facturas":1,"egresos":1,"tickets":1,"excedentes":1}'::jsonb and u ->> 'motivo' = 'MAESTRO_EN_USO' and u ->> 'nombre' = 'CTR-001'
      from (select public.uso_maestro('contrato', '1') as u) x$$);
select pg_temp.afirmar('EA-M2e. eliminar_maestro contrato 1: detalle facturas=1,egresos=1,tickets=1,excedentes=1', null,
  format($$select pg_temp.detalle(%L, $q$select public.eliminar_maestro('contrato', '1')$q$) = 'facturas=1,egresos=1,tickets=1,excedentes=1'$$, :M));
select pg_temp.afirmar('EA-M2f. Proyecto 1: 1 factura, 1 egreso, 1 ticket', :B,
  $$select (u -> 'referencias') = '{"facturas":1,"egresos":1,"tickets":1}'::jsonb and u ->> 'nombre' = 'Proyecto en uso'
      from (select public.uso_maestro('proyecto', '1') as u) x$$);
select pg_temp.afirmar('EA-M2g. eliminar_maestro proyecto 1: detalle facturas=1,egresos=1,tickets=1', null,
  format($$select pg_temp.detalle(%L, $q$select public.eliminar_maestro('proyecto', '1')$q$) = 'facturas=1,egresos=1,tickets=1'$$, :M));
select pg_temp.afirmar('EA-M2h. Servicio MI:HD:LA: 1 contrato, 2 líneas de factura, 2 tickets', :B,
  $$select (u -> 'referencias') = '{"contratos":1,"lineas_factura":2,"tickets":2}'::jsonb and u ->> 'clave' = 'MI:HD:LA' and u ->> 'codigo' = 'MI:HD:LA'
      from (select public.uso_maestro('servicio', 'MI:HD:LA') as u) x$$);
select pg_temp.afirmar('EA-M2i. eliminar_maestro servicio MI:HD:LA: detalle contratos=1,lineas_factura=2,tickets=2', null,
  format($$select pg_temp.detalle(%L, $q$select public.eliminar_maestro('servicio', 'MI:HD:LA')$q$) = 'contratos=1,lineas_factura=2,tickets=2'$$, :M));
select pg_temp.afirmar('EA-M2j. Subcategoría 2 «Renta»: egresos = los de la tabla; nombre = subcategoría; código nulo', :B,
  $$select (u -> 'referencias' ->> 'egresos')::int = (select count(*) from egresos where subcategoria_id = 2)
      and (u -> 'referencias' ->> 'egresos')::int = 9 and u ->> 'nombre' = 'Renta' and u -> 'codigo' = 'null'::jsonb
      from (select public.uso_maestro('subcategoria', '2') as u) x$$);
select pg_temp.afirmar('EA-M2k. eliminar_maestro subcategoría 2: detalle egresos=9', null,
  format($$select pg_temp.detalle(%L, $q$select public.eliminar_maestro('subcategoria', '2')$q$) = 'egresos=9'$$, :M));
select pg_temp.afirmar('EA-M2l. Técnico 1: 2 tickets; detalle tickets=2', :B,
  $$select (u -> 'referencias') = '{"tickets":2}'::jsonb and u ->> 'codigo' = 'T01' and u ->> 'nombre' = 'Carlos Medina'
      from (select public.uso_maestro('tecnico', '1') as u) x$$);
select pg_temp.afirmar('EA-M2m. eliminar_maestro técnico 1: detalle tickets=2', null,
  format($$select pg_temp.detalle(%L, $q$select public.eliminar_maestro('tecnico', '1')$q$) = 'tickets=2'$$, :M));
select pg_temp.afirmar('EA-M2n. Proveedor con SOLO un egreso rechazado: en uso (1)', :B,
  $$select (u -> 'referencias') = '{"egresos":1}'::jsonb and u ->> 'motivo' = 'MAESTRO_EN_USO' and u ->> 'codigo' = 'PRV-0005'
      from (select public.uso_maestro('proveedor', '5') as u) x$$);
select pg_temp.afirmar('EA-M2o. Proveedor con SOLO un egreso anulado: en uso (1)', :B,
  $$select (u -> 'referencias') = '{"egresos":1}'::jsonb and u ->> 'motivo' = 'MAESTRO_EN_USO' and not (u ->> 'eliminable')::boolean
      from (select public.uso_maestro('proveedor', '6') as u) x$$);
select pg_temp.probar('EA-M2p. eliminar_maestro del proveedor del rechazado: MAESTRO_EN_USO', :M, $$select public.eliminar_maestro('proveedor', '5')$$, 'MAESTRO_EN_USO');
select pg_temp.probar('EA-M2q. eliminar_maestro del proveedor del anulado: MAESTRO_EN_USO', :M, $$select public.eliminar_maestro('proveedor', '6')$$, 'MAESTRO_EN_USO');
select pg_temp.afirmar('EA-M2r. Ninguno de los en uso se borró', null,
  $$select exists (select 1 from clientes where id = 1) and exists (select 1 from contratos where id = 1) and exists (select 1 from proyectos where id = 1)
      and exists (select 1 from servicios where codigo = 'MI:HD:LA') and exists (select 1 from categorias_gasto where id = 2)
      and exists (select 1 from tecnicos where id = 1) and exists (select 1 from proveedores where id in (5, 6))$$);

select pg_temp.afirmar('EA-M3a. Cliente unificado en otro: unificado_en_otro = 1, no eliminable', :B,
  $$select (u -> 'referencias') = '{"facturas":0,"egresos":0,"tickets":0,"contratos":0,"proyectos":0,"clientes_unificados":0,"unificado_en_otro":1}'::jsonb
      and (u ->> 'total')::int = 1 and u ->> 'motivo' = 'MAESTRO_EN_USO'
      from (select public.uso_maestro('cliente', '4') as u) x$$);
select pg_temp.afirmar('EA-M3b. eliminar_maestro del unificado: detalle unificado_en_otro=1', null,
  format($$select pg_temp.detalle(%L, $q$select public.eliminar_maestro('cliente', '4')$q$) = 'unificado_en_otro=1'$$, :M));
select pg_temp.afirmar('EA-M3c. Destino de una unificación: clientes_unificados = 1, detalle clientes_unificados=1', :B,
  $$select (u -> 'referencias' ->> 'clientes_unificados')::int = 1 and u ->> 'motivo' = 'MAESTRO_EN_USO'
      from (select public.uso_maestro('cliente', '3') as u) x$$);
select pg_temp.afirmar('EA-M3d. eliminar_maestro del destino: detalle clientes_unificados=1', null,
  format($$select pg_temp.detalle(%L, $q$select public.eliminar_maestro('cliente', '3')$q$) = 'clientes_unificados=1'$$, :M));

select pg_temp.probar('EA-M4a. Cliente migrado sin referencias: MAESTRO_MIGRADO', :M, $$select public.eliminar_maestro('cliente', '5')$$, 'MAESTRO_MIGRADO');
select pg_temp.probar('EA-M4b. Contrato migrado: MAESTRO_MIGRADO', :M, $$select public.eliminar_maestro('contrato', '3')$$, 'MAESTRO_MIGRADO');
select pg_temp.probar('EA-M4c. Proyecto migrado: MAESTRO_MIGRADO', :M, $$select public.eliminar_maestro('proyecto', '3')$$, 'MAESTRO_MIGRADO');
select pg_temp.probar('EA-M4d. Servicio migrado: MAESTRO_MIGRADO', :M, $$select public.eliminar_maestro('servicio', 'IN:RE:LA')$$, 'MAESTRO_MIGRADO');
select pg_temp.probar('EA-M4e. Subcategoría migrada: MAESTRO_MIGRADO', :M, $$select public.eliminar_maestro('subcategoria', '5')$$, 'MAESTRO_MIGRADO');
select pg_temp.probar('EA-M4f. Técnico migrado: MAESTRO_MIGRADO', :M, $$select public.eliminar_maestro('tecnico', '4')$$, 'MAESTRO_MIGRADO');
select pg_temp.probar('EA-M4g. Proveedor migrado: MAESTRO_MIGRADO', :M, $$select public.eliminar_maestro('proveedor', '3')$$, 'MAESTRO_MIGRADO');
select pg_temp.afirmar('EA-M4h. uso_maestro del migrado: eliminable = false y motivo MAESTRO_MIGRADO', :B,
  $$select u ->> 'motivo' = 'MAESTRO_MIGRADO' and not (u ->> 'eliminable')::boolean and (u ->> 'migrado')::boolean and (u ->> 'total')::int = 0
      from (select public.uso_maestro('proveedor', '3') as u) x$$);

select pg_temp.probar('EA-M5a. Tipo «factura»: MAESTRO_TIPO_INVALIDO en eliminar_maestro', :M, $$select public.eliminar_maestro('factura', '1')$$, 'MAESTRO_TIPO_INVALIDO');
select pg_temp.probar('EA-M5b. Tipo «factura»: MAESTRO_TIPO_INVALIDO en uso_maestro', :B, $$select public.uso_maestro('factura', '1')$$, 'MAESTRO_TIPO_INVALIDO');
select pg_temp.afirmar('EA-M5c. El detalle del tipo inválido es el tipo recibido', null,
  format($$select pg_temp.detalle(%L, $q$select public.eliminar_maestro('factura', '1')$q$) = 'factura'$$, :M));
select pg_temp.probar('EA-M5d. Cliente 999: MAESTRO_NO_EXISTE', :M, $$select public.eliminar_maestro('cliente', '999')$$, 'MAESTRO_NO_EXISTE');
select pg_temp.probar('EA-M5e. Cliente «abc»: MAESTRO_NO_EXISTE', :M, $$select public.eliminar_maestro('cliente', 'abc')$$, 'MAESTRO_NO_EXISTE');
select pg_temp.probar('EA-M5f. Servicio XX:YY:LA: MAESTRO_NO_EXISTE', :M, $$select public.eliminar_maestro('servicio', 'XX:YY:LA')$$, 'MAESTRO_NO_EXISTE');
select pg_temp.probar('EA-M5g. uso_maestro de un proveedor 999: MAESTRO_NO_EXISTE', :B, $$select public.uso_maestro('proveedor', '999')$$, 'MAESTRO_NO_EXISTE');
select pg_temp.probar('EA-M5h. Clave nula: MAESTRO_NO_EXISTE', :M, $$select public.eliminar_maestro('tecnico', null)$$, 'MAESTRO_NO_EXISTE');

select pg_temp.probar('EA-M6a. Analista: eliminar_maestro = SIN_PERMISO', :B, $$select public.eliminar_maestro('servicio', 'NC:CA:LA')$$, 'SIN_PERMISO');
select pg_temp.probar('EA-M6b. Aprobador: eliminar_maestro = SIN_PERMISO', :P, $$select public.eliminar_maestro('servicio', 'NC:CA:LA')$$, 'SIN_PERMISO');
select pg_temp.probar('EA-M6c. Admin sin maestros: eliminar_maestro = SIN_PERMISO', :A, $$select public.eliminar_maestro('servicio', 'NC:CA:LA')$$, 'SIN_PERMISO');
select pg_temp.probar('EA-M6d. Maestros inactivo: eliminar_maestro = SIN_PERMISO', :I, $$select public.eliminar_maestro('servicio', 'NC:CA:LA')$$, 'SIN_PERMISO');
select pg_temp.probar('EA-M6e. uso_maestro responde a un aprobador (cualquier usuario activo)', :P, $$select public.uso_maestro('servicio', 'NC:CA:LA')$$, 'OK');
select pg_temp.probar('EA-M6f. uso_maestro responde SIN_PERMISO al usuario inactivo', :I, $$select public.uso_maestro('servicio', 'NC:CA:LA')$$, 'SIN_PERMISO');
select pg_temp.probar('EA-M6g. delete directo de servicios como maestros: permiso denegado', :M, $$delete from servicios where codigo = 'NC:CA:LA'$$, 'permission denied');
select pg_temp.probar('EA-M6h. delete directo de proveedores como maestros: permiso denegado', :M, $$delete from proveedores where id = 2$$, 'permission denied');
select pg_temp.probar('EA-M6i. Anon no ejecuta eliminar_maestro', null, $$set local role anon; select public.eliminar_maestro('servicio', 'NC:CA:LA')$$, 'permission denied');
select pg_temp.afirmar('EA-M6j. Ningún intento fallido eliminó nada', null,
  $$select exists (select 1 from servicios where codigo = 'NC:CA:LA') and exists (select 1 from proveedores where id = 2)
      and not exists (select 1 from bitacora where accion like 'Eliminar%' and entidad <> 'egresos')$$);

-- ---------- EA-M1. Maestros sin uso: se eliminan (uno por tipo) ----------
select pg_temp.afirmar('EA-M1a. Cliente 2 (con alias) sin uso: eliminable, total 0', :B,
  $$select (u ->> 'eliminable')::boolean and (u ->> 'total')::int = 0 and u -> 'motivo' = 'null'::jsonb and u ->> 'codigo' = 'C002'
      from (select public.uso_maestro('cliente', '2') as u) x$$);
select pg_temp.probar('EA-M1b. Maestros elimina el cliente 2', :M, $$select public.eliminar_maestro('cliente', '2')$$, 'OK');
select pg_temp.afirmar('EA-M1c. El cliente 2 y su alias ya no existen; bitácora «Eliminar cliente» y «Eliminar alias»', null,
  $$select not exists (select 1 from clientes where id = 2) and not exists (select 1 from cliente_alias where cliente_id = 2)
      and exists (select 1 from bitacora b where b.accion = 'Eliminar cliente' and b.registro = 'C002' and b.datos ->> 'nombre' = 'Cliente Libre'
                   and b.usuario_id = '00000000-0000-0000-0000-00000000000d' and b.origen = 'app')
      and exists (select 1 from bitacora b where b.accion = 'Eliminar alias' and b.registro = 'CL libre')$$);
select pg_temp.probar('EA-M1d. Maestros elimina el contrato 2', :M, $$select public.eliminar_maestro('contrato', '2')$$, 'OK');
select pg_temp.afirmar('EA-M1e. Contrato 2 eliminado; bitácora «Eliminar contrato»', null,
  $$select not exists (select 1 from contratos where id = 2) and exists (select 1 from bitacora where accion = 'Eliminar contrato' and registro = 'CTR-002')$$);
select pg_temp.probar('EA-M1f. Maestros elimina el proyecto 2', :M, $$select public.eliminar_maestro('proyecto', '2')$$, 'OK');
select pg_temp.afirmar('EA-M1g. Proyecto 2 eliminado; bitácora «Eliminar proyecto»', null,
  $$select not exists (select 1 from proyectos where id = 2) and exists (select 1 from bitacora where accion = 'Eliminar proyecto' and registro = 'PRY-1002')$$);
select pg_temp.probar('EA-M1h. Maestros elimina el servicio NC:CA:LA', :M, $$select public.eliminar_maestro('servicio', 'NC:CA:LA')$$, 'OK');
select pg_temp.afirmar('EA-M1i. Servicio eliminado; bitácora «Eliminar servicio»', null,
  $$select not exists (select 1 from servicios where codigo = 'NC:CA:LA') and exists (select 1 from bitacora where accion = 'Eliminar servicio' and registro = 'NC:CA:LA')$$);
select pg_temp.probar('EA-M1j. Maestros elimina la subcategoría 3', :M, $$select public.eliminar_maestro('subcategoria', '3')$$, 'OK');
select pg_temp.afirmar('EA-M1k. Subcategoría eliminada; bitácora «Eliminar subcategoría»', null,
  $$select not exists (select 1 from categorias_gasto where id = 3) and exists (select 1 from bitacora where accion = 'Eliminar subcategoría' and registro = 'Subcategoría libre')$$);
select pg_temp.probar('EA-M1l. Maestros elimina el técnico 2', :M, $$select public.eliminar_maestro('tecnico', '2')$$, 'OK');
select pg_temp.afirmar('EA-M1m. Técnico eliminado; bitácora «Eliminar técnico»', null,
  $$select not exists (select 1 from tecnicos where id = 2) and exists (select 1 from bitacora where accion = 'Eliminar técnico' and registro = 'T02')$$);
select pg_temp.probar('EA-M1n. Maestros elimina el proveedor 2', :M, $$select public.eliminar_maestro('proveedor', '2')$$, 'OK');
select pg_temp.afirmar('EA-M1o. Proveedor eliminado; bitácora «Eliminar proveedor»', null,
  $$select not exists (select 1 from proveedores where id = 2) and exists (select 1 from bitacora where accion = 'Eliminar proveedor' and registro = 'PRV-0002')$$);
select pg_temp.probar('EA-M1p. Eliminar otra vez el proveedor 2: MAESTRO_NO_EXISTE', :M, $$select public.eliminar_maestro('proveedor', '2')$$, 'MAESTRO_NO_EXISTE');

-- ---------- EA-M7. Desactivar servicio, subcategoría y técnico ----------
select pg_temp.probar('EA-M7a. Maestros desactiva el servicio AD:AP:LA', :M, $$update servicios set activo = false where codigo = 'AD:AP:LA'$$, 'OK');
select pg_temp.probar('EA-M7b. Maestros desactiva la subcategoría 4', :M, $$update categorias_gasto set activo = false where id = 4$$, 'OK');
select pg_temp.probar('EA-M7c. Maestros desactiva el técnico 3', :M, $$update tecnicos set activo = false where id = 3$$, 'OK');
select pg_temp.afirmar('EA-M7d. Los tres quedan inactivos y la bitácora «Modificar …» trae activo true → false', null,
  $$select not (select activo from servicios where codigo = 'AD:AP:LA') and not (select activo from categorias_gasto where id = 4)
      and not (select activo from tecnicos where id = 3)
      and (select count(*) from bitacora b where b.accion in ('Modificar servicio', 'Modificar subcategoría', 'Modificar técnico')
              and b.datos -> 'activo' = '{"antes": true, "despues": false}'::jsonb) = 3$$);
select pg_temp.probar('EA-M7e. Analista intenta desactivar el técnico 1: sin efecto (RLS, 0 filas)', :B, $$update tecnicos set activo = false where id = 1$$, 'OK');
select pg_temp.afirmar('EA-M7f. El técnico 1 sigue activo', null, $$select activo from tecnicos where id = 1$$);
select pg_temp.probar('EA-M7g. registrar_egreso con la subcategoría inactiva: SUBCATEGORIA_INACTIVA', :B,
  $$select public.registrar_egreso('{"fecha":"2026-11-20","descripcion":"Compra","monto":"100","devolucion":false,"subcategoria_id":4,"categoria":"Gastos Administrativos","proveedor_id":1}'::jsonb, '{"modo":"ninguno"}')$$,
  'SUBCATEGORIA_INACTIVA');
select pg_temp.probar('EA-M7h. registrar_horas con el técnico inactivo: TECNICO_INACTIVO', :B,
  format($$select public.registrar_horas(jsonb_build_object('codigo','NJ-INACT','fecha',%L,'tecnico_id',3,'cliente_id',1,'contrato_id',null,
      'proyecto_id',null,'servicio_codigo','MI:HD:LA','horas','1','ajuste','','descripcion','Prueba','linea_factura',''))$$, pg_temp.hoy()::text),
  'TECNICO_INACTIVO');
select pg_temp.afirmar('EA-M7i. Un servicio inactivo sigue en la base con lo ya registrado (desactivar no borra)', null,
  $$select exists (select 1 from servicios where codigo = 'AD:AP:LA' and not activo)$$);

-- ---------- EA-E. Eliminar egreso ----------
select pg_temp.probar('EA-E0. Memo: pendientes del cierre y del Inicio antes de eliminar', :B,
  $$insert into memo select 'pend_cierre', pendientes_n from v_estado_cierre where mes = pg_temp.mes(0)
    union all select 'pend_inicio', egresos_por_aprobar_n from v_pendientes_inicio$$, 'OK');
select pg_temp.probar('EA-E1a. (feliz) Analista elimina el pendiente E-00005 del mes en curso', :B, $$select public.eliminar_egreso(5)$$, 'OK');
select pg_temp.afirmar('EA-E1b. El egreso ya no existe y la bitácora «Eliminar egreso» trae datos.codigo, monto, proveedor y subcategoría', null,
  $$select not exists (select 1 from egresos where id = 5)
      and exists (select 1 from bitacora b where b.accion = 'Eliminar egreso' and b.entidad = 'egresos' and b.registro = 'E-00005'
                   and b.datos ->> 'codigo' = 'E-00005' and (b.datos ->> 'monto')::numeric = 500 and b.datos ->> 'proveedor_codigo' = 'PRV-0001'
                   and b.datos ->> 'subcategoria' = 'Renta' and b.datos ->> 'vinculo' = 'sin vínculo'
                   and b.detalle = 'Prov Uso $500.00 · pendiente sin efecto en el resultado'
                   and b.usuario_id = '00000000-0000-0000-0000-00000000000b' and b.origen = 'app')$$);
select pg_temp.afirmar('EA-E1c. Los pendientes del cierre del mes y de «Por aprobar» del Inicio bajan en 1', :B,
  $$select (select pendientes_n from v_estado_cierre where mes = pg_temp.mes(0)) = (select v from memo where k = 'pend_cierre') - 1
      and (select egresos_por_aprobar_n from v_pendientes_inicio) = (select v from memo where k = 'pend_inicio') - 1$$);
select pg_temp.probar('EA-E1d. Eliminar otra vez: EGRESO_NO_EXISTE', :B, $$select public.eliminar_egreso(5)$$, 'EGRESO_NO_EXISTE');

select pg_temp.probar('EA-E2a. Aprobado: EGRESO_NO_PENDIENTE', :B, $$select public.eliminar_egreso(2)$$, 'EGRESO_NO_PENDIENTE');
select pg_temp.probar('EA-E2b. Rechazado: EGRESO_NO_PENDIENTE', :B, $$select public.eliminar_egreso(8)$$, 'EGRESO_NO_PENDIENTE');
select pg_temp.probar('EA-E2c. Anulado: EGRESO_NO_PENDIENTE', :B, $$select public.eliminar_egreso(10)$$, 'EGRESO_NO_PENDIENTE');
select pg_temp.probar('EA-E3a. Pendiente de un mes cerrado: MES_CERRADO', :B, $$select public.eliminar_egreso(3)$$, 'MES_CERRADO');
select pg_temp.afirmar('EA-E3b. El detalle de MES_CERRADO dice «egresos: el mes YYYY-MM está cerrado.»', null,
  format($$select pg_temp.detalle(%L, 'select public.eliminar_egreso(3)') = 'egresos: el mes ' || pg_temp.ym(3) || ' está cerrado.'$$, :B));
select pg_temp.probar('EA-E3c. delete directo como dueño en un mes cerrado: MES_CERRADO del trigger', null, $$delete from egresos where id = 3$$, 'MES_CERRADO');
select pg_temp.probar('EA-E4a. Histórico: EGRESO_HISTORICO', :B, $$select public.eliminar_egreso(11)$$, 'EGRESO_HISTORICO');
select pg_temp.probar('EA-E4b. De lote: EGRESO_DE_LOTE', :B, $$select public.eliminar_egreso(12)$$, 'EGRESO_DE_LOTE');
select pg_temp.probar('EA-E4c. Inexistente: EGRESO_NO_EXISTE', :B, $$select public.eliminar_egreso(99999)$$, 'EGRESO_NO_EXISTE');
select pg_temp.probar('EA-E5a. Aprobador sin analista: SIN_PERMISO', :P, $$select public.eliminar_egreso(14)$$, 'SIN_PERMISO');
select pg_temp.probar('EA-E5b. Maestros: SIN_PERMISO', :M, $$select public.eliminar_egreso(14)$$, 'SIN_PERMISO');
select pg_temp.probar('EA-E5c. Inactivo: SIN_PERMISO', :I, $$select public.eliminar_egreso(14)$$, 'SIN_PERMISO');
select pg_temp.probar('EA-E5d. delete directo de egresos como authenticated: permiso denegado', :B, $$delete from egresos where id = 14$$, 'permission denied');
select pg_temp.probar('EA-E5e. Anon no ejecuta eliminar_egreso', null, $$set local role anon; select public.eliminar_egreso(14)$$, 'permission denied');
select pg_temp.afirmar('EA-E5f. Ningún intento fallido eliminó egresos (solo el E-00005)', null,
  $$select (select count(*) from egresos) = 15 and (select count(*) from bitacora where accion = 'Eliminar egreso') = 1$$);

-- ---------- EA-M8. Cadena de limpieza: eliminar el egreso pendiente libera al proveedor ----------
select pg_temp.probar('EA-M8a. El proveedor «Prov Cadena» con un pendiente: MAESTRO_EN_USO', :M, $$select public.eliminar_maestro('proveedor', '4')$$, 'MAESTRO_EN_USO');
select pg_temp.probar('EA-M8b. Analista elimina el pendiente E-00014', :B, $$select public.eliminar_egreso(14)$$, 'OK');
select pg_temp.afirmar('EA-M8c. Ahora el proveedor es eliminable', :B,
  $$select (u ->> 'eliminable')::boolean from (select public.uso_maestro('proveedor', '4') as u) x$$);
select pg_temp.probar('EA-M8d. Maestros elimina el proveedor «Prov Cadena»', :M, $$select public.eliminar_maestro('proveedor', '4')$$, 'OK');
select pg_temp.afirmar('EA-M8e. El proveedor ya no existe', null, $$select not exists (select 1 from proveedores where id = 4)$$);

-- ---------- EA-A. Anular egreso ----------
select pg_temp.probar('EA-A0. Memo: costo directo antes de anular E-00006', :B, $$select pg_temp.foto('antes')$$, 'OK');
select pg_temp.afirmar('EA-A0b. Control: el aprobado directo sin vínculo (E-00007) cuenta como «sin vínculo»: cierre e Inicio = 1 y $80', :B,
  $$select (select directos_sin_vinculo_n from v_estado_cierre where mes = pg_temp.mes(0)) = 1
      and (select directos_sin_vinculo_monto from v_estado_cierre where mes = pg_temp.mes(0)) = 80
      and (select directos_sin_vinculo_n from v_pendientes_inicio) = 1 and (select directos_sin_vinculo_monto from v_pendientes_inicio) = 80$$);
select pg_temp.probar('EA-A3a. Control: la factura 2020 no se anula con un egreso aprobado vinculado (FACTURA_CON_EGRESOS)', :B,
  $$select public.anular_factura((select id from facturas where num = 2020), 'Error de cliente')$$, 'FACTURA_CON_EGRESOS');
select pg_temp.probar('EA-A1a. (feliz) Aprobador anula E-00006 (aprobado, vinculado a 2020-1)', :P, $$select public.anular_egreso(6, 'Se pagó dos veces')$$, 'OK');
select pg_temp.afirmar('EA-A1b. Queda anulado con motivo, quién y cuándo, y sin ninguna columna de vínculo', null,
  $$select estado = 'anulado' and motivo_anulacion = 'Se pagó dos veces' and anulado_por = '00000000-0000-0000-0000-00000000000c'
      and anulado_en is not null and factura_linea_id is null and cliente_id is null and contrato_id is null and proyecto_id is null
      from egresos where id = 6$$);
select pg_temp.afirmar('EA-A1c. Bitácora «Anular egreso» con motivo, vinculo_anterior = 2020-1 y los ids anteriores', null,
  $$select exists (select 1 from bitacora b where b.accion = 'Anular egreso' and b.registro = 'E-00006' and b.detalle = 'Se pagó dos veces'
                    and b.datos ->> 'vinculo_anterior' = '2020-1' and (b.datos ->> 'monto')::numeric = 120
                    and (b.datos -> 'vinculo_anterior_ids' ->> 'linea')::bigint = pg_temp.linea(2020)
                    and b.datos -> 'vinculo_anterior_ids' -> 'cliente' = 'null'::jsonb
                    and b.datos ->> 'aprobado_por' = '00000000-0000-0000-0000-00000000000c'
                    and (b.datos ->> 'autoaprobado')::boolean = false and (b.datos ->> 'bajo_umbral')::boolean = false
                    and b.usuario_id = '00000000-0000-0000-0000-00000000000c' and b.origen = 'app')$$);
select pg_temp.probar('EA-A1d. Memo: costo directo después de anular E-00006', :B, $$select pg_temp.foto('despues')$$, 'OK');
select pg_temp.afirmar('EA-A1e. v_resultado_mes, v_facturas, v_factura_lineas bajan exactamente $120', null,
  $$select (select v from memo where k = 'antes.resultado') - (select v from memo where k = 'despues.resultado') = 120
      and (select v from memo where k = 'antes.factura') - (select v from memo where k = 'despues.factura') = 120
      and (select v from memo where k = 'antes.linea') - (select v from memo where k = 'despues.linea') = 120
      and (select v from memo where k = 'despues.factura') = 0 and (select v from memo where k = 'despues.linea') = 0$$);
select pg_temp.afirmar('EA-A1f. Los reportes por servicio, segmento, cliente y categoría bajan exactamente $120', null,
  $$select (select v from memo where k = 'antes.servicios') - (select v from memo where k = 'despues.servicios') = 120
      and (select v from memo where k = 'antes.segmentos') - (select v from memo where k = 'despues.segmentos') = 120
      and (select v from memo where k = 'antes.clientes') - (select v from memo where k = 'despues.clientes') = 120
      and (select v from memo where k = 'antes.categorias') - (select v from memo where k = 'despues.categorias') = 120$$);
select pg_temp.afirmar('EA-A1g. Los totales siguen cuadrando: categorías = v_resultado_mes; los reportes por vínculo (cliente, segmento, servicio) no la superan', null,
  $$select (select v from memo where k = 'despues.categorias') = (select v from memo where k = 'despues.resultado')
      and (select v from memo where k = 'despues.clientes') <= (select v from memo where k = 'despues.resultado')
      and (select v from memo where k = 'despues.segmentos') <= (select v from memo where k = 'despues.resultado')
      and (select v from memo where k = 'despues.servicios') <= (select v from memo where k = 'despues.resultado')$$);
select pg_temp.afirmar('EA-A1h. El egreso anulado se ve en v_egresos_listado con las columnas nuevas y sin vínculo', :B,
  $$select estado = 'anulado' and motivo_anulacion = 'Se pagó dos veces' and anulado_en is not null
      and anulado_por = '00000000-0000-0000-0000-00000000000c' and anulado_por_nombre = 'Aprobador'
      and vinculo is null and factura_linea_id is null and directo_sin_vinculo
      from v_egresos_listado where id = 6$$);
select pg_temp.afirmar('EA-A1i. Un egreso no anulado trae las columnas de anulación nulas en v_egresos_listado', :B,
  $$select motivo_anulacion is null and anulado_en is null and anulado_por is null and anulado_por_nombre is null
      from v_egresos_listado where id = 7$$);

select pg_temp.afirmar('EA-A2a. El anulado (directo, sin vínculo) NO cuenta como «sin vínculo» en el cierre ni en el Inicio; el aprobado de control sí', :B,
  $$select (select directos_sin_vinculo_n from v_estado_cierre where mes = pg_temp.mes(0)) = 1
      and (select directos_sin_vinculo_monto from v_estado_cierre where mes = pg_temp.mes(0)) = 80
      and (select directos_sin_vinculo_n from v_pendientes_inicio) = 1 and (select directos_sin_vinculo_monto from v_pendientes_inicio) = 80$$);
select pg_temp.afirmar('EA-A2b. Hay 4 directos sin vínculo en el mes en curso (E-6 anulado, E-7 aprobado, E-8 rechazado, E-10 anulado) y solo E-7 cuenta', null,
  $$select (select count(*) from v_egresos where mes = pg_temp.mes(0) and directo_sin_vinculo) = 4
      and (select count(*) from v_egresos where mes = pg_temp.mes(0) and directo_sin_vinculo and estado not in ('rechazado', 'anulado')) = 1$$);
select pg_temp.probar('EA-A3b. Tras anular su único egreso, la factura 2020 se anula (sin FACTURA_CON_EGRESOS)', :B,
  $$select public.anular_factura((select id from facturas where num = 2020), 'Error de cliente')$$, 'OK');

select pg_temp.probar('EA-A4a. Motivo «no»: MOTIVO_CORTO', :P, $$select public.anular_egreso(7, 'no')$$, 'MOTIVO_CORTO');
select pg_temp.probar('EA-A4b. Motivo de espacios: MOTIVO_CORTO', :P, $$select public.anular_egreso(7, '    ')$$, 'MOTIVO_CORTO');
select pg_temp.probar('EA-A4c. Motivo nulo: MOTIVO_CORTO', :P, $$select public.anular_egreso(7, null)$$, 'MOTIVO_CORTO');
select pg_temp.probar('EA-A4d. Motivo de 4 letras con espacios: MOTIVO_CORTO', :P, $$select public.anular_egreso(7, '  abcd ')$$, 'MOTIVO_CORTO');
select pg_temp.probar('EA-A4e. Pendiente: EGRESO_NO_APROBADO', :P, $$select public.anular_egreso(3, 'Motivo válido')$$, 'EGRESO_NO_APROBADO');
select pg_temp.probar('EA-A4f. Rechazado: EGRESO_NO_APROBADO', :P, $$select public.anular_egreso(8, 'Motivo válido')$$, 'EGRESO_NO_APROBADO');
select pg_temp.probar('EA-A4g. Ya anulado: EGRESO_NO_APROBADO', :P, $$select public.anular_egreso(10, 'Motivo válido')$$, 'EGRESO_NO_APROBADO');
select pg_temp.probar('EA-A5a. Aprobado de un mes cerrado: MES_CERRADO', :P, $$select public.anular_egreso(4, 'Motivo válido')$$, 'MES_CERRADO');
select pg_temp.afirmar('EA-A5b. El detalle de MES_CERRADO dice «egresos: el mes YYYY-MM está cerrado.»', null,
  format($$select pg_temp.detalle(%L, $q$select public.anular_egreso(4, 'Motivo válido')$q$) = 'egresos: el mes ' || pg_temp.ym(3) || ' está cerrado.'$$, :P));
select pg_temp.probar('EA-A5c. Histórico: EGRESO_HISTORICO', :P, $$select public.anular_egreso(11, 'Motivo válido')$$, 'EGRESO_HISTORICO');
select pg_temp.probar('EA-A5d. De lote: EGRESO_DE_LOTE', :P, $$select public.anular_egreso(13, 'Motivo válido')$$, 'EGRESO_DE_LOTE');
select pg_temp.probar('EA-A5e. Inexistente: EGRESO_NO_EXISTE', :P, $$select public.anular_egreso(99999, 'Motivo válido')$$, 'EGRESO_NO_EXISTE');
select pg_temp.probar('EA-A6a. Analista sin aprobador: SIN_PERMISO', :B, $$select public.anular_egreso(7, 'Motivo válido')$$, 'SIN_PERMISO');
select pg_temp.probar('EA-A6b. Maestros: SIN_PERMISO', :M, $$select public.anular_egreso(7, 'Motivo válido')$$, 'SIN_PERMISO');
select pg_temp.probar('EA-A6c. Inactivo: SIN_PERMISO', :I, $$select public.anular_egreso(7, 'Motivo válido')$$, 'SIN_PERMISO');
select pg_temp.probar('EA-A6d. Anon no ejecuta anular_egreso', null, $$set local role anon; select public.anular_egreso(7, 'Motivo válido')$$, 'permission denied');
select pg_temp.afirmar('EA-A6e. Los intentos fallidos no anularon nada: E-00007 sigue aprobado', null, $$select estado = 'aprobado' from egresos where id = 7$$);
select pg_temp.probar('EA-A6f. Usuario analista y aprobador anula el que él mismo aprobó (E-00015)', :X, $$select public.anular_egreso(15, 'Error propio de captura')$$, 'OK');
select pg_temp.afirmar('EA-A6g. La bitácora marca autoaprobado = true y no bajo umbral', null,
  $$select exists (select 1 from bitacora b where b.accion = 'Anular egreso' and b.registro = 'E-00015'
                    and (b.datos ->> 'autoaprobado')::boolean and not (b.datos ->> 'bajo_umbral')::boolean)$$);
select pg_temp.probar('EA-A7a. Memo: licencias del contrato 1 antes de anular el aprobado automático', :B, $$select pg_temp.foto('u_antes')$$, 'OK');
select pg_temp.probar('EA-A7b. El aprobador anula E-00009 (aprobado automáticamente bajo el umbral, aprobado_por nulo)', :P,
  $$select public.anular_egreso(9, 'Error de monto en el banco')$$, 'OK');
select pg_temp.afirmar('EA-A7c. La bitácora marca bajo_umbral = true y autoaprobado = false; el vínculo anterior era CTR-001', null,
  $$select exists (select 1 from bitacora b where b.accion = 'Anular egreso' and b.registro = 'E-00009'
                    and (b.datos ->> 'bajo_umbral')::boolean and not (b.datos ->> 'autoaprobado')::boolean
                    and b.datos ->> 'vinculo_anterior' = 'CTR-001' and b.datos -> 'aprobado_por' = 'null'::jsonb
                    and (b.datos -> 'vinculo_anterior_ids' ->> 'contrato')::bigint = 1 and (b.datos -> 'vinculo_anterior_ids' ->> 'cliente')::bigint = 1)$$);
select pg_temp.probar('EA-A7d. Memo: licencias del contrato 1 después', :B, $$select pg_temp.foto('u_despues')$$, 'OK');
select pg_temp.afirmar('EA-A7e. v_reporte_contratos_mes (licencias) baja $50 y el contrato 1 pierde ese egreso', null,
  $$select (select v from memo where k = 'u_antes.contratos') - (select v from memo where k = 'u_despues.contratos') = 50
      and not exists (select 1 from egresos where contrato_id = 1)$$);

select pg_temp.probar('EA-A8a. vincular_egreso sobre un anulado: EGRESO_ANULADO', :B, $$select public.vincular_egreso(10, '{"modo":"ninguno"}'::jsonb)$$, 'EGRESO_ANULADO');
select pg_temp.probar('EA-A8b. aprobar_egreso sobre un anulado: EGRESO_NO_PENDIENTE', :P, $$select public.aprobar_egreso(10)$$, 'EGRESO_NO_PENDIENTE');
select pg_temp.probar('EA-A8c. rechazar_egreso sobre un anulado: EGRESO_NO_PENDIENTE', :P, $$select public.rechazar_egreso(10, 'Motivo válido')$$, 'EGRESO_NO_PENDIENTE');
select pg_temp.probar('EA-A8d. vincular_egreso sobre un aprobado sigue funcionando (vínculo nuevo al contrato 1)', :B,
  $$select public.vincular_egreso(7, '{"modo":"referencia","cliente_id":1,"contrato_id":1}'::jsonb)$$, 'OK');
select pg_temp.probar('EA-A8e. vincular_egreso sobre un rechazado sigue dando EGRESO_RECHAZADO', :B, $$select public.vincular_egreso(8, '{"modo":"ninguno"}'::jsonb)$$, 'EGRESO_RECHAZADO');
select pg_temp.probar('EA-A8f. vincular_egreso sobre un histórico sigue dando EGRESO_HISTORICO', :B, $$select public.vincular_egreso(11, '{"modo":"ninguno"}'::jsonb)$$, 'EGRESO_HISTORICO');

select pg_temp.probar('EA-A9a. Como dueño: anulado sin motivo → egresos_anulado_motivo', null,
  $$update egresos set estado = 'anulado', anulado_en = now() where id = 7$$, 'egresos_anulado_motivo');
select pg_temp.probar('EA-A9b. Como dueño: anulado con motivo y sin anulado_en → egresos_anulado_en', null,
  $$update egresos set estado = 'anulado', motivo_anulacion = 'Motivo largo' where id = 7$$, 'egresos_anulado_en');
select pg_temp.probar('EA-A9c. Como dueño: motivo de anulación en un aprobado → egresos_anulado_motivo', null,
  $$update egresos set motivo_anulacion = 'Motivo largo' where id = 7$$, 'egresos_anulado_motivo');
select pg_temp.probar('EA-A9d. Como dueño: motivo de solo espacios en un anulado → egresos_anulado_motivo', null,
  $$update egresos set estado = 'anulado', motivo_anulacion = '   ', anulado_en = now() where id = 7$$, 'egresos_anulado_motivo');
select pg_temp.probar('EA-A9e. Como dueño: estado «otro» → egresos_estado_valido', null, $$update egresos set estado = 'otro' where id = 7$$, 'egresos_estado_valido');
select pg_temp.afirmar('EA-A9f. Los checks no dejaron cambios: E-00007 sigue aprobado', null, $$select estado = 'aprobado' and motivo_anulacion is null from egresos where id = 7$$);
select pg_temp.probar('EA-A9g. Authenticated no puede escribir directo en egresos (update)', :P, $$update egresos set estado = 'anulado' where id = 7$$, 'permission denied');

-- EA-A10. Cerrar un mes con un anulado: no bloquea, se congela y sigue anulado al reabrir
select pg_temp.probar('EA-A10a. Aprobador anula E-00001 (M2, vinculado a 2001-1)', :P, $$select public.anular_egreso(1, 'Cargo duplicado')$$, 'OK');
select pg_temp.afirmar('EA-A10b. El mes M2 no tiene bloqueos ni observaciones por el anulado (directos sin vínculo = 0)', :B,
  $$select bloqueos = 0 and observaciones = 0 and directos_sin_vinculo_n = 0 from v_estado_cierre where mes = pg_temp.mes(2)$$);
select pg_temp.afirmar('EA-A10c. v_resultado_mes de M2 ya no cuenta el anulado (costo directo = 0)', :B,
  $$select coalesce(costo_directo, 0) = 0 from v_resultado_mes where mes = pg_temp.mes(2)$$);
select pg_temp.probar('EA-A10d. El usuario de cierre cierra M2', :G, $$select public.cerrar_mes(pg_temp.ym(2))$$, 'OK');
select pg_temp.afirmar('EA-A10e. M2 cerrado: el anulado se congeló (naturaleza_cierre) y v_resultado_mes de M2 no lo cuenta', :B,
  $$select (select estado from periodos where mes = pg_temp.mes(2)) = 'cerrado'
      and (select estado = 'anulado' and naturaleza_cierre is not null from egresos where id = 1)
      and coalesce((select costo_directo from v_resultado_mes where mes = pg_temp.mes(2)), 0) = 0$$);
select pg_temp.probar('EA-A10f. Aprobado de M2 ya cerrado: MES_CERRADO al anular', :P, $$select public.anular_egreso(2, 'Motivo válido')$$, 'MES_CERRADO');
select pg_temp.probar('EA-A10g. Se reabre M2', :G, $$select public.reabrir_mes(pg_temp.ym(2), 'Motivo suficiente')$$, 'OK');
select pg_temp.probar('EA-A10h. Se vuelve a cerrar M2', :G, $$select public.cerrar_mes(pg_temp.ym(2))$$, 'OK');
select pg_temp.afirmar('EA-A10i. Tras reabrir y volver a cerrar sigue anulado, con su motivo', null,
  $$select estado = 'anulado' and motivo_anulacion = 'Cargo duplicado' and factura_linea_id is null from egresos where id = 1$$);

\o
\pset footer off
select n, case when ok then '✅' else '❌' end as r, caso, case when ok then '' else obtenido end as detalle from resultados order by n;
select count(*) filter (where ok) || ' de ' || count(*) || ' ✅' as resumen from resultados;
