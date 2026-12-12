-- Prueba de la migración 013 (limpieza de alcance X1 a X10, HU-limpieza-alcance). Se ejecuta sobre una BASE NUEVA con stub_supabase.sql + 001 a 012 aplicadas (SIN la 013), desde la RAÍZ del repositorio (usa \i con ruta relativa y lanza psql hijos con las variables PG* y DBNAME de esta sesión):
--   psql -d <base> -f supabase/tests/humo_limpieza_alcance.sql
-- Siembra datos representativos (un usuario por rol viejo, facturas, egresos vinculados a líneas en un mes cerrado y en uno
-- abierto, tickets con cobro congelado, un excedente, un control de migración y un técnico con costo calculado 34.70), toma
-- una foto del estado de resultados, de las definiciones de la base (funciones, vistas, columnas, restricciones, índices,
-- políticas, triggers) y del costo hora, prueba que la 013 aborta sin dejar nada a medias si hay una factura borrador o
-- un cliente unificado, aplica la 013 con \i y comprueba datos, esquema, permisos y RPC. Al final aplica la bajada
-- (supabase/rollback/20261211120000_limpieza_alcance.down.sql), compara con la foto y reaplica la 013.
-- Los meses son relativos al mes en curso (M0 = mes en curso, M1 = mes pasado, M2 = hace dos meses), así que el humo no
-- depende de la fecha en que se corre. Todos los casos deben dar ✅.
\set QUIET on
\pset tuples_only off

-- ---------- Ayudas de fechas (antes de la semilla) ----------
create function pg_temp.hoy() returns date language sql as $f$ select (now() at time zone 'America/New_York')::date $f$;
-- Primer día del mes k meses antes del mes en curso (k = 0 es el mes en curso).
create function pg_temp.mes(k int) returns date language sql as
  $f$ select (date_trunc('month', pg_temp.hoy()::timestamp) - make_interval(months => k))::date $f$;
create function pg_temp.ym(k int) returns text language sql as $f$ select to_char(pg_temp.mes(k), 'YYYY-MM') $f$;
create function pg_temp.dia(k int, n int) returns date language sql as $f$ select pg_temp.mes(k) + (n - 1) $f$;
-- Id de usuario de prueba a partir de su sufijo hexadecimal de dos dígitos.
create function pg_temp.uid(n text) returns text language sql as $f$ select '00000000-0000-0000-0000-0000000000' || n $f$;
grant execute on function pg_temp.hoy(), pg_temp.mes(int), pg_temp.ym(int), pg_temp.dia(int, int), pg_temp.uid(text) to public;

-- ---------- Datos semilla, como el script de migración ----------
-- Usuarios: 0a admin · 0b analista · 0c aprobador · 0d cierre · 0e maestros · 0f gerencia · 10 analista+aprobador · 11 inactivo
set sifi.migracion = 'on';
insert into auth.users (id) values
  (pg_temp.uid('0a')::uuid),(pg_temp.uid('0b')::uuid),(pg_temp.uid('0c')::uuid),(pg_temp.uid('0d')::uuid),
  (pg_temp.uid('0e')::uuid),(pg_temp.uid('0f')::uuid),(pg_temp.uid('10')::uuid),(pg_temp.uid('11')::uuid);
insert into perfiles (id, nombre) values
  (pg_temp.uid('0a')::uuid,'Admin'),(pg_temp.uid('0b')::uuid,'Analista'),(pg_temp.uid('0c')::uuid,'Aprobador'),
  (pg_temp.uid('0d')::uuid,'Cierre'),(pg_temp.uid('0e')::uuid,'Maestros'),(pg_temp.uid('0f')::uuid,'Gerencia'),
  (pg_temp.uid('10')::uuid,'Analista y Aprobador'),(pg_temp.uid('11')::uuid,'Inactivo');
insert into usuario_roles (usuario_id, rol) values
  (pg_temp.uid('0a')::uuid,'admin'),(pg_temp.uid('0b')::uuid,'analista'),(pg_temp.uid('0c')::uuid,'aprobador'),
  (pg_temp.uid('0d')::uuid,'cierre'),(pg_temp.uid('0e')::uuid,'maestros'),(pg_temp.uid('0f')::uuid,'gerencia'),
  (pg_temp.uid('10')::uuid,'analista'),(pg_temp.uid('10')::uuid,'aprobador'),(pg_temp.uid('11')::uuid,'analista');
update perfiles set activo = false where nombre = 'Inactivo';

insert into servicios (codigo, nombre, unidad, precio_ref) values
  ('MI:HD:LA','Help desk','Hora',65),('BI:OS:LA','Visita en sitio','Hora',150);
-- Técnicos: 1 planilla con horas (Carlos: (4200 × 1.22 + 150) / 152 = 34.70), 2 planilla sin horas, 3 subcontratado
insert into tecnicos (nombre, puesto, tipo, pago, cargas_pct, otros, horas_productivas) values
  ('Carlos Medina','Soporte','planilla',4200,22,150,152),
  ('Planilla Sin Horas','Soporte','planilla',3000,0,0,null),
  ('Subcontratado','Soporte','subcontratado',0,0,0,null);
-- Clientes: 1 con contrato, 2 con proyecto, 3 a demanda, 4 unificado en el 3
insert into clientes (nombre) values ('Cliente Contrato SA'),('Cliente Proyecto SA'),('Cliente Demanda SA');
insert into clientes (nombre, estado, unificado_en) values ('Cliente Origen','inactivo',3);
-- Contratos del cliente 1: CTR-001 con bolsa de 10 h y tarifa extra de 70; CTR-002 sin bolsa
insert into contratos (cliente_id, servicio_codigo, inicio, fin, fee, horas_incluidas, tarifa_extra) values
  (1,'MI:HD:LA','2026-01-01','2027-12-31',1850,10,70);
insert into contratos (cliente_id, servicio_codigo, inicio, fin, fee) values (1,'BI:OS:LA','2026-01-01','2027-12-31',100);
insert into proyectos (cliente_id, nombre, inicio, estado, venta_presup) values (2,'Proyecto X','2026-01-01','en_curso',5000);
insert into categorias_gasto (categoria, subcategoria, naturaleza, grupo) values
  ('Gastos de Proyectos','Licencias','directo','licencias'),
  ('Gastos Administrativos','Renta','general',null);
insert into proveedores (nombre) values ('Prov Uno');
insert into migracion_controles (clave, orden, grupo, descripcion, tipo, valor_fuente) values
  ('facturas_n', 1, 'facturas', 'Facturas de la fuente', 'conteo', 6);

-- Facturas emitidas. M2: 3001 (contrato), 3002 (proyecto), 3003 (a demanda). M1: 3004 (contrato), 3005 (proyecto), 3006 (a demanda).
insert into facturas (num, fecha, cliente_id, contrato_id, proyecto_id, estado, origen, emitida_en) values
  (3001, pg_temp.dia(2,10), 1, 1, null, 'emitida', 'sistema', now()),
  (3002, pg_temp.dia(2,11), 2, null, 1, 'emitida', 'sistema', now()),
  (3003, pg_temp.dia(2,12), 3, null, null, 'emitida', 'sistema', now()),
  (3004, pg_temp.dia(1,5), 1, 1, null, 'emitida', 'sistema', now()),
  (3005, pg_temp.dia(1,6), 2, null, 1, 'emitida', 'sistema', now()),
  (3006, pg_temp.dia(1,7), 3, null, null, 'emitida', 'sistema', now());
-- Una factura borrador (la 013 debe abortar mientras exista)
insert into facturas (num, fecha, cliente_id, estado, origen) values (3099, pg_temp.dia(0,1), 3, 'borrador', 'sistema');
insert into factura_lineas (factura_id, n, servicio_codigo, descripcion, cantidad, precio)
select f.id, 1, v.serv, 'Servicio ' || v.num, 1, v.precio
from (values (3001, 'MI:HD:LA', 1850), (3002, 'BI:OS:LA', 5000), (3003, 'BI:OS:LA', 150),
             (3004, 'MI:HD:LA', 1850), (3005, 'BI:OS:LA', 300), (3006, 'BI:OS:LA', 150), (3099, 'BI:OS:LA', 10))
     as v(num, serv, precio)
join facturas f on f.num = v.num;

create function pg_temp.linea(p_num int) returns bigint language sql as
  $f$ select fl.id from public.factura_lineas fl join public.facturas f on f.id = fl.factura_id where f.num = p_num and fl.n = 1 $f$;
grant execute on function pg_temp.linea(int) to public;

-- Egresos vinculados a líneas (E1 a E4 en M2, E6 y E7 en M1), uno rechazado (E4), un general (E5), un directo sin vínculo (E8)
insert into egresos (fecha, proveedor, proveedor_id, descripcion, monto, subcategoria_id, factura_linea_id, estado, origen, aprobado_en) values
  (pg_temp.dia(2,13), 'Prov Uno', 1, 'E1', 200, 1, pg_temp.linea(3001), 'aprobado', 'sistema', now()),
  (pg_temp.dia(2,14), 'Prov Uno', 1, 'E2', 150, 1, pg_temp.linea(3002), 'aprobado', 'sistema', now()),
  (pg_temp.dia(2,15), 'Prov Uno', 1, 'E3', 100, 1, pg_temp.linea(3003), 'aprobado', 'sistema', now());
insert into egresos (fecha, proveedor, proveedor_id, descripcion, monto, subcategoria_id, factura_linea_id, estado, motivo_rechazo, origen) values
  (pg_temp.dia(2,16), 'Prov Uno', 1, 'E4', 80, 1, pg_temp.linea(3001), 'rechazado', 'No corresponde', 'sistema');
