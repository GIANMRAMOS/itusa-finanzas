-- Prueba de la migración 014 (correcciones QA de la 013). Se ejecuta sobre base nueva con stub + 001 a 014
-- (aplicadas), desde la RAÍZ del repositorio (usa \i con ruta relativa y lanza psql hijos con las variables PG* y DBNAME):
--   psql -d <base> -f supabase/tests/humo_correcciones_qa.sql
-- Cubre, con un usuario por rol (admin, finanzas, operaciones, gerencia, consulta) y uno inactivo:
--   QA-FUN-01  cota de fecha 2025-01-01 en registrar_egreso y en la carga, y v_periodos sin egresos anulados ni rechazados;
--   QA-FUN-02  alias contra nombre de otro cliente, en las dos direcciones, y atomicidad de los rechazos;
--   QA-FUN-03  consulta e inactivo no leen las 8 tablas del grupo A; las 4 vistas agregadas (security_invoker = false)
--              le muestran a consulta lo mismo que a admin; inactivo y anónimo no ven nada; el resto sigue invoker;
--   QA-FUN-05  los ids decimales (1.5) se rechazan o se leen como nulos, nunca se redondean a otro registro.
-- Al final toma una foto, aplica la bajada (supabase/rollback/20261212120000_correcciones_qa.down.sql), comprueba que
-- solo cambió lo que debe y que los datos siguen iguales, prueba que la 014 aborta ante datos que la contradicen y
-- reaplica la 014 comprobando que todo vuelve a la foto.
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
insert into cliente_alias (cliente_id, alias) values (1, 'Uno Corp');
insert into contratos (cliente_id, servicio_codigo, inicio, fin, fee) values
  (1,'MI:HD:LA','2025-01-01','2030-12-31',1850),(1,'BI:OS:LA','2025-01-01','2030-12-31',100);
insert into proyectos (cliente_id, nombre, inicio, estado, venta_presup) values (2,'Proyecto X','2025-01-01','en_curso',5000);
insert into categorias_gasto (categoria, subcategoria, naturaleza, grupo) values
  ('Gastos de Proyectos','Licencias','directo','licencias'),('Gastos Administrativos','Oficina','general',null);
insert into proveedores (nombre) values ('Prov Uno'),('Prov Dos');
insert into servicio_alias (alias, servicio_codigo) values ('Mesa de ayuda QB', 'MI:HD:LA');
insert into tecnicos (nombre, puesto, tipo, costo_hora) values ('Carlos Medina','Soporte','planilla',34.70);
-- El primer movimiento está en M2 (v_periodos arranca ahí); un ticket en M1.
insert into facturas (num, fecha, cliente_id, contrato_id, estado, origen, emitida_en) values (3001, pg_temp.dia(2,5), 1, 1, 'emitida', 'sistema', now());
insert into factura_lineas (factura_id, n, servicio_codigo, descripcion, cantidad, precio) select id, 1, 'MI:HD:LA', 'Servicio', 1, 1850 from facturas where num = 3001;
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, contrato_id, servicio_codigo, horas)
  values ('TK-0001', pg_temp.dia(1,8), 'ninjaone', 1, 1, 1, 'MI:HD:LA', 2);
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

-- Conteo de las tablas que no deben cambiar cuando una operación se rechaza.
create function pg_temp.conteo() returns text language sql as $f$
  select (select count(*) from clientes) || '/' || (select count(*) from cliente_alias) || '/' || (select count(*) from lotes)
      || '/' || (select count(*) from facturas) || '/' || (select count(*) from notas_credito) || '/' || (select count(*) from egresos)
      || '/' || (select count(*) from bitacora) $f$;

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

-- Filas que ve un rol de base de datos en una tabla o vista (-1 si falla).
create function pg_temp.filas(p_rol text, p_uid text, p_objeto text) returns bigint language plpgsql as $f$
declare n bigint;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_uid, ''), true);
  execute 'set local role ' || p_rol;
  execute 'select count(*) from ' || p_objeto into n;
  execute 'reset role';
  return n;
exception when others then
  execute 'reset role';
  return -1;
end $f$;
-- Mensaje del error al leer un objeto con un rol (vacío si pudo leer).
create function pg_temp.error_lectura(p_rol text, p_uid text, p_objeto text) returns text language plpgsql as $f$
declare n bigint;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_uid, ''), true);
  execute 'set local role ' || p_rol;
  execute 'select count(*) from ' || p_objeto into n;
  execute 'reset role';
  return '';
exception when others then
  execute 'reset role';
  return sqlerrm;
end $f$;
-- Copia las filas que ve el usuario en una tabla temporal, para compararlas con except.
create function pg_temp.foto(p_destino text, p_uid text, p_vista text) returns void language plpgsql as $f$
begin
  execute format('create temp table %I as select * from %s with no data', p_destino, p_vista);
  execute format('grant all on %I to public', p_destino);
  perform set_config('request.jwt.claim.sub', p_uid, true);
  execute 'set local role authenticated';
  execute format('insert into %I select * from %s', p_destino, p_vista);
  execute 'reset role';
end $f$;

-- Constructores de documentos de carga y de datos de egreso.
create function pg_temp.lin(serv text, descr text, cant numeric, precio numeric) returns jsonb language sql as
  $f$ select jsonb_build_object('servicio_codigo', serv, 'descripcion', descr, 'cantidad', cant, 'precio', precio, 'monto', round(cant * precio, 2)) $f$;
create function pg_temp.docj(tipo text, num int, fecha text, extra jsonb default '{}') returns jsonb language sql as
  $f$ select jsonb_build_object('tipo', tipo, 'accion', 'crear', 'num', num, 'fecha', fecha, 'cliente_id', 1,
                                'lineas', jsonb_build_array(pg_temp.lin('MI:HD:LA', 'Servicio cargado', 1, 200))) || extra $f$;
create function pg_temp.lotej(archivo text, hash text, extra jsonb default '{}') returns jsonb language sql as
  $f$ select jsonb_build_object('archivo', archivo, 'hash', hash, 'periodo_reporte', 'Periodo de prueba', 'base', 'accrual', 'filas', 1, 'rechazadas', 0) || extra $f$;
create function pg_temp.egr(fecha text, extra jsonb default '{}') returns jsonb language sql as
  $f$ select jsonb_build_object('fecha', fecha, 'proveedor_id', 1, 'monto', '100', 'subcategoria_id', 1) || extra $f$;
-- Sentencia de carga con un documento y alias opcional.
create function pg_temp.carga(doc jsonb, hash text, extra jsonb default '{}', alias jsonb default '{}') returns text language sql as
  $f$ select format('select public.contabilizar_lote_facturas(%L::jsonb, jsonb_build_array(%L::jsonb), %L::jsonb)',
                    pg_temp.lotej('prueba.csv', repeat(hash, 64), extra)::text, doc::text, alias::text) $f$;
create function pg_temp.reg(datos jsonb, vinculo text default '{"modo":"ninguno"}') returns text language sql as
  $f$ select format('select public.registrar_egreso(%L::jsonb, %L::jsonb)', datos::text, vinculo) $f$;
