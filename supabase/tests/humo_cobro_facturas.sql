-- Prueba de la migración 015 (cobro de facturas, F11). Se ejecuta sobre base nueva con stub + 001 a 015
-- (aplicadas), desde la RAÍZ del repositorio (usa \i con ruta relativa y lanza psql hijos con las variables PG* y DBNAME):
--   psql -d <base> -f supabase/tests/humo_cobro_facturas.sql
-- Cubre, con un usuario por rol (admin, finanzas, operaciones, gerencia, consulta) y uno inactivo:
--   C  camino feliz: marcar en lote, quitar con motivo, mes cerrado permitido sin tocar montos, vista del listado;
--   B  bordes y errores: permisos por rol, ids, fechas, motivo, todo o nada, el candado de mes cerrado sigue intacto,
--      sin escritura directa, checks de tabla e ids repetidos;
--   R  recarga y reversión de lotes de QuickBooks: no pisan la marca; revertir un lote que creó una factura cobrada
--      la borra (queda la bitácora); las notas de crédito no se cobran;
--   D  bajada (destructiva: borra las marcas) y reaplicación; la 015 no se aplica dos veces.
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

-- ---------- Semilla ----------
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

insert into servicios (codigo, nombre, unidad, precio_ref) values ('MI:HD:LA','Help desk','Hora',65),('BI:OS:LA','Visita en sitio','Hora',150);
insert into clientes (nombre) values ('Cliente Uno SA'),('Cliente Dos SA');
insert into contratos (cliente_id, servicio_codigo, inicio, fin, fee) values (1,'MI:HD:LA','2025-01-01','2030-12-31',1850);
-- 4001 y 4002 en M1 (abierto); 4003 en M3 (se cierra en C3). Una nota de crédito sobre 4001.
insert into facturas (num, fecha, cliente_id, contrato_id, estado, origen, emitida_en) values
  (4001, pg_temp.dia(1,5), 1, 1, 'emitida', 'sistema', now()),
  (4002, pg_temp.dia(1,6), 1, 1, 'emitida', 'sistema', now()),
  (4003, pg_temp.dia(3,5), 1, 1, 'emitida', 'sistema', now());
insert into factura_lineas (factura_id, n, servicio_codigo, descripcion, cantidad, precio)
  select id, 1, 'MI:HD:LA', 'Servicio', 1, 1850 from facturas where num in (4001, 4002, 4003);
insert into notas_credito (num, fecha, cliente_id, factura_id, origen)
  select 5001, pg_temp.dia(1,8), 1, id, 'sistema' from facturas where num = 4001;
reset sifi.migracion;
-- Sesión como admin: las vistas filtran por interno.usuario_activo() (auth.uid()); cada prueba fija su propio usuario.
select set_config('request.jwt.claim.sub', pg_temp.uid('01'), false);

create temp table resultados (n serial, caso text, ok boolean, obtenido text);
grant all on resultados to public; grant all on resultados_n_seq to public;
create temp table usuarios_rol (rol text primary key, uid text);
insert into usuarios_rol values ('admin', pg_temp.uid('01')), ('finanzas', pg_temp.uid('02')), ('operaciones', pg_temp.uid('03')),
  ('gerencia', pg_temp.uid('04')), ('consulta', pg_temp.uid('05')), ('inactivo', pg_temp.uid('06'));
grant select on usuarios_rol to public;

-- ---------- Ayudas ----------
-- Afirma que una consulta devuelve verdadero.
create function pg_temp.afirma(caso text, consulta text) returns void language plpgsql as $f$
declare got boolean;
begin
  execute consulta into got;
  insert into resultados (caso, ok, obtenido) values (caso, coalesce(got, false), got::text);
end $f$;

-- Ejecuta la sentencia de verdad (sin deshacerla) como el usuario; pasa si el mensaje contiene lo esperado.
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

-- Ejecuta la sentencia como el usuario y SIEMPRE la deshace. Devuelve 'OK' (o 'OK:<valor del chequeo>') si no hubo error,
-- o 'MENSAJE|detalle' si lo hubo. El chequeo opcional se evalúa antes de deshacer.
create function pg_temp.prueba(p_uid text, p_sql text, p_chk text default null) returns text language plpgsql as $f$
declare v_chk text; v_det text;
begin
  perform set_config('request.jwt.claim.sub', p_uid, true);
  execute 'set local role authenticated';
  execute p_sql;
  if p_chk is not null then execute p_chk into v_chk; end if;
  raise exception 'FIN_OK:%', coalesce(v_chk, '');
exception when others then
  get stacked diagnostics v_det = pg_exception_detail;
  execute 'reset role';
  if sqlerrm like 'FIN_OK:%' then
    return case when substr(sqlerrm, 8) = '' then 'OK' else 'OK:' || substr(sqlerrm, 8) end;
  end if;
  return sqlerrm || '|' || coalesce(v_det, '');
end $f$;
grant execute on function pg_temp.prueba(text, text, text) to public;

-- Caso con sentencia deshecha: pasa si el resultado es igual a lo esperado, o empieza por «esperado|».
create function pg_temp.espera(caso text, p_uid text, p_sql text, esperado text, p_chk text default null) returns void language plpgsql as $f$
declare got text := pg_temp.prueba(p_uid, p_sql, p_chk);
begin
  insert into resultados (caso, ok, obtenido) values (caso, got = esperado or got like esperado || '|%', got);
end $f$;