insert into egresos (fecha, proveedor, proveedor_id, descripcion, monto, subcategoria_id, estado, origen, aprobado_en) values
  (pg_temp.dia(2,17), 'Prov Uno', 1, 'E5', 300, 2, 'aprobado', 'sistema', now());
insert into egresos (fecha, proveedor, proveedor_id, descripcion, monto, subcategoria_id, factura_linea_id, estado, origen, aprobado_en) values
  (pg_temp.dia(1,12), 'Prov Uno', 1, 'E6', 120, 1, pg_temp.linea(3004), 'aprobado', 'sistema', now()),
  (pg_temp.dia(1,13), 'Prov Uno', 1, 'E7', 90, 1, pg_temp.linea(3006), 'aprobado', 'sistema', now());
insert into egresos (fecha, proveedor, proveedor_id, descripcion, monto, subcategoria_id, estado, origen, aprobado_en) values
  (pg_temp.dia(1,14), 'Prov Uno', 1, 'E8', 60, 1, 'aprobado', 'sistema', now());
-- Un egreso anulado (sin vínculo)
insert into egresos (fecha, proveedor, proveedor_id, descripcion, monto, subcategoria_id, estado, origen, aprobado_en, motivo_anulacion, anulado_en) values
  (pg_temp.dia(1,15), 'Prov Uno', 1, 'E9', 40, 1, 'anulado', 'sistema', now(), 'Registro duplicado', now());
-- M0: tres pendientes (aprobar, rechazar, eliminar) y un aprobado (anular)
insert into egresos (fecha, proveedor, proveedor_id, descripcion, monto, subcategoria_id, estado, origen) values
  (pg_temp.dia(0,1), 'Prov Uno', 1, 'E10', 1500, 1, 'pendiente', 'sistema'),
  (pg_temp.dia(0,1), 'Prov Uno', 1, 'E12', 1600, 1, 'pendiente', 'sistema'),
  (pg_temp.dia(0,1), 'Prov Uno', 1, 'E13', 1700, 1, 'pendiente', 'sistema');
insert into egresos (fecha, proveedor, proveedor_id, descripcion, monto, subcategoria_id, estado, origen, aprobado_en) values
  (pg_temp.dia(0,1), 'Prov Uno', 1, 'E11', 50, 1, 'aprobado', 'sistema', now());
-- M2 se cierra con su naturaleza congelada (como lo deja el cierre)
update egresos e set naturaleza_cierre = cg.naturaleza, grupo_cierre = cg.grupo
  from categorias_gasto cg where cg.id = e.subcategoria_id and e.mes = pg_temp.mes(2);

-- Tickets. M2 con el cobro y el costo congelados; M1 sin congelar
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, contrato_id, servicio_codigo, horas, ajuste, descripcion,
                     factura_linea_id, horas_cobrar_cierre, tarifa_cierre, costo_hora_cierre) values
  ('T-001', pg_temp.dia(2,10), 'ninjaone', 1, 1, 1, 'MI:HD:LA', 3, 4, 'Ticket M2 contrato', pg_temp.linea(3001), 4, 70, 34.70);
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, proyecto_id, servicio_codigo, horas, descripcion,
                     horas_cobrar_cierre, tarifa_cierre, costo_hora_cierre) values
  ('T-002', pg_temp.dia(2,11), 'proyecto', 3, 2, 1, 'BI:OS:LA', 2, 'Ticket M2 proyecto', 2, 65, 0);
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, contrato_id, servicio_codigo, horas, ajuste, descripcion, factura_linea_id) values
  ('T-003', pg_temp.dia(1,8), 'ninjaone', 1, 1, 1, 'MI:HD:LA', 2, 3, 'Ticket M1 contrato', pg_temp.linea(3004));
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, servicio_codigo, horas, descripcion) values
  ('T-004', pg_temp.dia(1,9), 'ninjaone', 2, 3, 'MI:HD:LA', 1.5, 'Ticket M1 a demanda');
-- Un excedente facturado de M1 (cuenta el mes de la factura 3004)
insert into excedentes_facturados (contrato_id, mes, factura_id) select 1, pg_temp.mes(1), f.id from facturas f where f.num = 3004;
-- M2 cerrado, como lo deja la migración (después de los movimientos)
insert into periodos (mes, estado, cerrado_en, justificacion) values (pg_temp.mes(2), 'cerrado', now(), 'Migración QuickBooks');
reset sifi.migracion;

-- ---------- Tabla de resultados y ayudas ----------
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

-- Ejecuta una consulta que devuelve el texto de las diferencias; el caso pasa si está vacío.
create function pg_temp.sin_dif(caso text, consulta text) returns void language plpgsql as $f$
declare got text;
begin
  execute consulta into got;
  insert into resultados (caso, ok, obtenido) values (caso, coalesce(got, '') = '', left(coalesce(got, ''), 600));
end $f$;

-- Resultado de una sentencia sin dejar sus efectos: 'OK' o el mensaje del error (como el usuario indicado, si se da).
create function pg_temp.intentar(sql text) returns text language plpgsql as $f$
begin
  execute sql;
  raise exception 'FIN_OK';
exception when others then
  return case when sqlerrm = 'FIN_OK' then 'OK' else sqlerrm end;
end $f$;

create function pg_temp.hay_col(t text, c text) returns boolean language sql as
  $f$ select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name = c) $f$;
create function pg_temp.hay_fn(n text) returns boolean language sql as
  $f$ select exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname in ('public', 'interno') and p.proname = n) $f$;
create function pg_temp.roles_de(u text) returns text language sql as
  $f$ select coalesce(string_agg(rol, ',' order by rol), '') from public.usuario_roles where usuario_id = u::uuid $f$;
grant execute on function pg_temp.hay_col(text, text), pg_temp.hay_fn(text), pg_temp.roles_de(text) to public;

-- Constructores de documentos (JSON) para las llamadas a la carga de QuickBooks.
create function pg_temp.lin(serv text, descr text, cant numeric, precio numeric) returns jsonb language sql as
  $f$ select jsonb_build_object('servicio_codigo', serv, 'descripcion', descr, 'cantidad', cant, 'precio', precio,
                                'monto', round(cant * precio, 2)) $f$;
create function pg_temp.doc(tipo text, accion text, num int, fecha date, cliente bigint, lineas jsonb, extra jsonb default '{}') returns jsonb language sql as
  $f$ select jsonb_build_object('tipo', tipo, 'accion', accion, 'num', num, 'fecha', fecha, 'cliente_id', cliente, 'lineas', lineas) || extra $f$;
create function pg_temp.lote(archivo text default 'qb.csv', extra jsonb default '{}') returns jsonb language sql as
  $f$ select jsonb_build_object('archivo', archivo, 'hash', repeat('a', 64), 'periodo_reporte', 'Periodo de prueba',
                                'base', 'accrual', 'filas', 1, 'rechazadas', 0) || extra $f$;
grant execute on function pg_temp.lin(text, text, numeric, numeric), pg_temp.doc(text, text, int, date, bigint, jsonb, jsonb),
  pg_temp.lote(text, jsonb) to public;

-- Por cada vista: como el usuario activo se puede leer y como el inactivo devuelve 0 filas. Devuelve las que fallan.
create function pg_temp.vistas_fallan(vistas text[], activo text, inactivo text) returns text language plpgsql as $f$
declare v text; n bigint; r text := '';
begin
  foreach v in array vistas loop
    begin
      perform set_config('request.jwt.claim.sub', activo, true);
      execute 'set local role authenticated';
      execute format('select count(*) from public.%I', v) into n;
      perform set_config('request.jwt.claim.sub', inactivo, true);
      execute format('select count(*) from public.%I', v) into n;
      execute 'reset role';
      if n <> 0 then r := r || v || ' (inactivo ve ' || n || ' filas) '; end if;
    exception when others then
      execute 'reset role';
      r := r || v || ' (' || sqlerrm || ') ';
    end;
  end loop;
  return r;
end $f$;

-- Prueba que cada sentencia da SIN_PERMISO para el usuario indicado (todas las RPC protegidas por rol).
create function pg_temp.sin_permiso_todo(prefijo text, como text) returns void language plpgsql as $f$
declare s text; i int := 0;
begin
  foreach s in array array[
    $$select public.registrar_egreso('{"fecha":"2000-01-01","proveedor_id":1,"monto":"1","subcategoria_id":1}'::jsonb, '{"modo":"ninguno"}'::jsonb)$$,
    $$select public.aprobar_egreso(1)$$,
    $$select public.rechazar_egreso(1, 'Motivo de rechazo')$$,
    $$select public.vincular_egreso(1, '{"modo":"ninguno"}'::jsonb)$$,
    $$select public.eliminar_egreso(1)$$,
    $$select public.anular_egreso(1, 'Motivo de anulación')$$,
    $$select public.cerrar_mes('2000-01', null)$$,
    $$select public.reabrir_mes('2000-01', 'Motivo de reapertura')$$,
    $$select public.contabilizar_lote_facturas('{}'::jsonb, '[]'::jsonb, '{}'::jsonb)$$,
    $$select public.revertir_lote(1, 'Motivo de reversión')$$,
    $$select public.guardar_cliente(null, '{"nombre":"Cliente Sin Permiso"}'::jsonb)$$,
    $$select public.eliminar_maestro('cliente', '1')$$
  ] loop
    i := i + 1;
    perform pg_temp.probar(prefijo || '.' || i || ' ' || left(s, 40), como, s, 'SIN_PERMISO');
  end loop;
end $f$;

-- ---------- Fotos antes de la 013 ----------
-- Estado de resultados por mes, costo hora calculado, naturaleza congelada de M2 y resultado del alias duplicado.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
create temp table foto_res as select * from v_resultado_mes;
create temp table foto_costo as select id, tipo, costo_hora from v_costo_hora;
create temp table foto_cierre as select id, naturaleza_cierre, grupo_cierre from egresos where mes = pg_temp.mes(2);
create temp table memo (k text primary key, v text);
insert into memo values
  ('alias_igual_a_otro_cliente', pg_temp.intentar($$insert into cliente_alias (cliente_id, alias) values (1, 'Cliente Proyecto SA')$$));
