-- Prueba de la migración 017 (vínculo de líneas de factura a proyecto o contrato). Se ejecuta sobre base nueva con stub + 001 a 017
-- (aplicadas), desde la RAÍZ del repositorio (usa \i con ruta relativa y lanza psql hijos con las variables PG* y DBNAME):
--   psql -d <base> -f supabase/tests/humo_vinculo_lineas_factura.sql
-- Cubre, con un usuario por rol (admin, finanzas, operaciones, gerencia, consulta) y uno inactivo:
--   M  la migración sobre datos reales: baja la 017 (base vacía), siembra facturas con el destino en la cabecera (también en un
--      mes cerrado y una nota de crédito) y reaplica; cada línea toma el destino de su cabecera, ningún total cambia, ningún mes
--      se abre y la cabecera sigue igual;
--   A  camino feliz: asignar, quitar con motivo, la cabecera derivada, el listado, v_proyectos y v_reporte_contratos_mes (D1:
--      la nota resta en proporción al peso de las líneas);
--   B  reglas y bordes: una línea un destino, mes cerrado, otro cliente, línea ya asignada, ids, permisos, todo o nada, escritura
--      directa de la cabecera, cliente de la línea, destinos cerrados o no vigentes (D4), uso de maestros;
--   C  carga de QuickBooks: recarga que conserva el vínculo (R1), referencia de la carga (R2), reparto conservado (D2),
--      reversión (R7) y reversión de un lote anterior a la 017;
--   D  bajada (aborta con VINCULO_EN_USO si hay reparto) y reaplicación; la 017 no se aplica dos veces.
-- Los meses son relativos al mes en curso (M0 = mes en curso, M1 = mes pasado...), así que no depende de la fecha en que se
-- corre. Todos los casos deben dar ✅.
\set QUIET on
\pset tuples_only off
\o /dev/null

create function pg_temp.hoy() returns date language sql as $f$ select (now() at time zone 'America/New_York')::date $f$;
create function pg_temp.mes(k int) returns date language sql as
  $f$ select (date_trunc('month', pg_temp.hoy()::timestamp) - make_interval(months => k))::date $f$;
create function pg_temp.ym(k int) returns text language sql as $f$ select to_char(pg_temp.mes(k), 'YYYY-MM') $f$;
create function pg_temp.dia(k int, n int) returns date language sql as $f$ select pg_temp.mes(k) + (n - 1) $f$;
create function pg_temp.uid(n text) returns text language sql as $f$ select '00000000-0000-0000-0000-0000000000' || n $f$;
grant execute on function pg_temp.hoy(), pg_temp.mes(int), pg_temp.ym(int), pg_temp.dia(int, int), pg_temp.uid(text) to public;

-- Fotos de la 017 aplicada (base vacía) para comparar tras la bajada y la reaplicación.
create function pg_temp.foto_funciones() returns table (clave text, h text) language sql as
  $f$ select p.oid::regprocedure::text, md5(pg_get_functiondef(p.oid))
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'interno') and p.prokind = 'f' $f$;
create function pg_temp.foto_vistas() returns table (clave text, h text) language sql as
  $f$ select c.relname::text, md5(pg_get_viewdef(c.oid) || coalesce(c.reloptions::text, ''))
      from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'v' $f$;
create function pg_temp.foto_estructura() returns table (clave text, h text) language sql as
  $f$ select 'columnas', md5(string_agg(table_name || '.' || column_name || ':' || data_type || ':' || is_nullable, ',' order by table_name, ordinal_position))
        from information_schema.columns where table_schema = 'public'
      union all select 'restricciones', md5(string_agg(conrelid::regclass::text || conname || pg_get_constraintdef(oid), ',' order by conrelid::regclass::text, conname))
        from pg_constraint where connamespace = 'public'::regnamespace
      union all select 'índices', md5(string_agg(indexdef, ',' order by indexname)) from pg_indexes where schemaname = 'public'
      union all select 'triggers', md5(string_agg(pg_get_triggerdef(oid), ',' order by tgname)) from pg_trigger where not tgisinternal
      union all select 'políticas', md5(string_agg(tablename || policyname || cmd || roles::text || coalesce(qual, '') || coalesce(with_check, ''), ',' order by tablename, policyname))
        from pg_policies where schemaname = 'public' $f$;
create temp table f17_funciones as select * from pg_temp.foto_funciones();
create temp table f17_vistas as select * from pg_temp.foto_vistas();
create temp table f17_estructura as select * from pg_temp.foto_estructura();

-- ---------- Bajada de la 017 sobre la base vacía: parte de la 016 ----------
\i supabase/rollback/20261215120000_vinculo_lineas_factura.down.sql
create temp table f16_funciones as select * from pg_temp.foto_funciones();
create temp table f16_vistas as select * from pg_temp.foto_vistas();
create temp table f16_estructura as select * from pg_temp.foto_estructura();

-- ---------- Semilla (estado 016: el destino está en la cabecera) ----------
-- 01 admin · 02 finanzas · 03 operaciones · 04 gerencia · 05 consulta · 06 inactivo (con rol admin, pero desactivado)
set sifi.migracion = 'on';
insert into auth.users (id) values
  (pg_temp.uid('01')::uuid),(pg_temp.uid('02')::uuid),(pg_temp.uid('03')::uuid),(pg_temp.uid('04')::uuid),
  (pg_temp.uid('05')::uuid),(pg_temp.uid('06')::uuid);
insert into perfiles (id, nombre, activo) values
  (pg_temp.uid('01')::uuid,'Admin',true),(pg_temp.uid('02')::uuid,'Finanzas',true),(pg_temp.uid('03')::uuid,'Operaciones',true),
  (pg_temp.uid('04')::uuid,'Gerencia',true),(pg_temp.uid('05')::uuid,'Consulta',true),(pg_temp.uid('06')::uuid,'Inactivo',false);
insert into usuario_roles (usuario_id, rol) values
  (pg_temp.uid('01')::uuid,'admin'),(pg_temp.uid('02')::uuid,'finanzas'),(pg_temp.uid('03')::uuid,'operaciones'),
  (pg_temp.uid('04')::uuid,'gerencia'),(pg_temp.uid('05')::uuid,'consulta'),(pg_temp.uid('06')::uuid,'admin');

-- Servicios del catálogo de la 016: MI:IM:LA, BI:AL:LA, MI:OI:LA y MI:IM:LI.
insert into clientes (nombre) values ('Cliente Uno SA'),('Cliente Dos SA');
-- Contratos 1 y 2 del cliente 1 (el 2 ya no está vigente) y 3 del cliente 2. Proyectos 1 y 2 en curso y 3 cerrado del cliente 1; 4 del cliente 2.
insert into contratos (cliente_id, servicio_codigo, inicio, fin, fee) values
  (1,'MI:IM:LA','2025-01-01','2030-12-31',1850),(1,'BI:AL:LA','2025-01-01','2025-06-30',500),(2,'MI:IM:LA','2025-01-01','2030-12-31',900);
insert into proyectos (cliente_id, nombre, inicio, estado, venta_presup) values
  (1,'Proyecto Uno','2025-01-01','en_curso',5000),(1,'Proyecto Dos','2025-01-01','en_curso',5000),
  (1,'Proyecto Tres','2025-01-01','cerrado',5000),(2,'Proyecto Cuatro','2025-01-01','en_curso',5000);

-- 6001 (M3, se cierra) contrato 1 · 6002 proyecto 1 · 6003 sin destino · 6004 cliente 2 sin destino · 6005 contrato 1 con la nota 7001
-- · 6006 sin destino (para el prorrateo de notas) · 6007 sin destino (líneas libres para las pruebas de todo o nada).
insert into facturas (num, fecha, cliente_id, contrato_id, proyecto_id, estado, origen, emitida_en) values
  (6001, pg_temp.dia(3,5), 1, 1, null, 'emitida', 'sistema', now()),
  (6002, pg_temp.dia(1,5), 1, null, 1, 'emitida', 'sistema', now()),
  (6003, pg_temp.dia(1,6), 1, null, null, 'emitida', 'sistema', now()),
  (6004, pg_temp.dia(1,7), 2, null, null, 'emitida', 'sistema', now()),
  (6005, pg_temp.dia(1,8), 1, 1, null, 'emitida', 'sistema', now()),
  (6006, pg_temp.dia(1,9), 1, null, null, 'emitida', 'sistema', now()),
  (6007, pg_temp.dia(1,13), 1, null, null, 'emitida', 'sistema', now());