-- Conteo de lo que no debe cambiar cuando una operación se rechaza: facturas, líneas, bitácora y facturas cobradas.
create function pg_temp.conteo() returns text language sql as $f$
  select (select count(*) from facturas) || '/' || (select count(*) from factura_lineas) || '/' || (select count(*) from bitacora)
      || '/' || (select count(*) from facturas where cobrada_el is not null) $f$;

-- Ejecuta de verdad la sentencia, que debe fallar con el mensaje esperado sin dejar NADA escrito.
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

-- Ejecuta una sentencia como dueño de la base (sin rol de la app) y la deshace. Pasa si el mensaje contiene lo esperado.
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

-- Ids de facturas por número (tabla temporal: los roles sin lectura de facturas también los necesitan).
create temp table fid (num int primary key, id bigint);
grant select on fid to public;
create function pg_temp.ids(p_nums int[]) returns text language sql as
  $f$ select 'array[' || coalesce((select string_agg(id::text, ',' order by num) from fid where num = any (p_nums)), '') || ']::bigint[]' $f$;
-- Sentencias de las dos RPC.
create function pg_temp.marcar(p_nums int[], p_fecha text) returns text language sql as
  $f$ select format('select public.marcar_facturas_cobradas(%s, %L)', pg_temp.ids(p_nums), p_fecha) $f$;
create function pg_temp.quitar(p_nums int[], p_motivo text) returns text language sql as
  $f$ select format('select public.quitar_cobro_facturas(%s, %L)', pg_temp.ids(p_nums), p_motivo) $f$;
-- Constructores de documentos de carga.
create function pg_temp.lin(serv text, descr text, cant numeric, precio numeric) returns jsonb language sql as
  $f$ select jsonb_build_object('servicio_codigo', serv, 'descripcion', descr, 'cantidad', cant, 'precio', precio, 'monto', round(cant * precio, 2)) $f$;
create function pg_temp.carga(accion text, num int, fecha date, precio numeric, archivo text, hash text) returns text language sql as
  $f$ select format('select public.contabilizar_lote_facturas(%L::jsonb, jsonb_build_array(%L::jsonb), ''{}''::jsonb)',
      jsonb_build_object('archivo', archivo, 'hash', repeat(hash, 64), 'periodo_reporte', 'Periodo de prueba', 'base', 'accrual', 'filas', 1, 'rechazadas', 0)::text,
      jsonb_build_object('tipo', 'factura', 'accion', accion, 'num', num, 'fecha', fecha, 'cliente_id', 1,
                         'lineas', jsonb_build_array(pg_temp.lin('MI:HD:LA', 'Servicio cargado', 1, precio)))::text) $f$;
-- Huella de lo que el cobro no debe tocar: resultado del mes, líneas y facturas sin las columnas de cobro.
create function pg_temp.huella() returns text language sql as $f$
  select md5(coalesce((select string_agg(to_jsonb(r)::text, '|' order by r.mes) from v_resultado_mes r), '')
          || coalesce((select string_agg(to_jsonb(l)::text, '|' order by l.id) from factura_lineas l), '')
          || coalesce((select string_agg((to_jsonb(f) - array['cobrada_el', 'cobro_registrado_por', 'cobro_registrado_en'])::text, '|' order by f.id) from facturas f), '')) $f$;
grant execute on function pg_temp.ids(int[]), pg_temp.marcar(int[], text), pg_temp.quitar(int[], text), pg_temp.lin(text, text, numeric, numeric),
  pg_temp.carga(text, int, date, numeric, text, text) to public;

-- Un lote de carga crea la factura 4004 (M1); se usará en la sección R.
select pg_temp.hace('S1. finanzas contabiliza el lote A: crea la factura 4004 en M1', pg_temp.uid('02'),
  pg_temp.carga('crear', 4004, pg_temp.dia(1,10), 200, 'a.csv', 'a'), 'OK');
insert into fid select num, id from facturas;

select pg_temp.afirma('S2. Las facturas nacen sin cobro (todas pendientes de pago)',
  $$select (select count(*) from facturas) = 4 and not exists (select 1 from facturas where cobrada_el is not null or cobro_registrado_en is not null or cobro_registrado_por is not null)$$);

-- =============================================================================
-- C. Camino feliz
-- =============================================================================
select pg_temp.devuelve('C1a. finanzas marca 4001 y 4002 con la fecha de hoy y la RPC devuelve 2', pg_temp.uid('02'),
  pg_temp.marcar(array[4001, 4002], pg_temp.hoy()::text), 2);
select pg_temp.afirma('C1b. Las dos quedan con cobrada_el, quién y cuándo registró',
  format($$select count(*) = 2 and bool_and(cobrada_el = %L::date and cobro_registrado_por = %L::uuid and cobro_registrado_en is not null)
           from facturas where num in (4001, 4002)$$, pg_temp.hoy(), pg_temp.uid('02')));
select pg_temp.afirma('C1c. Bitácora: una entrada por factura («Factura 4001» y «Factura 4002») con masiva = 2 y el detalle de acción masiva',
  $$select count(*) = 2 and bool_and((datos ->> 'masiva')::int = 2 and detalle like 'Pagada el % · acción masiva (2 facturas)'
                                    and datos -> 'antes' ->> 'cobrada_el' is null and datos -> 'despues' ->> 'cobrada_el' is not null)
    from bitacora where accion = 'Marcar factura como pagada' and entidad = 'facturas' and registro in ('Factura 4001', 'Factura 4002')$$);

select pg_temp.devuelve('C2a. admin quita el cobro de 4002 con motivo y la RPC devuelve 1', pg_temp.uid('01'),
  pg_temp.quitar(array[4002], 'Pago rechazado por el banco'), 1);