reset request.jwt.claim.sub;
grant all on foto_res, foto_costo, foto_cierre, memo to public;

-- Foto de las definiciones de la base (para comparar después de la bajada)
create temp table snap_fn as
  select p.oid::regprocedure::text as clave, pg_get_functiondef(p.oid) as def,
         has_function_privilege('anon', p.oid, 'execute') as anon, has_function_privilege('authenticated', p.oid, 'execute') as aut
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'interno');
create temp table snap_vw as
  select c.relname::text as clave, pg_get_viewdef(c.oid) as def,
         (select string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' order by a.attname)
            from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as cols,
         has_table_privilege('anon', c.oid, 'select') as anon, has_table_privilege('authenticated', c.oid, 'select') as aut
    from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'v';
create temp table snap_col as
  select c.relname::text as tabla, a.attname::text as col, format_type(a.atttypid, a.atttypmod) as tipo, a.attnotnull as nn,
         pg_get_expr(d.adbin, d.adrelid) as def
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    left join pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum
   where n.nspname = 'public' and c.relkind = 'r';
create temp table snap_con as
  select c.conrelid::regclass::text as tabla, c.contype::text as tipo, pg_get_constraintdef(c.oid) as def
    from pg_constraint c join pg_namespace n on n.oid = c.connamespace where n.nspname = 'public';
create temp table snap_idx as select i.tablename::text as tabla, i.indexdef as def from pg_indexes i where i.schemaname = 'public';
create temp table snap_pol as
  select p.tablename::text as tabla, p.policyname::text as nombre, p.cmd::text, p.roles::text, p.qual, p.with_check from pg_policies p where p.schemaname = 'public';
create temp table snap_trg as
  select t.tgrelid::regclass::text as tabla, t.tgname::text as nombre, t.tgenabled::text as estado, pg_get_triggerdef(t.oid) as def
    from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
   where not t.tgisinternal and n.nspname = 'public';
create temp table snap_gr as
  select g.table_name::text as tabla, g.grantee::text, g.privilege_type::text from information_schema.role_table_grants g
   where g.table_schema = 'public' and g.grantee in ('anon', 'authenticated');
create temp table snap_gc as
  select g.table_name::text as tabla, g.column_name::text as col, g.grantee::text, g.privilege_type::text from information_schema.column_privileges g
   where g.table_schema = 'public' and g.grantee in ('anon', 'authenticated');
grant all on snap_fn, snap_vw, snap_col, snap_con, snap_idx, snap_pol, snap_trg, snap_gr, snap_gc to public;

\o /dev/null
-- ---------- Abortos: la 013 no deja nada a medias ----------
\setenv HUMO_BASE :DBNAME
-- Intento 1: con una factura borrador
\set cod1 `psql -X -q -d "$HUMO_BASE" -v ON_ERROR_STOP=1 -f supabase/migrations/20261211120000_limpieza_alcance.sql >/dev/null 2>&1; echo $?`
\set msg1 `psql -X -q -d "$HUMO_BASE" -v ON_ERROR_STOP=1 -f supabase/migrations/20261211120000_limpieza_alcance.sql 2>&1 | grep -c 'LIMPIEZA_FACTURAS_NO_EMITIDAS'`
select pg_temp.afirmar('L1a. Con una factura borrador la 013 aborta (psql sale con error)', null, 'select ' || :cod1 || ' <> 0');
select pg_temp.afirmar('L1b. El aborto avisa LIMPIEZA_FACTURAS_NO_EMITIDAS', null, 'select ' || :msg1 || ' > 0');
select pg_temp.afirmar('L1c. El aborto no dejó nada: sin esquema respaldo_013, columnas y tablas intactas, trigger habilitado, roles viejos', null,
  $$select to_regnamespace('respaldo_013') is null
      and pg_temp.hay_col('egresos', 'factura_linea_id') and pg_temp.hay_col('tecnicos', 'pago') and not pg_temp.hay_col('tecnicos', 'costo_hora')
      and to_regclass('public.excedentes_facturados') is not null and to_regclass('public.v_costo_hora') is not null
      and (select tgenabled = 'O' from pg_trigger where tgname = 'egresos_mes_abierto' and tgrelid = 'public.egresos'::regclass)
      and (select count(*) from egresos where factura_linea_id is not null) = 6
      and pg_temp.roles_de(pg_temp.uid('0d')) = 'cierre'$$);
-- Se corrige la semilla (se borra el borrador) y se prueba el segundo aborto
set sifi.migracion = 'on';
delete from facturas where num = 3099;
reset sifi.migracion;
\set cod2 `psql -X -q -d "$HUMO_BASE" -v ON_ERROR_STOP=1 -f supabase/migrations/20261211120000_limpieza_alcance.sql >/dev/null 2>&1; echo $?`
\set msg2 `psql -X -q -d "$HUMO_BASE" -v ON_ERROR_STOP=1 -f supabase/migrations/20261211120000_limpieza_alcance.sql 2>&1 | grep -c 'LIMPIEZA_CLIENTES_UNIFICADOS'`
select pg_temp.afirmar('L2a. Con un cliente unificado la 013 aborta (psql sale con error)', null, 'select ' || :cod2 || ' <> 0');
select pg_temp.afirmar('L2b. El aborto avisa LIMPIEZA_CLIENTES_UNIFICADOS', null, 'select ' || :msg2 || ' > 0');
select pg_temp.afirmar('L2c. El aborto no dejó nada: sin esquema respaldo_013 y la columna unificado_en sigue', null,
  $$select to_regnamespace('respaldo_013') is null and pg_temp.hay_col('clientes', 'unificado_en')
      and (select count(*) from egresos where factura_linea_id is not null) = 6$$);
-- Se corrige el cliente y se aplica la 013 de verdad
set sifi.migracion = 'on';
update clientes set unificado_en = null where id = 4;
reset sifi.migracion;
\i supabase/migrations/20261211120000_limpieza_alcance.sql
\o

-- Usuarios nuevos de los roles nuevos (después de la 013): 12 operaciones · 13 consulta
set sifi.migracion = 'on';
insert into auth.users (id) values (pg_temp.uid('12')::uuid), (pg_temp.uid('13')::uuid);
insert into perfiles (id, nombre) values (pg_temp.uid('12')::uuid, 'Operaciones'), (pg_temp.uid('13')::uuid, 'Consulta');
insert into usuario_roles (usuario_id, rol) values (pg_temp.uid('12')::uuid, 'operaciones'), (pg_temp.uid('13')::uuid, 'consulta');
reset sifi.migracion;

\o /dev/null
-- ---------- X5: el vínculo a línea pasa a cliente y referencia ----------
select pg_temp.afirmar('L10. egresos ya no tiene factura_linea_id', null,
  $$select not pg_temp.hay_col('egresos', 'factura_linea_id')$$);
select pg_temp.afirmar('L11. Cada egreso con línea tiene ahora cliente, contrato y proyecto de su factura (también los de M2 cerrado y el rechazado)', null,
  $$select count(*) = 6 and count(*) filter (where e.mes = pg_temp.mes(2)) = 4
       and bool_and(e.cliente_id = f.cliente_id and e.contrato_id is not distinct from f.contrato_id and e.proyecto_id is not distinct from f.proyecto_id)
       and bool_or(e.estado = 'rechazado')
      from respaldo_013.egresos_vinculo r
      join egresos e on e.id = r.id
      join factura_lineas fl on fl.id = r.factura_linea_id
      join facturas f on f.id = fl.factura_id$$);
select pg_temp.afirmar('L11b. El egreso de la factura a demanda queda solo con cliente (sin contrato ni proyecto)', null,
  $$select (select count(*) from egresos where descripcion in ('E3', 'E7') and cliente_id = 3 and contrato_id is null and proyecto_id is null) = 2$$);
select pg_temp.afirmar('L12. naturaleza_cierre y grupo_cierre de M2 no cambiaron y el mes sigue cerrado', null,
  $$select (select count(*) from foto_cierre) = 5
      and not exists (select 1 from egresos e join foto_cierre f using (id)
                       where e.naturaleza_cierre is distinct from f.naturaleza_cierre or e.grupo_cierre is distinct from f.grupo_cierre)
      and (select estado from periodos where mes = pg_temp.mes(2)) = 'cerrado'$$);
select pg_temp.afirmar('L13. Los triggers de mes cerrado de egresos y tickets quedaron habilitados', null,
  $$select (select tgenabled = 'O' from pg_trigger where tgname = 'egresos_mes_abierto' and tgrelid = 'public.egresos'::regclass)
      and (select tgenabled = 'O' from pg_trigger where tgname = 'tickets_mes_abierto' and tgrelid = 'public.tickets'::regclass)$$);
select pg_temp.afirmar('L14. respaldo_013.egresos_vinculo conserva los 6 vínculos originales', null,
  $$select count(*) = 6 and count(*) filter (where factura_linea_id is not null) = 6 from respaldo_013.egresos_vinculo$$);
select pg_temp.afirmar('L15. La bitácora de X5 dice 6 egresos, 4 en meses cerrados, con origen migración', null,
  $$select exists (select 1 from bitacora where accion = 'Limpieza de alcance' and datos ->> 'item' = 'X5'
                     and (datos ->> 'egresos')::int = 6 and (datos ->> 'en_meses_cerrados')::int = 4
                     and origen = 'migracion' and usuario_id is null)$$);
select pg_temp.afirmar('L16. Hay 4 entradas «Limpieza de alcance» en la bitácora (X5, X9, X10 y el resto)', null,
  $$select count(*) = 4 from bitacora where accion = 'Limpieza de alcance'$$);
select pg_temp.afirmar('L17. La sesión de la 013 no dejó sifi.migracion activo (set local)', null,
  $$select coalesce(current_setting('sifi.migracion', true), '') <> 'on'$$);

-- ---------- Invariante: el estado de resultados no cambia ----------
select pg_temp.afirmar('L20. v_resultado_mes después = foto de antes, mes por mes (ingresos, costo directo, mano de obra, generales, no operativo)', pg_temp.uid('0a'),
  $$select not exists (
      select 1 from v_resultado_mes r full join foto_res f using (mes)
       where r.mes is null or f.mes is null
          or row(r.ingresos, r.costo_directo, r.mano_obra, r.generales, r.no_operativo)
             is distinct from row(f.ingresos, f.costo_directo, f.mano_obra, f.generales, f.no_operativo))
     and (select count(*) from foto_res) >= 3$$);
select pg_temp.afirmar('L20b. La mano de obra de M2 y M1 es la de antes (104.10 y 69.40), con costo hora congelado y con el registrado', pg_temp.uid('0a'),
  $$select (select mano_obra from v_resultado_mes where mes = pg_temp.mes(2)) = 104.10
      and (select mano_obra from v_resultado_mes where mes = pg_temp.mes(1)) = 69.40$$);

-- ---------- X10: costo hora registrado ----------
select pg_temp.afirmar('L21. Costo hora: Carlos 34.70, subcontratado 0, planilla sin horas nulo; todos iguales a v_costo_hora de antes', null,
  $$select (select costo_hora from tecnicos where nombre = 'Carlos Medina') = 34.70
      and (select costo_hora from tecnicos where tipo = 'subcontratado') = 0
      and (select costo_hora from tecnicos where nombre = 'Planilla Sin Horas') is null
      and not exists (select 1 from tecnicos t join foto_costo f using (id)
                       where t.costo_hora is distinct from coalesce(f.costo_hora, case when f.tipo = 'subcontratado' then 0 end))$$);
select pg_temp.afirmar('L22. horas_disponibles = las horas_productivas de antes', null,
  $$select not exists (select 1 from tecnicos t join respaldo_013.tecnicos_costo r using (id) where t.horas_disponibles is distinct from r.horas_productivas)
      and (select horas_disponibles from tecnicos where nombre = 'Carlos Medina') = 152$$);
select pg_temp.afirmar('L23. pago, cargas_pct, otros, horas_productivas y v_costo_hora ya no existen', null,
  $$select not pg_temp.hay_col('tecnicos', 'pago') and not pg_temp.hay_col('tecnicos', 'cargas_pct') and not pg_temp.hay_col('tecnicos', 'otros')
      and not pg_temp.hay_col('tecnicos', 'horas_productivas') and to_regclass('public.v_costo_hora') is null$$);
select pg_temp.afirmar('L23b. v_pendientes_inicio cuenta 1 técnico sin costo (la planilla sin costo hora)', pg_temp.uid('0a'),
  $$select tecnicos_sin_costo_n = 1 from v_pendientes_inicio$$);
select pg_temp.afirmar('L23c. La bitácora de X10 dice 1 con costo, 1 sin costo y 1 subcontratado', null,
  $$select exists (select 1 from bitacora where accion = 'Limpieza de alcance' and datos ->> 'item' = 'X10'
                     and (datos ->> 'con_costo')::int = 1 and (datos ->> 'sin_costo')::int = 1 and (datos ->> 'subcontratados')::int = 1)$$);

-- ---------- X9: roles ----------
select pg_temp.afirmar('L30. Mapeo exacto: analista, aprobador, cierre y dos roles → finanzas; maestros y admin → admin; gerencia → gerencia', null,
  $$select pg_temp.roles_de(pg_temp.uid('0a')) = 'admin' and pg_temp.roles_de(pg_temp.uid('0b')) = 'finanzas'
      and pg_temp.roles_de(pg_temp.uid('0c')) = 'finanzas' and pg_temp.roles_de(pg_temp.uid('0d')) = 'finanzas'
      and pg_temp.roles_de(pg_temp.uid('0e')) = 'admin' and pg_temp.roles_de(pg_temp.uid('0f')) = 'gerencia'
      and pg_temp.roles_de(pg_temp.uid('10')) = 'finanzas' and pg_temp.roles_de(pg_temp.uid('11')) = 'finanzas'$$);
select pg_temp.probar('L31. Insertar un rol viejo falla con el check nuevo', null,
  $$insert into usuario_roles (usuario_id, rol) values (pg_temp.uid('0a')::uuid, 'analista')$$, 'usuario_roles_rol_valido');
select pg_temp.afirmar('L32. Barrido: ninguna función ni política usa los roles viejos', null,
  $$select not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                        where n.nspname in ('public', 'interno') and p.prosrc ~ 'tiene_rol\(\s*''(analista|aprobador|cierre|maestros)''')
      and not exists (select 1 from pg_policies where coalesce(qual, '') || coalesce(with_check, '') ~ '(analista|aprobador|cierre|maestros)')$$);