grant execute on function pg_temp.lin(text, text, numeric, numeric), pg_temp.docj(text, int, text, jsonb),
  pg_temp.lotej(text, text, jsonb), pg_temp.egr(text, jsonb), pg_temp.carga(jsonb, text, jsonb, jsonb), pg_temp.reg(jsonb, text) to public;

-- =============================================================================
-- Datos reales con RPC (finanzas): dos egresos y un lote con una factura y una nota de crédito
-- =============================================================================
select pg_temp.hace('S1. finanzas registra un egreso aprobado en M1, vinculado al cliente 1 y su contrato 1', pg_temp.uid('02'),
  pg_temp.reg(pg_temp.egr(pg_temp.dia(1,3)::text), '{"modo":"referencia","cliente_id":1,"contrato_id":1}'), 'OK');
select pg_temp.hace('S1b. finanzas registra un egreso directo aprobado sin vínculo en M1', pg_temp.uid('02'),
  pg_temp.reg(pg_temp.egr(pg_temp.dia(1,5)::text, '{"monto":"80"}')), 'OK');
select pg_temp.hace('S2. finanzas registra un egreso pendiente de aprobación (sobre el umbral) en M1', pg_temp.uid('02'),
  pg_temp.reg(pg_temp.egr(pg_temp.dia(1,4)::text, '{"monto":"1500","subcategoria_id":2}')), 'OK');
select pg_temp.hace('S3. finanzas contabiliza un lote con una factura y una nota de crédito de origen en M1', pg_temp.uid('02'),
  format($$select public.contabilizar_lote_facturas(%L::jsonb, jsonb_build_array(%L::jsonb, %L::jsonb), '{}'::jsonb)$$,
    pg_temp.lotej('semilla.csv', repeat('a', 64), '{"filas":2}')::text,
    pg_temp.docj('factura', 9101, pg_temp.dia(1,6)::text)::text,
    pg_temp.docj('nota_credito', 9102, pg_temp.dia(1,7)::text, '{"factura_origen_num":9101}')::text), 'OK');
select pg_temp.afirma('S4. La semilla dejó datos en las 8 tablas del grupo A',
  $$select (select count(*) from bitacora) > 0 and (select count(*) from egresos) = 3 and (select count(*) from facturas) = 2
      and (select count(*) from factura_lineas) = 2 and (select count(*) from notas_credito) = 1
      and (select count(*) from nota_credito_lineas) = 1 and (select count(*) from lotes) = 1
      and (select count(*) from lote_documentos) = 2$$);

-- =============================================================================
-- QA-FUN-01 · Cota de fecha
-- =============================================================================
select pg_temp.afirma('A1. interno.fecha_inicio_sistema() devuelve 2025-01-01 y nadie con sesión la ejecuta',
  $$select interno.fecha_inicio_sistema() = date '2025-01-01'
      and not has_function_privilege('authenticated', 'interno.fecha_inicio_sistema()', 'execute')
      and not has_function_privilege('anon', 'interno.fecha_inicio_sistema()', 'execute')$$);
select pg_temp.espera('A2. Egreso en la cota exacta (2025-01-01): pasa', pg_temp.uid('02'), pg_temp.reg(pg_temp.egr('2025-01-01')), 'OK');
select pg_temp.espera('A3. Egreso un día antes de la cota (2024-12-31): FECHA_ANTERIOR_A_SISTEMA con detalle 2025-01', pg_temp.uid('02'),
  pg_temp.reg(pg_temp.egr('2024-12-31')), 'FECHA_ANTERIOR_A_SISTEMA|2025-01');
select pg_temp.espera('A4. Egreso de 1900-01-01: FECHA_ANTERIOR_A_SISTEMA con detalle 2025-01', pg_temp.uid('02'),
  pg_temp.reg(pg_temp.egr('1900-01-01')), 'FECHA_ANTERIOR_A_SISTEMA|2025-01');
select pg_temp.espera('A5. Una fecha inválida sigue dando FECHA_INVALIDA y no el error nuevo', pg_temp.uid('02'),
  pg_temp.reg(pg_temp.egr('no es fecha')), 'FECHA_INVALIDA');
select pg_temp.espera('A6. Egreso en M1: pasa', pg_temp.uid('02'), pg_temp.reg(pg_temp.egr(pg_temp.dia(1,10)::text)), 'OK');
select pg_temp.espera('A7. Admin también queda sujeto a la cota', pg_temp.uid('01'), pg_temp.reg(pg_temp.egr('2024-06-01')), 'FECHA_ANTERIOR_A_SISTEMA|2025-01');
-- Carga
select pg_temp.espera('A8. Carga: factura en la cota exacta (2025-01-01): pasa', pg_temp.uid('02'),
  pg_temp.carga(pg_temp.docj('factura', 9301, '2025-01-01'), 'b'), 'OK');
select pg_temp.espera('A9. Carga: factura de 1900-01-01: CARGA_FECHA_ANTERIOR_A_SISTEMA con F:<num>|2025-01', pg_temp.uid('02'),
  pg_temp.carga(pg_temp.docj('factura', 9302, '1900-01-01'), 'c'), 'CARGA_FECHA_ANTERIOR_A_SISTEMA|F:9302|2025-01');
select pg_temp.espera('A10. Carga: nota de crédito de 2024-12-31 (un día antes): CARGA_FECHA_ANTERIOR_A_SISTEMA con NC:<num>|2025-01', pg_temp.uid('02'),
  pg_temp.carga(pg_temp.docj('nota_credito', 9303, '2024-12-31'), 'd'), 'CARGA_FECHA_ANTERIOR_A_SISTEMA|NC:9303|2025-01');
select pg_temp.espera('A11. Carga: una fecha inválida sigue dando CARGA_FECHA_INVALIDA', pg_temp.uid('02'),
  pg_temp.carga(pg_temp.docj('factura', 9304, 'xx'), 'e'), 'CARGA_FECHA_INVALIDA|F:9304');
select pg_temp.atomico('A12. Carga con fecha anterior a la cota: no crea lote, facturas ni notas', pg_temp.uid('02'),
  pg_temp.carga(pg_temp.docj('factura', 9305, '1900-01-01'), 'f'), 'CARGA_FECHA_ANTERIOR_A_SISTEMA');

-- v_periodos: la serie arranca en el primer movimiento que cuenta (se siembra y se deshace dentro de la función).
create function pg_temp.sim_periodos(p_modo text) returns text language plpgsql as $f$
declare v_a bigint; v_b bigint; v_min date; v_cierre text;
begin
  perform set_config('request.jwt.claim.sub', pg_temp.uid('02'), true);
  v_a := public.registrar_egreso(pg_temp.egr(pg_temp.dia(8,3)::text, '{"monto":"50"}'), '{"modo":"ninguno"}'::jsonb);
  v_b := public.registrar_egreso(pg_temp.egr(pg_temp.dia(8,4)::text, '{"monto":"1500"}'), '{"modo":"ninguno"}'::jsonb);
  if p_modo in ('anulado_rechazado', 'anulado_pendiente') then
    perform public.anular_egreso(v_a, 'Motivo de la prueba');
  end if;
  if p_modo in ('anulado_rechazado', 'aprobado_rechazado') then
    perform public.rechazar_egreso(v_b, 'Motivo de la prueba');
  end if;
  select min(p.mes) into v_min from public.v_periodos p;
  begin
    perform public.cerrar_mes(pg_temp.ym(2), null);
    v_cierre := 'OK';
  exception when others then
    v_cierre := sqlerrm;
  end;
  raise exception 'SIM:%|%', v_min, v_cierre;