insert into factura_lineas (factura_id, n, servicio_codigo, descripcion, cantidad, precio)
  select f.id, v.n, v.serv, 'Línea ' || v.n, 1, v.precio
  from facturas f join (values
    (6001, 1, 'MI:IM:LA', 500), (6001, 2, 'BI:AL:LA', 300),
    (6002, 1, 'MI:IM:LA', 400), (6002, 2, 'BI:AL:LA', 100),
    (6003, 1, 'MI:IM:LA', 100), (6003, 2, 'BI:AL:LA', 200), (6003, 3, 'MI:OI:LA', 300),
    (6004, 1, 'MI:IM:LA', 250),
    (6005, 1, 'MI:IM:LA', 1000),
    (6006, 1, 'MI:IM:LA', 600), (6006, 2, 'BI:AL:LA', 400),
    (6007, 1, 'MI:IM:LA', 50), (6007, 2, 'BI:AL:LA', 70)) as v(num, n, serv, precio) on v.num = f.num;
insert into notas_credito (num, fecha, cliente_id, factura_id, origen)
  select 7001, pg_temp.dia(1,10), 1, id, 'sistema' from facturas where num = 6005;
insert into nota_credito_lineas (nota_credito_id, n, servicio_codigo, descripcion, cantidad, precio)
  select id, 1, 'MI:IM:LA', 'Descuento', 1, 100 from notas_credito where num = 7001;
reset sifi.migracion;

create temp table resultados (n serial, caso text, ok boolean, obtenido text);
grant all on resultados to public; grant all on resultados_n_seq to public;
create temp table usuarios_rol (rol text primary key, uid text);
insert into usuarios_rol values ('admin', pg_temp.uid('01')), ('finanzas', pg_temp.uid('02')), ('operaciones', pg_temp.uid('03')),
  ('gerencia', pg_temp.uid('04')), ('consulta', pg_temp.uid('05')), ('inactivo', pg_temp.uid('06'));
grant select on usuarios_rol to public;

-- Cierra M3 (donde está 6001) como finanzas.
select set_config('request.jwt.claim.sub', pg_temp.uid('02'), false);
select public.cerrar_mes(pg_temp.ym(3), null);
-- Foto de lo que la migración no debe cambiar (el admin ve las vistas: filtran por usuario activo).
select set_config('request.jwt.claim.sub', pg_temp.uid('01'), false);
create temp table foto_proy as select p.id as clave, to_jsonb(p) as fila from v_proyectos p;
create temp table foto_ctr as select r.mes::text || '|' || r.contrato_id as clave, to_jsonb(r) as fila from v_reporte_contratos_mes r;
create temp table foto_res as select r.mes::text as clave, to_jsonb(r) as fila from v_resultado_mes r;
create temp table foto_cab as select f.num, f.contrato_id, f.proyecto_id from facturas f;
create temp table foto_periodos as select p.mes, p.estado from periodos p;

-- ---------- Ayudas ----------
create function pg_temp.afirma(caso text, consulta text) returns void language plpgsql as $f$
declare got boolean;
begin
  execute consulta into got;
  insert into resultados (caso, ok, obtenido) values (caso, coalesce(got, false), got::text);
end $f$;

-- Ejecuta la sentencia de verdad como el usuario; pasa si el mensaje contiene lo esperado.
create function pg_temp.hace(caso text, p_uid text, p_sql text, espera text) returns void language plpgsql as $f$
declare got text := 'OK';
begin
  begin
    perform set_config('request.jwt.claim.sub', p_uid, true);
    execute 'set local role authenticated';
    execute p_sql;
    execute 'reset role';
  exception when others then
    got := sqlerrm; execute 'reset role';
  end;
  insert into resultados (caso, ok, obtenido) values (caso, got ilike '%' || espera || '%', got);
end $f$;

-- Ejecuta de verdad una RPC que devuelve un entero y compara lo devuelto.
create function pg_temp.devuelve(caso text, p_uid text, p_sql text, esperado int) returns void language plpgsql as $f$
declare got int; msg text := '';
begin
  begin
    perform set_config('request.jwt.claim.sub', p_uid, true);
    execute 'set local role authenticated';
    execute p_sql into got;
    execute 'reset role';
  exception when others then
    msg := sqlerrm; execute 'reset role';
  end;
  insert into resultados (caso, ok, obtenido) values (caso, msg = '' and got = esperado, coalesce(got::text, '') || msg);
end $f$;

-- Resultado de la última carga (jsonb), para revisar sus contadores.
create temp table ultima (r jsonb);
grant all on ultima to public;
create function pg_temp.carga_ok(caso text, p_uid text, p_sql text) returns void language plpgsql as $f$
declare got jsonb; msg text := '';
begin
  begin
    perform set_config('request.jwt.claim.sub', p_uid, true);
    execute 'set local role authenticated';
    execute p_sql into got;
    execute 'reset role';
  exception when others then
    msg := sqlerrm; execute 'reset role';
  end;
  delete from ultima; insert into ultima values (got);
  insert into resultados (caso, ok, obtenido) values (caso, msg = '', coalesce(got::text, '') || msg);
end $f$;

-- Ejecuta la sentencia como el usuario y SIEMPRE la deshace. Devuelve 'OK' o 'MENSAJE|detalle'.
create function pg_temp.prueba(p_uid text, p_sql text) returns text language plpgsql as $f$
declare v_det text;
begin
  perform set_config('request.jwt.claim.sub', p_uid, true);
  execute 'set local role authenticated';
  execute p_sql;
  raise exception 'FIN_OK';
exception when others then
  get stacked diagnostics v_det = pg_exception_detail;
  execute 'reset role';
  if sqlerrm = 'FIN_OK' then return 'OK'; end if;
  return sqlerrm || '|' || coalesce(v_det, '');
end $f$;
grant execute on function pg_temp.prueba(text, text) to public;

-- Caso con sentencia deshecha: pasa si el error es el código y, si se da, el detalle contiene el texto.
create function pg_temp.err(caso text, p_uid text, p_sql text, codigo text, detalle text default null) returns void language plpgsql as $f$
declare got text := pg_temp.prueba(p_uid, p_sql);
begin
  insert into resultados (caso, ok, obtenido)
  values (caso, got like codigo || '|%' and (detalle is null or got like '%|%' || detalle || '%'), got);
end $f$;

-- Ejecuta una sentencia como dueño de la base y la deshace. Pasa si el mensaje contiene lo esperado.
create function pg_temp.dueno(caso text, p_sql text, espera text) returns void language plpgsql as $f$
declare got text := 'OK';
begin
  begin
    execute p_sql;
    raise exception 'FIN_OK';
  exception when others then
    got := case when sqlerrm = 'FIN_OK' then 'OK' else sqlerrm end;
  end;
  insert into resultados (caso, ok, obtenido) values (caso, got ilike '%' || espera || '%', got);
end $f$;

-- Ejecuta una sentencia como dueño, evalúa la consulta (devuelve boolean) y deshace todo.
create function pg_temp.dueno_chk(caso text, p_sql text, p_chk text) returns void language plpgsql as $f$
declare got boolean; msg text := '';
begin
  begin
    execute p_sql;
    execute p_chk into got;
    raise exception 'FIN_OK';
  exception when others then
    msg := sqlerrm;
  end;
  insert into resultados (caso, ok, obtenido) values (caso, msg = 'FIN_OK' and coalesce(got, false), coalesce(got::text, '') || ' ' || msg);
end $f$;

-- Ids de líneas por «num-n» (tabla temporal: los roles sin lectura de facturas también los necesitan).
create temp table lid (clave text primary key, id bigint);
grant select on lid to public;
create function pg_temp.refrescar() returns void language sql as
  $f$ delete from lid; insert into lid select f.num || '-' || l.n, l.id from facturas f join factura_lineas l on l.factura_id = f.id $f$;
create function pg_temp.ids(p_claves text[]) returns text language sql as
  $f$ select 'array[' || coalesce((select string_agg(id::text, ',' order by clave) from lid where clave = any (p_claves)), '') || ']::bigint[]' $f$;
-- Sentencias de las dos RPC (destino: 'P1' proyecto 1, 'C2' contrato 2).
create function pg_temp.asignar(p_claves text[], p_destino text) returns text language sql as
  $f$ select format('select public.asignar_lineas_factura(%s, %s, %s)', pg_temp.ids(p_claves),
       case when p_destino like 'P%' then substr(p_destino, 2) else 'null' end,
       case when p_destino like 'C%' then substr(p_destino, 2) else 'null' end) $f$;