select pg_temp.afirmar('L32b. Barrido: ninguna función conserva columnas, tablas o vistas borradas en su cuerpo', null,
  $$select not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                        where n.nspname in ('public', 'interno')
                          and p.prosrc ~ 'factura_linea_id|unificado_en|horas_cobrar|tarifa_cierre|tarifa_extra|horas_incluidas|excedentes_facturados|migracion_controles|v_costo_hora|v_bolsas_mes|v_horas_a_demanda|horas_productivas|cargas_pct|anulada_en|\mpago\M|\mfraccion\M|\mminimo\M|\majuste\M')$$);
select pg_temp.afirmar('L32c. tiene_algun_rol existe, solo la ejecuta authenticated y reconoce los roles', pg_temp.uid('0b'),
  $$select interno.tiene_algun_rol(array['finanzas', 'admin']) and not interno.tiene_algun_rol(array['admin', 'operaciones'])
      and not has_function_privilege('anon', 'interno.tiene_algun_rol(text[])', 'execute')$$);

select pg_temp.probar('L33a. finanzas registra un egreso', pg_temp.uid('0b'),
  format($$select public.registrar_egreso('{"fecha":"%s","proveedor_id":1,"monto":"20","subcategoria_id":1,"descripcion":"E14"}'::jsonb, '{"modo":"ninguno"}'::jsonb)$$, pg_temp.dia(0,1)), 'OK');
select pg_temp.probar('L33b. finanzas registra un egreso con vínculo a contrato', pg_temp.uid('0b'),
  format($$select public.registrar_egreso('{"fecha":"%s","proveedor_id":1,"monto":"21","subcategoria_id":1,"descripcion":"E15"}'::jsonb,
           '{"modo":"referencia","cliente_id":1,"contrato_id":1}'::jsonb)$$, pg_temp.dia(0,1)), 'OK');
select pg_temp.probar('L33c. El modo factura ya no existe: VINCULO_INVALIDO', pg_temp.uid('0b'),
  format($$select public.registrar_egreso('{"fecha":"%s","proveedor_id":1,"monto":"22","subcategoria_id":1}'::jsonb,
           '{"modo":"factura","factura_num":3001,"linea_n":1}'::jsonb)$$, pg_temp.dia(0,1)), 'VINCULO_INVALIDO');
select pg_temp.afirmar('L33d. Los egresos nuevos quedaron con su vínculo y sin columna de línea', null,
  $$select (select contrato_id from egresos where descripcion = 'E15') = 1 and (select cliente_id from egresos where descripcion = 'E15') = 1
      and (select cliente_id from egresos where descripcion = 'E14') is null$$);
select pg_temp.probar('L33e. finanzas aprueba un egreso pendiente', pg_temp.uid('0b'),
  $$select public.aprobar_egreso((select id from egresos where descripcion = 'E10'))$$, 'OK');
select pg_temp.probar('L33f. finanzas rechaza un egreso pendiente', pg_temp.uid('0c'),
  $$select public.rechazar_egreso((select id from egresos where descripcion = 'E12'), 'Motivo de rechazo')$$, 'OK');
select pg_temp.probar('L33g. finanzas elimina un egreso pendiente', pg_temp.uid('0d'),
  $$select public.eliminar_egreso((select id from egresos where descripcion = 'E13'))$$, 'OK');
select pg_temp.probar('L33h. finanzas anula un egreso aprobado (ya no hay separación con quien registra)', pg_temp.uid('10'),
  $$select public.anular_egreso((select id from egresos where descripcion = 'E11'), 'Motivo de anulación')$$, 'OK');
select pg_temp.probar('L33i. finanzas vincula un directo sin vínculo (corregir vínculo) en M1', pg_temp.uid('0b'),
  $$select public.vincular_egreso((select id from egresos where descripcion = 'E8'), '{"modo":"referencia","cliente_id":1,"contrato_id":1}'::jsonb)$$, 'OK');
select pg_temp.probar('L33j. admin también registra un egreso', pg_temp.uid('0a'),
  format($$select public.registrar_egreso('{"fecha":"%s","proveedor_id":1,"monto":"23","subcategoria_id":2}'::jsonb, '{"modo":"ninguno"}'::jsonb)$$, pg_temp.dia(0,1)), 'OK');
select pg_temp.sin_permiso_todo('L33k. gerencia', pg_temp.uid('0f'));
select pg_temp.sin_permiso_todo('L33l. consulta', pg_temp.uid('13'));
select pg_temp.sin_permiso_todo('L33m. operaciones', pg_temp.uid('12'));
select pg_temp.probar('L33n. finanzas no crea clientes (guardar_cliente)', pg_temp.uid('0b'),
  $$select public.guardar_cliente(null, '{"nombre":"Cliente Finanzas"}'::jsonb)$$, 'SIN_PERMISO');