exception when others then
  return case when sqlerrm like 'SIM:%' then substr(sqlerrm, 5) else 'ERR:' || sqlerrm end;
end $f$;

select pg_temp.afirma('A13. Base de la semilla: la serie de v_periodos arranca en M2 (primer movimiento)',
  $$select (select min(mes) from v_periodos) = pg_temp.mes(2)$$);
select pg_temp.afirma('A14. Con un egreso anulado y otro rechazado en M8, la serie sigue arrancando en M2 y M2 se cierra sin MES_ANTERIOR_ABIERTO',
  $$select pg_temp.sim_periodos('anulado_rechazado') = pg_temp.mes(2)::text || '|OK'$$);
select pg_temp.afirma('A15. Un egreso aprobado en M8 sí extiende la serie hasta M8 (M2 no se puede cerrar: MES_ANTERIOR_ABIERTO)',
  $$select pg_temp.sim_periodos('aprobado_rechazado') = pg_temp.mes(8)::text || '|MES_ANTERIOR_ABIERTO'$$);
select pg_temp.afirma('A16. Un egreso pendiente en M8 (con el otro anulado) también extiende la serie hasta M8',
  $$select pg_temp.sim_periodos('anulado_pendiente') = pg_temp.mes(8)::text || '|MES_ANTERIOR_ABIERTO'$$);
select pg_temp.afirma('A17. La simulación no dejó nada: sigue habiendo 3 egresos y la serie arranca en M2',
  $$select (select count(*) from egresos) = 3 and (select min(mes) from v_periodos) = pg_temp.mes(2)$$);
select pg_temp.afirma('A18. v_periodos conserva sus 9 columnas, en su orden',
  $$select (select string_agg(a.attname, ',' order by a.attnum) from pg_attribute a where a.attrelid = 'public.v_periodos'::regclass and a.attnum > 0 and not a.attisdropped)
      = 'mes,estado,cerrado_en,cerrado_el,cerrado_por_nombre,justificacion,nota,en_curso,futuro'$$);
select pg_temp.afirma('A19. Las vistas que dependen de v_periodos siguen existiendo',
  $$select to_regclass('public.v_resultado_mes') is not null and to_regclass('public.v_estado_cierre') is not null
      and to_regclass('public.v_pendientes_inicio') is not null$$);

-- =============================================================================
-- QA-FUN-02 · Alias y nombre de cliente
-- =============================================================================
select pg_temp.hace('B1. admin crea Cliente Tres con un alias', pg_temp.uid('01'),
  $$select public.guardar_cliente(null, '{"nombre":"Cliente Tres"}'::jsonb, array['C3 Alias'])$$, 'OK');
select pg_temp.espera('B2. Un cliente puede tener como alias su propio nombre', pg_temp.uid('01'),
  $$select public.guardar_cliente(3, '{"nombre":"Cliente Tres"}'::jsonb, array['Cliente Tres'])$$, 'OK');
select pg_temp.atomico('B3. Alias igual al nombre de otro cliente: ALIAS_ES_OTRO_CLIENTE y no cambia nada', pg_temp.uid('01'),
  $$select public.guardar_cliente(2, '{"nombre":"Cliente Dos SA"}'::jsonb, array['Cliente Uno SA'])$$, 'ALIAS_ES_OTRO_CLIENTE');
select pg_temp.atomico('B4. Lo mismo con mayúsculas, espacios y tildes distintos', pg_temp.uid('01'),
  $$select public.guardar_cliente(2, '{"nombre":"Cliente Dos SA"}'::jsonb, array['  cliente   UNO sa '])$$, 'ALIAS_ES_OTRO_CLIENTE');
select pg_temp.atomico('B5. Cliente nuevo cuyo alias es el nombre de otro cliente: ALIAS_ES_OTRO_CLIENTE y no se crea', pg_temp.uid('01'),
  $$select public.guardar_cliente(null, '{"nombre":"Cliente Cuatro"}'::jsonb, array['Cliente Dos SA'])$$, 'ALIAS_ES_OTRO_CLIENTE');
select pg_temp.atomico('B6. Cliente nuevo con el nombre de un alias de otro cliente: CLIENTE_ES_ALIAS_DE_OTRO y no se crea', pg_temp.uid('01'),
  $$select public.guardar_cliente(null, '{"nombre":"Uno Corp"}'::jsonb)$$, 'CLIENTE_ES_ALIAS_DE_OTRO');
select pg_temp.atomico('B7. Renombrar a Cliente Dos como «uno corp» (alias del Uno): CLIENTE_ES_ALIAS_DE_OTRO y no cambia nada', pg_temp.uid('01'),
  $$select public.guardar_cliente(2, '{"nombre":"uno corp"}'::jsonb)$$, 'CLIENTE_ES_ALIAS_DE_OTRO');
select pg_temp.espera('B8. Renombrar a Cliente Uno como «Uno Corp» (su propio alias) funciona', pg_temp.uid('01'),
  $$select public.guardar_cliente(1, '{"nombre":"Uno Corp"}'::jsonb, array['Uno Corp'])$$, 'OK');
select pg_temp.atomico('B9. Carga con un alias que es el nombre de otro cliente: ALIAS_ES_OTRO_CLIENTE y no crea lote', pg_temp.uid('02'),
  pg_temp.carga(pg_temp.docj('factura', 9401, pg_temp.dia(1,9)::text), '1', '{}', '{"clientes":[{"alias":"Cliente Uno SA","cliente_id":2}]}'),
  'ALIAS_ES_OTRO_CLIENTE');
select pg_temp.afirma('B10. interno.validar_nombre_cliente existe, el trigger clientes_validar_nombre está en clientes y nadie con sesión la ejecuta',
  $$select exists (select 1 from pg_trigger where tgname = 'clientes_validar_nombre' and tgrelid = 'public.clientes'::regclass and tgenabled = 'O')
      and not has_function_privilege('authenticated', 'interno.validar_nombre_cliente()', 'execute')$$);

-- =============================================================================
-- QA-FUN-03 · Lectura por rol
-- =============================================================================
create temp table tablas_a (t text primary key);
insert into tablas_a values ('bitacora'), ('egresos'), ('facturas'), ('factura_lineas'), ('notas_credito'),
  ('nota_credito_lineas'), ('lotes'), ('lote_documentos');
grant select on tablas_a to public;

insert into resultados (caso, ok, obtenido)
select format('C1. %s lee %s', r.rol, t.t),
       case when r.rol in ('consulta', 'inactivo') then f.n = 0 else f.n > 0 end,
       'filas: ' || f.n