select pg_temp.afirma('C2b. 4002 vuelve a pendiente (los tres campos en nulo) y 4001 sigue cobrada',
  $$select (select cobrada_el is null and cobro_registrado_por is null and cobro_registrado_en is null from facturas where num = 4002)
      and (select cobrada_el is not null from facturas where num = 4001)$$);
select pg_temp.afirma('C2c. La bitácora guarda el motivo, el antes (fecha y quién) y la acción',
  $$select count(*) = 1 and bool_and(detalle = 'Pago rechazado por el banco' and datos ->> 'motivo' = 'Pago rechazado por el banco'
         and datos -> 'antes' ->> 'cobrada_el' is not null and datos -> 'antes' ->> 'registrado_por' is not null
         and datos -> 'despues' ->> 'cobrada_el' is null)
    from bitacora where accion = 'Quitar pagada de factura' and registro = 'Factura 4002'$$);

-- Mes cerrado: se permite marcar y quitar, sin cambiar líneas ni resultado del mes.
select pg_temp.hace('C3a. finanzas cierra M3 (donde está 4003)', pg_temp.uid('02'), format($$select public.cerrar_mes('%s', null)$$, pg_temp.ym(3)), 'OK');
select pg_temp.afirma('C3b. M3 quedó cerrado', format($$select exists (select 1 from periodos where mes = %L and estado = 'cerrado')$$, pg_temp.mes(3)));
create temp table memo (k text primary key, v text);
grant all on memo to public;
insert into memo values ('huella', pg_temp.huella());
select pg_temp.devuelve('C3c. Marcar 4003 (mes cerrado) como cobrada se permite', pg_temp.uid('02'),
  pg_temp.marcar(array[4003], pg_temp.dia(2,3)::text), 1);
select pg_temp.afirma('C3d. 4003 quedó cobrada y las líneas, el resultado del mes y las demás columnas no cambiaron',
  $$select (select cobrada_el = pg_temp.dia(2,3) from facturas where num = 4003) and pg_temp.huella() = (select v from memo where k = 'huella')$$);
select pg_temp.devuelve('C3e. Quitar el cobro de 4003 (mes cerrado) con motivo se permite', pg_temp.uid('01'),
  pg_temp.quitar(array[4003], 'Cobro registrado por error'), 1);
select pg_temp.afirma('C3f. 4003 vuelve a pendiente y nada más cambió',
  $$select (select cobrada_el is null from facturas where num = 4003) and pg_temp.huella() = (select v from memo where k = 'huella')$$);

select pg_temp.afirma('C4a. v_facturas_listado agrega al final cobrada_el, cobrada, cobro_registrado_en y cobro_registrado_por_nombre',
  $$select (select array_agg(a.attname::text order by a.attnum) from pg_attribute a
            where a.attrelid = 'public.v_facturas_listado'::regclass and a.attnum > 0 and not a.attisdropped)[27:]
         = array['mes_cerrado', 'cobrada_el', 'cobrada', 'cobro_registrado_en', 'cobro_registrado_por_nombre']$$);
select pg_temp.afirma('C4b. v_facturas_listado sigue siendo security_invoker',
  $$select 'security_invoker=true' = any (reloptions) from pg_class where oid = 'public.v_facturas_listado'::regclass$$);
select pg_temp.espera('C4c. finanzas ve en la vista que 4001 está cobrada y quién la marcó', pg_temp.uid('02'), 'select 1',
  'OK:Finanzas', $$select cobro_registrado_por_nombre from v_facturas_listado where num = 4001 and cobrada$$);
select pg_temp.espera('C4d. gerencia ve la vista con la marca de cobro (solo lectura)', pg_temp.uid('04'), 'select 1',
  'OK:Finanzas', $$select cobro_registrado_por_nombre from v_facturas_listado where num = 4001 and cobrada$$);
select pg_temp.espera('C4e. consulta no ve filas de la vista (RLS del grupo A)', pg_temp.uid('05'), 'select 1',
  'OK:0', $$select count(*) from v_facturas_listado$$);
select pg_temp.espera('C4f. La vista muestra 4002 y 4003 como pendientes de pago', pg_temp.uid('03'), 'select 1',
  'OK:2', $$select count(*) from v_facturas_listado where num in (4002, 4003) and not cobrada and cobrada_el is null$$);

-- =============================================================================
-- B. Bordes y errores (estado: 4001 cobrada; 4002, 4003 y 4004 pendientes)
-- =============================================================================
select pg_temp.atomico('B1. ' || r.rol || ' × ' || x.nombre || ': SIN_PERMISO y nada cambia', r.uid, x.sentencia, 'SIN_PERMISO')
from usuarios_rol r
cross join (values ('marcar_facturas_cobradas', pg_temp.marcar(array[4002], pg_temp.hoy()::text)),
                   ('quitar_cobro_facturas', pg_temp.quitar(array[4001], 'Motivo suficiente'))) as x(nombre, sentencia)
where r.rol in ('operaciones', 'gerencia', 'consulta', 'inactivo')
order by r.rol, x.nombre;