select pg_temp.probar('L33o. operaciones tampoco registra egresos', pg_temp.uid('12'),
  format($$select public.registrar_egreso('{"fecha":"%s","proveedor_id":1,"monto":"20","subcategoria_id":1}'::jsonb, '{"modo":"ninguno"}'::jsonb)$$, pg_temp.dia(0,1)), 'SIN_PERMISO');

-- RLS de maestros
select pg_temp.probar('L34a. operaciones crea un proyecto', pg_temp.uid('12'),
  $$insert into proyectos (cliente_id, nombre, inicio) values (1, 'Proyecto operaciones', '2026-01-01')$$, 'OK');
select pg_temp.afirmar('L34b. operaciones edita un contrato', pg_temp.uid('12'),
  $$with u as (update contratos set notas = 'editado' where id = 2 returning 1) select count(*) = 1 from u$$);
select pg_temp.probar('L34c. operaciones no crea clientes', pg_temp.uid('12'),
  $$insert into clientes (nombre) values ('Cliente Operaciones')$$, 'row-level security');
select pg_temp.probar('L34d. operaciones no crea servicios', pg_temp.uid('12'),
  $$insert into servicios (codigo, nombre, unidad) values ('AD:AP:LA', 'Desarrollo', 'Hora')$$, 'row-level security');
select pg_temp.afirmar('L34e. finanzas actualiza el costo hora de un técnico', pg_temp.uid('0b'),
  $$with u as (update tecnicos set costo_hora = 36 where nombre = 'Planilla Sin Horas' returning 1) select count(*) = 1 from u$$);
select pg_temp.probar('L34f. finanzas no crea proyectos', pg_temp.uid('0b'),
  $$insert into proyectos (cliente_id, nombre, inicio) values (1, 'Proyecto finanzas', '2026-01-01')$$, 'row-level security');
select pg_temp.afirmar('L34g. finanzas no edita contratos', pg_temp.uid('0b'),
  $$with u as (update contratos set notas = 'x' where id = 2 returning 1) select count(*) = 0 from u$$);
select pg_temp.afirmar('L34h. admin edita los parámetros; finanzas no', pg_temp.uid('0a'),
  $$with u as (update parametros set umbral = 1500 where id = 1 returning 1) select count(*) = 1 from u$$);
select pg_temp.afirmar('L34i. finanzas no edita los parámetros', pg_temp.uid('0b'),
  $$with u as (update parametros set umbral = 1600 where id = 1 returning 1) select count(*) = 0 from u$$);
select pg_temp.probar('L34j. admin crea un proveedor; finanzas no', pg_temp.uid('0a'),
  $$insert into proveedores (nombre) values ('Prov Admin')$$, 'OK');
select pg_temp.probar('L34k. finanzas no crea proveedores', pg_temp.uid('0b'),
  $$insert into proveedores (nombre) values ('Prov Finanzas')$$, 'row-level security');
select pg_temp.probar('L34l. el antiguo rol maestros ya es admin: crea un servicio', pg_temp.uid('0e'),
  $$insert into servicios (codigo, nombre, unidad) values ('AD:AP:LA', 'Desarrollo', 'Hora')$$, 'OK');

select pg_temp.probar('L35a. operaciones elimina un proyecto sin uso', pg_temp.uid('12'),
  $$select public.eliminar_maestro('proyecto', (select id::text from proyectos where nombre = 'Proyecto operaciones'))$$, 'OK');
select pg_temp.probar('L35b. operaciones no elimina clientes', pg_temp.uid('12'),
  $$select public.eliminar_maestro('cliente', '4')$$, 'SIN_PERMISO');
select pg_temp.probar('L35c. operaciones no elimina técnicos', pg_temp.uid('12'),
  $$select public.eliminar_maestro('tecnico', '1')$$, 'SIN_PERMISO');
select pg_temp.probar('L35d. admin elimina un cliente sin uso', pg_temp.uid('0a'),
  $$select public.eliminar_maestro('cliente', '4')$$, 'OK');
select pg_temp.afirmar('L35e. El uso de un cliente ya no cuenta unificaciones y el de un contrato ya no cuenta excedentes', pg_temp.uid('0a'),
  $$select public.uso_maestro('cliente', '1') -> 'referencias' ? 'clientes_unificados' = false
      and public.uso_maestro('contrato', '1') -> 'referencias' ? 'excedentes' = false
      and (public.uso_maestro('cliente', '3') -> 'referencias' ->> 'egresos')::int = 2$$);

-- ---------- X1 ----------
select pg_temp.afirmar('L40. Las RPC de facturación en la app y sus helpers no existen', null,
  $$select not pg_temp.hay_fn('guardar_borrador') and not pg_temp.hay_fn('emitir_factura') and not pg_temp.hay_fn('eliminar_borrador')
      and not pg_temp.hay_fn('anular_factura') and not pg_temp.hay_fn('leer_factura_datos') and not pg_temp.hay_fn('escribir_lineas')$$);
select pg_temp.probar('L41. Insertar una factura borrador falla (facturas_estado_valido)', null,
  format($$insert into facturas (num, fecha, cliente_id, estado) values (3098, '%s', 3, 'borrador')$$, pg_temp.dia(0,1)), 'facturas_estado_valido');
select pg_temp.afirmar('L42. motivo_anulacion y anulada_en no existen; el estado por defecto es emitida', null,
  $$select not pg_temp.hay_col('facturas', 'motivo_anulacion') and not pg_temp.hay_col('facturas', 'anulada_en')
      and (select column_default from information_schema.columns where table_schema = 'public' and table_name = 'facturas' and column_name = 'estado') like '%emitida%'
      and to_regclass('public.facturas_borrador_idx') is null$$);
select pg_temp.afirmar('L42b. v_facturas_listado y v_factura_lineas leen como usuario activo', pg_temp.uid('0f'),
  $$select (select count(*) from v_facturas_listado) = 6 and (select total from v_facturas_listado where num = 3001) = 1850
      and (select count(*) from v_factura_lineas) = 6
      and not exists (select 1 from information_schema.columns where table_name = 'v_facturas_listado' and column_name in ('margen', 'costo_directo', 'motivo_anulacion'))$$);

-- ---------- X2 y X3 ----------
select pg_temp.afirmar('L50. Sin excedentes, bolsas, a demanda ni columnas de cobro', null,
  $$select to_regclass('public.excedentes_facturados') is null and to_regclass('public.v_bolsas_mes') is null and to_regclass('public.v_horas_a_demanda') is null
      and not pg_temp.hay_col('contratos', 'tarifa_extra') and not pg_temp.hay_col('contratos', 'horas_incluidas')
      and not pg_temp.hay_col('parametros', 'fraccion') and not pg_temp.hay_col('parametros', 'minimo') and not pg_temp.hay_col('parametros', 'tarifa')
      and not pg_temp.hay_col('tickets', 'ajuste') and not pg_temp.hay_col('tickets', 'horas_cobrar_cierre')
      and not pg_temp.hay_col('tickets', 'tarifa_cierre') and not pg_temp.hay_col('tickets', 'factura_linea_id')$$);
select pg_temp.afirmar('L51. contratos.horas_referenciales conserva el valor de horas_incluidas; quedan umbral y alerta_dias', null,
  $$select (select horas_referenciales from contratos where id = 1) = 10 and (select horas_referenciales from contratos where id = 2) is null
      and pg_temp.hay_col('parametros', 'umbral') and pg_temp.hay_col('parametros', 'alerta_dias')$$);
select pg_temp.afirmar('L52. v_reporte_contratos_mes trae horas_referenciales, sin bolsa ni excedentes, y responde', pg_temp.uid('0a'),
  $$select pg_temp.hay_col('v_reporte_contratos_mes', 'horas_referenciales') and not pg_temp.hay_col('v_reporte_contratos_mes', 'excedente_horas')
      and (select count(*) from v_reporte_contratos_mes) > 0
      and (select horas_invertidas from v_reporte_contratos_mes where contrato_id = 1 and mes = pg_temp.mes(2)) = 3$$);
select pg_temp.afirmar('L52b. v_reporte_servicios_mes: los costos directos van sin código de servicio; v_reporte_tecnicos_mes sin cobro', pg_temp.uid('0a'),
  $$select (select costo_directo from v_reporte_servicios_mes where mes = pg_temp.mes(2) and servicio_codigo is null) = 450
      and not pg_temp.hay_col('v_reporte_tecnicos_mes', 'horas_cobrar') and not pg_temp.hay_col('v_reporte_servicios_mes', 'valor_tarifa')$$);
select pg_temp.afirmar('L52c. v_reporte_clientes_mes: el costo directo va por el cliente del vínculo (cliente 3 con 100 en M2)', pg_temp.uid('0a'),
  $$select (select costo_directo from v_reporte_clientes_mes where mes = pg_temp.mes(2) and cliente_efectivo_id = 3) = 100$$);

-- ---------- X4 ----------
select pg_temp.afirmar('L55. registrar_horas y sus helpers no existen; v_tickets_listado lee y trae 4 tickets', pg_temp.uid('0a'),
  $$select not pg_temp.hay_fn('registrar_horas') and not pg_temp.hay_fn('leer_ticket_datos') and not pg_temp.hay_fn('texto_horas')
      and (select count(*) from v_tickets_listado) = 4
      and (select costo from v_tickets_listado where codigo = 'T-001') = 104.10$$);