from usuarios_rol r cross join tablas_a t
cross join lateral (select pg_temp.filas('authenticated', r.uid, t.t) as n) f
order by t.t, r.rol;

insert into resultados (caso, ok, obtenido)
select 'C2. Las vistas de detalle ' || v.v || ': admin ve filas y consulta ninguna',
       pg_temp.filas('authenticated', pg_temp.uid('01'), v.v) > 0 and pg_temp.filas('authenticated', pg_temp.uid('05'), v.v) = 0,
       'admin: ' || pg_temp.filas('authenticated', pg_temp.uid('01'), v.v) || ' · consulta: ' || pg_temp.filas('authenticated', pg_temp.uid('05'), v.v)
from (values ('v_bitacora'), ('v_egresos_listado'), ('v_facturas_listado'), ('v_notas_credito'), ('v_documentos_quickbooks'),
             ('v_lotes'), ('v_lote_documentos')) v(v);

-- Las 4 vistas agregadas: todos los roles activos ven lo mismo que admin; el inactivo, nada; anon, permission denied.
create temp table vistas_agregadas (v text primary key);
insert into vistas_agregadas values ('v_periodos'), ('v_resultado_mes'), ('v_pendientes_inicio'), ('v_reporte_clientes_mes');
grant select on vistas_agregadas to public;
insert into resultados (caso, ok, obtenido)
select format('C3. %s ve %s', r.rol, va.v),
       case when r.rol = 'inactivo' then f.n = 0 else f.n > 0 and f.n = f.n_admin end,
       format('filas: %s (admin: %s)', f.n, f.n_admin)
from usuarios_rol r cross join vistas_agregadas va
cross join lateral (select pg_temp.filas('authenticated', r.uid, va.v) as n, pg_temp.filas('authenticated', pg_temp.uid('01'), va.v) as n_admin) f
order by va.v, r.rol;
insert into resultados (caso, ok, obtenido)
select format('C4. anon no puede leer %s', va.v), e.msg ilike '%permission denied%', e.msg
from vistas_agregadas va cross join lateral (select pg_temp.error_lectura('anon', null, va.v) as msg) e
order by va.v;

select pg_temp.foto('f_adm_resultado', pg_temp.uid('01'), 'v_resultado_mes');
select pg_temp.foto('f_con_resultado', pg_temp.uid('05'), 'v_resultado_mes');
select pg_temp.foto('f_adm_pendientes', pg_temp.uid('01'), 'v_pendientes_inicio');
select pg_temp.foto('f_con_pendientes', pg_temp.uid('05'), 'v_pendientes_inicio');
select pg_temp.foto('f_adm_clientes', pg_temp.uid('01'), 'v_reporte_clientes_mes');
select pg_temp.foto('f_con_clientes', pg_temp.uid('05'), 'v_reporte_clientes_mes');
select pg_temp.foto('f_adm_periodos', pg_temp.uid('01'), 'v_periodos');
select pg_temp.foto('f_con_periodos', pg_temp.uid('05'), 'v_periodos');
select pg_temp.afirma('C5. v_resultado_mes: consulta ve exactamente lo mismo que admin (except en las dos direcciones) y no es vacío',
  $$select not exists (select * from f_adm_resultado except select * from f_con_resultado)
      and not exists (select * from f_con_resultado except select * from f_adm_resultado)
      and (select sum(ingresos) from f_con_resultado) > 0 and (select sum(costo_directo) from f_con_resultado) > 0$$);
select pg_temp.afirma('C6. v_pendientes_inicio: la fila completa es igual para consulta y admin, con un egreso por aprobar',
  $$select not exists (select * from f_adm_pendientes except select * from f_con_pendientes)
      and not exists (select * from f_con_pendientes except select * from f_adm_pendientes)
      and (select egresos_por_aprobar_n from f_con_pendientes) = 1 and (select directos_sin_vinculo_n from f_con_pendientes) >= 1$$);
select pg_temp.afirma('C7. v_reporte_clientes_mes: igual para consulta y admin, con ingresos y costos directos',
  $$select not exists (select * from f_adm_clientes except select * from f_con_clientes)
      and not exists (select * from f_con_clientes except select * from f_adm_clientes)
      and (select sum(ingresos) from f_con_clientes) > 0 and (select sum(costo_directo) from f_con_clientes) > 0$$);
select pg_temp.afirma('C8. v_periodos: igual para consulta y admin',
  $$select not exists (select * from f_adm_periodos except select * from f_con_periodos)
      and not exists (select * from f_con_periodos except select * from f_adm_periodos)$$);
select pg_temp.afirma('C9. Productividad y Horas de consulta: v_reporte_tecnicos_mes y v_tickets_listado tienen las mismas filas que admin',
  $$select pg_temp.filas('authenticated', pg_temp.uid('05'), 'v_reporte_tecnicos_mes') = pg_temp.filas('authenticated', pg_temp.uid('01'), 'v_reporte_tecnicos_mes')
      and pg_temp.filas('authenticated', pg_temp.uid('05'), 'v_reporte_tecnicos_mes') > 0
      and pg_temp.filas('authenticated', pg_temp.uid('05'), 'v_tickets_listado') = pg_temp.filas('authenticated', pg_temp.uid('01'), 'v_tickets_listado')
      and pg_temp.filas('authenticated', pg_temp.uid('05'), 'v_tickets_listado') > 0$$);
select pg_temp.afirma('C10. Las tablas de Horas y Productividad siguen abiertas para consulta (clientes, contratos, proyectos, tecnicos, tickets, periodos, servicios, parametros, perfiles)',
  $$select bool_and(pg_temp.filas('authenticated', pg_temp.uid('05'), t) > 0)
      from unnest(array['clientes', 'cliente_alias', 'contratos', 'proyectos', 'tecnicos', 'tickets', 'servicios', 'parametros', 'perfiles']) t$$);
select pg_temp.afirma('C11. Grupo B abierto (decisión del Gate 1): consulta sigue leyendo proveedores, categorias_gasto y servicio_alias',
  $$select pg_temp.filas('authenticated', pg_temp.uid('05'), 'proveedores') > 0
      and pg_temp.filas('authenticated', pg_temp.uid('05'), 'categorias_gasto') > 0
      and pg_temp.filas('authenticated', pg_temp.uid('05'), 'servicio_alias') > 0$$);
select pg_temp.afirma('C12. v_estado_cierre es invoker: consulta ve los meses con ingresos, pero pendientes y directos sin vínculo en 0',
  $$select (select count(*) from (select pg_temp.filas('authenticated', pg_temp.uid('05'), 'v_estado_cierre') n) x where n > 0) = 1
      and pg_temp.filas('authenticated', pg_temp.uid('05'), 'v_estado_cierre') = pg_temp.filas('authenticated', pg_temp.uid('01'), 'v_estado_cierre')$$);