create function pg_temp.quitar(p_claves text[], p_motivo text) returns text language sql as
  $f$ select format('select public.quitar_lineas_factura(%s, %L)', pg_temp.ids(p_claves), p_motivo) $f$;
-- Destino de una línea ('P1', 'C1' o '-') y de la cabecera.
-- (plpgsql: las columnas de vínculo de factura_lineas no existen cuando se crean estas funciones, con la 017 bajada)
create function pg_temp.dest(p_clave text) returns text language plpgsql as
  $f$ declare r text; begin
       select coalesce('P' || l.proyecto_id, 'C' || l.contrato_id, '-') into r from factura_lineas l join lid on lid.id = l.id where lid.clave = p_clave;
       return r; end $f$;
create function pg_temp.cab(p_num int) returns text language plpgsql as
  $f$ declare r text; begin
       select coalesce('P' || proyecto_id, 'C' || contrato_id, '-') into r from facturas where num = p_num;
       return r; end $f$;
-- Huella de lo que una operación rechazada no debe cambiar.
create function pg_temp.conteo() returns text language plpgsql as
  $f$ declare r text; begin
       select (select md5(string_agg(id || ':' || coalesce(proyecto_id, 0) || ':' || coalesce(contrato_id, 0), ',' order by id)) from factura_lineas)
         || '/' || (select count(*) from bitacora) || '/' || (select md5(string_agg(num || ':' || coalesce(proyecto_id, 0) || ':' || coalesce(contrato_id, 0), ',' order by num)) from facturas) into r;
       return r; end $f$;
-- Ejecuta de verdad la sentencia, que debe fallar con el código esperado sin dejar NADA escrito.
create function pg_temp.atomico(caso text, p_uid text, p_sql text, espera text) returns void language plpgsql as $f$
declare antes text := pg_temp.conteo(); got text := 'OK';
begin
  begin
    perform set_config('request.jwt.claim.sub', p_uid, true);
    execute 'set local role authenticated';
    execute p_sql;
    execute 'reset role';
  exception when others then
    got := sqlerrm; execute 'reset role';
  end;
  insert into resultados (caso, ok, obtenido)
  values (caso, got ilike '%' || espera || '%' and antes = pg_temp.conteo(), got || ' · ' || antes || ' → ' || pg_temp.conteo());
end $f$;
-- Constructores de documentos de carga.
create function pg_temp.lin(serv text, descr text, cant numeric, precio numeric) returns jsonb language sql as
  $f$ select jsonb_build_object('servicio_codigo', serv, 'descripcion', descr, 'cantidad', cant, 'precio', precio, 'monto', round(cant * precio, 2)) $f$;
create function pg_temp.carga(accion text, num int, fecha date, cliente int, lineas jsonb, extra jsonb, archivo text, hash text) returns text language sql as
  $f$ select format('select public.contabilizar_lote_facturas(%L::jsonb, jsonb_build_array(%L::jsonb), ''{}''::jsonb)',
      jsonb_build_object('archivo', archivo, 'hash', repeat(hash, 64), 'periodo_reporte', 'Periodo de prueba', 'base', 'accrual', 'filas', 1, 'rechazadas', 0)::text,
      (jsonb_build_object('tipo', 'factura', 'accion', accion, 'num', num, 'fecha', fecha, 'cliente_id', cliente, 'lineas', lineas) || extra)::text) $f$;
grant execute on function pg_temp.refrescar(), pg_temp.ids(text[]), pg_temp.asignar(text[], text), pg_temp.quitar(text[], text), pg_temp.dest(text),
  pg_temp.cab(int), pg_temp.conteo(), pg_temp.lin(text, text, numeric, numeric), pg_temp.carga(text, int, date, int, jsonb, jsonb, text, text) to public;

-- =============================================================================
-- M. La migración sobre datos reales
-- =============================================================================
select pg_temp.afirma('M0. Antes de migrar: 7 facturas, 13 líneas, M3 cerrado y la 017 bajada',
  $$select (select count(*) from facturas) = 7 and (select count(*) from factura_lineas) = 13
      and exists (select 1 from periodos where mes = pg_temp.mes(3) and estado = 'cerrado')
      and not exists (select 1 from information_schema.columns where table_name = 'factura_lineas' and column_name = 'proyecto_id')$$);
\i supabase/migrations/20261215120000_vinculo_lineas_factura.sql
select pg_temp.refrescar();
select set_config('request.jwt.claim.sub', pg_temp.uid('01'), false);

select pg_temp.afirma('M1. Cada línea tomó el destino de su cabecera, también la del mes cerrado (regla 3)',
  $$select not exists (select 1 from factura_lineas l join facturas f on f.id = l.factura_id
                        where l.contrato_id is distinct from f.contrato_id or l.proyecto_id is distinct from f.proyecto_id or l.cliente_id <> f.cliente_id)
      and pg_temp.dest('6001-1') = 'C1' and pg_temp.dest('6001-2') = 'C1' and pg_temp.dest('6002-2') = 'P1' and pg_temp.dest('6003-1') = '-'$$);
select pg_temp.afirma('M2. v_proyectos queda igual fila por fila',
  $$select not exists (select 1 from foto_proy a full join (select p.id as clave, to_jsonb(p) as fila from v_proyectos p) d on d.clave = a.clave where a.fila is distinct from d.fila)$$);
select pg_temp.afirma('M3. v_reporte_contratos_mes queda igual fila por fila (incluida la nota 7001 sobre el contrato 1)',
  $$select (select count(*) from foto_ctr) > 0 and not exists (select 1 from foto_ctr a full join
      (select r.mes::text || '|' || r.contrato_id as clave, to_jsonb(r) as fila from v_reporte_contratos_mes r) d on d.clave = a.clave where a.fila is distinct from d.fila)$$);
select pg_temp.afirma('M4. v_resultado_mes queda igual',
  $$select (select count(*) from foto_res) > 0 and not exists (select 1 from foto_res a full join
      (select r.mes::text as clave, to_jsonb(r) as fila from v_resultado_mes r) d on d.clave = a.clave where a.fila is distinct from d.fila)$$);
select pg_temp.afirma('M5. Ninguna cabecera cambió de valor',
  $$select not exists (select 1 from foto_cab a join facturas f on f.num = a.num where f.contrato_id is distinct from a.contrato_id or f.proyecto_id is distinct from a.proyecto_id)$$);
select pg_temp.afirma('M6. No se abrió ningún mes (los periodos siguen igual)',
  $$select not exists (select 1 from foto_periodos a full join periodos p on p.mes = a.mes where a.estado is distinct from p.estado)
      and exists (select 1 from periodos where mes = pg_temp.mes(3) and estado = 'cerrado')$$);
select pg_temp.afirma('M7. El respaldo conserva las 7 cabeceras de antes y la bitácora de la migración cuenta las líneas',
  $$select (select count(*) from respaldo_017.facturas_destino) = 7
      and exists (select 1 from bitacora where accion = 'Vínculo de líneas de factura' and origen = 'migracion'
                    and (datos ->> 'lineas_a_proyecto')::int = 2 and (datos ->> 'lineas_a_contrato')::int = 3 and (datos ->> 'lineas_sin_destino')::int = 8)$$);
select pg_temp.afirma('M8. El respaldo no es legible por anon ni authenticated',
  $$select not has_schema_privilege('authenticated', 'respaldo_017', 'usage') and not has_schema_privilege('anon', 'respaldo_017', 'usage')$$);
select pg_temp.afirma('M9. Tras migrar, la bitácora tiene dos entradas de la 017 (la de la base vacía y esta)',
  $$select (select count(*) from bitacora where accion = 'Vínculo de líneas de factura') = 2$$);

-- =============================================================================
-- A. Camino feliz
-- =============================================================================
select pg_temp.devuelve('A1. finanzas asigna 6003-1 y 6003-2 al proyecto 1 y la RPC devuelve 2', pg_temp.uid('02'), pg_temp.asignar(array['6003-1', '6003-2'], 'P1'), 2);
select pg_temp.afirma('A2. Las dos líneas quedan en P1, la tercera libre y la cabecera sin destino (repartida)',
  $$select pg_temp.dest('6003-1') = 'P1' and pg_temp.dest('6003-2') = 'P1' and pg_temp.dest('6003-3') = '-' and pg_temp.cab(6003) = '-'$$);
select pg_temp.afirma('A3. El listado muestra «repartida» para 6003 y el código para 6002 (P1) y nulo para 6004',
  $$select (select destino from v_facturas_listado where num = 6003) = 'repartida' and (select destino from v_facturas_listado where num = 6002) = 'PRY-1001'
      and (select destino from v_facturas_listado where num = 6004) is null$$);