-- ---------- X6 ----------
select pg_temp.afirmar('L60. Sin migracion_controles, v_cuadre_migracion, v_movimientos_origen, cuadre_migracion ni verificar_cuadre; columnas migrado intactas', null,
  $$select to_regclass('public.migracion_controles') is null and to_regclass('public.v_cuadre_migracion') is null
      and to_regclass('public.v_movimientos_origen') is null and not pg_temp.hay_fn('cuadre_migracion') and not pg_temp.hay_fn('verificar_cuadre')
      and pg_temp.hay_col('clientes', 'migrado') and pg_temp.hay_col('contratos', 'migrado') and pg_temp.hay_col('tecnicos', 'migrado')
      and (select count(*) from respaldo_013.migracion_controles) = 1$$);
select pg_temp.afirmar('L60b. interno.registrar sin sesión funciona solo con sifi.migracion = on', null,
  $$select pg_temp.intentar($q$select interno.registrar('Prueba', 'esquema', 'x')$q$) like '%SIN_USUARIO%'
      and pg_temp.intentar($q$set local sifi.migracion = 'on'; select interno.registrar('Prueba', 'esquema', 'x')$q$) = 'OK'$$);

-- ---------- X7 ----------
select pg_temp.afirmar('L65. v_resultado_mes y v_estado_cierre existen y leen; v_reporte_segmentos_mes no existe', pg_temp.uid('0a'),
  $$select (select count(*) from v_resultado_mes) > 0 and (select count(*) from v_estado_cierre) > 0
      and to_regclass('public.v_reporte_segmentos_mes') is null
      and not exists (select 1 from information_schema.columns where table_name = 'v_estado_cierre' and column_name in ('borradores_n', 'horas_demanda_n', 'excedentes_n'))$$);

-- ---------- X8 ----------
select pg_temp.afirmar('L70. unificado_en, unificar_clientes y v_clientes no existen; la validación de unificación tampoco', null,
  $$select not pg_temp.hay_col('clientes', 'unificado_en') and not pg_temp.hay_fn('unificar_clientes') and to_regclass('public.v_clientes') is null
      and not pg_temp.hay_fn('validar_unificacion')
      and not exists (select 1 from pg_trigger where tgname = 'clientes_validar_unificacion')$$);
select pg_temp.probar('L70b. guardar_cliente (admin) crea un cliente', pg_temp.uid('0a'),
  $$select public.guardar_cliente(null, '{"nombre":"Cliente Nuevo SA","estado":"activo"}'::jsonb)$$, 'OK');
select pg_temp.probar('L70b2. guardar_cliente (admin) edita un cliente', pg_temp.uid('0a'),
  $$select public.guardar_cliente((select id from clientes where nombre = 'Cliente Nuevo SA'), '{"nombre":"Cliente Nuevo SA 2","estado":"activo"}'::jsonb)$$, 'OK');
select pg_temp.afirmar('L70b3. El cliente quedó editado', null,
  $$select exists (select 1 from clientes where nombre = 'Cliente Nuevo SA 2') and not exists (select 1 from clientes where nombre = 'Cliente Nuevo SA')$$);
select pg_temp.sin_dif('L70c. Un alias igual al nombre de otro cliente se comporta como antes de la 013 (H-QB2 no se corrige aquí)',
  $$select case when pg_temp.intentar($q$set local sifi.migracion = 'on'; insert into cliente_alias (cliente_id, alias) values (1, 'Cliente Proyecto SA')$q$)
                   = (select v from memo where k = 'alias_igual_a_otro_cliente') then ''
                else 'antes: ' || (select v from memo where k = 'alias_igual_a_otro_cliente') end$$);
select pg_temp.afirmar('L70d. v_clientes_listado: facturas y facturado por cliente propio, sin unificación', pg_temp.uid('0a'),
  $$select (select facturas from v_clientes_listado where id = 1) = 2 and (select facturado from v_clientes_listado where id = 1) = 3700
      and not pg_temp.hay_col('v_clientes_listado', 'unificado_en')$$);
select pg_temp.sin_dif('L70e. Un proyecto no se cierra con egresos pendientes vinculados a él',
  $$select case when pg_temp.intentar($q$
      insert into egresos (fecha, proveedor, proveedor_id, monto, subcategoria_id, proyecto_id, cliente_id, estado, origen)
        values (current_date, 'Prov Uno', 1, 5, 1, 1, 2, 'pendiente', 'sistema');
      update proyectos set estado = 'cerrado' where id = 1$q$) like '%PROYECTO_CON_PENDIENTES%' then '' else 'otro resultado' end$$);

-- ---------- Mes cerrado ----------
select pg_temp.probar('L75a. En M2 cerrado, vincular un egreso a otro contrato del mismo cliente funciona (D11)', pg_temp.uid('0b'),
  $$select public.vincular_egreso((select id from egresos where descripcion = 'E1'), '{"modo":"referencia","cliente_id":1,"contrato_id":2}'::jsonb)$$, 'OK');
select pg_temp.afirmar('L75b. El vínculo cambió y la naturaleza congelada no', null,
  $$select (select contrato_id from egresos where descripcion = 'E1') = 2
      and (select naturaleza_cierre from egresos where descripcion = 'E1') = 'directo'$$);
select pg_temp.probar('L75c. En M2 cerrado, cambiar el monto da MES_CERRADO', null,
  $$update egresos set monto = monto + 1 where descripcion = 'E1'$$, 'MES_CERRADO');
select pg_temp.probar('L75d. En M2 cerrado, cambiar la naturaleza congelada da MES_CERRADO', null,
  $$update egresos set grupo_cierre = 'otros_directos' where descripcion = 'E1'$$, 'MES_CERRADO');
select pg_temp.probar('L75e. Un ticket de M2 cerrado queda totalmente bloqueado (sin excepción D10)', null,
  $$update tickets set descripcion = 'cambio' where codigo = 'T-001'$$, 'MES_CERRADO');
select pg_temp.probar('L75f. No se pueden insertar tickets ni egresos en M2 cerrado', null,
  format($$insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, servicio_codigo, horas) values ('T-099', '%s', 'ninjaone', 1, 1, 'MI:HD:LA', 1)$$, pg_temp.dia(2,20)), 'MES_CERRADO');

-- ---------- Carga de QuickBooks ----------
select pg_temp.afirmar('L80a. Contabilizar un lote que actualiza una factura con egresos vinculados (antes CARGA_DOC_CON_VINCULOS) funciona', pg_temp.uid('0b'),
  format($$select (public.contabilizar_lote_facturas(pg_temp.lote('limpieza.csv'),
      jsonb_build_array(pg_temp.doc('factura', 'actualizar', 3004, '%s', 1, jsonb_build_array(pg_temp.lin('MI:HD:LA', 'Servicio cargado', 1, 200)), '{"contrato_id":1}')),
      '{}'::jsonb) ->> 'facturas_actualizadas')::int = 1$$, pg_temp.dia(1,5)));
select pg_temp.afirmar('L80b. La factura quedó actualizada por el lote y el egreso E6 conserva su contrato', null,
  $$select (select origen from facturas where num = 3004) = 'carga' and (select lote_id from facturas where num = 3004) is not null
      and (select total from v_facturas where num = 3004) = 200
      and (select contrato_id from egresos where descripcion = 'E6') = 1$$);
select pg_temp.afirmar('L80c. v_lotes: el lote se puede revertir (sin bloqueo) y bloqueo_reversion nunca es egresos ni tickets', pg_temp.uid('0a'),
  $$select (select bloqueo_reversion from v_lotes where archivo = 'limpieza.csv') is null
      and not exists (select 1 from v_lotes where bloqueo_reversion in ('egresos', 'tickets'))$$);
select pg_temp.probar('L81a. revertir_lote funciona (finanzas)', pg_temp.uid('0b'),
  $$select public.revertir_lote((select id from lotes where archivo = 'limpieza.csv'), 'Reversión de prueba')$$, 'OK');
select pg_temp.afirmar('L81b. La factura volvió a su foto (origen sistema, total 1850) y el lote quedó revertido', null,
  $$select (select origen from facturas where num = 3004) = 'sistema' and (select lote_id from facturas where num = 3004) is null
      and (select total from v_facturas where num = 3004) = 1850
      and (select estado from lotes where archivo = 'limpieza.csv') = 'revertido'$$);
select pg_temp.probar('L81c. Contabilizar con una factura nueva (crear) y con cliente activo funciona; revertirla la borra', pg_temp.uid('0a'),
  format($$select public.revertir_lote((select (public.contabilizar_lote_facturas(pg_temp.lote('limpieza2.csv', '{"hash":"%s"}'),
      jsonb_build_array(pg_temp.doc('factura', 'crear', 3101, '%s', 3, jsonb_build_array(pg_temp.lin('BI:OS:LA', 'Nueva', 1, 30)))),
      '{}'::jsonb) ->> 'lote_id')::bigint), 'Reversión de prueba')$$, repeat('b', 64), pg_temp.dia(1,20)), 'OK');

-- ---------- Cierre de M1 (cierran finanzas y admin, reabre solo admin) ----------
select pg_temp.probar('L24a. finanzas cierra M1 (observaciones con justificación)', pg_temp.uid('0d'),
  format($$select public.cerrar_mes('%s', 'Cierre de prueba de la limpieza')$$, pg_temp.ym(1)), 'OK');
select pg_temp.afirmar('L24b. Se congeló solo el costo hora de los tickets de M1 (34.70 y el 36 que registró finanzas)', null,
  $$select (select count(*) from tickets where mes = pg_temp.mes(1) and costo_hora_cierre is not null) = 2
      and (select costo_hora_cierre from tickets where codigo = 'T-003') = 34.70
      and (select costo_hora_cierre from tickets where codigo = 'T-004') = 36$$);
select pg_temp.afirmar('L24c. La bitácora del cierre trae solo directos_sin_vinculo como observación', null,
  $$select exists (select 1 from bitacora where accion = 'Cerrar mes' and datos -> 'observaciones' ? 'directos_sin_vinculo'
                     and not (datos -> 'observaciones' ? 'horas_demanda') and not (datos -> 'observaciones' ? 'excedentes'))$$);