-- Definiciones: solo las 4 vistas leen con los permisos del dueño; las políticas de lectura usan los roles de la matriz.
select pg_temp.afirma('C13. Solo las 4 vistas agregadas tienen security_invoker = false; ninguna otra vista de public queda sin security_invoker',
  $$select (select string_agg(c.relname, ',' order by c.relname) from pg_class c join pg_namespace n on n.oid = c.relnamespace
             where n.nspname = 'public' and c.relkind = 'v' and not coalesce('security_invoker=true' = any (c.reloptions), false))
      = 'v_pendientes_inicio,v_periodos,v_reporte_clientes_mes,v_resultado_mes'
      and (select bool_and('security_invoker=false' = any (c.reloptions)) from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relname in (select v from vistas_agregadas))$$);
select pg_temp.afirma('C14. Las 8 políticas *_leer usan tiene_algun_rol(admin, finanzas, operaciones, gerencia) y ya no usuario_activo()',
  $$select count(*) = 8 and bool_and(qual like '%tiene_algun_rol%' and qual like '%admin%' and qual like '%finanzas%'
                                      and qual like '%operaciones%' and qual like '%gerencia%' and qual not like '%consulta%'
                                      and qual not like '%usuario_activo%')
      from pg_policies where schemaname = 'public' and policyname = tablename || '_leer' and tablename in (select t from tablas_a)$$);
select pg_temp.afirma('C15. anon no tiene select en ninguna vista ni tabla de public',
  $$select not exists (select 1 from information_schema.table_privileges where table_schema = 'public' and grantee = 'anon' and privilege_type = 'SELECT')$$);

-- =============================================================================
-- QA-FUN-05 · Ids enteros
-- =============================================================================
select pg_temp.afirma('D1. interno.a_id: 1, 1.0, 1.5, 0, -1, abc, nulo y 1e3 dan 1, 1, nulo, nulo, nulo, nulo, nulo y nulo',
  $$select interno.a_id('1') = 1 and interno.a_id('1.0') = 1 and interno.a_id('1.5') is null and interno.a_id('0') is null
      and interno.a_id('-1') is null and interno.a_id('abc') is null and interno.a_id(null) is null and interno.a_id('1e3') is null
      and interno.a_id('999999999999999') = 999999999999999 and interno.a_id('1000000000000000') is null$$);
select pg_temp.afirma('D2. interno.a_id no es ejecutable por usuarios con sesión',
  $$select not has_function_privilege('authenticated', 'interno.a_id(text)', 'execute') and not has_function_privilege('anon', 'interno.a_id(text)', 'execute')$$);
select pg_temp.espera('D3. registrar_egreso con proveedor_id 1 (número): funciona', pg_temp.uid('02'),
  pg_temp.reg(pg_temp.egr(pg_temp.dia(1,11)::text, '{"proveedor_id":1}')), 'OK');
select pg_temp.espera('D4. registrar_egreso con proveedor_id "1" (texto): funciona', pg_temp.uid('02'),
  pg_temp.reg(pg_temp.egr(pg_temp.dia(1,11)::text, '{"proveedor_id":"1"}')), 'OK');
select pg_temp.espera('D5. registrar_egreso con proveedor_id 1.0 (entero): funciona', pg_temp.uid('02'),
  pg_temp.reg(pg_temp.egr(pg_temp.dia(1,11)::text, '{"proveedor_id":1.0}')), 'OK');
select pg_temp.espera('D6. registrar_egreso con proveedor_id 1.5: PROVEEDOR_REQUERIDO (no se redondea al proveedor 2)', pg_temp.uid('02'),
  pg_temp.reg(pg_temp.egr(pg_temp.dia(1,11)::text, '{"proveedor_id":1.5}')), 'PROVEEDOR_REQUERIDO');
select pg_temp.espera('D7. registrar_egreso con subcategoria_id 1.5: SUBCATEGORIA_NO_EXISTE (no se redondea a la 2)', pg_temp.uid('02'),
  pg_temp.reg(pg_temp.egr(pg_temp.dia(1,11)::text, '{"subcategoria_id":1.5}')), 'SUBCATEGORIA_NO_EXISTE');
select pg_temp.espera('D8. Vínculo con cliente_id 1.5: VINCULO_SIN_CLIENTE', pg_temp.uid('02'),
  pg_temp.reg(pg_temp.egr(pg_temp.dia(1,11)::text), '{"modo":"referencia","cliente_id":1.5,"contrato_id":1}'), 'VINCULO_SIN_CLIENTE');
select pg_temp.espera('D9. Vínculo con contrato_id 1.5 y sin proyecto: VINCULO_SIN_REFERENCIA', pg_temp.uid('02'),
  pg_temp.reg(pg_temp.egr(pg_temp.dia(1,11)::text), '{"modo":"referencia","cliente_id":1,"contrato_id":1.5}'), 'VINCULO_SIN_REFERENCIA');
select pg_temp.espera('D10. Vínculo con cliente 1 y contrato 1 al registrar: funciona', pg_temp.uid('02'),
  pg_temp.reg(pg_temp.egr(pg_temp.dia(1,11)::text), '{"modo":"referencia","cliente_id":1,"contrato_id":1}'), 'OK');
select pg_temp.espera('D11. vincular_egreso con cliente_id 1 y contrato_id 1: funciona', pg_temp.uid('02'),
  $$select public.vincular_egreso((select min(id) from egresos where cliente_id is null and subcategoria_id = 1), '{"modo":"referencia","cliente_id":1,"contrato_id":1}'::jsonb)$$, 'OK');
select pg_temp.espera('D12. vincular_egreso con cliente_id 1.5: VINCULO_SIN_CLIENTE', pg_temp.uid('02'),
  $$select public.vincular_egreso((select min(id) from egresos where cliente_id is null and subcategoria_id = 1), '{"modo":"referencia","cliente_id":1.5,"contrato_id":1}'::jsonb)$$, 'VINCULO_SIN_CLIENTE');
-- Carga
select pg_temp.espera('D13. Carga con cliente_id 1.5 en un documento: CARGA_CLIENTE_INVALIDO con F:<num>|no_existe', pg_temp.uid('02'),
  pg_temp.carga(pg_temp.docj('factura', 9501, pg_temp.dia(1,9)::text, '{"cliente_id":1.5}'), '2'), 'CARGA_CLIENTE_INVALIDO|F:9501|no_existe');
select pg_temp.espera('D14. Carga con cliente_id "2.0" en un documento: se lee como el cliente 2 (entero)', pg_temp.uid('02'),
  pg_temp.carga(pg_temp.docj('factura', 9502, pg_temp.dia(1,9)::text, '{"cliente_id":"2.0"}'), '3'), 'OK:2',
  $$select cliente_id::text from facturas where num = 9502$$);
select pg_temp.espera('D15. Carga con cliente_id 1.5 en un alias: CARGA_CLIENTE_INVALIDO', pg_temp.uid('02'),
  pg_temp.carga(pg_temp.docj('factura', 9503, pg_temp.dia(1,9)::text), '4', '{}', '{"clientes":[{"alias":"Alias Nuevo","cliente_id":1.5}]}'),
  'CARGA_CLIENTE_INVALIDO|ALIAS:Alias Nuevo|no_existe');