select pg_temp.afirma('A4. El facturado del proyecto 1 subió exactamente 300 (de 500 a 800) y cuenta 2 facturas',
  $$select (select facturado from v_proyectos where id = 1) = 800 and (select n_facturas from v_proyectos where id = 1) = 2$$);
select pg_temp.afirma('A5. v_factura_lineas trae el cliente, el número, el mes, el destino y el estado del mes',
  $$select (select destino_codigo from v_factura_lineas where num = 6003 and n = 1) = 'PRY-1001'
      and (select destino_codigo from v_factura_lineas where num = 6003 and n = 3) is null
      and (select mes_cerrado from v_factura_lineas where num = 6001 and n = 1) and not (select mes_cerrado from v_factura_lineas where num = 6003 and n = 1)
      and (select cliente_id from v_factura_lineas where num = 6004) = 2$$);
select pg_temp.devuelve('A6. finanzas asigna la línea restante al mismo proyecto', pg_temp.uid('02'), pg_temp.asignar(array['6003-3'], 'P1'), 1);
select pg_temp.afirma('A7. Con todas las líneas en P1 la cabecera pasa a P1 y el listado muestra el código',
  $$select pg_temp.cab(6003) = 'P1' and (select destino from v_facturas_listado where num = 6003) = 'PRY-1001' and (select segmento from v_facturas_listado where num = 6003) = 'proyecto'$$);
select pg_temp.devuelve('A8. Asignar de nuevo lo que ya está en el destino no cambia nada (0)', pg_temp.uid('02'), pg_temp.asignar(array['6003-1', '6003-2', '6003-3'], 'P1'), 0);
select pg_temp.devuelve('A9. admin quita 6003-3 con motivo y la RPC devuelve 1', pg_temp.uid('01'), pg_temp.quitar(array['6003-3'], 'Va a otro proyecto'), 1);
select pg_temp.afirma('A10. La cabecera vuelve a ser nula y el facturado del proyecto 1 baja 300 (800)',
  $$select pg_temp.cab(6003) = '-' and pg_temp.dest('6003-3') = '-' and (select facturado from v_proyectos where id = 1) = 800$$);
select pg_temp.afirma('A11. La bitácora guarda las líneas asignadas (con subtotal) y el motivo de lo quitado con su destino anterior',
  $$select exists (select 1 from bitacora where accion = 'Asignar líneas de factura' and registro = 'PRY-1001' and datos -> 'lineas' @> '[{"num":6003,"n":1,"subtotal":100.00}]'::jsonb)
      and exists (select 1 from bitacora where accion = 'Quitar líneas de factura' and detalle = 'Va a otro proyecto'
                    and datos -> 'lineas' @> '[{"num":6003,"n":3,"destino_anterior":"PRY-1001"}]'::jsonb)$$);
select pg_temp.devuelve('A12. D4: finanzas asigna 6003-3 a un contrato no vigente (contrato 2) del mismo cliente', pg_temp.uid('02'), pg_temp.asignar(array['6003-3'], 'C2'), 1);
select pg_temp.afirma('A13. La factura 6003 queda repartida (P1, P1, C2) y el contrato 2 factura 300 en M1',
  $$select pg_temp.cab(6003) = '-' and (select destino from v_facturas_listado where num = 6003) = 'repartida'
      and (select facturado from v_reporte_contratos_mes where contrato_id = 2 and mes = pg_temp.mes(1)) = 300$$);
select pg_temp.devuelve('A14. D4: 6006-1 va al proyecto 3, que está cerrado (mismo cliente)', pg_temp.uid('02'), pg_temp.asignar(array['6006-1'], 'P3'), 1);
select pg_temp.devuelve('A15. Un contrato recibe líneas igual que un proyecto: 6005-1 ya está en C1, así que no cambia (0)', pg_temp.uid('02'), pg_temp.asignar(array['6005-1'], 'C1'), 0);
-- D1: la nota 7002 de 100 sobre 6006 (600 al proyecto 3 → luego 6006-1 a C1 y 6006-2 a C2): resta 60 a C1 y 40 a C2.
select pg_temp.devuelve('A16. Se quita 6006-1 del proyecto 3 con motivo', pg_temp.uid('02'), pg_temp.quitar(array['6006-1'], 'Reparto de prueba'), 1);
select pg_temp.devuelve('A17. 6006-1 va al contrato 1', pg_temp.uid('02'), pg_temp.asignar(array['6006-1'], 'C1'), 1);
select pg_temp.devuelve('A18. 6006-2 va al contrato 2', pg_temp.uid('02'), pg_temp.asignar(array['6006-2'], 'C2'), 1);
select pg_temp.afirma('A19. La cabecera de 6006 queda sin destino (repartida entre dos contratos)', $$select pg_temp.cab(6006) = '-'$$);
select pg_temp.afirma('A20. Antes de la nota: el facturado de M1 del contrato 1 es 1000 (6005) + 600 y el del contrato 2 es 300 + 400',
  $$select (select facturado from v_reporte_contratos_mes where contrato_id = 1 and mes = pg_temp.mes(1)) = 1600 - 100
      and (select facturado from v_reporte_contratos_mes where contrato_id = 2 and mes = pg_temp.mes(1)) = 700$$);
set sifi.migracion = 'on';
insert into notas_credito (num, fecha, cliente_id, factura_id, origen)
  select 7002, pg_temp.dia(1,12), 1, id, 'sistema' from facturas where num = 6006;
insert into nota_credito_lineas (nota_credito_id, n, servicio_codigo, descripcion, cantidad, precio)
  select id, 1, 'MI:IM:LA', 'Descuento 2', 1, 100 from notas_credito where num = 7002;
reset sifi.migracion;
select pg_temp.afirma('A21. D1: la nota 7002 resta 60 al contrato 1 (peso 600/1000) y 40 al contrato 2 (400/1000)',
  $$select (select facturado from v_reporte_contratos_mes where contrato_id = 1 and mes = pg_temp.mes(1)) = 1600 - 100 - 60
      and (select facturado from v_reporte_contratos_mes where contrato_id = 2 and mes = pg_temp.mes(1)) = 700 - 40$$);
select pg_temp.afirma('A22. D1: la nota 7001 (factura 6005, todo en el contrato 1) sigue restando 100 completos',
  $$select (select sum(facturado) from v_reporte_contratos_mes where mes = pg_temp.mes(1) and contrato_id in (1, 2)) = 1000 + 600 + 400 + 300 - 100 - 100$$);

-- =============================================================================
-- B. Reglas, bordes y permisos
-- =============================================================================
select pg_temp.dueno('B1. Regla 1: una línea no puede tener contrato y proyecto a la vez',
  $$update factura_lineas set contrato_id = 1, proyecto_id = 1 where id = (select id from lid where clave = '6004-1')$$, 'factura_lineas_un_destino');
select pg_temp.err('B2. Una línea de la factura de otro cliente no se asigna al proyecto 1: CLIENTE_DISTINTO', pg_temp.uid('02'), pg_temp.asignar(array['6004-1'], 'P1'), 'CLIENTE_DISTINTO', '6004');
select pg_temp.err('B3. Una línea del cliente 1 no va a un proyecto del cliente 2', pg_temp.uid('02'), pg_temp.asignar(array['6003-1'], 'P4'), 'CLIENTE_DISTINTO', '6003');
select pg_temp.dueno('B4. Por debajo, la FK compuesta impide un destino de otro cliente',
  $$update factura_lineas set proyecto_id = 4 where id = (select id from lid where clave = '6003-1')$$, 'factura_lineas_proyecto_fk');
select pg_temp.dueno('B5. Por debajo, la FK compuesta impide un contrato de otro cliente',
  $$update factura_lineas set contrato_id = 3 where id = (select id from lid where clave = '6003-3')$$, 'factura_lineas_contrato_fk');
select pg_temp.err('B6. Regla 2: asignar una línea de un mes cerrado da MES_CERRADO', pg_temp.uid('02'), pg_temp.asignar(array['6001-1'], 'P1') , 'MES_CERRADO', '6001/' || pg_temp.ym(3));
select pg_temp.err('B7. Regla 2: quitar una línea de un mes cerrado da MES_CERRADO', pg_temp.uid('02'), pg_temp.quitar(array['6001-1'], 'Intento de quitar'), 'MES_CERRADO');
select pg_temp.dueno('B8. El candado de mes también frena el cambio directo de la línea',
  $$update factura_lineas set proyecto_id = null, contrato_id = null where id = (select id from lid where clave = '6001-1')$$, 'MES_CERRADO');