select pg_temp.probar('L24d. finanzas no reabre un mes (SIN_PERMISO)', pg_temp.uid('0b'),
  format($$select public.reabrir_mes('%s', 'Reapertura de prueba')$$, pg_temp.ym(1)), 'SIN_PERMISO');
select pg_temp.probar('L24e. admin reabre M1', pg_temp.uid('0a'),
  format($$select public.reabrir_mes('%s', 'Reapertura de prueba')$$, pg_temp.ym(1)), 'OK');
select pg_temp.afirmar('L24f. Al reabrir se vació el costo hora congelado de M1 y la naturaleza de sus egresos', null,
  $$select (select count(*) from tickets where mes = pg_temp.mes(1) and costo_hora_cierre is not null) = 0
      and (select count(*) from egresos where mes = pg_temp.mes(1) and naturaleza_cierre is not null) = 0$$);

-- ---------- Vistas y seguridad ----------
select pg_temp.sin_dif('L85a. Cada vista recreada responde al usuario activo y no devuelve filas al inactivo', $$select pg_temp.vistas_fallan(
  array['v_tickets','v_egresos','v_facturas','v_facturas_listado','v_factura_lineas','v_egresos_listado','v_tickets_listado',
        'v_contratos','v_proyectos','v_categorias','v_clientes_listado','v_resultado_mes','v_estado_cierre','v_pendientes_inicio',
        'v_reporte_servicios_mes','v_reporte_categorias_mes','v_reporte_contratos_mes','v_reporte_tecnicos_mes',
        'v_reporte_clientes_mes','v_notas_credito','v_documentos_quickbooks'],
  pg_temp.uid('0a'), pg_temp.uid('11'))$$);
select pg_temp.sin_dif('L85b. anon no tiene select en ninguna vista de public y authenticated sí', $$
  select coalesce(string_agg(c.relname, ', '), '') from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'v'
     and (has_table_privilege('anon', c.oid, 'select') or not has_table_privilege('authenticated', c.oid, 'select'))$$);
select pg_temp.sin_dif('L85c. Todas las vistas de public son security_invoker', $$
  select coalesce(string_agg(c.relname, ', '), '') from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'v' and not coalesce(c.reloptions @> array['security_invoker=true'], false)$$);
select pg_temp.sin_dif('L86. Todas las funciones security definer de public e interno tienen search_path fijado', $$
  select coalesce(string_agg(p.oid::regprocedure::text, ', '), '') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'interno') and p.prosecdef and not coalesce(p.proconfig::text, '') like '%search_path%'$$);
select pg_temp.afirmar('L86b. Las RPC de public no son ejecutables por anon y sí por authenticated (las conservadas)', null,
  $$select not has_function_privilege('anon', 'public.registrar_egreso(jsonb, jsonb, text[])', 'execute')
      and has_function_privilege('authenticated', 'public.registrar_egreso(jsonb, jsonb, text[])', 'execute')
      and has_function_privilege('authenticated', 'public.cerrar_mes(text, text)', 'execute')
      and not has_function_privilege('authenticated', 'interno.leer_vinculo_egreso(jsonb, boolean)', 'execute')
      and not has_function_privilege('authenticated', 'interno.texto_vinculo_egreso(bigint, bigint)', 'execute')$$);
select pg_temp.afirmar('L87. respaldo_013 sin acceso para anon ni authenticated (esquema y tablas)', null,
  $$select not has_schema_privilege('anon', 'respaldo_013', 'usage') and not has_schema_privilege('authenticated', 'respaldo_013', 'usage')
      and not has_table_privilege('authenticated', 'respaldo_013.egresos_vinculo', 'select')
      and not has_table_privilege('anon', 'respaldo_013.usuario_roles', 'select')$$);
select pg_temp.afirmar('L88. Los respaldos tienen los datos de la semilla (tickets 4, técnicos 3, roles 9, parámetros 1, contratos 2, excedentes 1)', null,
  $$select (select count(*) from respaldo_013.tickets_cobro) = 4 and (select count(*) from respaldo_013.tecnicos_costo) = 3
      and (select count(*) from respaldo_013.usuario_roles) = 9 and (select count(*) from respaldo_013.parametros_cobro) = 1
      and (select count(*) from respaldo_013.contratos_cobro) = 2 and (select count(*) from respaldo_013.excedentes_facturados) = 1
      and (select tarifa_extra from respaldo_013.contratos_cobro where id = 1) = 70$$);

-- ---------- Bajada ----------
\i supabase/rollback/20261211120000_limpieza_alcance.down.sql

select pg_temp.afirmar('L90a. Columnas, tablas y vistas repuestas: egresos y tickets con su vínculo, excedentes, controles, pago de técnicos, parámetros', null,
  $$select pg_temp.hay_col('egresos', 'factura_linea_id') and pg_temp.hay_col('tickets', 'factura_linea_id') and pg_temp.hay_col('tickets', 'ajuste')
      and pg_temp.hay_col('tickets', 'horas_cobrar_cierre') and pg_temp.hay_col('tickets', 'tarifa_cierre')
      and pg_temp.hay_col('contratos', 'horas_incluidas') and pg_temp.hay_col('contratos', 'tarifa_extra')
      and pg_temp.hay_col('parametros', 'fraccion') and pg_temp.hay_col('tecnicos', 'pago') and pg_temp.hay_col('tecnicos', 'horas_productivas')
      and not pg_temp.hay_col('tecnicos', 'costo_hora') and pg_temp.hay_col('clientes', 'unificado_en')
      and pg_temp.hay_col('facturas', 'motivo_anulacion') and pg_temp.hay_col('facturas', 'anulada_en')
      and to_regclass('public.excedentes_facturados') is not null and to_regclass('public.migracion_controles') is not null
      and to_regclass('public.v_costo_hora') is not null and to_regclass('public.v_bolsas_mes') is not null
      and to_regclass('public.v_reporte_segmentos_mes') is not null and to_regclass('public.v_clientes') is not null
      and pg_temp.hay_fn('emitir_factura') and pg_temp.hay_fn('registrar_horas') and pg_temp.hay_fn('unificar_clientes')
      and pg_temp.hay_fn('cuadre_migracion') and not pg_temp.hay_fn('tiene_algun_rol')$$);
select pg_temp.afirmar('L90b. Datos repuestos: egresos con su línea (los que conservaban el vínculo de la 013), tickets, contratos, técnicos, excedentes', null,
  $$select (select count(*) from egresos where factura_linea_id is not null) = 4
      and (select count(*) from egresos where descripcion in ('E2', 'E3', 'E4', 'E7') and factura_linea_id is not null
                and cliente_id is null and contrato_id is null and proyecto_id is null) = 4
      and (select contrato_id from egresos where descripcion = 'E1') = 2 and (select factura_linea_id from egresos where descripcion = 'E1') is null
      and (select contrato_id from egresos where descripcion = 'E8') = 1
      and (select ajuste from tickets where codigo = 'T-001') = 4 and (select horas_cobrar_cierre from tickets where codigo = 'T-001') = 4
      and (select tarifa_cierre from tickets where codigo = 'T-001') = 70 and (select factura_linea_id from tickets where codigo = 'T-001') = pg_temp.linea(3001)
      and (select horas_cobrar_cierre from tickets where codigo = 'T-002') = 2
      and (select count(*) from tickets where costo_hora_cierre is null and (horas_cobrar_cierre is not null or tarifa_cierre is not null)) = 0
      and (select tarifa_extra from contratos where id = 1) = 70 and (select horas_incluidas from contratos where id = 1) = 10
      and (select pago from tecnicos where nombre = 'Carlos Medina') = 4200 and (select cargas_pct from tecnicos where nombre = 'Carlos Medina') = 22
      and (select count(*) from excedentes_facturados) = 1 and (select count(*) from migracion_controles) = 1
      and (select fraccion from parametros) = 0.25 and (select tarifa from parametros) = 65$$);
select pg_temp.afirmar('L90c. v_costo_hora vuelve a dar el costo de antes para cada técnico', null,
  $$select not exists (select 1 from v_costo_hora v join foto_costo f using (id) where v.costo_hora is distinct from f.costo_hora)$$);
select pg_temp.afirmar('L90d. Roles repuestos: los usuarios de antes recuperan los suyos; los nuevos se mapean (operaciones → maestros, consulta → gerencia)', null,
  $$select pg_temp.roles_de(pg_temp.uid('0a')) = 'admin' and pg_temp.roles_de(pg_temp.uid('0b')) = 'analista'
      and pg_temp.roles_de(pg_temp.uid('0c')) = 'aprobador' and pg_temp.roles_de(pg_temp.uid('0d')) = 'cierre'
      and pg_temp.roles_de(pg_temp.uid('0e')) = 'maestros' and pg_temp.roles_de(pg_temp.uid('0f')) = 'gerencia'
      and pg_temp.roles_de(pg_temp.uid('10')) = 'analista,aprobador' and pg_temp.roles_de(pg_temp.uid('11')) = 'analista'
      and pg_temp.roles_de(pg_temp.uid('12')) = 'maestros' and pg_temp.roles_de(pg_temp.uid('13')) = 'gerencia'$$);
select pg_temp.afirmar('L90e. Con la bajada, un rol viejo vuelve a aceptarse', null,
  $$select pg_temp.intentar($q$set local sifi.migracion = 'on'; insert into usuario_roles (usuario_id, rol) values (pg_temp.uid('0a')::uuid, 'analista')$q$) = 'OK'$$);