select pg_temp.espera('B2a. marcar con ids vacíos: COBRO_SIN_FACTURAS', pg_temp.uid('02'), format('select public.marcar_facturas_cobradas(array[]::bigint[], %L)', pg_temp.hoy()::text), 'COBRO_SIN_FACTURAS');
select pg_temp.espera('B2b. marcar con ids nulos: COBRO_SIN_FACTURAS', pg_temp.uid('02'), format('select public.marcar_facturas_cobradas(null, %L)', pg_temp.hoy()::text), 'COBRO_SIN_FACTURAS');
select pg_temp.espera('B2c. quitar con ids vacíos: COBRO_SIN_FACTURAS', pg_temp.uid('02'), $$select public.quitar_cobro_facturas(array[]::bigint[], 'Motivo suficiente')$$, 'COBRO_SIN_FACTURAS');
select pg_temp.espera('B2d. 1001 ids distintos: COBRO_DEMASIADAS con el total en el detalle', pg_temp.uid('02'),
  format('select public.marcar_facturas_cobradas((select array_agg(g::bigint) from generate_series(1, 1001) g), %L)', pg_temp.hoy()::text), 'COBRO_DEMASIADAS|1001');
select pg_temp.espera('B2e. quitar con 1001 ids distintos: COBRO_DEMASIADAS', pg_temp.uid('02'),
  $$select public.quitar_cobro_facturas((select array_agg(g::bigint) from generate_series(1, 1001) g), 'Motivo suficiente')$$, 'COBRO_DEMASIADAS|1001');
select pg_temp.espera('B2f. Un id inexistente: FACTURA_NO_EXISTE con el id en el detalle', pg_temp.uid('02'),
  format('select public.marcar_facturas_cobradas(array[999999]::bigint[], %L)', pg_temp.hoy()::text), 'FACTURA_NO_EXISTE|999999');
select pg_temp.espera('B2g. quitar un id inexistente: FACTURA_NO_EXISTE', pg_temp.uid('02'),
  $$select public.quitar_cobro_facturas(array[999999]::bigint[], 'Motivo suficiente')$$, 'FACTURA_NO_EXISTE|999999');

select pg_temp.espera('B3a. Fecha «abc»: FECHA_INVALIDA', pg_temp.uid('02'), pg_temp.marcar(array[4002], 'abc'), 'FECHA_INVALIDA');
select pg_temp.espera('B3b. Fecha vacía: FECHA_INVALIDA', pg_temp.uid('02'), pg_temp.marcar(array[4002], ''), 'FECHA_INVALIDA');
select pg_temp.espera('B3c. Fecha de mañana: FECHA_FUTURA', pg_temp.uid('02'), pg_temp.marcar(array[4002], (pg_temp.hoy() + 1)::text), 'FECHA_FUTURA');
select pg_temp.espera('B3d. Fecha anterior al inicio del sistema: FECHA_ANTERIOR_A_SISTEMA con 2025-01', pg_temp.uid('02'),
  pg_temp.marcar(array[4002], '2024-12-31'), 'FECHA_ANTERIOR_A_SISTEMA|2025-01');
select pg_temp.espera('B3e. Una fecha inexistente (2026-02-30): FECHA_INVALIDA', pg_temp.uid('02'), pg_temp.marcar(array[4002], '2026-02-30'), 'FECHA_INVALIDA');

select pg_temp.espera('B4a. Marcar [4001 ya cobrada, 4002]: FACTURA_YA_COBRADA con 4001 en el detalle', pg_temp.uid('02'),
  pg_temp.marcar(array[4001, 4002], pg_temp.hoy()::text), 'FACTURA_YA_COBRADA|4001');
select pg_temp.atomico('B4b. Todo o nada: el rechazo no cobró 4002 ni escribió bitácora', pg_temp.uid('02'),
  pg_temp.marcar(array[4001, 4002], pg_temp.hoy()::text), 'FACTURA_YA_COBRADA');
select pg_temp.afirma('B4c. 4002 sigue pendiente', $$select cobrada_el is null from facturas where num = 4002$$);

select pg_temp.espera('B5a. Quitar el cobro de una factura pendiente: FACTURA_NO_COBRADA con el número', pg_temp.uid('02'),
  pg_temp.quitar(array[4002], 'Motivo suficiente'), 'FACTURA_NO_COBRADA|4002');
select pg_temp.atomico('B5b. Todo o nada al quitar [4001 cobrada, 4002 pendiente]: nada cambia', pg_temp.uid('02'),
  pg_temp.quitar(array[4001, 4002], 'Motivo suficiente'), 'FACTURA_NO_COBRADA');
select pg_temp.espera('B5c. Motivo «abc»: MOTIVO_CORTO', pg_temp.uid('02'), pg_temp.quitar(array[4001], 'abc'), 'MOTIVO_CORTO');
select pg_temp.espera('B5d. Motivo de espacios: MOTIVO_CORTO', pg_temp.uid('02'), pg_temp.quitar(array[4001], '        '), 'MOTIVO_CORTO');
select pg_temp.espera('B5e. Motivo nulo: MOTIVO_CORTO', pg_temp.uid('02'), $$select public.quitar_cobro_facturas(array[1]::bigint[], null)$$, 'MOTIVO_CORTO');
select pg_temp.afirma('B5f. 4001 sigue cobrada tras los rechazos', $$select cobrada_el is not null from facturas where num = 4001$$);

select pg_temp.espera('B6a. Cobro antes de la fecha de la factura (4002 es de M1 día 6): COBRO_ANTES_DE_FACTURA con el número', pg_temp.uid('02'),
  pg_temp.marcar(array[4002], pg_temp.dia(1,1)::text), 'COBRO_ANTES_DE_FACTURA|4002');
select pg_temp.espera('B6b. Una sola fecha para varias: se rechaza todo y se listan las facturas posteriores a la fecha', pg_temp.uid('02'),
  pg_temp.marcar(array[4002, 4004], pg_temp.dia(1,8)::text), 'COBRO_ANTES_DE_FACTURA|4004');