select pg_temp.afirma('B9. Regla 3: la factura 6001 (contrato 1 completa) sigue con todas sus líneas en C1',
  $$select pg_temp.dest('6001-1') = 'C1' and pg_temp.dest('6001-2') = 'C1' and pg_temp.cab(6001) = 'C1'$$);
select pg_temp.err('B10. Reasignar exige quitar antes: LINEA_YA_ASIGNADA con la línea y su destino', pg_temp.uid('02'), pg_temp.asignar(array['6002-1'], 'P2'), 'LINEA_YA_ASIGNADA', '6002-1 → PRY-1001');
select pg_temp.err('B11. Una línea asignada a un contrato tampoco pasa directo a un proyecto', pg_temp.uid('02'), pg_temp.asignar(array['6005-1'], 'P1'), 'LINEA_YA_ASIGNADA', '6005-1 → CTR-001');
select pg_temp.err('B12. Quitar con motivo de 3 caracteres: MOTIVO_CORTO', pg_temp.uid('02'), pg_temp.quitar(array['6002-1'], 'abc'), 'MOTIVO_CORTO');
select pg_temp.err('B13. Quitar una línea sin asignar: LINEA_SIN_ASIGNAR', pg_temp.uid('02'), pg_temp.quitar(array['6004-1'], 'Motivo válido'), 'LINEA_SIN_ASIGNAR', '6004-1');
select pg_temp.devuelve('B14. Quitar con motivo válido y reasignar a otro proyecto sí se puede (quita 6002-1)', pg_temp.uid('02'), pg_temp.quitar(array['6002-1'], 'Corrección de proyecto'), 1);
select pg_temp.devuelve('B15. … y se asigna al proyecto 2', pg_temp.uid('02'), pg_temp.asignar(array['6002-1'], 'P2'), 1);
select pg_temp.afirma('B16. 6002 queda repartida entre P2 y P1 y el proyecto 2 factura 400',
  $$select pg_temp.dest('6002-1') = 'P2' and pg_temp.dest('6002-2') = 'P1' and pg_temp.cab(6002) = '-' and (select facturado from v_proyectos where id = 2) = 400$$);
select pg_temp.err('B17. Sin destino: DESTINO_INVALIDO', pg_temp.uid('02'), format('select public.asignar_lineas_factura(%s, null, null)', pg_temp.ids(array['6004-1'])), 'DESTINO_INVALIDO');
select pg_temp.err('B18. Con proyecto y contrato a la vez: DESTINO_INVALIDO', pg_temp.uid('02'), format('select public.asignar_lineas_factura(%s, 1, 1)', pg_temp.ids(array['6003-1'])), 'DESTINO_INVALIDO');
select pg_temp.err('B19. Destino inexistente: DESTINO_NO_EXISTE', pg_temp.uid('02'), format('select public.asignar_lineas_factura(%s, 999, null)', pg_temp.ids(array['6003-1'])), 'DESTINO_NO_EXISTE');
select pg_temp.err('B20. Selección vacía: SELECCION_VACIA', pg_temp.uid('02'), $$select public.asignar_lineas_factura(array[]::bigint[], 1, null)$$, 'SELECCION_VACIA');
select pg_temp.err('B21. Selección nula: SELECCION_VACIA', pg_temp.uid('02'), $$select public.asignar_lineas_factura(null, 1, null)$$, 'SELECCION_VACIA');
select pg_temp.err('B22. Quitar con selección vacía: SELECCION_VACIA', pg_temp.uid('02'), $$select public.quitar_lineas_factura(array[]::bigint[], 'Motivo válido')$$, 'SELECCION_VACIA');
select pg_temp.err('B23. Más de 1000 líneas: SELECCION_EXCEDE_TOPE con la cantidad', pg_temp.uid('02'),
  $$select public.asignar_lineas_factura(array(select generate_series(1, 1001))::bigint[], 1, null)$$, 'SELECCION_EXCEDE_TOPE', '1001');
select pg_temp.err('B24. Una línea que no existe: LINEA_NO_EXISTE con su id', pg_temp.uid('02'), $$select public.asignar_lineas_factura(array[999999]::bigint[], 1, null)$$, 'LINEA_NO_EXISTE', '999999');
select pg_temp.err('B25. Quitar una línea que no existe: LINEA_NO_EXISTE', pg_temp.uid('02'), $$select public.quitar_lineas_factura(array[999999]::bigint[], 'Motivo válido')$$, 'LINEA_NO_EXISTE');
select pg_temp.atomico('B26. Todo o nada: una línea libre y otra de mes cerrado → MES_CERRADO y la libre sigue libre', pg_temp.uid('02'),
  pg_temp.asignar(array['6007-1', '6001-1'], 'P2'), 'MES_CERRADO');
select pg_temp.atomico('B27. Todo o nada: una libre y otra ya asignada a otro destino → LINEA_YA_ASIGNADA', pg_temp.uid('02'),
  pg_temp.asignar(array['6007-1', '6002-1'], 'P1'), 'LINEA_YA_ASIGNADA');
select pg_temp.atomico('B28. Todo o nada: una libre y otra de otro cliente → CLIENTE_DISTINTO', pg_temp.uid('02'),
  pg_temp.asignar(array['6007-1', '6004-1'], 'P1'), 'CLIENTE_DISTINTO');
select pg_temp.atomico('B29. Todo o nada al quitar: una asignada y otra libre → LINEA_SIN_ASIGNAR', pg_temp.uid('02'),
  pg_temp.quitar(array['6002-2', '6007-1'], 'Motivo válido'), 'LINEA_SIN_ASIGNAR');
select pg_temp.err('B30. ' || r.rol || ' no asigna: SIN_PERMISO', r.uid, pg_temp.asignar(array['6007-1'], 'P1'), 'SIN_PERMISO')
  from usuarios_rol r where r.rol not in ('admin', 'finanzas') order by r.rol;
select pg_temp.err('B31. ' || r.rol || ' no quita: SIN_PERMISO', r.uid, pg_temp.quitar(array['6002-2'], 'Motivo válido'), 'SIN_PERMISO')
  from usuarios_rol r where r.rol not in ('admin', 'finanzas') order by r.rol;
select pg_temp.afirma('B32. admin asigna y la prueba se deshace',
  $$select pg_temp.prueba(pg_temp.uid('01'), pg_temp.asignar(array['6007-1'], 'P1')) = 'OK'$$);
select pg_temp.afirma('B33. Solo authenticated ejecuta las dos RPC (anon no)',
  $$select has_function_privilege('authenticated', 'public.asignar_lineas_factura(bigint[],bigint,bigint)', 'execute')
      and has_function_privilege('authenticated', 'public.quitar_lineas_factura(bigint[],text)', 'execute')
      and not has_function_privilege('anon', 'public.asignar_lineas_factura(bigint[],bigint,bigint)', 'execute')
      and not has_function_privilege('anon', 'public.quitar_lineas_factura(bigint[],text)', 'execute')$$);
select pg_temp.dueno('B34. R4: la cabecera no se escribe a mano (UPDATE): FACTURA_DESTINO_DERIVADO',
  $$update facturas set proyecto_id = 4 where num = 6004$$, 'FACTURA_DESTINO_DERIVADO');
select pg_temp.dueno('B35. R4: ni al insertar una factura con destino',
  $$insert into facturas (num, fecha, cliente_id, proyecto_id, estado, origen, emitida_en) values (6990, pg_temp.dia(1,14), 1, 1, 'emitida', 'sistema', now())$$, 'FACTURA_DESTINO_DERIVADO');
select pg_temp.dueno_chk('B36. Con sifi.migracion = on (una migración o la bajada) sí se puede escribir la cabecera',
  $$set local sifi.migracion = 'on'; update facturas set proyecto_id = 4 where num = 6004$$,
  $$select (select proyecto_id from facturas where num = 6004) = 4$$);
select pg_temp.dueno_chk('B37. R6: una línea insertada sin cliente_id lo toma de su factura',
  $$insert into factura_lineas (factura_id, n, servicio_codigo, descripcion, cantidad, precio) select id, 9, 'MI:IM:LA', 'Nueva', 1, 1 from facturas where num = 6004$$,
  $$select (select l.cliente_id from factura_lineas l join facturas f on f.id = l.factura_id where f.num = 6004 and l.n = 9) = 2$$);