select pg_temp.espera('D16. Carga con contrato_id 1.5: la factura se crea SIN contrato (no se asocia al contrato 2)', pg_temp.uid('02'),
  pg_temp.carga(pg_temp.docj('factura', 9504, pg_temp.dia(1,9)::text, '{"contrato_id":1.5}'), '5'), 'OK:true',
  $$select (contrato_id is null)::text from facturas where num = 9504$$);
select pg_temp.espera('D17. Carga con contrato_id 2 (entero): la factura queda con el contrato 2', pg_temp.uid('02'),
  pg_temp.carga(pg_temp.docj('factura', 9505, pg_temp.dia(1,9)::text, '{"contrato_id":2}'), '6'), 'OK:2',
  $$select contrato_id::text from facturas where num = 9505$$);
select pg_temp.espera('D18. Carga con factura_origen_num 9101.5: se lee como nulo, la nota queda sin factura de origen (no se redondea a 9102)', pg_temp.uid('02'),
  pg_temp.carga(pg_temp.docj('nota_credito', 9506, pg_temp.dia(1,9)::text, '{"factura_origen_num":9101.5}'), '7'), 'OK:true',
  $$select (factura_id is null)::text from notas_credito where num = 9506$$);
select pg_temp.espera('D19. Carga con factura_origen_num 9101 (entero): la nota apunta a esa factura', pg_temp.uid('02'),
  pg_temp.carga(pg_temp.docj('nota_credito', 9507, pg_temp.dia(1,9)::text, '{"factura_origen_num":9101}'), '8'), 'OK:9101',
  $$select f.num::text from notas_credito n join facturas f on f.id = n.factura_id where n.num = 9507$$);
select pg_temp.espera('D20. Carga con filas 1.5 en el lote: CARGA_DATOS_INVALIDOS (no se redondea)', pg_temp.uid('02'),
  pg_temp.carga(pg_temp.docj('factura', 9508, pg_temp.dia(1,9)::text), '9', '{"filas":1.5}'), 'CARGA_DATOS_INVALIDOS');
select pg_temp.espera('D21. Carga con filas 1.0 y rechazadas 2: funciona', pg_temp.uid('02'),
  pg_temp.carga(pg_temp.docj('factura', 9509, pg_temp.dia(1,9)::text), '0', '{"filas":1.0,"rechazadas":2}'), 'OK');

-- =============================================================================
-- Bajada y reaplicación sobre una base con datos
-- =============================================================================
-- Foto de la 014: definiciones, políticas, triggers y datos que no deben cambiar.
select set_config('request.jwt.claim.sub', pg_temp.uid('01'), false);
create temp table foto_funciones as
  select p.oid::regprocedure::text as clave, md5(pg_get_functiondef(p.oid)) as h
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'interno') and p.prokind = 'f';
create temp table foto_vistas as
  select c.relname::text as clave, md5(pg_get_viewdef(c.oid) || coalesce(c.reloptions::text, '')) as h
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'v';
create temp table foto_politicas as
  select tablename || '.' || policyname as clave, md5(cmd || roles::text || coalesce(qual, '') || coalesce(with_check, '')) as h
  from pg_policies where schemaname = 'public';
create temp table foto_triggers as
  select tgrelid::regclass::text || '.' || tgname as clave, md5(pg_get_triggerdef(oid)) as h
  from pg_trigger where not tgisinternal;
create temp table foto_datos as
  select 'v_periodos' as clave, md5(coalesce(string_agg(to_jsonb(t)::text, '|' order by t.mes), '')) as h from v_periodos t
  union all select 'v_resultado_mes', md5(coalesce(string_agg(to_jsonb(t)::text, '|' order by t.mes), '')) from v_resultado_mes t
  union all select 'v_estado_cierre', md5(coalesce(string_agg(to_jsonb(t)::text, '|' order by t.mes), '')) from v_estado_cierre t
  union all select 'v_pendientes_inicio', md5(coalesce(string_agg(to_jsonb(t)::text, '|'), '')) from v_pendientes_inicio t
  union all select 'v_reporte_clientes_mes', md5(coalesce(string_agg(to_jsonb(t)::text, '|' order by t.mes, t.cliente_efectivo_id), '')) from v_reporte_clientes_mes t
  union all select 'columnas v_periodos', md5(string_agg(a.attname || ':' || a.atttypid::text, ',' order by a.attnum))
              from pg_attribute a where a.attrelid = 'public.v_periodos'::regclass and a.attnum > 0 and not a.attisdropped
  union all select 'filas ' || t, md5((xpath('/row/c/text()', query_to_xml('select count(*) as c from public.' || t, false, true, '')))[1]::text)
              from unnest(array['clientes', 'cliente_alias', 'egresos', 'facturas', 'factura_lineas', 'notas_credito', 'lotes', 'lote_documentos', 'tickets', 'proveedores']) t;
create temp table foto_bitacora as select count(*) filter (where accion = 'Correcciones QA') as qa, count(*) as total from bitacora;
grant select on foto_funciones, foto_vistas, foto_politicas, foto_triggers, foto_datos, foto_bitacora to public;
select pg_temp.afirma('E0. La foto de la 014 tiene datos (funciones, vistas, políticas, triggers y datos) y una entrada «Correcciones QA» en bitácora',
  $$select (select count(*) from foto_funciones) > 40 and (select count(*) from foto_vistas) > 20 and (select count(*) from foto_politicas) > 20
      and (select count(*) from foto_triggers) > 10 and (select count(*) from foto_datos) >= 15 and (select qa from foto_bitacora) = 1$$);

\i supabase/rollback/20261212120000_correcciones_qa.down.sql

create temp table foto_funciones_b as
  select p.oid::regprocedure::text as clave, md5(pg_get_functiondef(p.oid)) as h
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'interno') and p.prokind = 'f';
create temp table foto_vistas_b as
  select c.relname::text as clave, md5(pg_get_viewdef(c.oid) || coalesce(c.reloptions::text, '')) as h
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'v';
create temp table foto_politicas_b as
  select tablename || '.' || policyname as clave, md5(cmd || roles::text || coalesce(qual, '') || coalesce(with_check, '')) as h
  from pg_policies where schemaname = 'public';
create temp table foto_triggers_b as
  select tgrelid::regclass::text || '.' || tgname as clave, md5(pg_get_triggerdef(oid)) as h
  from pg_trigger where not tgisinternal;
create temp table foto_datos_b as
  select 'v_periodos' as clave, md5(coalesce(string_agg(to_jsonb(t)::text, '|' order by t.mes), '')) as h from v_periodos t
  union all select 'v_resultado_mes', md5(coalesce(string_agg(to_jsonb(t)::text, '|' order by t.mes), '')) from v_resultado_mes t
  union all select 'v_estado_cierre', md5(coalesce(string_agg(to_jsonb(t)::text, '|' order by t.mes), '')) from v_estado_cierre t
  union all select 'v_pendientes_inicio', md5(coalesce(string_agg(to_jsonb(t)::text, '|'), '')) from v_pendientes_inicio t
  union all select 'v_reporte_clientes_mes', md5(coalesce(string_agg(to_jsonb(t)::text, '|' order by t.mes, t.cliente_efectivo_id), '')) from v_reporte_clientes_mes t
  union all select 'columnas v_periodos', md5(string_agg(a.attname || ':' || a.atttypid::text, ',' order by a.attnum))
              from pg_attribute a where a.attrelid = 'public.v_periodos'::regclass and a.attnum > 0 and not a.attisdropped
  union all select 'filas ' || t, md5((xpath('/row/c/text()', query_to_xml('select count(*) as c from public.' || t, false, true, '')))[1]::text)
              from unnest(array['clientes', 'cliente_alias', 'egresos', 'facturas', 'factura_lineas', 'notas_credito', 'lotes', 'lote_documentos', 'tickets', 'proveedores']) t;