select pg_temp.espera('B6c. Con una fecha anterior a las dos se listan las dos', pg_temp.uid('02'),
  pg_temp.marcar(array[4004, 4002], pg_temp.dia(1,1)::text), 'COBRO_ANTES_DE_FACTURA|4002, 4004');
select pg_temp.afirma('B6d. El mismo día de la factura sí se acepta (se deshace)',
  format($$select pg_temp.prueba(%L, %L) = 'OK'$$, pg_temp.uid('02'), pg_temp.marcar(array[4002], pg_temp.dia(1,6)::text)));

-- El candado de mes cerrado sigue intacto para todo lo que no sea cobro (4003 está en M3 cerrado).
select pg_temp.dueno('B7a. Cambiar la fecha de una factura de mes cerrado: MES_CERRADO', $$update facturas set fecha = fecha + 1 where num = 4003$$, 'MES_CERRADO');
select pg_temp.dueno('B7b. Cambiar el contrato de una factura de mes cerrado: MES_CERRADO', $$update facturas set contrato_id = null where num = 4003$$, 'MES_CERRADO');
select pg_temp.dueno('B7c. Cambiar cobrada_el Y otra columna en mes cerrado: MES_CERRADO',
  format($$update facturas set cobrada_el = %L, cobro_registrado_en = now(), fecha = fecha + 1 where num = 4003$$, pg_temp.dia(2,3)), 'MES_CERRADO');
select pg_temp.dueno('B7d. Cambiar cobrada_el Y el cliente en mes cerrado: MES_CERRADO',
  format($$update facturas set cobrada_el = %L, cobro_registrado_en = now(), cliente_id = 2 where num = 4003$$, pg_temp.dia(2,3)), 'MES_CERRADO');
select pg_temp.dueno('B7e. Borrar una factura de mes cerrado: MES_CERRADO', $$delete from facturas where num = 4003$$, 'MES_CERRADO');
select pg_temp.dueno('B7f. Cambiar una línea de una factura de mes cerrado: MES_CERRADO',
  $$update factura_lineas set precio = 1 where factura_id = (select id from facturas where num = 4003)$$, 'MES_CERRADO');
select pg_temp.dueno('B7g. Solo las columnas de cobro en mes cerrado sí pasan',
  format($$update facturas set cobrada_el = %L, cobro_registrado_en = now() where num = 4003$$, pg_temp.dia(2,3)), 'OK');

select pg_temp.hace('B8a. finanzas no puede actualizar cobrada_el directamente (sin grant)', pg_temp.uid('02'),
  format($$update facturas set cobrada_el = %L, cobro_registrado_en = now() where num = 4002$$, pg_temp.hoy()), 'permission denied');
select pg_temp.hace('B8b. admin tampoco', pg_temp.uid('01'),
  format($$update facturas set cobrada_el = %L, cobro_registrado_en = now() where num = 4002$$, pg_temp.hoy()), 'permission denied');
select pg_temp.afirma('B8c. 4002 sigue pendiente', $$select cobrada_el is null from facturas where num = 4002$$);

select pg_temp.dueno('B9a. cobrada_el sin cobro_registrado_en viola facturas_cobro_completo',
  format($$update facturas set cobrada_el = %L where num = 4002$$, pg_temp.hoy()), 'facturas_cobro_completo');
select pg_temp.dueno('B9b. cobro_registrado_en sin cobrada_el viola facturas_cobro_completo',
  $$update facturas set cobro_registrado_en = now() where num = 4002$$, 'facturas_cobro_completo');
select pg_temp.dueno('B9c. Un cobro anterior a 2025-01-01 viola facturas_cobro_desde_sistema',
  $$update facturas set cobrada_el = '2024-12-31', cobro_registrado_en = now() where num = 4002$$, 'facturas_cobro_desde_sistema');

select pg_temp.devuelve('B10a. Ids repetidos [4004, 4004]: marca 1', pg_temp.uid('02'),
  format('select public.marcar_facturas_cobradas(array[%s, %s]::bigint[], %L)', (select id from fid where num = 4004), (select id from fid where num = 4004), pg_temp.hoy()::text), 1);
select pg_temp.afirma('B10b. Una sola entrada de bitácora para 4004, de acción individual (sin «acción masiva»)',
  $$select count(*) = 1 and bool_and((datos ->> 'masiva')::int = 1 and detalle not like '%masiva%')
    from bitacora where accion = 'Marcar factura como pagada' and registro = 'Factura 4004'$$);

-- =============================================================================
-- R. Recarga y reversión de lotes (4004 está cobrada y viene del lote A)
-- =============================================================================
create temp table cobro_4004 as select cobrada_el, cobro_registrado_por, cobro_registrado_en from facturas where num = 4004;
grant select on cobro_4004 to public;
select pg_temp.hace('R1a. finanzas contabiliza el lote B: actualiza 4004 con otra línea (precio 250)', pg_temp.uid('02'),
  pg_temp.carga('actualizar', 4004, pg_temp.dia(1,10), 250, 'b.csv', 'b'), 'OK');
select pg_temp.afirma('R1b. La recarga cambió las líneas (total 250) y 4004 conserva su cobro intacto',
  $$select (select sum(subtotal) = 250 from factura_lineas where factura_id = f.id)
      and f.cobrada_el = c.cobrada_el and f.cobro_registrado_por = c.cobro_registrado_por and f.cobro_registrado_en = c.cobro_registrado_en
      from facturas f, cobro_4004 c where f.num = 4004$$);