select pg_temp.dueno_chk('B38. R6: si la factura cambia de cliente, sus líneas sin destino lo siguen',
  $$update facturas set cliente_id = 1 where num = 6004$$,
  $$select (select count(*) from factura_lineas l join facturas f on f.id = l.factura_id where f.num = 6004 and l.cliente_id = 1) = 1$$);
select pg_temp.dueno('B39. R6: una factura con líneas asignadas no puede cambiar de cliente por debajo (FK compuesta)',
  $$update facturas set cliente_id = 2 where num = 6003$$, 'violates foreign key');
select pg_temp.afirma('B40. uso_maestro cuenta facturas por líneas: el proyecto 1 está en 2 facturas y el contrato 2 en 2',
  $$select (interno.uso_maestro('proyecto', '1') -> 'referencias' ->> 'facturas')::int = 2
      and (interno.uso_maestro('contrato', '2') -> 'referencias' ->> 'facturas')::int = 2
      and (interno.uso_maestro('proyecto', '3') -> 'referencias' ->> 'facturas')::int = 0$$);
select pg_temp.hace('B41. Un proyecto con líneas asignadas no se elimina: MAESTRO_EN_USO', pg_temp.uid('01'), $$select public.eliminar_maestro('proyecto', '1')$$, 'MAESTRO_EN_USO');
select pg_temp.afirma('B42. Las vistas nuevas son security_invoker',
  $$select (select count(*) from pg_class where relname in ('v_factura_lineas', 'v_facturas_listado', 'v_proyectos', 'v_reporte_contratos_mes')
              and 'security_invoker=true' = any (reloptions)) = 4$$);

-- =============================================================================
-- C. Carga de QuickBooks (R1, R2, D2, R7)
-- =============================================================================
select pg_temp.carga_ok('C1. finanzas crea la factura 6010 con 3 líneas (sin referencia)', pg_temp.uid('02'),
  pg_temp.carga('crear', 6010, pg_temp.dia(1,15), 1,
    jsonb_build_array(pg_temp.lin('MI:IM:LA', 'Uno', 1, 100), pg_temp.lin('BI:AL:LA', 'Dos', 1, 200), pg_temp.lin('MI:OI:LA', 'Tres', 1, 300)), '{}'::jsonb, 'c1.csv', '1'));
select pg_temp.refrescar();
select pg_temp.afirma('C2. La factura nace sin destino en la cabecera ni en las líneas y el resultado trae los contadores nuevos en cero',
  $$select pg_temp.cab(6010) = '-' and pg_temp.dest('6010-1') = '-' and pg_temp.dest('6010-3') = '-'
      and (select r ->> 'lineas_sin_vinculo' from ultima) = '0' and (select r ->> 'repartos_conservados' from ultima) = '0'
      and (select r -> 'facturas_con_vinculo_perdido' from ultima) = '[]'::jsonb$$);
select pg_temp.devuelve('C3a. Se reparte: 6010-1 al proyecto 1', pg_temp.uid('02'), pg_temp.asignar(array['6010-1'], 'P1'), 1);
select pg_temp.devuelve('C3b. 6010-2 al proyecto 2', pg_temp.uid('02'), pg_temp.asignar(array['6010-2'], 'P2'), 1);
select pg_temp.devuelve('C3c. 6010-3 al contrato 1', pg_temp.uid('02'), pg_temp.asignar(array['6010-3'], 'C1'), 1);

-- R1: recarga con un cambio de precio en la línea 3 (las tres conservan su vínculo)
select pg_temp.carga_ok('C4. Recarga sin cambiar líneas ni servicios (solo el precio de la 3): conserva el reparto', pg_temp.uid('02'),
  pg_temp.carga('actualizar', 6010, pg_temp.dia(1,15), 1,
    jsonb_build_array(pg_temp.lin('MI:IM:LA', 'Uno', 1, 100), pg_temp.lin('BI:AL:LA', 'Dos', 1, 200), pg_temp.lin('MI:OI:LA', 'Tres', 1, 310)), '{}'::jsonb, 'c2.csv', '2'));
select pg_temp.refrescar();
select pg_temp.afirma('C5. El reparto sigue (P1, P2, C1), la cabecera sin destino y lineas_sin_vinculo = 0',
  $$select pg_temp.dest('6010-1') = 'P1' and pg_temp.dest('6010-2') = 'P2' and pg_temp.dest('6010-3') = 'C1' and pg_temp.cab(6010) = '-'
      and (select r ->> 'lineas_sin_vinculo' from ultima) = '0'$$);
select pg_temp.carga_ok('C6. Recarga con una línea nueva al final', pg_temp.uid('02'),
  pg_temp.carga('actualizar', 6010, pg_temp.dia(1,15), 1,
    jsonb_build_array(pg_temp.lin('MI:IM:LA', 'Uno', 1, 100), pg_temp.lin('BI:AL:LA', 'Dos', 1, 200), pg_temp.lin('MI:OI:LA', 'Tres', 1, 310), pg_temp.lin('MI:IM:LI', 'Cuatro', 1, 50)),
    '{}'::jsonb, 'c3.csv', '3'));
select pg_temp.refrescar();
select pg_temp.afirma('C7. La línea nueva queda sin asignar y las demás conservan su vínculo',
  $$select pg_temp.dest('6010-4') = '-' and pg_temp.dest('6010-1') = 'P1' and pg_temp.dest('6010-2') = 'P2' and pg_temp.dest('6010-3') = 'C1'
      and (select r ->> 'lineas_sin_vinculo' from ultima) = '0'$$);
select pg_temp.carga_ok('C8. Recarga que cambia el servicio de la línea 3 y elimina la 4: la 3 pierde su vínculo', pg_temp.uid('02'),
  pg_temp.carga('actualizar', 6010, pg_temp.dia(1,15), 1,
    jsonb_build_array(pg_temp.lin('MI:IM:LA', 'Uno', 1, 100), pg_temp.lin('BI:AL:LA', 'Dos', 1, 200), pg_temp.lin('MI:IM:LI', 'Tres', 1, 310)), '{}'::jsonb, 'c4.csv', '4'));
select pg_temp.refrescar();
select pg_temp.afirma('C9. lineas_sin_vinculo = 1 y se informa la factura 6010; 1 y 2 conservan; la 3 queda libre',
  $$select (select r ->> 'lineas_sin_vinculo' from ultima) = '1' and (select r -> 'facturas_con_vinculo_perdido' from ultima) = '[6010]'::jsonb
      and pg_temp.dest('6010-1') = 'P1' and pg_temp.dest('6010-2') = 'P2' and pg_temp.dest('6010-3') = '-'$$);
select pg_temp.afirma('C10. El lote registró lo mismo en la bitácora de «Contabilizar carga»',
  $$select exists (select 1 from bitacora where accion = 'Contabilizar carga' and (datos ->> 'lineas_sin_vinculo')::int = 1 and datos -> 'facturas_con_vinculo_perdido' = '[6010]'::jsonb)$$);
select pg_temp.devuelve('C11. 6010-3 vuelve al contrato 1', pg_temp.uid('02'), pg_temp.asignar(array['6010-3'], 'C1'), 1);

-- D2: la recarga con referencia no toca un reparto
select pg_temp.carga_ok('C12. D2: recarga de la factura repartida con la referencia proyecto 2: no se toca el reparto', pg_temp.uid('02'),
  pg_temp.carga('actualizar', 6010, pg_temp.dia(1,15), 1,
    jsonb_build_array(pg_temp.lin('MI:IM:LA', 'Uno', 1, 100), pg_temp.lin('BI:AL:LA', 'Dos', 1, 210), pg_temp.lin('MI:IM:LI', 'Tres', 1, 310)),
    '{"proyecto_id": 2}'::jsonb, 'c5.csv', '5'));
select pg_temp.refrescar();
select pg_temp.afirma('C13. El reparto se conservó (P1, P2, C1), repartos_conservados = 1 y no hay vínculos perdidos',
  $$select pg_temp.dest('6010-1') = 'P1' and pg_temp.dest('6010-2') = 'P2' and pg_temp.dest('6010-3') = 'C1' and pg_temp.cab(6010) = '-'
      and (select r ->> 'repartos_conservados' from ultima) = '1' and (select r ->> 'lineas_sin_vinculo' from ultima) = '0'
      and exists (select 1 from bitacora where accion = 'Contabilizar carga' and (datos ->> 'repartos_conservados')::int = 1 and datos -> 'nums_repartos_conservados' = '[6010]'::jsonb)$$);