select pg_temp.afirmar('L90f. Con la bajada, un rol nuevo ya no se acepta (usuario_roles_rol_check)', null,
  $$select pg_temp.intentar($q$insert into usuario_roles (usuario_id, rol) values (pg_temp.uid('0a')::uuid, 'operaciones')$q$) like '%usuario_roles_rol_check%'$$);
select pg_temp.afirmar('L90g. El trigger de mes cerrado repuesto vuelve a aceptar el vínculo a línea (D11) en M2 y los triggers están habilitados', null,
  $$select (select tgenabled = 'O' from pg_trigger where tgname = 'egresos_mes_abierto' and tgrelid = 'public.egresos'::regclass)
      and (select tgenabled = 'O' from pg_trigger where tgname = 'tickets_mes_abierto' and tgrelid = 'public.tickets'::regclass)
      and pg_temp.intentar($q$update egresos set factura_linea_id = null, cliente_id = 1, contrato_id = 1 where descripcion = 'E2'$q$) = 'OK'$$);

select pg_temp.sin_dif('L91a. Funciones repuestas = las de la base 001 a 012 (definición y permisos)', $$
  select coalesce(string_agg(clave, ', '), '') from (
    select coalesce(a.clave, b.clave) as clave
      from snap_fn a full join (
        select p.oid::regprocedure::text as clave, pg_get_functiondef(p.oid) as def,
               has_function_privilege('anon', p.oid, 'execute') as anon, has_function_privilege('authenticated', p.oid, 'execute') as aut
          from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'interno')) b on a.clave = b.clave
     where a.clave is null or b.clave is null or a.def is distinct from b.def or a.anon is distinct from b.anon or a.aut is distinct from b.aut) x$$);
select pg_temp.sin_dif('L91b. Vistas repuestas = las de la base 001 a 012 (definición idéntica; con «*» las mismas columnas y tipos) y permisos', $$
  select coalesce(string_agg(clave, ', '), '') from (
    select coalesce(a.clave, b.clave) as clave
      from snap_vw a full join (
        select c.relname::text as clave, pg_get_viewdef(c.oid) as def,
               (select string_agg(x.attname || ':' || format_type(x.atttypid, x.atttypmod), ',' order by x.attname)
                  from pg_attribute x where x.attrelid = c.oid and x.attnum > 0 and not x.attisdropped) as cols,
               has_table_privilege('anon', c.oid, 'select') as anon, has_table_privilege('authenticated', c.oid, 'select') as aut
          from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'v') b on a.clave = b.clave
     where a.clave is null or b.clave is null or a.cols is distinct from b.cols or a.anon is distinct from b.anon or a.aut is distinct from b.aut
        or (a.clave not in ('v_clientes', 'v_costo_hora', 'v_tickets', 'v_egresos', 'v_facturas', 'v_contratos') and a.def is distinct from b.def)) x$$);
select pg_temp.sin_dif('L91c. Columnas, restricciones, índices, políticas y triggers repuestos = los de la base 001 a 012', $$
  select coalesce(string_agg(x.que || ': ' || x.dato, E'\n'), '') from (
    select 'columna' as que, coalesce(a.tabla || '.' || a.col, b.tabla || '.' || b.col) as dato
      from snap_col a full join (
        select c.relname::text as tabla, a.attname::text as col, format_type(a.atttypid, a.atttypmod) as tipo, a.attnotnull as nn, pg_get_expr(d.adbin, d.adrelid) as def
          from pg_class c join pg_namespace n on n.oid = c.relnamespace
          join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
          left join pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum
         where n.nspname = 'public' and c.relkind = 'r') b on a.tabla = b.tabla and a.col = b.col
     where a.tabla is null or b.tabla is null or a.tipo is distinct from b.tipo or a.nn is distinct from b.nn or a.def is distinct from b.def
    union all
    select 'restricción', coalesce(a.tabla || ' ' || a.def, b.tabla || ' ' || b.def)
      from snap_con a full join (
        select c.conrelid::regclass::text as tabla, c.contype::text as tipo, pg_get_constraintdef(c.oid) as def
          from pg_constraint c join pg_namespace n on n.oid = c.connamespace where n.nspname = 'public') b
        on a.tabla = b.tabla and a.tipo = b.tipo and a.def = b.def
     where a.tabla is null or b.tabla is null
    union all
    select 'índice', coalesce(a.def, b.def)
      from snap_idx a full join (select i.tablename::text as tabla, i.indexdef as def from pg_indexes i where i.schemaname = 'public') b on a.def = b.def
     where a.def is null or b.def is null
    union all
    select 'política', coalesce(a.tabla || '.' || a.nombre, b.tabla || '.' || b.nombre)
      from snap_pol a full join (
        select p.tablename::text as tabla, p.policyname::text as nombre, p.cmd::text, p.roles::text, p.qual, p.with_check from pg_policies p where p.schemaname = 'public') b
        on a.tabla = b.tabla and a.nombre = b.nombre
     where a.tabla is null or b.tabla is null or a.cmd is distinct from b.cmd or a.roles is distinct from b.roles
        or a.qual is distinct from b.qual or a.with_check is distinct from b.with_check
    union all
    select 'trigger', coalesce(a.tabla || '.' || a.nombre, b.tabla || '.' || b.nombre)
      from snap_trg a full join (
        select t.tgrelid::regclass::text as tabla, t.tgname::text as nombre, t.tgenabled::text as estado, pg_get_triggerdef(t.oid) as def
          from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
         where not t.tgisinternal and n.nspname = 'public') b on a.tabla = b.tabla and a.nombre = b.nombre
     where a.tabla is null or b.tabla is null or a.estado is distinct from b.estado or a.def is distinct from b.def) x$$);
select pg_temp.sin_dif('L91d. Permisos de tablas y de columnas repuestos = los de la base 001 a 012', $$
  select coalesce(string_agg(x.dato, E'\n'), '') from (
    select coalesce(a.tabla || ' ' || a.grantee || ' ' || a.privilege_type, b.tabla || ' ' || b.grantee || ' ' || b.privilege_type) as dato
      from snap_gr a full join (
        select g.table_name::text as tabla, g.grantee::text as grantee, g.privilege_type::text as privilege_type from information_schema.role_table_grants g
         where g.table_schema = 'public' and g.grantee in ('anon', 'authenticated')) b
        on a.tabla = b.tabla and a.grantee = b.grantee and a.privilege_type = b.privilege_type
     where a.tabla is null or b.tabla is null
    union all
    select coalesce(a.tabla || '.' || a.col || ' ' || a.grantee || ' ' || a.privilege_type, b.tabla || '.' || b.col || ' ' || b.grantee || ' ' || b.privilege_type)
      from snap_gc a full join (
        select g.table_name::text as tabla, g.column_name::text as col, g.grantee::text as grantee, g.privilege_type::text as privilege_type
          from information_schema.column_privileges g where g.table_schema = 'public' and g.grantee in ('anon', 'authenticated')) b
        on a.tabla = b.tabla and a.col = b.col and a.grantee = b.grantee and a.privilege_type = b.privilege_type
     where a.tabla is null or b.tabla is null) x$$);
select pg_temp.afirmar('L92. El esquema respaldo_013 ya no existe y tiene_algun_rol tampoco', null,
  $$select to_regnamespace('respaldo_013') is null and not pg_temp.hay_fn('tiene_algun_rol')$$);
select pg_temp.afirmar('L92b. Con la bajada, el estado de resultados de M2 y M1 sigue igual al de antes de la 013', pg_temp.uid('0a'),
  $$select not exists (
      select 1 from v_resultado_mes r join foto_res f using (mes)
       where r.mes <= pg_temp.mes(1)
         and row(r.ingresos, r.costo_directo, r.mano_obra, r.generales, r.no_operativo)
             is distinct from row(f.ingresos, f.costo_directo, f.mano_obra, f.generales, f.no_operativo))$$);

-- ---------- Reaplicar la 013 ----------
\i supabase/migrations/20261211120000_limpieza_alcance.sql

select pg_temp.afirmar('L93a. Reaplicar la 013 después de la bajada funciona: respaldo, columnas nuevas, roles nuevos y vínculo migrado', null,
  $$select to_regnamespace('respaldo_013') is not null and not pg_temp.hay_col('egresos', 'factura_linea_id')
      and pg_temp.hay_col('tecnicos', 'costo_hora') and pg_temp.hay_fn('tiene_algun_rol')
      and (select count(*) from usuario_roles where rol in ('analista', 'aprobador', 'cierre', 'maestros')) = 0
      and pg_temp.roles_de(pg_temp.uid('0d')) = 'finanzas' and pg_temp.roles_de(pg_temp.uid('0e')) = 'admin'
      and pg_temp.roles_de(pg_temp.uid('12')) = 'admin' and pg_temp.roles_de(pg_temp.uid('13')) = 'gerencia'
      and (select cliente_id from egresos where descripcion = 'E2') = 2 and (select proyecto_id from egresos where descripcion = 'E2') = 1
      and (select count(*) from respaldo_013.egresos_vinculo) = 4$$);
select pg_temp.afirmar('L93b. Tras reaplicar, el costo hora de Carlos sigue en 34.70 y la mano de obra de M2 en 104.10', pg_temp.uid('0a'),
  $$select (select costo_hora from tecnicos where nombre = 'Carlos Medina') = 34.70
      and (select mano_obra from v_resultado_mes where mes = pg_temp.mes(2)) = 104.10$$);
select pg_temp.afirmar('L93c. Tras reaplicar, hay 8 entradas «Limpieza de alcance» en la bitácora (4 por aplicación)', null,
  $$select count(*) = 8 from bitacora where accion = 'Limpieza de alcance'$$);

\o
\pset footer off
select n, case when ok then '✅' else '❌' end as r, caso, case when ok then '' else obtenido end as detalle from resultados order by n;
select count(*) filter (where ok) || ' de ' || count(*) || ' ✅' as resumen from resultados;