select pg_temp.hace('R2a. Recarga idéntica (mismo contenido): CARGA_SIN_CAMBIOS', pg_temp.uid('02'),
  pg_temp.carga('actualizar', 4004, pg_temp.dia(1,10), 250, 'b2.csv', 'c'), 'CARGA_SIN_CAMBIOS');
select pg_temp.afirma('R2b. Tras la recarga idéntica el cobro sigue igual',
  $$select f.cobrada_el = c.cobrada_el and f.cobro_registrado_en = c.cobro_registrado_en from facturas f, cobro_4004 c where f.num = 4004$$);
select pg_temp.hace('R3a. finanzas revierte el lote B (que actualizó 4004)', pg_temp.uid('02'),
  $$select public.revertir_lote((select id from lotes where archivo = 'b.csv'), 'Reversión de prueba')$$, 'OK');
select pg_temp.afirma('R3b. 4004 vuelve a las líneas del lote A (total 200) y conserva su cobro',
  $$select (select sum(subtotal) = 200 from factura_lineas where factura_id = f.id)
      and f.cobrada_el = c.cobrada_el and f.cobro_registrado_por = c.cobro_registrado_por and f.cobro_registrado_en = c.cobro_registrado_en
      from facturas f, cobro_4004 c where f.num = 4004$$);

select pg_temp.hace('R4a. finanzas contabiliza el lote C: crea la factura 4005', pg_temp.uid('02'),
  pg_temp.carga('crear', 4005, pg_temp.dia(1,11), 100, 'c.csv', 'd'), 'OK');
insert into fid select num, id from facturas where num = 4005;
select pg_temp.devuelve('R4b. finanzas marca 4005 como cobrada', pg_temp.uid('02'), pg_temp.marcar(array[4005], pg_temp.hoy()::text), 1);
select pg_temp.hace('R4c. finanzas revierte el lote C que creó 4005 (se permite aunque esté cobrada)', pg_temp.uid('02'),
  $$select public.revertir_lote((select id from lotes where archivo = 'c.csv'), 'Reversión de prueba')$$, 'OK');
select pg_temp.afirma('R4d. 4005 desapareció y su marca se perdió, pero la bitácora conserva la entrada del cobro',
  $$select not exists (select 1 from facturas where num = 4005)
      and exists (select 1 from bitacora where accion = 'Marcar factura como pagada' and registro = 'Factura 4005')$$);
select pg_temp.espera('R4e. Marcar 4005 ya borrada: FACTURA_NO_EXISTE', pg_temp.uid('02'), pg_temp.marcar(array[4005], pg_temp.hoy()::text), 'FACTURA_NO_EXISTE');

select pg_temp.afirma('R5a. Las notas de crédito no tienen columnas de cobro',
  $$select not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name in ('notas_credito', 'nota_credito_lineas') and column_name like 'cobr%')$$);
select pg_temp.espera('R5b. Un id que no es de factura (el de una nota de crédito, fuera del rango de facturas): FACTURA_NO_EXISTE', pg_temp.uid('02'),
  format('select public.marcar_facturas_cobradas(array[%s]::bigint[], %L)', (select max(id) + 1000 from fid), pg_temp.hoy()::text), 'FACTURA_NO_EXISTE');

-- =============================================================================
-- D. Bajada (destructiva) y reaplicación sobre una base con datos
-- =============================================================================
select set_config('request.jwt.claim.sub', pg_temp.uid('01'), false);
create temp table foto_funciones as
  select p.oid::regprocedure::text as clave, md5(pg_get_functiondef(p.oid)) as h
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'interno') and p.prokind = 'f';
create temp table foto_vistas as
  select c.relname::text as clave, md5(pg_get_viewdef(c.oid) || coalesce(c.reloptions::text, '')) as h
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'v';
create temp table foto_estructura as
  select 'columnas facturas' as clave, md5(string_agg(column_name || ':' || data_type, ',' order by ordinal_position)) as h
    from information_schema.columns where table_schema = 'public' and table_name = 'facturas'
  union all select 'restricciones facturas', md5(string_agg(conname || pg_get_constraintdef(oid), ',' order by conname))
    from pg_constraint where conrelid = 'public.facturas'::regclass
  union all select 'índices facturas', md5(string_agg(indexdef, ',' order by indexname)) from pg_indexes where schemaname = 'public' and tablename = 'facturas'
  union all select 'triggers', md5(string_agg(pg_get_triggerdef(oid), ',' order by tgname)) from pg_trigger where not tgisinternal
  union all select 'políticas', md5(string_agg(tablename || policyname || cmd || roles::text || coalesce(qual, '') || coalesce(with_check, ''), ',' order by tablename, policyname))
    from pg_policies where schemaname = 'public'
  union all select 'filas ' || t, md5((xpath('/row/c/text()', query_to_xml('select count(*) as c from public.' || t, false, true, '')))[1]::text)
    from unnest(array['facturas', 'factura_lineas', 'notas_credito', 'lotes', 'lote_documentos', 'clientes', 'egresos', 'tickets']) t;
create temp table foto_bitacora as
  select count(*) filter (where accion = 'Cobro de facturas') as esquema, count(*) as total,
         count(*) filter (where accion in ('Marcar factura como pagada', 'Quitar pagada de factura')) as cobros from bitacora;