-- R2: referencia de la carga
select pg_temp.carga_ok('C14. R2: se crea 6011 con la referencia proyecto 1', pg_temp.uid('02'),
  pg_temp.carga('crear', 6011, pg_temp.dia(1,16), 1,
    jsonb_build_array(pg_temp.lin('MI:IM:LA', 'Uno', 1, 80), pg_temp.lin('BI:AL:LA', 'Dos', 1, 90)), '{"proyecto_id": 1}'::jsonb, 'c6.csv', '6'));
select pg_temp.refrescar();
select pg_temp.afirma('C15. Todas sus líneas van al proyecto 1 y la cabecera también',
  $$select pg_temp.dest('6011-1') = 'P1' and pg_temp.dest('6011-2') = 'P1' and pg_temp.cab(6011) = 'P1'$$);
select pg_temp.carga_ok('C16. R2: recarga de 6011 (no repartida) con la referencia contrato 1: todas sus líneas pasan al contrato', pg_temp.uid('02'),
  pg_temp.carga('actualizar', 6011, pg_temp.dia(1,16), 1,
    jsonb_build_array(pg_temp.lin('MI:IM:LA', 'Uno', 1, 80), pg_temp.lin('BI:AL:LA', 'Dos', 1, 95)), '{"contrato_id": 1}'::jsonb, 'c7.csv', '7'));
select pg_temp.refrescar();
select pg_temp.afirma('C17. Las dos líneas están en C1, la cabecera en C1 y repartos_conservados = 0',
  $$select pg_temp.dest('6011-1') = 'C1' and pg_temp.dest('6011-2') = 'C1' and pg_temp.cab(6011) = 'C1' and (select r ->> 'repartos_conservados' from ultima) = '0'$$);

-- Cambio de cliente: ninguna línea conserva el vínculo y no hay error de FK
select pg_temp.carga_ok('C18. Recarga que cambia el cliente de 6010 al cliente 2: sin error', pg_temp.uid('02'),
  pg_temp.carga('actualizar', 6010, pg_temp.dia(1,15), 2,
    jsonb_build_array(pg_temp.lin('MI:IM:LA', 'Uno', 1, 100), pg_temp.lin('BI:AL:LA', 'Dos', 1, 215), pg_temp.lin('MI:IM:LI', 'Tres', 1, 310)), '{}'::jsonb, 'c8.csv', '8'));
select pg_temp.refrescar();
select pg_temp.afirma('C19. Todas sus líneas pasan al cliente 2 sin vínculo, la cabecera queda sin destino y se informan 3 líneas sin vínculo',
  $$select (select cliente_id from facturas where num = 6010) = 2 and pg_temp.dest('6010-1') = '-' and pg_temp.dest('6010-2') = '-' and pg_temp.dest('6010-3') = '-'
      and pg_temp.cab(6010) = '-' and not exists (select 1 from factura_lineas l join facturas f on f.id = l.factura_id where f.num = 6010 and l.cliente_id <> 2)
      and (select r ->> 'lineas_sin_vinculo' from ultima) = '3'$$);

-- R7: reversión
select pg_temp.hace('C20. Se revierte el lote del cambio de cliente (c8.csv)', pg_temp.uid('02'),
  $$select public.revertir_lote((select id from lotes where archivo = 'c8.csv'), 'Reversión de prueba')$$, 'OK');
select pg_temp.refrescar();
select pg_temp.afirma('C21. Vuelve el cliente 1 y el reparto exacto de la foto (P1, P2, C1)',
  $$select (select cliente_id from facturas where num = 6010) = 1 and pg_temp.dest('6010-1') = 'P1' and pg_temp.dest('6010-2') = 'P2' and pg_temp.dest('6010-3') = 'C1'
      and pg_temp.cab(6010) = '-' and not exists (select 1 from factura_lineas l join facturas f on f.id = l.factura_id where f.num = 6010 and l.cliente_id <> 1)$$);
select pg_temp.carga_ok('C22. Otra recarga de 6010 (c9.csv)', pg_temp.uid('02'),
  pg_temp.carga('actualizar', 6010, pg_temp.dia(1,15), 1,
    jsonb_build_array(pg_temp.lin('MI:IM:LA', 'Uno', 1, 100), pg_temp.lin('BI:AL:LA', 'Dos', 1, 220), pg_temp.lin('MI:IM:LI', 'Tres', 1, 310)), '{}'::jsonb, 'c9.csv', '9'));
select pg_temp.refrescar();
select pg_temp.devuelve('C23. Se quita 6010-1 (P1) con motivo', pg_temp.uid('02'), pg_temp.quitar(array['6010-1'], 'Cambio tras la carga'), 1);
select pg_temp.devuelve('C24. … y va al proyecto 2 (distinto al de la foto)', pg_temp.uid('02'), pg_temp.asignar(array['6010-1'], 'P2'), 1);
select pg_temp.hace('C25. Se revierte c9.csv', pg_temp.uid('02'),
  $$select public.revertir_lote((select id from lotes where archivo = 'c9.csv'), 'Reversión con descarte')$$, 'OK');
select pg_temp.refrescar();
select pg_temp.afirma('C26. La línea 1 vuelve a P1 (la foto) y la bitácora de la reversión cuenta 1 vínculo descartado',
  $$select pg_temp.dest('6010-1') = 'P1' and pg_temp.dest('6010-2') = 'P2' and pg_temp.dest('6010-3') = 'C1'
      and exists (select 1 from bitacora where accion = 'Revertir carga' and detalle = 'Reversión con descarte' and (datos ->> 'vinculos_descartados')::int = 1)$$);
select pg_temp.carga_ok('C27. Se crea 6012 con referencia proyecto 1 (c10.csv)', pg_temp.uid('02'),
  pg_temp.carga('crear', 6012, pg_temp.dia(1,17), 1, jsonb_build_array(pg_temp.lin('MI:IM:LA', 'Uno', 1, 33)), '{"proyecto_id": 1}'::jsonb, 'c10.csv', 'a'));
select pg_temp.afirma('C28. 6012 está en el proyecto 1', $$select pg_temp.cab(6012) = 'P1' and (select count(*) from factura_lineas l join facturas f on f.id = l.factura_id where f.num = 6012 and l.proyecto_id = 1) = 1$$);
select pg_temp.hace('C29. Se revierte el lote que creó 6012: la factura y sus líneas con destino se borran sin error', pg_temp.uid('02'),
  $$select public.revertir_lote((select id from lotes where archivo = 'c10.csv'), 'Reversión de creación')$$, 'OK');
select pg_temp.afirma('C30. 6012 ya no existe y no quedó ninguna línea huérfana',
  $$select not exists (select 1 from facturas where num = 6012) and not exists (select 1 from factura_lineas l where not exists (select 1 from facturas f where f.id = l.factura_id))$$);

-- Lote anterior a la 017: la foto no trae el vínculo de las líneas; se aplica el destino de la cabecera de la foto
select pg_temp.carga_ok('C31. Se crea 6013 (c11.csv) con 2 líneas', pg_temp.uid('02'),
  pg_temp.carga('crear', 6013, pg_temp.dia(1,18), 1, jsonb_build_array(pg_temp.lin('MI:IM:LA', 'Uno', 1, 10), pg_temp.lin('BI:AL:LA', 'Dos', 1, 20)), '{}'::jsonb, 'c11.csv', 'b'));
select pg_temp.refrescar();
select pg_temp.carga_ok('C32. Se recarga 6013 (c12.csv) con un cambio de precio', pg_temp.uid('02'),
  pg_temp.carga('actualizar', 6013, pg_temp.dia(1,18), 1, jsonb_build_array(pg_temp.lin('MI:IM:LA', 'Uno', 1, 10), pg_temp.lin('BI:AL:LA', 'Dos', 1, 25)), '{}'::jsonb, 'c12.csv', 'c'));
-- La foto se reescribe como la dejaría una carga anterior a la 017: sin vínculo en las líneas y con el proyecto 2 en la cabecera.
set sifi.migracion = 'on';
update lote_documentos
   set antes = jsonb_set(jsonb_set(antes, '{lineas}', (select jsonb_agg(e - 'contrato_id' - 'proyecto_id') from jsonb_array_elements(antes -> 'lineas') e)),
                         '{cabecera,proyecto_id}', '2'::jsonb)
 where lote_id = (select id from lotes where archivo = 'c12.csv');
reset sifi.migracion;
select pg_temp.hace('C33. Se revierte c12.csv (foto anterior a la 017)', pg_temp.uid('02'),
  $$select public.revertir_lote((select id from lotes where archivo = 'c12.csv'), 'Reversión de foto antigua')$$, 'OK');