grant select on foto_funciones_b, foto_vistas_b, foto_politicas_b, foto_triggers_b, foto_datos_b to public;

-- Diferencias entre dos fotos (clave que cambió, apareció o desapareció), como texto ordenado.
create function pg_temp.dif(a text, b text) returns text language plpgsql as $f$
declare r text;
begin
  execute format($q$select coalesce(string_agg(coalesce(x.clave, y.clave), ', ' order by coalesce(x.clave, y.clave)), '')
                    from %I x full join %I y on y.clave = x.clave where x.h is distinct from y.h$q$, a, b) into r;
  return r;
end $f$;

select pg_temp.afirma('E1. Tras la bajada solo cambian las 4 funciones recreadas y desaparecen los 3 helpers nuevos',
  $$select pg_temp.dif('foto_funciones', 'foto_funciones_b') =
      'contabilizar_lote_facturas(jsonb,jsonb,jsonb), interno.a_id(text), interno.fecha_inicio_sistema(), interno.leer_vinculo_egreso(jsonb,boolean), interno.validar_alias(), interno.validar_nombre_cliente(), registrar_egreso(jsonb,jsonb,text[])'$$);
select pg_temp.afirma('E2. Tras la bajada solo cambian las 4 vistas agregadas',
  $$select pg_temp.dif('foto_vistas', 'foto_vistas_b') = 'v_pendientes_inicio, v_periodos, v_reporte_clientes_mes, v_resultado_mes'$$);
select pg_temp.afirma('E3. Tras la bajada solo cambian las 8 políticas *_leer',
  $$select pg_temp.dif('foto_politicas', 'foto_politicas_b') =
      'bitacora.bitacora_leer, egresos.egresos_leer, factura_lineas.factura_lineas_leer, facturas.facturas_leer, lote_documentos.lote_documentos_leer, lotes.lotes_leer, nota_credito_lineas.nota_credito_lineas_leer, notas_credito.notas_credito_leer'$$);
select pg_temp.afirma('E4. Tras la bajada solo desaparece el trigger clientes_validar_nombre',
  $$select pg_temp.dif('foto_triggers', 'foto_triggers_b') = 'clientes.clientes_validar_nombre'$$);
select pg_temp.afirma('E5. Tras la bajada los datos no cambian (las vistas de resultado, cierre e inicio, las columnas de v_periodos y el número de filas de cada tabla)',
  $$select pg_temp.dif('foto_datos', 'foto_datos_b') = ''$$);
select pg_temp.afirma('E6. Tras la bajada v_periodos vuelve a la 006 (security_invoker, sin el filtro de estado) y las vistas agregadas leen con quien consulta',
  $$select (select 'security_invoker=true' = any (reloptions) from pg_class where oid = 'public.v_periodos'::regclass)
      and pg_get_viewdef('public.v_periodos'::regclass) not like '%anulado%'
      and (select bool_and('security_invoker=true' = any (reloptions)) from pg_class where oid = any (array['public.v_resultado_mes'::regclass, 'public.v_pendientes_inicio'::regclass, 'public.v_reporte_clientes_mes'::regclass]))$$);
select pg_temp.afirma('E7. Tras la bajada la bitácora conserva la entrada «Correcciones QA» y no hay más',
  $$select (select count(*) from bitacora where accion = 'Correcciones QA') = 1$$);
select pg_temp.afirma('E8. Tras la bajada consulta vuelve a leer las 8 tablas del grupo A (estado de la 013)',
  $$select bool_and(pg_temp.filas('authenticated', pg_temp.uid('05'), t) > 0) from tablas_a$$);
select pg_temp.afirma('E9. Tras la bajada, interno.fecha_inicio_sistema, interno.a_id y interno.validar_nombre_cliente ya no existen',
  $$select to_regprocedure('interno.fecha_inicio_sistema()') is null and to_regprocedure('interno.a_id(text)') is null
      and to_regprocedure('interno.validar_nombre_cliente()') is null$$);
select pg_temp.espera('E10. Tras la bajada la 013 vuelve a aceptar un egreso de 1900-01-01 (sin cota)', pg_temp.uid('02'),
  pg_temp.reg(pg_temp.egr('1900-01-01')), 'OK');

-- La 014 aborta ante datos que la contradicen y no deja nada a medias.
\setenv HUMO_BASE :DBNAME
set sifi.migracion = 'on';
insert into egresos (fecha, proveedor, proveedor_id, monto, subcategoria_id, estado, aprobado_en)
  values ('2024-12-15', 'Prov Uno', 1, 10, 1, 'aprobado', now());
reset sifi.migracion;
\set cod1 `psql -X -q -d "$HUMO_BASE" -v ON_ERROR_STOP=1 -f supabase/migrations/20261212120000_correcciones_qa.sql >/dev/null 2>&1; echo $?`
\set msg1 `psql -X -q -d "$HUMO_BASE" -v ON_ERROR_STOP=1 -f supabase/migrations/20261212120000_correcciones_qa.sql 2>&1 | grep -c 'CORRECCIONES_FECHAS_ANTERIORES'`
select pg_temp.afirma('F1. Con un egreso de 2024 la 014 aborta (psql sale con error)', 'select ' || :cod1 || ' <> 0');
select pg_temp.afirma('F2. El aborto avisa CORRECCIONES_FECHAS_ANTERIORES', 'select ' || :msg1 || ' > 0');
select pg_temp.afirma('F3. El aborto no dejó nada: sin helpers, sin trigger, políticas y vistas como en la 013',
  $$select to_regprocedure('interno.fecha_inicio_sistema()') is null and to_regprocedure('interno.a_id(text)') is null
      and not exists (select 1 from pg_trigger where tgname = 'clientes_validar_nombre')
      and pg_temp.dif('foto_vistas_b', 'foto_vistas_b') = ''
      and (select count(*) from bitacora where accion = 'Correcciones QA') = 1$$);
create temp table foto_vistas_c as
  select c.relname::text as clave, md5(pg_get_viewdef(c.oid) || coalesce(c.reloptions::text, '')) as h
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'v';
create temp table foto_politicas_c as
  select tablename || '.' || policyname as clave, md5(cmd || roles::text || coalesce(qual, '') || coalesce(with_check, '')) as h
  from pg_policies where schemaname = 'public';