grant select on foto_funciones, foto_vistas, foto_estructura, foto_bitacora to public;
select pg_temp.afirma('D0. La foto de la 015 tiene datos y una entrada «Cobro de facturas» en bitácora',
  $$select (select count(*) from foto_funciones) > 40 and (select count(*) from foto_vistas) > 20 and (select count(*) from foto_estructura) >= 13
      and (select esquema from foto_bitacora) = 1 and (select cobros from foto_bitacora) >= 6
      and (select count(*) from facturas where cobrada_el is not null) >= 2$$);

\i supabase/rollback/20261212180000_cobro_facturas.down.sql

create temp table foto_funciones_b as
  select p.oid::regprocedure::text as clave, md5(pg_get_functiondef(p.oid)) as h
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'interno') and p.prokind = 'f';
create temp table foto_vistas_b as
  select c.relname::text as clave, md5(pg_get_viewdef(c.oid) || coalesce(c.reloptions::text, '')) as h
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'v';
create temp table foto_estructura_b as
  select 'columnas facturas' as clave, md5(string_agg(column_name || ':' || data_type, ',' order by ordinal_position)) as h
    from information_schema.columns where table_schema = 'public' and table_name = 'facturas'
  union all select 'restricciones facturas', md5(string_agg(conname || pg_get_constraintdef(oid), ',' order by conname))
    from pg_constraint where conrelid = 'public.facturas'::regclass
  union all select 'índices facturas', md5(string_agg(indexdef, ',' order by indexname)) from pg_indexes where schemaname = 'public' and tablename = 'facturas'
  union all select 'triggers', md5(string_agg(pg_get_triggerdef(oid), ',' order by tgname)) from pg_trigger where not tgisinternal
  union all select 'políticas', md5(string_agg(tablename || policyname || cmd || roles::text || coalesce(qual, '') || coalesce(with_check, ''), ',' order by tablename, policyname))
    from pg_policies where schemaname = 'public'
  union all select 'filas ' || t, md5((xpath('/row/c/text()', query_to_xml('select count(*) as c from public.' || t, false, true, '')))[1]::text)
    from unnest(array['facturas', 'factura_lineas', 'notas_credito', 'lotes', 'lote_documentos', 'clientes', 'egresos', 'tickets']) t;
grant select on foto_funciones_b, foto_vistas_b, foto_estructura_b to public;

-- Diferencias entre dos fotos (clave que cambió, apareció o desapareció), como texto ordenado.
create function pg_temp.dif(a text, b text) returns text language plpgsql as $f$
declare r text;
begin
  execute format($q$select coalesce(string_agg(coalesce(x.clave, y.clave), ', ' order by coalesce(x.clave, y.clave)), '')
                    from %I x full join %I y on y.clave = x.clave where x.h is distinct from y.h$q$, a, b) into r;
  return r;
end $f$;

select pg_temp.afirma('E1. Tras la bajada solo cambian el trigger de mes cerrado y desaparecen las 2 RPC',
  $$select pg_temp.dif('foto_funciones', 'foto_funciones_b') =
      'interno.exigir_mes_abierto(), marcar_facturas_cobradas(bigint[],text), quitar_cobro_facturas(bigint[],text)'$$);
select pg_temp.afirma('E2. Tras la bajada solo cambia v_facturas_listado',
  $$select pg_temp.dif('foto_vistas', 'foto_vistas_b') = 'v_facturas_listado'$$);
select pg_temp.afirma('E3. Tras la bajada solo cambian las columnas, las restricciones y los índices de facturas (triggers, políticas y filas iguales)',
  $$select pg_temp.dif('foto_estructura', 'foto_estructura_b') = 'columnas facturas, restricciones facturas, índices facturas'$$);
select pg_temp.afirma('E4. Tras la bajada v_facturas_listado tiene exactamente las columnas de la 013 (mes_cerrado al final) y sigue siendo invoker',
  $$select (select (array_agg(a.attname::text order by a.attnum))[array_length(array_agg(a.attname), 1)] from pg_attribute a
            where a.attrelid = 'public.v_facturas_listado'::regclass and a.attnum > 0 and not a.attisdropped) = 'mes_cerrado'
      and (select count(*) from pg_attribute a where a.attrelid = 'public.v_facturas_listado'::regclass and a.attnum > 0 and not a.attisdropped) = 27
      and (select 'security_invoker=true' = any (reloptions) from pg_class where oid = 'public.v_facturas_listado'::regclass)$$);
select pg_temp.afirma('E5. Tras la bajada la columna, el índice, los checks y las dos RPC ya no existen',
  $$select not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'facturas' and column_name like 'cobr%')
      and to_regclass('public.facturas_por_cobrar_idx') is null
      and not exists (select 1 from pg_constraint where conname in ('facturas_cobro_completo', 'facturas_cobro_desde_sistema'))
      and to_regprocedure('public.marcar_facturas_cobradas(bigint[],text)') is null
      and to_regprocedure('public.quitar_cobro_facturas(bigint[],text)') is null$$);
select pg_temp.dueno('E6. Tras la bajada el candado de mes cerrado sigue rechazando cualquier cambio de 4003',
  $$update facturas set fecha = fecha + 1 where num = 4003$$, 'MES_CERRADO');
select pg_temp.dueno('E7. Tras la bajada cobrada_el ya no existe', $$update facturas set cobrada_el = null where num = 4003$$, 'cobrada_el');
select pg_temp.afirma('E8. Tras la bajada el trigger de mes cerrado es el de la 013 (sin rama de cobro) y conserva la de egresos',
  $$select pg_get_functiondef('interno.exigir_mes_abierto()'::regprocedure) not like '%cobrada_el%'
      and pg_get_functiondef('interno.exigir_mes_abierto()'::regprocedure) like '%egresos%'$$);