select pg_temp.refrescar();
select pg_temp.afirma('C34. Todas las líneas de 6013 toman el destino de la cabecera de la foto (proyecto 2) y la cabecera lo deriva',
  $$select pg_temp.dest('6013-1') = 'P2' and pg_temp.dest('6013-2') = 'P2' and pg_temp.cab(6013) = 'P2'$$);

-- =============================================================================
-- D. Bajada y reaplicación
-- =============================================================================
select pg_temp.afirma('D0. Hay facturas repartidas (6002, 6003, 6006 y 6010)',
  $$select (select count(*) from (select factura_id from factura_lineas group by factura_id
             having not ((count(contrato_id) = 0 and count(proyecto_id) = 0)
                      or (count(contrato_id) = count(*) and count(distinct contrato_id) = 1)
                      or (count(proyecto_id) = count(*) and count(distinct proyecto_id) = 1))) x) = 4$$);
create temp table antes_bajada as select pg_temp.conteo() as huella, (select count(*) from facturas) as n_fact, (select count(*) from factura_lineas) as n_lin,
  (select count(*) from bitacora) as n_bit;
grant select on antes_bajada to public;

\setenv HUMO_BASE :DBNAME
\set cod_bajada `psql -X -q -d "$HUMO_BASE" -v ON_ERROR_STOP=1 -f supabase/rollback/20261215120000_vinculo_lineas_factura.down.sql >/dev/null 2>&1; echo $?`
\set msg_bajada `psql -X -q -d "$HUMO_BASE" -v ON_ERROR_STOP=1 -f supabase/rollback/20261215120000_vinculo_lineas_factura.down.sql 2>&1 | grep -c 'VINCULO_EN_USO'`
select pg_temp.afirma('D1. Con facturas repartidas la bajada aborta con error', 'select ' || :cod_bajada || ' <> 0');
select pg_temp.afirma('D2. El aborto avisa VINCULO_EN_USO y no cambió nada',
  'select ' || :msg_bajada || ' > 0 and pg_temp.conteo() = (select huella from antes_bajada)'
  || ' and exists (select 1 from information_schema.columns where table_name = ''factura_lineas'' and column_name = ''proyecto_id'')');

-- Se deja un solo destino por factura: las repartidas quedan sin asignar.
update factura_lineas set contrato_id = null, proyecto_id = null
 where factura_id in (select factura_id from factura_lineas group by factura_id
                       having not ((count(contrato_id) = 0 and count(proyecto_id) = 0)
                                or (count(contrato_id) = count(*) and count(distinct contrato_id) = 1)
                                or (count(proyecto_id) = count(*) and count(distinct proyecto_id) = 1)));
create temp table antes_bajada2 as select pg_temp.conteo() as huella, (select count(*) from bitacora) as n_bit;
create temp table cab_antes as select num, coalesce('P' || proyecto_id, 'C' || contrato_id, '-') as d from facturas;
grant select on antes_bajada2, cab_antes to public;

\i supabase/rollback/20261215120000_vinculo_lineas_factura.down.sql

create temp table fb_funciones as select * from pg_temp.foto_funciones();
create temp table fb_vistas as select * from pg_temp.foto_vistas();
create temp table fb_estructura as select * from pg_temp.foto_estructura();
create function pg_temp.dif(a text, b text) returns text language plpgsql as $f$
declare r text;
begin
  execute format($q$select coalesce(string_agg(coalesce(x.clave, y.clave), ', ' order by coalesce(x.clave, y.clave)), '')
                    from %I x full join %I y on y.clave = x.clave where x.h is distinct from y.h$q$, a, b) into r;
  return r;
end $f$;
select pg_temp.afirma('D3. Tras la bajada las funciones son idénticas a las de la 016', $$select pg_temp.dif('f16_funciones', 'fb_funciones') = ''$$);
select pg_temp.afirma('D4. Tras la bajada las vistas (con sus opciones) son idénticas a las de la 016', $$select pg_temp.dif('f16_vistas', 'fb_vistas') = ''$$);
select pg_temp.afirma('D5. Tras la bajada la estructura (columnas, restricciones, índices, triggers y políticas) es idéntica a la de la 016',
  $$select pg_temp.dif('f16_estructura', 'fb_estructura') = ''$$);
select pg_temp.afirma('D6. Tras la bajada las columnas, las RPC y el respaldo ya no existen',
  $$select not exists (select 1 from information_schema.columns where table_name = 'factura_lineas' and column_name in ('cliente_id', 'contrato_id', 'proyecto_id'))
      and to_regprocedure('public.asignar_lineas_factura(bigint[],bigint,bigint)') is null
      and to_regprocedure('public.quitar_lineas_factura(bigint[],text)') is null
      and to_regnamespace('respaldo_017') is null$$);
select pg_temp.afirma('D7. Tras la bajada no se perdió ninguna factura ni línea y cada cabecera conserva el destino que tenía',
  $$select (select count(*) from facturas) = (select n_fact from antes_bajada) and (select count(*) from factura_lineas) = (select n_lin from antes_bajada)
      and not exists (select 1 from cab_antes c join facturas f on f.num = c.num where coalesce('P' || f.proyecto_id, 'C' || f.contrato_id, '-') <> c.d)$$);
select pg_temp.afirma('D8. Tras la bajada la bitácora conserva todo lo anterior', $$select (select count(*) from bitacora) >= (select n_bit from antes_bajada2)$$);
select pg_temp.dueno('D9. Tras la bajada la cabecera vuelve a escribirse a mano (ya no hay guardia)',
  $$update facturas set proyecto_id = 4, contrato_id = null where num = 6004$$, 'OK');

\i supabase/migrations/20261215120000_vinculo_lineas_factura.sql
select pg_temp.refrescar();
create temp table fr_funciones as select * from pg_temp.foto_funciones();
create temp table fr_vistas as select * from pg_temp.foto_vistas();
create temp table fr_estructura as select * from pg_temp.foto_estructura();
select pg_temp.afirma('D10. Reaplicada la 017, las funciones son idénticas a las de la primera aplicación', $$select pg_temp.dif('f17_funciones', 'fr_funciones') = ''$$);
select pg_temp.afirma('D11. Reaplicada la 017, las vistas son idénticas', $$select pg_temp.dif('f17_vistas', 'fr_vistas') = ''$$);
select pg_temp.afirma('D12. Reaplicada la 017, la estructura es idéntica', $$select pg_temp.dif('f17_estructura', 'fr_estructura') = ''$$);
select pg_temp.afirma('D13. Reaplicada, cada línea volvió a tomar el destino de su cabecera y nada cambió de valor',
  $$select not exists (select 1 from factura_lineas l join facturas f on f.id = l.factura_id where l.contrato_id is distinct from f.contrato_id or l.proyecto_id is distinct from f.proyecto_id)
      and not exists (select 1 from cab_antes c join facturas f on f.num = c.num where coalesce('P' || f.proyecto_id, 'C' || f.contrato_id, '-') <> c.d and c.num <> 6004)$$);
select pg_temp.afirma('D14. La bitácora tiene tres entradas de la 017 (base vacía, primera aplicación con datos y esta)',
  $$select (select count(*) from bitacora where accion = 'Vínculo de líneas de factura') = 3$$);

\set cod_dup `psql -X -q -d "$HUMO_BASE" -v ON_ERROR_STOP=1 -f supabase/migrations/20261215120000_vinculo_lineas_factura.sql >/dev/null 2>&1; echo $?`
\set msg_dup `psql -X -q -d "$HUMO_BASE" -v ON_ERROR_STOP=1 -f supabase/migrations/20261215120000_vinculo_lineas_factura.sql 2>&1 | grep -c 'VINCULO_LINEAS_YA_APLICADO'`
select pg_temp.afirma('D15. Aplicar la 017 sin bajar: psql sale con error y avisa VINCULO_LINEAS_YA_APLICADO',
  'select ' || :cod_dup || ' <> 0 and ' || :msg_dup || ' > 0 and (select count(*) from bitacora where accion = ''Vínculo de líneas de factura'') = 3');
select pg_temp.hace('D16. Reaplicada la 017, finanzas vuelve a asignar (6007-1 al proyecto 2)', pg_temp.uid('02'), pg_temp.asignar(array['6007-1'], 'P2'), 'OK');

\o
\pset footer off
select n, case when ok then '✅' else '❌' end as r, caso, case when ok then '' else obtenido end as detalle from resultados order by n;
select count(*) filter (where ok) || ' de ' || count(*) || ' ✅' as resumen from resultados;