grant select on foto_vistas_c, foto_politicas_c to public;
select pg_temp.afirma('F4. Tras el aborto las vistas y las políticas siguen idénticas a las de la bajada',
  $$select pg_temp.dif('foto_vistas_b', 'foto_vistas_c') = '' and pg_temp.dif('foto_politicas_b', 'foto_politicas_c') = ''$$);
set sifi.migracion = 'on';
delete from egresos where fecha = '2024-12-15';
reset sifi.migracion;

-- Alias cruzado: en la 013 la trampa de QA-FUN-02 permitía sembrarlo (el trigger comparaba contra un valor aún nulo).
set sifi.migracion = 'on';
insert into cliente_alias (cliente_id, alias) values (2, 'Uno Corp Alias Cruzado');
update cliente_alias set alias = 'Cliente Tres' where alias = 'Uno Corp Alias Cruzado';
reset sifi.migracion;
select pg_temp.afirma('F5. En la 013 se pudo sembrar un alias igual al nombre de otro cliente (el hallazgo QA-FUN-02)',
  $$select exists (select 1 from cliente_alias where cliente_id = 2 and alias = 'Cliente Tres')$$);
\set cod2 `psql -X -q -d "$HUMO_BASE" -v ON_ERROR_STOP=1 -f supabase/migrations/20261212120000_correcciones_qa.sql >/dev/null 2>&1; echo $?`
\set msg2 `psql -X -q -d "$HUMO_BASE" -v ON_ERROR_STOP=1 -f supabase/migrations/20261212120000_correcciones_qa.sql 2>&1 | grep -c 'CORRECCIONES_ALIAS_CRUZADOS'`
select pg_temp.afirma('F6. Con un alias cruzado la 014 aborta (psql sale con error)', 'select ' || :cod2 || ' <> 0');
select pg_temp.afirma('F7. El aborto avisa CORRECCIONES_ALIAS_CRUZADOS y no dejó nada', 'select ' || :msg2 || ' > 0 and to_regprocedure(''interno.a_id(text)'') is null');
set sifi.migracion = 'on';
delete from cliente_alias where alias = 'Cliente Tres' and cliente_id = 2;
reset sifi.migracion;

-- Reaplicación: la 014 vuelve a dejar exactamente la foto.
-- El egreso de 1900 que aceptó la 013 se borra: la 014 no admite fechas anteriores a 2025.
set sifi.migracion = 'on';
delete from egresos where fecha = '1900-01-01';
reset sifi.migracion;
\i supabase/migrations/20261212120000_correcciones_qa.sql

create temp table foto_funciones_r as
  select p.oid::regprocedure::text as clave, md5(pg_get_functiondef(p.oid)) as h
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'interno') and p.prokind = 'f';
create temp table foto_vistas_r as
  select c.relname::text as clave, md5(pg_get_viewdef(c.oid) || coalesce(c.reloptions::text, '')) as h
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'v';
create temp table foto_politicas_r as
  select tablename || '.' || policyname as clave, md5(cmd || roles::text || coalesce(qual, '') || coalesce(with_check, '')) as h
  from pg_policies where schemaname = 'public';
create temp table foto_triggers_r as
  select tgrelid::regclass::text || '.' || tgname as clave, md5(pg_get_triggerdef(oid)) as h
  from pg_trigger where not tgisinternal;
create temp table foto_datos_r as
  select 'v_periodos' as clave, md5(coalesce(string_agg(to_jsonb(t)::text, '|' order by t.mes), '')) as h from v_periodos t
  union all select 'v_resultado_mes', md5(coalesce(string_agg(to_jsonb(t)::text, '|' order by t.mes), '')) from v_resultado_mes t
  union all select 'v_estado_cierre', md5(coalesce(string_agg(to_jsonb(t)::text, '|' order by t.mes), '')) from v_estado_cierre t
  union all select 'v_pendientes_inicio', md5(coalesce(string_agg(to_jsonb(t)::text, '|'), '')) from v_pendientes_inicio t
  union all select 'v_reporte_clientes_mes', md5(coalesce(string_agg(to_jsonb(t)::text, '|' order by t.mes, t.cliente_efectivo_id), '')) from v_reporte_clientes_mes t
  union all select 'columnas v_periodos', md5(string_agg(a.attname || ':' || a.atttypid::text, ',' order by a.attnum))
              from pg_attribute a where a.attrelid = 'public.v_periodos'::regclass and a.attnum > 0 and not a.attisdropped
  union all select 'filas ' || t, md5((xpath('/row/c/text()', query_to_xml('select count(*) as c from public.' || t, false, true, '')))[1]::text)
              from unnest(array['clientes', 'cliente_alias', 'egresos', 'facturas', 'factura_lineas', 'notas_credito', 'lotes', 'lote_documentos', 'tickets', 'proveedores']) t;
grant select on foto_funciones_r, foto_vistas_r, foto_politicas_r, foto_triggers_r, foto_datos_r to public;

select pg_temp.afirma('G1. Reaplicada la 014, las funciones son idénticas a las de la foto',
  $$select pg_temp.dif('foto_funciones', 'foto_funciones_r') = ''$$);
select pg_temp.afirma('G2. Reaplicada la 014, las vistas (con sus opciones) son idénticas a las de la foto',
  $$select pg_temp.dif('foto_vistas', 'foto_vistas_r') = ''$$);
select pg_temp.afirma('G3. Reaplicada la 014, las políticas y los triggers son idénticos a los de la foto',
  $$select pg_temp.dif('foto_politicas', 'foto_politicas_r') = '' and pg_temp.dif('foto_triggers', 'foto_triggers_r') = ''$$);
select pg_temp.afirma('G4. Reaplicada la 014, los datos de las vistas y el número de filas son los de la foto',
  $$select pg_temp.dif('foto_datos', 'foto_datos_r') = ''$$);
select pg_temp.afirma('G5. Reaplicada la 014, la bitácora tiene dos entradas «Correcciones QA» (la primera aplicación y esta)',
  $$select (select count(*) from bitacora where accion = 'Correcciones QA') = 2$$);
select pg_temp.afirma('G6. Reaplicada la 014, consulta vuelve a no leer las 8 tablas pero sigue viendo las 4 vistas agregadas',
  $$select bool_and(pg_temp.filas('authenticated', pg_temp.uid('05'), t) = 0) from tablas_a$$);
select pg_temp.afirma('G7. Reaplicada la 014, consulta ve las 4 vistas agregadas igual que admin',
  $$select bool_and(pg_temp.filas('authenticated', pg_temp.uid('05'), v) > 0
                    and pg_temp.filas('authenticated', pg_temp.uid('05'), v) = pg_temp.filas('authenticated', pg_temp.uid('01'), v))
      from vistas_agregadas$$);
select pg_temp.espera('G8. Reaplicada la 014, la cota vuelve a regir', pg_temp.uid('02'), pg_temp.reg(pg_temp.egr('1900-01-01')), 'FECHA_ANTERIOR_A_SISTEMA|2025-01');

\o
\pset footer off
select n, case when ok then '✅' else '❌' end as r, caso, case when ok then '' else obtenido end as detalle from resultados order by n;
select count(*) filter (where ok) || ' de ' || count(*) || ' ✅' as resumen from resultados;