select pg_temp.afirma('E9. Tras la bajada la bitácora conserva todo (cobros y «Cobro de facturas») y no escribió nada nuevo',
  $$select (select count(*) from bitacora) = (select total from foto_bitacora)
      and (select count(*) from bitacora where accion = 'Cobro de facturas') = 1$$);
select pg_temp.afirma('E10. Tras la bajada los datos de facturas y líneas siguen (solo se pierden las marcas)',
  $$select (select count(*) from facturas) = 4 and (select count(*) from factura_lineas) = 4$$);

-- La 015 no se aplica dos veces
\setenv HUMO_BASE :DBNAME
-- (la base está en el estado de la bajada: la reaplicación de verdad va primero; luego el intento duplicado)
\i supabase/migrations/20261212180000_cobro_facturas.sql

create temp table foto_funciones_r as
  select p.oid::regprocedure::text as clave, md5(pg_get_functiondef(p.oid)) as h
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'interno') and p.prokind = 'f';
create temp table foto_vistas_r as
  select c.relname::text as clave, md5(pg_get_viewdef(c.oid) || coalesce(c.reloptions::text, '')) as h
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'v';
create temp table foto_estructura_r as
  select 'columnas facturas' as clave, md5(string_agg(column_name || ':' || data_type, ',' order by ordinal_position)) as h
    from information_schema.columns where table_schema = 'public' and table_name = 'facturas'
  union all select 'restricciones facturas', md5(string_agg(conname || pg_get_constraintdef(oid), ',' order by conname))
    from pg_constraint where conrelid = 'public.facturas'::regclass
  union all select 'índices facturas', md5(string_agg(indexdef, ',' order by indexname)) from pg_indexes where schemaname = 'public' and tablename = 'facturas'
  union all select 'triggers', md5(string_agg(pg_get_triggerdef(oid), ',' order by tgname)) from pg_trigger where not tgisinternal
  union all select 'políticas', md5(string_agg(tablename || policyname || cmd || roles::text || coalesce(qual, '') || coalesce(with_check, ''), ',' order by tablename, policyname))
    from pg_policies where schemaname = 'public'
  union all select 'filas ' || t, md5((xpath('/row/c/text()', query_to_xml('select count(*) as c from public.' || t, false, true, '')))[1]::text)
    from unnest(array['facturas', 'factura_lineas', 'notas_credito', 'lotes', 'lote_documentos', 'clientes', 'egresos', 'tickets']) t;
grant select on foto_funciones_r, foto_vistas_r, foto_estructura_r to public;

select pg_temp.afirma('G1. Reaplicada la 015, las funciones son idénticas a las de la foto',
  $$select pg_temp.dif('foto_funciones', 'foto_funciones_r') = ''$$);
select pg_temp.afirma('G2. Reaplicada la 015, las vistas (con sus opciones) son idénticas a las de la foto',
  $$select pg_temp.dif('foto_vistas', 'foto_vistas_r') = ''$$);
select pg_temp.afirma('G3. Reaplicada la 015, la estructura (columnas, restricciones, índices, triggers, políticas y filas) es idéntica a la de la foto',
  $$select pg_temp.dif('foto_estructura', 'foto_estructura_r') = ''$$);
select pg_temp.afirma('G4. La bajada fue destructiva: tras reaplicar, ninguna factura conserva su marca de cobro (la bitácora sí)',
  $$select not exists (select 1 from facturas where cobrada_el is not null)
      and (select count(*) from bitacora where accion = 'Marcar factura como pagada') >= 5$$);
select pg_temp.afirma('G5. Reaplicada la 015, la bitácora tiene dos entradas «Cobro de facturas» (la primera aplicación y esta)',
  $$select (select count(*) from bitacora where accion = 'Cobro de facturas') = 2$$);
select pg_temp.devuelve('G6. Reaplicada la 015, finanzas vuelve a marcar 4001', pg_temp.uid('02'), pg_temp.marcar(array[4001], pg_temp.hoy()::text), 1);
select pg_temp.dueno('G7. Reaplicada la 015, un mes cerrado sigue permitiendo solo el cobro (4003)',
  format($$update facturas set cobrada_el = %L, cobro_registrado_en = now() where num = 4003$$, pg_temp.dia(2,3)), 'OK');

-- Aplicarla otra vez sin bajar aborta con COBRO_YA_APLICADO y no cambia nada.
\set cod1 `psql -X -q -d "$HUMO_BASE" -v ON_ERROR_STOP=1 -f supabase/migrations/20261212180000_cobro_facturas.sql >/dev/null 2>&1; echo $?`
\set msg1 `psql -X -q -d "$HUMO_BASE" -v ON_ERROR_STOP=1 -f supabase/migrations/20261212180000_cobro_facturas.sql 2>&1 | grep -c 'COBRO_YA_APLICADO'`
select pg_temp.afirma('H1. Reaplicar la 015 sin bajar: psql sale con error', 'select ' || :cod1 || ' <> 0');
select pg_temp.afirma('H2. El aborto avisa COBRO_YA_APLICADO y deja la bitácora como estaba',
  'select ' || :msg1 || ' > 0 and (select count(*) from bitacora where accion = ''Cobro de facturas'') = 2');

\o
\pset footer off
select n, case when ok then '✅' else '❌' end as r, caso, case when ok then '' else obtenido end as detalle from resultados order by n;
select count(*) filter (where ok) || ' de ' || count(*) || ' ✅' as resumen from resultados;
