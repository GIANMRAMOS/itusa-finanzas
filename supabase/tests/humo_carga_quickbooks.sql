-- Pruebas de humo de la migración 012 (carga de facturas y notas de crédito desde QuickBooks, HU-04.6): tablas, columnas
-- y permisos, RPC contabilizar_lote_facturas (camino feliz, cada error en su orden, atomicidad, sin lote vacío),
-- notas de crédito en reportes y cierre, revertir_lote con sus bloqueos, v_lotes, v_lote_documentos, v_notas_credito y
-- v_documentos_quickbooks, y la segunda defensa del mes cerrado.
-- Se ejecuta sobre una BASE NUEVA con stub_supabase.sql + 001 a 012 aplicadas, desde la raíz del repositorio.
-- Todos los casos deben dar ✅:
--   psql -v ON_ERROR_STOP=1 -d <base> -f supabase/tests/humo_carga_quickbooks.sql
-- Los meses son relativos al mes en curso (M0 = mes en curso, M1 = mes pasado, ... M4), así que el humo no depende
-- de la fecha en que se corre. Los datos son sintéticos.
-- El rollback se prueba aparte, con la base 001 a 012 recién aplicada y vacía de cargas:
--   1. Con una nota de crédito o un lote_documentos: supabase/rollback/20261208120000_carga_quickbooks.down.sql debe
--      abortar con CARGAS_QUICKBOOKS_EXISTEN y no cambiar nada.
--   2. Sin datos de carga: aplicarlo y comprobar con pg_get_viewdef que v_resultado_mes, v_reporte_servicios_mes,
--      v_reporte_segmentos_mes, v_reporte_contratos_mes, v_reporte_clientes_mes y v_estado_cierre quedan idénticas
--      a las de una base 001 a 011 (y con pg_dump -s, todo el esquema); reaplicar la 012 sin errores y correr
--      humo_eliminar_anular.sql sobre la base revertida.
-- La carrera real con cerrar_mes (bloqueo de periodos) no se puede provocar en una sola sesión: aquí solo se
-- comprueba que el cuerpo de las RPC la contempla (QB-29); se prueba a mano en staging con dos sesiones.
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

-- Servicios: MI:HD:LA y BI:OS:LA activos; AD:AP:LA inactivo; NC:CA:LA libre
insert into servicios (codigo, nombre, unidad, precio_ref) values
  ('MI:HD:LA','Help desk','Hora',65),('BI:OS:LA','Visita en sitio','Hora',150),('NC:CA:LA','Cableado','Hora',90);
insert into servicios (codigo, nombre, unidad, precio_ref, activo) values ('AD:AP:LA','Desarrollo inactivo','Hora',120,false);
insert into tecnicos (nombre, puesto, tipo, pago, horas_productivas) values ('Carlos Medina','Soporte','planilla',3470,100);
-- Clientes: 1 Brickell, 2 Cliente Dos (con alias), 3 destino, 4 unificado en 3, 5 inactivo
insert into clientes (nombre) values ('Brickell Dental Group'),('Cliente Dos'),('Cliente Destino');
insert into clientes (nombre, estado, unificado_en) values ('Cliente Origen','inactivo',3);
insert into clientes (nombre, estado) values ('Cliente Inactivo','inactivo');
insert into cliente_alias (cliente_id, alias) values (2, 'CL Dos');
-- Contratos: 1 vigente del cliente 1; 2 del cliente 2, vencido en enero de 2026
insert into contratos (cliente_id, servicio_codigo, inicio, fin, fee, horas_incluidas, tarifa_extra) values
  (1,'MI:HD:LA','2026-01-01',null,1850,10,70);
insert into contratos (cliente_id, servicio_codigo, inicio, fin, fee) values (2,'MI:HD:LA','2026-01-01','2026-01-31',500);
-- Proyectos del cliente 1: 1 en curso, 2 cerrado
insert into proyectos (cliente_id, nombre, inicio, estado) values (1,'Proyecto vigente','2026-01-01','en_curso'),(1,'Proyecto cerrado','2026-01-01','cerrado');
insert into categorias_gasto (categoria, subcategoria, naturaleza, grupo) values ('Gastos de Proyectos','Licencias','directo','licencias');
insert into proveedores (nombre) values ('Prov Uso');
-- Lote 1: de egresos (para LOTE_TIPO_NO_SOPORTADO)
insert into lotes (tipo, archivo, estado) values ('egresos','egresos.csv','contabilizado');

-- Facturas existentes:
--   3001 histórica M2 (cliente 1) con una línea de $1000 y un descuento de -$100        3002 sistema M1 con contrato 1, $300
--   3003 sistema M1 $200 (con un ticket)                      3004 anulada M1           3006 sistema M3 (mes cerrado) $50
--   3007 sistema M1 con contrato 1 $75 (con un excedente)     3008 borrador del sistema en M0, $40
insert into facturas (num, fecha, cliente_id, estado, origen, emitida_en) values (3001, pg_temp.dia(2,10), 1, 'emitida', 'historico', now());
insert into facturas (num, fecha, cliente_id, contrato_id, estado, origen, emitida_en) values (3002, pg_temp.dia(1,3), 1, 1, 'emitida', 'sistema', now());
insert into facturas (num, fecha, cliente_id, estado, origen, emitida_en) values (3003, pg_temp.dia(1,4), 1, 'emitida', 'sistema', now());
insert into facturas (num, fecha, cliente_id, estado, origen, emitida_en, motivo_anulacion, anulada_en) values
  (3004, pg_temp.dia(1,5), 1, 'anulada', 'sistema', now(), 'Error de cliente', now());
insert into facturas (num, fecha, cliente_id, estado, origen, emitida_en) values (3006, pg_temp.dia(3,8), 1, 'emitida', 'sistema', now());
insert into facturas (num, fecha, cliente_id, contrato_id, estado, origen, emitida_en) values (3007, pg_temp.dia(1,6), 1, 1, 'emitida', 'sistema', now());
insert into facturas (num, fecha, cliente_id, estado, origen) values (3008, pg_temp.dia(0,1), 1, 'borrador', 'sistema');
insert into factura_lineas (factura_id, n, servicio_codigo, descripcion, cantidad, precio)
select f.id, v.n, v.servicio, v.descr, 1, v.precio
from (values (3001, 1, 'BI:OS:LA', 'Servicio mensual', 1000), (3001, 2, 'BI:OS:LA', 'Descuento', -100),
             (3002, 1, 'MI:HD:LA', 'Servicio', 300), (3003, 1, 'MI:HD:LA', 'Servicio', 200), (3004, 1, 'MI:HD:LA', 'Servicio', 100),
             (3006, 1, 'MI:HD:LA', 'Servicio', 50), (3007, 1, 'MI:HD:LA', 'Servicio', 75), (3008, 1, 'MI:HD:LA', 'Servicio', 40))
     as v(num, n, servicio, descr, precio)
join facturas f on f.num = v.num;
insert into excedentes_facturados (contrato_id, mes, factura_id) select 1, pg_temp.mes(1), f.id from facturas f where f.num = 3007;

create function pg_temp.linea(p_num int) returns bigint language sql as
  $f$ select fl.id from public.factura_lineas fl join public.facturas f on f.id = fl.factura_id where f.num = p_num and fl.n = 1 $f$;
grant execute on function pg_temp.linea(int) to public;

-- Un ticket facturado en 3003 y un egreso aprobado vinculado a 3002 (los dos bloquean actualizar esas facturas)
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, servicio_codigo, horas, descripcion, factura_linea_id) values
  ('T-V1', pg_temp.dia(1,4), 'ninjaone', 1, 1, 'MI:HD:LA', 1, 'Ticket facturado', pg_temp.linea(3003));
insert into egresos (fecha, proveedor, proveedor_id, monto, subcategoria_id, factura_linea_id, estado, origen, registrado_por, aprobado_por, aprobado_en) values
  (pg_temp.dia(1,3), 'Prov Uso', 1, 120, 1, pg_temp.linea(3002), 'aprobado', 'sistema',
   '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000c', now());
-- M4 y M3 cerrados, como los deja la migración (después de los movimientos de M3)
insert into periodos (mes, estado, cerrado_en, justificacion) values
  (pg_temp.mes(4),'cerrado',now(),'Migración QuickBooks'),(pg_temp.mes(3),'cerrado',now(),'Migración QuickBooks');
reset sifi.migracion;

create temp table resultados (n serial, caso text, ok boolean, obtenido text);
grant all on resultados to public; grant all on resultados_n_seq to public;
create temp table memo (k text primary key, v numeric);
grant all on memo to public;
create temp table memo_t (k text primary key, v jsonb);
grant all on memo_t to public;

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

-- Como probar, pero además compara el DETAIL del error con el patrón (like) esperado.
create function pg_temp.probar_det(caso text, como text, sql text, espera text, detalle text) returns void language plpgsql as $f$
declare got text := 'OK'; det text := '';
begin
  begin
    if como is not null then
      perform set_config('request.jwt.claim.sub', como, true);
      execute 'set local role authenticated';
    end if;
    execute sql;
    execute 'reset role';
  exception when others then
    got := sqlerrm;
    get stacked diagnostics det = pg_exception_detail;
    execute 'reset role';
  end;
  insert into resultados (caso, ok, obtenido)
  values (caso, got ilike '%' || espera || '%' and coalesce(det, '') like detalle, got || ' | ' || coalesce(det, ''));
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

-- Constructores de documentos (JSON) para las llamadas a la RPC.
create function pg_temp.lin(serv text, descr text, cant numeric, precio numeric) returns jsonb language sql as
  $f$ select jsonb_build_object('servicio_codigo', serv, 'descripcion', descr, 'cantidad', cant, 'precio', precio,
                                'monto', round(cant * precio, 2)) $f$;
create function pg_temp.doc(tipo text, accion text, num int, fecha date, cliente bigint, lineas jsonb, extra jsonb default '{}') returns jsonb language sql as
  $f$ select jsonb_build_object('tipo', tipo, 'accion', accion, 'num', num, 'fecha', fecha, 'cliente_id', cliente, 'lineas', lineas) || extra $f$;
create function pg_temp.lote(archivo text default 'qb.csv', extra jsonb default '{}') returns jsonb language sql as
  $f$ select jsonb_build_object('archivo', archivo, 'hash', repeat('a', 64), 'periodo_reporte', 'Periodo de prueba',
                                'base', 'accrual', 'filas', 5, 'rechazadas', 1) || extra $f$;
create function pg_temp.lid(archivo text) returns bigint language sql as $f$ select id from public.lotes where archivo = $1 $f$;
-- Una factura de prueba mínima y válida (para los casos que solo prueban el lote o los alias)
create function pg_temp.docok(num int default 9500) returns jsonb language sql as
  $f$ select pg_temp.doc('factura', 'crear', num, pg_temp.dia(1, 15), 1, jsonb_build_array(pg_temp.lin('MI:HD:LA', 'Servicio de prueba', 1, 10))) $f$;
grant execute on function pg_temp.lin(text, text, numeric, numeric), pg_temp.doc(text, text, int, date, bigint, jsonb, jsonb),
  pg_temp.lote(text, jsonb), pg_temp.lid(text), pg_temp.docok(int) to public;

-- Cifras de ingresos de M1 por vista (para comparar antes y después de cargar notas)
create function pg_temp.foto(p text) returns void language plpgsql as $f$
begin
  insert into memo values
    (p || '.res',    (select coalesce(sum(ingresos), 0) from v_resultado_mes where mes = pg_temp.mes(1))),
    (p || '.srv',    (select coalesce(sum(ingresos), 0) from v_reporte_servicios_mes where mes = pg_temp.mes(1))),
    (p || '.seg',    (select coalesce(sum(ingresos), 0) from v_reporte_segmentos_mes where mes = pg_temp.mes(1))),
    (p || '.cli',    (select coalesce(sum(ingresos), 0) from v_reporte_clientes_mes where mes = pg_temp.mes(1))),
    (p || '.ctr',    (select coalesce(sum(facturado), 0) from v_reporte_contratos_mes where mes = pg_temp.mes(1) and contrato_id = 1)),
    (p || '.segrec', (select coalesce(sum(ingresos), 0) from v_reporte_segmentos_mes where mes = pg_temp.mes(1) and segmento = 'recurrente')),
    (p || '.segdem', (select coalesce(sum(ingresos), 0) from v_reporte_segmentos_mes where mes = pg_temp.mes(1) and segmento = 'a_demanda')),
    (p || '.cli1',   (select coalesce(sum(ingresos), 0) from v_reporte_clientes_mes where mes = pg_temp.mes(1) and cliente_efectivo_id = 1)),
    (p || '.cli2',   (select coalesce(sum(ingresos), 0) from v_reporte_clientes_mes where mes = pg_temp.mes(1) and cliente_efectivo_id = 2)),
    (p || '.srvmi',  (select coalesce(sum(ingresos), 0) from v_reporte_servicios_mes where mes = pg_temp.mes(1) and servicio_codigo = 'MI:HD:LA')),
    (p || '.srvbi',  (select coalesce(sum(ingresos), 0) from v_reporte_servicios_mes where mes = pg_temp.mes(1) and servicio_codigo = 'BI:OS:LA'));
end $f$;
-- Foto completa de una factura (cabecera y líneas, sin los ids de las líneas) para comprobar la restauración exacta
create function pg_temp.snap(p_num int) returns jsonb language sql as
  $f$ select jsonb_build_object('f', to_jsonb(f),
            'l', (select jsonb_agg(to_jsonb(l) - 'id' order by l.n) from public.factura_lineas l where l.factura_id = f.id))
        from public.facturas f where f.num = p_num $f$;
grant execute on function pg_temp.foto(text), pg_temp.snap(int) to public;

\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''
\set P '''00000000-0000-0000-0000-00000000000c'''
\set M '''00000000-0000-0000-0000-00000000000d'''
\set X '''00000000-0000-0000-0000-00000000000e'''
\set I '''00000000-0000-0000-0000-00000000000f'''
\set G '''00000000-0000-0000-0000-000000000010'''

\o /dev/null
-- ---------- QB-1 a QB-3. Objetos y seguridad ----------
select pg_temp.afirmar('QB-1a. Existen las 4 tablas nuevas con RLS activada', null,
  $$select (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relrowsecurity
              and relname in ('notas_credito', 'nota_credito_lineas', 'servicio_alias', 'lote_documentos')) = 4$$);
select pg_temp.afirmar('QB-1b. lotes tiene las 10 columnas nuevas y los 3 checks nuevos', null,
  $$select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'lotes'
              and column_name in ('fuente', 'archivo_hash', 'periodo_reporte', 'facturas_creadas', 'facturas_actualizadas',
                                  'notas_creadas', 'notas_actualizadas', 'omitidas', 'monto_facturas', 'monto_notas')) = 10
      and (select count(*) from pg_constraint where conrelid = 'public.lotes'::regclass
              and conname in ('lotes_fuente_valida', 'lotes_fuente_tipo', 'lotes_hash_formato')) = 3$$);
select pg_temp.afirmar('QB-1c. Índices, unicidades y checks de las tablas nuevas', null,
  $$select (select count(*) from pg_indexes where schemaname = 'public' and indexname in
              ('notas_credito_mes_idx', 'notas_credito_cliente_idx', 'notas_credito_factura_idx', 'notas_credito_lote_idx',
               'nota_credito_lineas_servicio_idx', 'servicio_alias_servicio_idx', 'lote_documentos_lote_idx', 'lote_documentos_doc_idx')) = 8
      and (select count(*) from pg_constraint where conname in
              ('notas_credito_num_unico', 'servicio_alias_unico', 'lote_documentos_unico')) = 3
      and exists (select 1 from pg_trigger where tgname = 'notas_credito_mes_abierto' and tgrelid = 'public.notas_credito'::regclass)
      and exists (select 1 from pg_trigger where tgname = 'nota_credito_lineas_mes_abierto' and tgrelid = 'public.nota_credito_lineas'::regclass)
      and exists (select 1 from pg_trigger where tgname = 'servicio_alias_bitacora' and tgrelid = 'public.servicio_alias'::regclass)$$);
select pg_temp.probar('QB-1d. Hash con formato inválido: lotes_hash_formato', null,
  $$insert into lotes (tipo, archivo, estado, fuente, archivo_hash) values ('facturas', 'x.csv', 'contabilizado', 'quickbooks', 'ABC')$$, 'lotes_hash_formato');
select pg_temp.probar('QB-1e. Fuente en un lote de egresos: lotes_fuente_tipo', null,
  $$insert into lotes (tipo, archivo, estado, fuente) values ('egresos', 'x.csv', 'contabilizado', 'quickbooks')$$, 'lotes_fuente_tipo');
select pg_temp.probar('QB-1f. Nota de carga sin lote: check de origen', null,
  $$insert into notas_credito (num, fecha, cliente_id, origen) values (8800, pg_temp.dia(1, 2), 1, 'carga')$$, 'notas_credito_check');
select pg_temp.afirmar('QB-2a. anon no lee ninguna tabla ni vista nueva', null,
  $$select not has_table_privilege('anon', 'public.notas_credito', 'select') and not has_table_privilege('anon', 'public.nota_credito_lineas', 'select')
      and not has_table_privilege('anon', 'public.servicio_alias', 'select') and not has_table_privilege('anon', 'public.lote_documentos', 'select')
      and not has_table_privilege('anon', 'public.v_lotes', 'select') and not has_table_privilege('anon', 'public.v_lote_documentos', 'select')
      and not has_table_privilege('anon', 'public.v_notas_credito', 'select') and not has_table_privilege('anon', 'public.v_documentos_quickbooks', 'select')$$);
select pg_temp.afirmar('QB-2b. authenticated lee y no escribe notas_credito, nota_credito_lineas, lote_documentos ni lotes', null,
  $$select bool_and(has_table_privilege('authenticated', t, 'select')
               and not has_table_privilege('authenticated', t, 'insert') and not has_table_privilege('authenticated', t, 'update')
               and not has_table_privilege('authenticated', t, 'delete'))
      from unnest(array['public.notas_credito', 'public.nota_credito_lineas', 'public.lote_documentos', 'public.lotes']) t$$);
select pg_temp.afirmar('QB-2c. servicio_alias: authenticated lee, borra e inserta/actualiza solo por columna', null,
  $$select has_table_privilege('authenticated', 'public.servicio_alias', 'select') and has_table_privilege('authenticated', 'public.servicio_alias', 'delete')
      and not has_table_privilege('authenticated', 'public.servicio_alias', 'insert') and not has_table_privilege('authenticated', 'public.servicio_alias', 'update')
      and has_column_privilege('authenticated', 'public.servicio_alias', 'alias', 'insert')
      and has_column_privilege('authenticated', 'public.servicio_alias', 'servicio_codigo', 'update')
      and not has_column_privilege('authenticated', 'public.servicio_alias', 'alias_norm', 'insert')$$);
select pg_temp.probar('QB-2d. Analista no escribe directo en notas_credito', :B,
  $$insert into notas_credito (num, fecha, cliente_id) values (8801, pg_temp.dia(1, 2), 1)$$, 'permission denied');
select pg_temp.probar('QB-2e. Solo maestros crea alias de servicio directo: el analista no puede', :B,
  $$insert into servicio_alias (alias, servicio_codigo) values ('Directo', 'MI:HD:LA')$$, 'row-level security');
select pg_temp.probar('QB-2f. Maestros sí crea un alias de servicio (y queda en la bitácora)', :M,
  $$insert into servicio_alias (alias, servicio_codigo) values ('Alias maestros', 'NC:CA:LA')$$, 'OK');
select pg_temp.afirmar('QB-2g. La bitácora registra «Crear alias de servicio» del alias de maestros', null,
  $$select count(*) = 1 from bitacora where accion = 'Crear alias de servicio' and registro = 'Alias maestros'$$);
select pg_temp.afirmar('QB-2h. anon no ejecuta las RPC nuevas; authenticated sí', null,
  $$select not has_function_privilege('anon', 'public.contabilizar_lote_facturas(jsonb, jsonb, jsonb)', 'execute')
      and not has_function_privilege('anon', 'public.revertir_lote(bigint, text)', 'execute')
      and has_function_privilege('authenticated', 'public.contabilizar_lote_facturas(jsonb, jsonb, jsonb)', 'execute')
      and has_function_privilege('authenticated', 'public.revertir_lote(bigint, text)', 'execute')
      and not has_function_privilege('authenticated', 'interno.exigir_mes_abierto_nota_linea()', 'execute')
      and not has_function_privilege('authenticated', 'interno.escribir_lineas_carga(text, bigint, jsonb, boolean)', 'execute')$$);
select pg_temp.afirmar('QB-3. Las 2 RPC son security definer y todas las funciones nuevas fijan search_path', null,
  $$select count(*) = 5 and bool_and('search_path=""' = any (p.proconfig))
      and (select bool_and(prosecdef) from pg_proc where pronamespace = 'public'::regnamespace
            and proname in ('contabilizar_lote_facturas', 'revertir_lote'))
      from pg_proc p where p.proname in ('contabilizar_lote_facturas', 'revertir_lote', 'exigir_mes_abierto_nota_linea',
                                         'escribir_lineas_carga', 'bloqueo_reversion_lote')$$);
select pg_temp.afirmar('QB-3b. Las 4 vistas nuevas y las 5 reemplazadas son security_invoker', null,
  $$select count(*) = 9 and bool_and(coalesce('security_invoker=true' = any (c.reloptions), false))
      from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname in
        ('v_lotes', 'v_lote_documentos', 'v_notas_credito', 'v_documentos_quickbooks', 'v_resultado_mes',
         'v_reporte_servicios_mes', 'v_reporte_segmentos_mes', 'v_reporte_contratos_mes', 'v_reporte_clientes_mes')$$);
select pg_temp.afirmar('QB-29. El cuerpo de las dos RPC bloquea periodos (carrera con cerrar_mes, H-C2)', null,
  $$select count(*) = 2 from pg_proc where pronamespace = 'public'::regnamespace
      and proname in ('contabilizar_lote_facturas', 'revertir_lote') and prosrc ilike '%lock table public.periodos%'$$);

-- ---------- QB-7. Permisos de la RPC ----------
select pg_temp.probar('QB-7a. Maestros (sin rol analista): SIN_PERMISO', :M,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.docok()), '{}'::jsonb)$$, 'SIN_PERMISO');
select pg_temp.probar('QB-7b. Admin (sin rol analista): SIN_PERMISO', :A,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.docok()), '{}'::jsonb)$$, 'SIN_PERMISO');
select pg_temp.probar('QB-7c. Usuario inactivo con rol analista: SIN_PERMISO', :I,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.docok()), '{}'::jsonb)$$, 'SIN_PERMISO');
select pg_temp.probar('QB-7d. Revertir sin rol analista: SIN_PERMISO', :P, $$select public.revertir_lote(1, 'Motivo suficiente')$$, 'SIN_PERMISO');

-- ---------- QB-8. Forma y base del lote ----------
select pg_temp.probar('QB-8a. Sin archivo: CARGA_DATOS_INVALIDOS', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote('  '), jsonb_build_array(pg_temp.docok()), '{}'::jsonb)$$, 'CARGA_DATOS_INVALIDOS');
select pg_temp.probar('QB-8b. Hash con formato inválido: CARGA_DATOS_INVALIDOS', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote('qb.csv', '{"hash":"xyz"}'), jsonb_build_array(pg_temp.docok()), '{}'::jsonb)$$, 'CARGA_DATOS_INVALIDOS');
select pg_temp.probar('QB-8c. Documentos que no son un arreglo: CARGA_DATOS_INVALIDOS', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), '{"a":1}'::jsonb, '{}'::jsonb)$$, 'CARGA_DATOS_INVALIDOS');
select pg_temp.probar('QB-8d. Base cash: CARGA_BASE_NO_ACCRUAL', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote('qb.csv', '{"base":"cash"}'), jsonb_build_array(pg_temp.docok()), '{}'::jsonb)$$, 'CARGA_BASE_NO_ACCRUAL');
select pg_temp.probar('QB-8e. Sin base: CARGA_BASE_NO_ACCRUAL', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote() - 'base', jsonb_build_array(pg_temp.docok()), '{}'::jsonb)$$, 'CARGA_BASE_NO_ACCRUAL');
select pg_temp.probar('QB-8f. Arreglo vacío: CARGA_SIN_DOCUMENTOS', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), '[]'::jsonb, '{}'::jsonb)$$, 'CARGA_SIN_DOCUMENTOS');
select pg_temp.probar('QB-8g. Más de 5,000 documentos: CARGA_DEMASIADOS_DOCUMENTOS', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), (select jsonb_agg('{}'::jsonb) from generate_series(1, 5001)), '{}'::jsonb)$$, 'CARGA_DEMASIADOS_DOCUMENTOS');
select pg_temp.probar('QB-8h. Más de 10,000 líneas: CARGA_DEMASIADOS_DOCUMENTOS', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(),
      jsonb_build_array(pg_temp.doc('factura', 'crear', 9501, pg_temp.dia(1, 2), 1, (select jsonb_agg(pg_temp.lin('MI:HD:LA', 'x', 1, 1)) from generate_series(1, 10001)))), '{}'::jsonb)$$,
  'CARGA_DEMASIADOS_DOCUMENTOS');
select pg_temp.probar_det('QB-8i. Tipo desconocido: CARGA_DOC_INVALIDO con el número', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.doc('recibo', 'crear', 9502, pg_temp.dia(1, 2), 1, jsonb_build_array(pg_temp.lin('MI:HD:LA', 'x', 1, 1)))), '{}'::jsonb)$$,
  'CARGA_DOC_INVALIDO', '#1');
select pg_temp.probar('QB-8j. Número cero: CARGA_DOC_INVALIDO', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.doc('factura', 'crear', 0, pg_temp.dia(1, 2), 1, jsonb_build_array(pg_temp.lin('MI:HD:LA', 'x', 1, 1)))), '{}'::jsonb)$$, 'CARGA_DOC_INVALIDO');
select pg_temp.probar_det('QB-8k. Sin líneas: CARGA_DOC_INVALIDO', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.doc('factura', 'crear', 9503, pg_temp.dia(1, 2), 1, '[]'::jsonb)), '{}'::jsonb)$$, 'CARGA_DOC_INVALIDO', 'F:9503');
select pg_temp.probar('QB-8l. Acción desconocida: CARGA_DOC_INVALIDO', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.doc('factura', 'borrar', 9504, pg_temp.dia(1, 2), 1, jsonb_build_array(pg_temp.lin('MI:HD:LA', 'x', 1, 1)))), '{}'::jsonb)$$, 'CARGA_DOC_INVALIDO');

-- ---------- QB-9. Repetidos y número en el otro tipo ----------
select pg_temp.probar_det('QB-9a. Mismo tipo y número dos veces en el lote: CARGA_DOC_REPETIDO', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.docok(9510), pg_temp.docok(9511), pg_temp.docok(9510)), '{}'::jsonb)$$,
  'CARGA_DOC_REPETIDO', 'F:9510');
select pg_temp.probar_det('QB-9b. Mismo número como factura y como nota en el lote: CARGA_NUM_EN_OTRO_TIPO', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.docok(9512),
      pg_temp.doc('nota_credito', 'crear', 9512, pg_temp.dia(1, 2), 1, jsonb_build_array(pg_temp.lin('MI:HD:LA', 'x', 1, 1)))), '{}'::jsonb)$$,
  'CARGA_NUM_EN_OTRO_TIPO', 'F:9512');
select pg_temp.probar_det('QB-9c. Una nota con el número de una factura de la base: CARGA_NUM_EN_OTRO_TIPO', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(
      pg_temp.doc('nota_credito', 'crear', 3002, pg_temp.dia(1, 2), 1, jsonb_build_array(pg_temp.lin('MI:HD:LA', 'x', 1, 1)))), '{}'::jsonb)$$,
  'CARGA_NUM_EN_OTRO_TIPO', 'NC:3002');

-- ---------- QB-10. Fecha y mes cerrado ----------
select pg_temp.probar_det('QB-10a. Fecha inválida: CARGA_FECHA_INVALIDA', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.docok() || '{"fecha":"2026-02-30"}'), '{}'::jsonb)$$, 'CARGA_FECHA_INVALIDA', 'F:9500');
select pg_temp.probar_det('QB-10b. Fecha futura: CARGA_FECHA_FUTURA', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.docok() || jsonb_build_object('fecha', pg_temp.hoy() + 1)), '{}'::jsonb)$$, 'CARGA_FECHA_FUTURA', 'F:9500');
select pg_temp.probar_det('QB-10c. Mes nuevo cerrado: CARGA_MES_CERRADO con el mes', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.docok() || jsonb_build_object('fecha', pg_temp.dia(3, 5))), '{}'::jsonb)$$,
  'CARGA_MES_CERRADO', 'F:9500|' || pg_temp.ym(3));
select pg_temp.probar_det('QB-10d. Actualizar una factura de un mes viejo cerrado hacia un mes abierto: CARGA_MES_CERRADO del mes viejo', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(
      pg_temp.doc('factura', 'actualizar', 3006, pg_temp.dia(1, 9), 1, jsonb_build_array(pg_temp.lin('MI:HD:LA', 'Cambiado', 1, 60)))), '{}'::jsonb)$$,
  'CARGA_MES_CERRADO', 'F:3006|' || pg_temp.ym(3));

-- ---------- QB-11. Cliente ----------
select pg_temp.probar_det('QB-11a. Cliente inactivo: CARGA_CLIENTE_INVALIDO |inactivo', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.docok() || '{"cliente_id":5}'), '{}'::jsonb)$$, 'CARGA_CLIENTE_INVALIDO', 'F:9500|inactivo');
select pg_temp.probar_det('QB-11b. Cliente unificado: CARGA_CLIENTE_INVALIDO con el destino', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.docok() || '{"cliente_id":4}'), '{}'::jsonb)$$, 'CARGA_CLIENTE_INVALIDO', 'F:9500|unificado:Cliente Destino');
select pg_temp.probar_det('QB-11c. Cliente que no existe: CARGA_CLIENTE_INVALIDO |no_existe', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.docok() || '{"cliente_id":999}'), '{}'::jsonb)$$, 'CARGA_CLIENTE_INVALIDO', 'F:9500|no_existe');

-- ---------- QB-11d. Referencia opcional ----------
select pg_temp.probar_det('QB-11d. Contrato y proyecto a la vez: CARGA_REFERENCIA_INVALIDA |doble', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.docok() || '{"contrato_id":1,"proyecto_id":1}'), '{}'::jsonb)$$, 'CARGA_REFERENCIA_INVALIDA', 'F:9500|doble');
select pg_temp.probar_det('QB-11e. Contrato de otro cliente: |otro_cliente:CTR-002', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.docok() || '{"contrato_id":2}'), '{}'::jsonb)$$, 'CARGA_REFERENCIA_INVALIDA', 'F:9500|otro_cliente:CTR-002');
select pg_temp.probar_det('QB-11f. Contrato vencido a la fecha de la factura: |contrato_no_vigente', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.docok() || '{"cliente_id":2,"contrato_id":2}'), '{}'::jsonb)$$, 'CARGA_REFERENCIA_INVALIDA', 'F:9500|contrato_no_vigente:CTR-002');
select pg_temp.probar_det('QB-11g. Proyecto cerrado: |proyecto_cerrado', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.docok() || '{"proyecto_id":2}'), '{}'::jsonb)$$, 'CARGA_REFERENCIA_INVALIDA', 'F:9500|proyecto_cerrado:PRY-1002');

-- ---------- QB-12 y QB-13. Servicios y líneas ----------
select pg_temp.probar_det('QB-12a. Servicio que no existe: CARGA_SERVICIO_INVALIDO |no_existe', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.doc('factura', 'crear', 9520, pg_temp.dia(1, 2), 1,
      jsonb_build_array(pg_temp.lin('MI:HD:LA', 'ok', 1, 5), pg_temp.lin('ZZ:ZZ:LA', 'x', 1, 5)))), '{}'::jsonb)$$, 'CARGA_SERVICIO_INVALIDO', 'F:9520|2|ZZ:ZZ:LA|no_existe');
select pg_temp.probar_det('QB-12b. Servicio inactivo: CARGA_SERVICIO_INVALIDO |inactivo', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.doc('factura', 'crear', 9520, pg_temp.dia(1, 2), 1,
      jsonb_build_array(pg_temp.lin('AD:AP:LA', 'x', 1, 5)))), '{}'::jsonb)$$, 'CARGA_SERVICIO_INVALIDO', 'F:9520|1|AD:AP:LA|inactivo');
select pg_temp.probar_det('QB-13a. Monto distinto de cantidad × precio: CARGA_LINEA_INVALIDA', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.doc('factura', 'crear', 9521, pg_temp.dia(1, 2), 1,
      jsonb_build_array(pg_temp.lin('MI:HD:LA', 'x', 2, 125) || '{"monto":300}'))), '{}'::jsonb)$$, 'CARGA_LINEA_INVALIDA', 'F:9521|1');
select pg_temp.probar_det('QB-13b. Precio negativo: CARGA_LINEA_INVALIDA', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.doc('factura', 'crear', 9521, pg_temp.dia(1, 2), 1,
      jsonb_build_array(pg_temp.lin('MI:HD:LA', 'x', 1, 5), pg_temp.lin('MI:HD:LA', 'descuento', 1, -5)))), '{}'::jsonb)$$, 'CARGA_LINEA_INVALIDA', 'F:9521|2');
select pg_temp.probar('QB-13c. Descripción vacía: CARGA_LINEA_INVALIDA', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.doc('factura', 'crear', 9521, pg_temp.dia(1, 2), 1,
      jsonb_build_array(pg_temp.lin('MI:HD:LA', '   ', 1, 5)))), '{}'::jsonb)$$, 'CARGA_LINEA_INVALIDA');
select pg_temp.probar('QB-13d. Cantidad cero: CARGA_LINEA_INVALIDA', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.doc('factura', 'crear', 9521, pg_temp.dia(1, 2), 1,
      jsonb_build_array(pg_temp.lin('MI:HD:LA', 'x', 0, 5)))), '{}'::jsonb)$$, 'CARGA_LINEA_INVALIDA');
select pg_temp.probar('QB-13e. Línea sin monto: CARGA_LINEA_INVALIDA', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.doc('factura', 'crear', 9521, pg_temp.dia(1, 2), 1,
      jsonb_build_array(pg_temp.lin('MI:HD:LA', 'x', 1, 5) - 'monto'))), '{}'::jsonb)$$, 'CARGA_LINEA_INVALIDA');
select pg_temp.probar_det('QB-13f. Total cero: CARGA_TOTAL_CERO', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.doc('factura', 'crear', 9522, pg_temp.dia(1, 2), 1,
      jsonb_build_array(pg_temp.lin('MI:HD:LA', 'x', 1, 0)))), '{}'::jsonb)$$, 'CARGA_TOTAL_CERO', 'F:9522');

-- ---------- QB-14. Acción contra lo existente ----------
select pg_temp.probar_det('QB-14a. Crear una factura que ya existe: CARGA_DOC_YA_EXISTE', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.doc('factura', 'crear', 3003, pg_temp.dia(1, 4), 1,
      jsonb_build_array(pg_temp.lin('MI:HD:LA', 'Servicio', 1, 200)))), '{}'::jsonb)$$, 'CARGA_DOC_YA_EXISTE', 'F:3003');
select pg_temp.probar_det('QB-14b. Actualizar una factura que no existe: CARGA_DOC_NO_EXISTE', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.doc('factura', 'actualizar', 8888, pg_temp.dia(1, 4), 1,
      jsonb_build_array(pg_temp.lin('MI:HD:LA', 'Servicio', 1, 200)))), '{}'::jsonb)$$, 'CARGA_DOC_NO_EXISTE', 'F:8888');
select pg_temp.probar_det('QB-14c. Actualizar una factura anulada: CARGA_DOC_ANULADO', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.doc('factura', 'actualizar', 3004, pg_temp.dia(1, 5), 1,
      jsonb_build_array(pg_temp.lin('MI:HD:LA', 'Servicio', 1, 150)))), '{}'::jsonb)$$, 'CARGA_DOC_ANULADO', 'F:3004');
select pg_temp.probar_det('QB-14d. Actualizar una factura con un egreso vinculado: CARGA_DOC_CON_VINCULOS', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.doc('factura', 'actualizar', 3002, pg_temp.dia(1, 3), 1,
      jsonb_build_array(pg_temp.lin('MI:HD:LA', 'Servicio', 1, 310)))), '{}'::jsonb)$$, 'CARGA_DOC_CON_VINCULOS', 'F:3002|egresos=1,tickets=0,excedentes=0');
select pg_temp.probar_det('QB-14e. Actualizar una factura con un ticket vinculado: CARGA_DOC_CON_VINCULOS', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.doc('factura', 'actualizar', 3003, pg_temp.dia(1, 4), 1,
      jsonb_build_array(pg_temp.lin('MI:HD:LA', 'Servicio', 1, 210)))), '{}'::jsonb)$$, 'CARGA_DOC_CON_VINCULOS', 'F:3003|egresos=0,tickets=1,excedentes=0');
select pg_temp.probar_det('QB-14f. Actualizar una factura con un excedente: CARGA_DOC_CON_VINCULOS', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.doc('factura', 'actualizar', 3007, pg_temp.dia(1, 6), 1,
      jsonb_build_array(pg_temp.lin('MI:HD:LA', 'Servicio', 1, 80)))), '{}'::jsonb)$$, 'CARGA_DOC_CON_VINCULOS', 'F:3007|egresos=0,tickets=0,excedentes=1');
select pg_temp.probar_det('QB-14g. Una nota con el número de una factura al actualizar: CARGA_NUM_EN_OTRO_TIPO', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.doc('nota_credito', 'actualizar', 3003, pg_temp.dia(1, 4), 1,
      jsonb_build_array(pg_temp.lin('MI:HD:LA', 'Servicio', 1, 200)))), '{}'::jsonb)$$, 'CARGA_NUM_EN_OTRO_TIPO', 'NC:3003');

-- ---------- QB-15. Alias ----------
select pg_temp.probar_det('QB-15a. Alias de cliente que ya apunta a otro cliente: CARGA_ALIAS_OTRO_CLIENTE', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.docok()),
      '{"clientes":[{"alias":"CL Dos","cliente_id":1}]}'::jsonb)$$, 'CARGA_ALIAS_OTRO_CLIENTE', 'CL Dos');
select pg_temp.probar_det('QB-15c. Alias de cliente hacia un cliente inexistente: CARGA_CLIENTE_INVALIDO', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.docok()),
      '{"clientes":[{"alias":"Fantasma","cliente_id":999}]}'::jsonb)$$, 'CARGA_CLIENTE_INVALIDO', 'ALIAS:Fantasma|no_existe');
select pg_temp.probar_det('QB-15d. Alias de cliente hacia uno unificado: CARGA_CLIENTE_INVALIDO', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.docok()),
      '{"clientes":[{"alias":"Origen alias","cliente_id":4}]}'::jsonb)$$, 'CARGA_CLIENTE_INVALIDO', 'ALIAS:Origen alias|unificado:Cliente Destino');
select pg_temp.probar_det('QB-15e. Alias de servicio igual a un código existente (sin importar mayúsculas): CARGA_ALIAS_SERVICIO_INVALIDO', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.docok()),
      '{"servicios":[{"alias":"mi:hd:la","servicio_codigo":"BI:OS:LA"}]}'::jsonb)$$, 'CARGA_ALIAS_SERVICIO_INVALIDO', 'mi:hd:la');
select pg_temp.probar_det('QB-15f. Alias de servicio hacia un servicio que no existe: CARGA_ALIAS_SERVICIO_INVALIDO', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.docok()),
      '{"servicios":[{"alias":"Fee","servicio_codigo":"ZZ:ZZ:LA"}]}'::jsonb)$$, 'CARGA_ALIAS_SERVICIO_INVALIDO', 'Fee');
select pg_temp.probar_det('QB-15g. Alias de servicio que ya apunta a otro servicio: CARGA_ALIAS_SERVICIO_INVALIDO', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.docok()),
      '{"servicios":[{"alias":"alias MAESTROS","servicio_codigo":"BI:OS:LA"}]}'::jsonb)$$, 'CARGA_ALIAS_SERVICIO_INVALIDO', 'alias MAESTROS');

-- ---------- QB-16. Factura de origen de la nota ----------
select pg_temp.probar_det('QB-16a. Factura de origen que no existe: CARGA_FACTURA_ORIGEN_INVALIDA |no_existe', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.doc('nota_credito', 'crear', 9530, pg_temp.dia(1, 8), 1,
      jsonb_build_array(pg_temp.lin('MI:HD:LA', 'x', 1, 5)), '{"factura_origen_num":7777}')), '{}'::jsonb)$$, 'CARGA_FACTURA_ORIGEN_INVALIDA', 'NC:9530|no_existe');
select pg_temp.probar_det('QB-16b. Factura de origen de otro cliente: |otro_cliente', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.doc('nota_credito', 'crear', 9530, pg_temp.dia(1, 8), 2,
      jsonb_build_array(pg_temp.lin('MI:HD:LA', 'x', 1, 5)), '{"factura_origen_num":3002}')), '{}'::jsonb)$$, 'CARGA_FACTURA_ORIGEN_INVALIDA', 'NC:9530|otro_cliente');
select pg_temp.probar_det('QB-16c. Factura de origen anulada: |no_emitida', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.doc('nota_credito', 'crear', 9530, pg_temp.dia(1, 8), 1,
      jsonb_build_array(pg_temp.lin('MI:HD:LA', 'x', 1, 5)), '{"factura_origen_num":3004}')), '{}'::jsonb)$$, 'CARGA_FACTURA_ORIGEN_INVALIDA', 'NC:9530|no_emitida');
select pg_temp.probar_det('QB-16d. Factura de origen en borrador: |no_emitida', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(pg_temp.doc('nota_credito', 'crear', 9530, pg_temp.dia(1, 8), 1,
      jsonb_build_array(pg_temp.lin('MI:HD:LA', 'x', 1, 5)), '{"factura_origen_num":3008}')), '{}'::jsonb)$$, 'CARGA_FACTURA_ORIGEN_INVALIDA', 'NC:9530|no_emitida');

-- ---------- QB-17. Atomicidad: el tercer documento es inválido y no queda nada ----------
select pg_temp.afirmar('QB-17a. (preparación) Estado antes del lote fallido: 1 lote, 0 notas, 0 documentos de lote', null,
  $$select (select count(*) from lotes) = 1 and (select count(*) from notas_credito) = 0 and (select count(*) from lote_documentos) = 0$$);
select pg_temp.probar('QB-17b. Lote con 2 documentos válidos, 2 alias nuevos y un tercero inválido: CARGA_SERVICIO_INVALIDO', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote('atomico.csv'), jsonb_build_array(
      pg_temp.docok(9540),
      pg_temp.doc('nota_credito', 'crear', 9541, pg_temp.dia(1, 9), 1, jsonb_build_array(pg_temp.lin('MI:HD:LA', 'x', 1, 5))),
      pg_temp.doc('factura', 'crear', 9542, pg_temp.dia(1, 9), 1, jsonb_build_array(pg_temp.lin('ZZ:ZZ:LA', 'x', 1, 5)))),
      '{"clientes":[{"alias":"Alias atomico","cliente_id":1}],"servicios":[{"alias":"Servicio atomico","servicio_codigo":"BI:OS:LA"}]}'::jsonb)$$,
  'CARGA_SERVICIO_INVALIDO');
select pg_temp.afirmar('QB-17c. No quedó lote, documentos, alias ni bitácora de la carga fallida', null,
  $$select (select count(*) from lotes) = 1
      and not exists (select 1 from facturas where num in (9540, 9542)) and not exists (select 1 from notas_credito)
      and (select count(*) from lote_documentos) = 0
      and not exists (select 1 from cliente_alias where alias = 'Alias atomico')
      and not exists (select 1 from servicio_alias where alias = 'Servicio atomico')
      and not exists (select 1 from bitacora where accion = 'Contabilizar carga')
      and not exists (select 1 from bitacora where registro in ('Alias atomico', 'Servicio atomico'))$$);
select pg_temp.afirmar('QB-17d. Los errores de validación no dejaron ningún lote nuevo (solo el de egresos de la semilla)', null,
  $$select count(*) = 1 from lotes$$);

-- ---------- QB-4. Camino feliz: 2 facturas, 2 notas y 2 alias ----------
select pg_temp.probar('QB-4. Memo: ingresos de M1 por vista antes de cargar', :B, $$select pg_temp.foto('ant')$$, 'OK');
select pg_temp.probar('QB-4a. Lote con 2 facturas nuevas, 2 notas y 2 alias (cliente y servicio)', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote('qb-1.csv'), jsonb_build_array(
      pg_temp.doc('factura', 'crear', 9001, pg_temp.dia(1, 5), 1, jsonb_build_array(
        pg_temp.lin('BI:OS:LA', 'Visita A', 1, 300), pg_temp.lin('MI:HD:LA', 'Soporte B', 2, 50.25))),
      pg_temp.doc('factura', 'crear', 9002, pg_temp.dia(1, 6), 2, jsonb_build_array(pg_temp.lin('MI:HD:LA', 'Soporte C', 1, 150))),
      pg_temp.doc('nota_credito', 'crear', 9003, pg_temp.dia(1, 8), 1, jsonb_build_array(pg_temp.lin('MI:HD:LA', 'Descuento', 1, 280.17)),
        '{"factura_origen_num":3002}'),
      pg_temp.doc('nota_credito', 'crear', 9004, pg_temp.dia(1, 9), 2, jsonb_build_array(pg_temp.lin('BI:OS:LA', 'Ajuste', 2, 10.10)))),
      '{"clientes":[{"alias":"ACME SOLUTIONS,INC","cliente_id":2}],"servicios":[{"alias":"Fee","servicio_codigo":"BI:OS:LA"}]}'::jsonb)$$, 'OK');
select pg_temp.afirmar('QB-4b. El lote queda contabilizado con fuente, hash, periodo, conteos y montos', null,
  $$select estado = 'contabilizado' and tipo = 'facturas' and fuente = 'quickbooks' and archivo_hash = repeat('a', 64)
      and periodo_reporte = 'Periodo de prueba' and filas = 5 and rechazadas = 1
      and facturas_creadas = 2 and facturas_actualizadas = 0 and notas_creadas = 2 and notas_actualizadas = 0 and omitidas = 0
      and monto_facturas = 550.50 and monto_notas = 300.37 and monto = 250.13 and cargado_por = '00000000-0000-0000-0000-00000000000b'
      from lotes where archivo = 'qb-1.csv'$$);
select pg_temp.afirmar('QB-4c. Las facturas son emitidas, de origen carga, con su lote y sus líneas en orden', null,
  $$select (select count(*) from facturas where num in (9001, 9002) and estado = 'emitida' and origen = 'carga'
              and lote_id = pg_temp.lid('qb-1.csv') and registrado_por = '00000000-0000-0000-0000-00000000000b' and emitida_en is not null
              and desde is null and hasta is null and segmento = 'a_demanda') = 2
      and (select string_agg(n || ':' || servicio_codigo || ':' || cantidad || ':' || precio || ':' || subtotal, ',' order by n)
             from factura_lineas where factura_id = (select id from facturas where num = 9001))
          = '1:BI:OS:LA:1.00:300.00:300.00,2:MI:HD:LA:2.00:50.25:100.50'$$);
select pg_temp.afirmar('QB-4d. Las notas guardan montos en positivo, con su lote, su cliente y la factura de origen', null,
  $$select (select count(*) from notas_credito where num in (9003, 9004) and origen = 'carga' and lote_id = pg_temp.lid('qb-1.csv')) = 2
      and (select factura_id = (select id from facturas where num = 3002) from notas_credito where num = 9003)
      and (select factura_id is null from notas_credito where num = 9004)
      and (select sum(subtotal) from nota_credito_lineas where nota_credito_id = (select id from notas_credito where num = 9003)) = 280.17
      and (select sum(subtotal) from nota_credito_lineas where nota_credito_id = (select id from notas_credito where num = 9004)) = 20.20$$);
select pg_temp.afirmar('QB-4e. lote_documentos tiene los 4 documentos con acción crear, sin foto y con su total', null,
  $$select count(*) = 4 and bool_and(accion = 'crear' and antes is null) and sum(total) = 850.87
      from lote_documentos where lote_id = pg_temp.lid('qb-1.csv')$$);
select pg_temp.afirmar('QB-4f. Los dos alias quedaron guardados (cliente y servicio)', null,
  $$select (select cliente_id = 2 from cliente_alias where alias = 'ACME SOLUTIONS,INC')
      and (select servicio_codigo = 'BI:OS:LA' from servicio_alias where alias = 'Fee')$$);
select pg_temp.afirmar('QB-4g. Bitácora: «Contabilizar carga», «Crear alias» y «Crear alias de servicio», con el usuario', null,
  $$select (select count(*) from bitacora where accion = 'Contabilizar carga' and entidad = 'lotes' and registro = (select codigo from lotes where archivo = 'qb-1.csv')
              and usuario_id = '00000000-0000-0000-0000-00000000000b'
              and (datos ->> 'facturas_creadas')::int = 2 and (datos ->> 'notas_creadas')::int = 2 and datos -> 'nums_notas_creadas' = '[9003, 9004]'::jsonb) = 1
      and (select count(*) from bitacora where accion = 'Crear alias' and registro = 'ACME SOLUTIONS,INC') = 1
      and (select count(*) from bitacora where accion = 'Crear alias de servicio' and registro = 'Fee') = 1$$);

-- ---------- QB-18 a QB-20. Reportes con notas de crédito ----------
select pg_temp.probar('QB-18pre. Memo: ingresos de M1 por vista después de cargar', :B, $$select pg_temp.foto('des')$$, 'OK');
select pg_temp.afirmar('QB-18. v_resultado_mes de M1: ingresos suben 250.13 (550.50 de facturas − 300.37 de notas)', :B,
  $$select (select v from memo where k = 'des.res') - (select v from memo where k = 'ant.res') = 250.13$$);
select pg_temp.afirmar('QB-19a. Servicios, segmentos y clientes de M1 restan lo mismo y cuadran con v_resultado_mes', :B,
  $$select (select v from memo where k = 'des.srv') = (select v from memo where k = 'des.res')
      and (select v from memo where k = 'des.seg') = (select v from memo where k = 'des.res')
      and (select v from memo where k = 'des.cli') = (select v from memo where k = 'des.res')
      and (select v from memo where k = 'des.srv') - (select v from memo where k = 'ant.srv') = 250.13$$);
select pg_temp.afirmar('QB-19b. Por servicio: MI:HD:LA +100.50 +150 −280.17 y BI:OS:LA +300 −20.20', :B,
  $$select (select v from memo where k = 'des.srvmi') - (select v from memo where k = 'ant.srvmi') = -29.67
      and (select v from memo where k = 'des.srvbi') - (select v from memo where k = 'ant.srvbi') = 279.80$$);
select pg_temp.afirmar('QB-19c. Por cliente: cliente 1 +120.33 (400.50 − 280.17) y cliente 2 +129.80 (150 − 20.20)', :B,
  $$select (select v from memo where k = 'des.cli1') - (select v from memo where k = 'ant.cli1') = 120.33
      and (select v from memo where k = 'des.cli2') - (select v from memo where k = 'ant.cli2') = 129.80$$);
select pg_temp.afirmar('QB-19d. Por segmento: la nota con factura de origen recurrente resta del recurrente; la otra, de a demanda', :B,
  $$select (select v from memo where k = 'des.segrec') - (select v from memo where k = 'ant.segrec') = -280.17
      and (select v from memo where k = 'des.segdem') - (select v from memo where k = 'ant.segdem') = 530.30$$);
select pg_temp.afirmar('QB-20a. Contrato 1: la nota de la factura de origen con contrato resta 280.17 de lo facturado', :B,
  $$select (select v from memo where k = 'des.ctr') - (select v from memo where k = 'ant.ctr') = -280.17$$);
select pg_temp.afirmar('QB-20b. La nota sin factura de origen no se atribuye a ningún contrato: en M1 solo aparece el contrato 1', :B,
  $$select (select coalesce(sum(facturado), 0) from v_reporte_contratos_mes where mes = pg_temp.mes(1)) = (select v from memo where k = 'des.ctr')$$);
select pg_temp.afirmar('QB-20c. Las columnas de las 5 vistas reemplazadas no cambiaron (conteo y orden de v_reporte_contratos_mes)', null,
  $$select (select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns
             where table_schema = 'public' and table_name = 'v_reporte_contratos_mes')
          = 'mes,contrato_id,contrato_codigo,facturado,horas_invertidas,tickets,mano_obra,licencias,otros_directos,horas_incluidas,consumo_bolsa,excedente_horas,excedente_monto,excedente_por_facturar,en_vigencia'
      and (select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns
             where table_schema = 'public' and table_name = 'v_resultado_mes')
          = 'mes,ingresos,costo_directo,mano_obra,generales,no_operativo,utilidad_bruta,generales_netos,utilidad_operativa,resultado'$$);

-- ---------- Vistas de lectura tras el primer lote ----------
select pg_temp.afirmar('QB-30a. v_notas_credito: total, cliente, factura de origen y lote', :B,
  $$select (select total = 280.17 and factura_num = 3002 and cliente_nombre = 'Brickell Dental Group' and lote_codigo = (select codigo from lotes where archivo = 'qb-1.csv')
              and cliente_efectivo_id = 1 from v_notas_credito where num = 9003)
      and (select total = 20.20 and factura_num is null and cliente_efectivo_id = 2 from v_notas_credito where num = 9004)$$);
select pg_temp.afirmar('QB-30b. v_documentos_quickbooks lista las 2 facturas y las 2 notas del lote y no las facturas del sistema', :B,
  $$select (select count(*) from v_documentos_quickbooks where lote_codigo = (select codigo from lotes where archivo = 'qb-1.csv')) = 4
      and (select count(*) from v_documentos_quickbooks where tipo = 'nota_credito') = 2
      and not exists (select 1 from v_documentos_quickbooks where num in (3002, 3003, 3006, 3007))
      and (select total = 400.50 and cliente_nombre = 'Brickell Dental Group' and fecha = pg_temp.dia(1, 5) from v_documentos_quickbooks where tipo = 'factura' and num = 9001)
      and (select total = 20.20 and cliente_efectivo_nombre = 'Cliente Dos' from v_documentos_quickbooks where tipo = 'nota_credito' and num = 9004)$$);
select pg_temp.afirmar('QB-30c. v_lote_documentos del lote: 4 documentos vigentes con fecha, cliente y total', :B,
  $$select count(*) = 4 and bool_and(vigente) and bool_and(fecha_antes is null and total_antes is null)
      and (select cliente_nombre = 'Cliente Dos' from v_lote_documentos where lote_id = pg_temp.lid('qb-1.csv') and tipo = 'factura' and num = 9002)
      from v_lote_documentos where lote_id = pg_temp.lid('qb-1.csv')$$);
select pg_temp.afirmar('QB-30d. v_lotes: nombre de quien cargó, documentos y sin bloqueo para revertir', :B,
  $$select cargado_por_nombre = 'Analista' and documentos_n = 4 and bloqueo_reversion is null and bloqueo_detalle is null and revertido_por_nombre is null
      from v_lotes where archivo = 'qb-1.csv'$$);

-- ---------- QB-5. Actualizar una factura histórica y un borrador ----------
insert into memo_t values ('h3001', pg_temp.snap(3001)), ('b3008', pg_temp.snap(3008));
insert into memo values ('id3001', (select id from facturas where num = 3001));
select pg_temp.probar('QB-5a. Lote que actualiza la histórica 3001 (fecha, líneas) y el borrador 3008', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote('qb-2.csv'), jsonb_build_array(
      pg_temp.doc('factura', 'actualizar', 3001, pg_temp.dia(1, 12), 1, jsonb_build_array(pg_temp.lin('BI:OS:LA', 'Servicio actualizado', 1, 750.25))),
      pg_temp.doc('factura', 'actualizar', 3008, pg_temp.dia(0, 1), 1, jsonb_build_array(pg_temp.lin('MI:HD:LA', 'Soporte nuevo', 3, 20)))),
      '{}'::jsonb)$$, 'OK');
select pg_temp.afirmar('QB-5b. 3001 conserva su id, cambia fecha y líneas y pasa a origen carga con el lote nuevo', null,
  $$select f.id = (select v from memo where k = 'id3001')::bigint and f.fecha = pg_temp.dia(1, 12) and f.origen = 'carga' and f.estado = 'emitida'
      and f.lote_id = pg_temp.lid('qb-2.csv')
      and (select count(*) = 1 and sum(subtotal) = 750.25 from factura_lineas where factura_id = f.id)
      from facturas f where f.num = 3001$$);
select pg_temp.afirmar('QB-5c. La foto «antes» de 3001 guarda su origen histórico, fecha, líneas (con el descuento) y total', null,
  $$select accion = 'actualizar' and total = 750.25 and antes -> 'cabecera' ->> 'origen' = 'historico' and antes -> 'cabecera' ->> 'lote_id' is null
      and (antes -> 'cabecera' ->> 'fecha')::date = pg_temp.dia(2, 10) and jsonb_array_length(antes -> 'lineas') = 2
      and (antes -> 'lineas' -> 1 ->> 'precio')::numeric = -100 and not (antes -> 'cabecera' ? 'mes') and not (antes -> 'cabecera' ? 'id')
      from lote_documentos where lote_id = pg_temp.lid('qb-2.csv') and num = 3001$$);
select pg_temp.afirmar('QB-5d. El borrador 3008 pasa a emitida (con emitida_en) y origen carga; su foto lo guarda como borrador', null,
  $$select f.estado = 'emitida' and f.emitida_en is not null and f.origen = 'carga' and f.lote_id = pg_temp.lid('qb-2.csv')
      and (select antes -> 'cabecera' ->> 'estado' = 'borrador' and antes -> 'cabecera' ->> 'emitida_en' is null
             from lote_documentos where lote_id = pg_temp.lid('qb-2.csv') and num = 3008)
      from facturas f where f.num = 3008$$);
select pg_temp.afirmar('QB-5e. El contrato y el segmento se conservan al no cambiar el cliente (3002 intacta; 3001 sigue a demanda)', null,
  $$select (select segmento = 'a_demanda' and contrato_id is null from facturas where num = 3001)
      and (select contrato_id = 1 from facturas where num = 3002)$$);
select pg_temp.afirmar('QB-5f. Bitácora: «Actualizar factura desde QuickBooks» por cada actualización, con antes y después', null,
  $$select count(*) = 2
      and bool_and(datos -> 'antes' ? 'fecha' and datos -> 'despues' ? 'fecha' and datos ->> 'lote' = (select codigo from lotes where archivo = 'qb-2.csv'))
      and (select (datos -> 'antes' ->> 'total')::numeric = 900 and (datos -> 'despues' ->> 'total')::numeric = 750.25
             from bitacora where accion = 'Actualizar factura desde QuickBooks' and registro = 'Factura 3001')
      from bitacora where accion = 'Actualizar factura desde QuickBooks'$$);
select pg_temp.afirmar('QB-5g. Conteos y montos del lote de actualización', null,
  $$select facturas_creadas = 0 and facturas_actualizadas = 2 and monto_facturas = 810.25 and monto = 810.25 and omitidas = 0
      from lotes where archivo = 'qb-2.csv'$$);
select pg_temp.afirmar('QB-5h. v_lote_documentos muestra la fecha, el cliente y el total de antes', :B,
  $$select fecha_antes = pg_temp.dia(2, 10) and cliente_antes_nombre = 'Brickell Dental Group' and total_antes = 900.00
      and fecha = pg_temp.dia(1, 12) and total = 750.25 and vigente
      from v_lote_documentos where lote_id = pg_temp.lid('qb-2.csv') and num = 3001$$);
select pg_temp.afirmar('QB-5i. v_documentos_quickbooks ahora incluye la factura 3001 actualizada', :B,
  $$select exists (select 1 from v_documentos_quickbooks where tipo = 'factura' and num = 3001 and total = 750.25 and lote_codigo = (select codigo from lotes where archivo = 'qb-2.csv'))$$);
select pg_temp.probar('QB-5k. anular_factura sobre la factura importada 3001: FACTURA_DE_LOTE', :B,
  $$select public.anular_factura((select id from facturas where num = 3001), 'Motivo suficiente')$$, 'FACTURA_DE_LOTE');

-- ---------- QB-6. Contenido idéntico: se omite y no escribe ----------
select pg_temp.probar('QB-6a. Lote con 9001 idéntica (descripción con espacios y CRLF) y 9010 nueva: omite y crea', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote('qb-3.csv'), jsonb_build_array(
      pg_temp.doc('factura', 'actualizar', 9001, pg_temp.dia(1, 5), 1, jsonb_build_array(
        pg_temp.lin('BI:OS:LA', E'Visita   A \r\n', 1, 300), pg_temp.lin('MI:HD:LA', 'Soporte B', 2, 50.25))),
      pg_temp.doc('factura', 'crear', 9010, pg_temp.dia(1, 10), 1, jsonb_build_array(pg_temp.lin('BI:OS:LA', 'Nuevo', 1, 100)))),
      '{"servicios":[{"alias":"Fee","servicio_codigo":"BI:OS:LA"}]}'::jsonb)$$, 'OK');
select pg_temp.afirmar('QB-6b. omitidas = 1, facturas_creadas = 1, solo 9010 en lote_documentos y 9001 sigue en su lote', null,
  $$select (select omitidas = 1 and facturas_creadas = 1 and facturas_actualizadas = 0 and monto = 100 from lotes where archivo = 'qb-3.csv')
      and (select count(*) = 1 and min(num) = 9010 from lote_documentos where lote_id = pg_temp.lid('qb-3.csv'))
      and (select lote_id = pg_temp.lid('qb-1.csv') from facturas where num = 9001)
      and (select count(*) = 1 from servicio_alias where alias = 'Fee')
      and (select count(*) = 1 from bitacora where accion = 'Crear alias de servicio' and registro = 'Fee')$$);
select pg_temp.probar_det('QB-6c. Si todo es idéntico no hay nada que cargar: CARGA_SIN_CAMBIOS', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote('qb-vacio.csv'), jsonb_build_array(
      pg_temp.doc('factura', 'actualizar', 9001, pg_temp.dia(1, 5), 1, jsonb_build_array(
        pg_temp.lin('BI:OS:LA', 'Visita A', 1, 300), pg_temp.lin('MI:HD:LA', 'Soporte B', 2, 50.25)))), '{}'::jsonb)$$, 'CARGA_SIN_CAMBIOS', '1');
select pg_temp.afirmar('QB-6d. CARGA_SIN_CAMBIOS no creó lote ni gastó número de lote, y no dejó alias ni bitácora', null,
  $$select (select count(*) from lotes where archivo = 'qb-vacio.csv') = 0 and (select count(*) from lotes) = 4
      and (select count(*) from lote_documentos) = 4 + 2 + 1$$);
select pg_temp.probar('QB-6e. CARGA_SIN_CAMBIOS también con alias nuevos: no se guardan', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote('qb-vacio.csv'), jsonb_build_array(
      pg_temp.doc('factura', 'actualizar', 9001, pg_temp.dia(1, 5), 1, jsonb_build_array(
        pg_temp.lin('BI:OS:LA', 'Visita A', 1, 300), pg_temp.lin('MI:HD:LA', 'Soporte B', 2, 50.25)))),
      '{"clientes":[{"alias":"Alias sin cambios","cliente_id":1}]}'::jsonb)$$, 'CARGA_SIN_CAMBIOS');
select pg_temp.afirmar('QB-6f. El alias del lote sin cambios no quedó guardado', null,
  $$select not exists (select 1 from cliente_alias where alias = 'Alias sin cambios')$$);

-- ---------- QB-24 (preparación). Otra carga actualiza 9001 ----------
select pg_temp.probar('QB-24a. Lote qb-4 actualiza 9001 (precio de la primera línea)', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote('qb-4.csv'), jsonb_build_array(
      pg_temp.doc('factura', 'actualizar', 9001, pg_temp.dia(1, 5), 1, jsonb_build_array(
        pg_temp.lin('BI:OS:LA', 'Visita A', 1, 310), pg_temp.lin('MI:HD:LA', 'Soporte B', 2, 50.25)))), '{}'::jsonb)$$, 'OK');
select pg_temp.afirmar('QB-24b. 9001 pasó al lote qb-4 y el lote qb-1 queda superado en v_lotes', :B,
  $$select (select lote_id = pg_temp.lid('qb-4.csv') from facturas where num = 9001)
      and (select bloqueo_reversion = 'superado' and bloqueo_detalle = 'F:9001 (' || (select codigo from lotes where archivo = 'qb-4.csv') || ')'
             from v_lotes where archivo = 'qb-1.csv')
      and (select bloqueo_reversion is null from v_lotes where archivo = 'qb-4.csv')
      and (select vigente = false from v_lote_documentos where lote_id = pg_temp.lid('qb-1.csv') and num = 9001)$$);
select pg_temp.probar_det('QB-24c. Revertir qb-1 con 9001 actualizada después: LOTE_SUPERADO', :B,
  $$select public.revertir_lote(pg_temp.lid('qb-1.csv'), 'Motivo suficiente')$$, 'LOTE_SUPERADO', 'F:9001 (L-%)');
select pg_temp.afirmar('QB-24d. El rechazo no cambió nada: el lote qb-1 sigue contabilizado con sus 4 documentos', null,
  $$select (select estado = 'contabilizado' from lotes where archivo = 'qb-1.csv')
      and (select count(*) = 2 from facturas where num in (9001, 9002)) and (select count(*) = 2 from notas_credito where num in (9003, 9004))$$);
select pg_temp.probar('QB-24e. Revertir qb-4 (el último) funciona', :B, $$select public.revertir_lote(pg_temp.lid('qb-4.csv'), 'Motivo suficiente')$$, 'OK');
select pg_temp.afirmar('QB-24f. 9001 volvió a su estado de qb-1: lote, líneas y total; qb-1 ya no está superado', :B,
  $$select (select lote_id = pg_temp.lid('qb-1.csv') and origen = 'carga' from facturas where num = 9001)
      and (select sum(subtotal) = 400.50 and count(*) = 2 from factura_lineas where factura_id = (select id from facturas where num = 9001))
      and (select bloqueo_reversion is null from v_lotes where archivo = 'qb-1.csv')
      and (select bloqueo_reversion = 'no_contabilizado' and estado = 'revertido' from v_lotes where archivo = 'qb-4.csv')$$);

-- ---------- QB-23. Revertir el lote que actualizó la histórica y el borrador ----------
select pg_temp.probar('QB-23a. Revertir qb-2 (actualizó 3001 histórica y 3008 borrador)', :B,
  $$select public.revertir_lote(pg_temp.lid('qb-2.csv'), 'Se cargó el archivo equivocado')$$, 'OK');
select pg_temp.afirmar('QB-23b. 3001 quedó idéntica a antes: fecha, cliente, líneas (con el descuento negativo), origen histórico y sin lote', null,
  $$select pg_temp.snap(3001) = (select v from memo_t where k = 'h3001')
      and (select origen = 'historico' and lote_id is null and fecha = pg_temp.dia(2, 10) and id = (select v from memo where k = 'id3001')::bigint from facturas where num = 3001)
      and (select min(precio) = -100 from factura_lineas where factura_id = (select id from facturas where num = 3001))$$);
select pg_temp.afirmar('QB-23c. 3008 volvió a ser borrador del sistema, idéntico', null,
  $$select pg_temp.snap(3008) = (select v from memo_t where k = 'b3008')
      and (select estado = 'borrador' and origen = 'sistema' and lote_id is null and emitida_en is null from facturas where num = 3008)$$);
select pg_temp.afirmar('QB-23d. El lote queda revertido con motivo y fecha; los documentos del lote se conservan como historia', null,
  $$select estado = 'revertido' and motivo_reversion = 'Se cargó el archivo equivocado' and revertido_en is not null
      and revertido_por = '00000000-0000-0000-0000-00000000000b'
      and (select count(*) = 2 from lote_documentos where lote_id = lotes.id)
      from lotes where archivo = 'qb-2.csv'$$);
select pg_temp.afirmar('QB-23e. v_documentos_quickbooks ya no lista 3001', :B,
  $$select not exists (select 1 from v_documentos_quickbooks where num = 3001)$$);
select pg_temp.probar('QB-23f. 3001 vuelve a ser histórica: anular_factura da FACTURA_HISTORICA', :B,
  $$select public.anular_factura((select id from facturas where num = 3001), 'Motivo suficiente')$$, 'FACTURA_HISTORICA');
select pg_temp.afirmar('QB-23g. La bitácora registra «Revertir carga» con el archivo, el motivo y los números', null,
  $$select count(*) = 1 and bool_and(detalle = 'Se cargó el archivo equivocado' and datos ->> 'archivo' = 'qb-2.csv'
        and datos -> 'nums_facturas_actualizadas' = '[3001, 3008]'::jsonb and usuario_id = '00000000-0000-0000-0000-00000000000b')
      from bitacora where accion = 'Revertir carga' and registro = (select codigo from lotes where archivo = 'qb-2.csv')$$);

-- ---------- QB-26. Errores de revertir_lote ----------
select pg_temp.probar('QB-26a. Motivo corto: MOTIVO_CORTO', :B, $$select public.revertir_lote(pg_temp.lid('qb-1.csv'), 'no')$$, 'MOTIVO_CORTO');
select pg_temp.probar('QB-26b. Lote que no existe: LOTE_NO_EXISTE', :B, $$select public.revertir_lote(99999, 'Motivo suficiente')$$, 'LOTE_NO_EXISTE');
select pg_temp.probar('QB-26c. Revertir dos veces: LOTE_NO_CONTABILIZADO', :B, $$select public.revertir_lote(pg_temp.lid('qb-2.csv'), 'Motivo suficiente')$$, 'LOTE_NO_CONTABILIZADO');
select pg_temp.probar('QB-26d. Lote de egresos: LOTE_TIPO_NO_SOPORTADO', :B, $$select public.revertir_lote(1, 'Motivo suficiente')$$, 'LOTE_TIPO_NO_SOPORTADO');
select pg_temp.afirmar('QB-26e. v_lotes marca el lote de egresos como tipo no soportado', :B,
  $$select bloqueo_reversion = 'tipo_no_soportado' from v_lotes where id = 1$$);

-- ---------- QB-28. Las RPC de facturación no se tocaron: lo importado sigue de solo lectura ----------
select pg_temp.probar('QB-28a. anular_factura sobre una factura de carga (9010): FACTURA_DE_LOTE', :B,
  $$select public.anular_factura((select id from facturas where num = 9010), 'Motivo suficiente')$$, 'FACTURA_DE_LOTE');
select pg_temp.probar('QB-28b. guardar_borrador sobre una factura emitida de carga: se rechaza (FACTURA_NO_BORRADOR)', :B,
  $$select public.guardar_borrador((select id from facturas where num = 9010), '{"num":9010,"fecha":"2026-01-02","cliente_id":1}'::jsonb, '[]'::jsonb)$$, 'FACTURA_NO_BORRADOR');
select pg_temp.probar('QB-28c. eliminar_borrador sobre una factura emitida de carga: se rechaza (FACTURA_NO_BORRADOR)', :B,
  $$select public.eliminar_borrador((select id from facturas where num = 9010))$$, 'FACTURA_NO_BORRADOR');
insert into lotes (tipo, archivo, estado, fuente, archivo_hash) values ('facturas', 'sintetico.csv', 'contabilizado', 'quickbooks', repeat('c', 64));
insert into facturas (num, fecha, cliente_id, estado, origen, lote_id) values (3099, pg_temp.dia(0, 1), 1, 'borrador', 'carga', pg_temp.lid('sintetico.csv'));
select pg_temp.probar('QB-28d. guardar_borrador sobre un borrador de carga: FACTURA_DE_LOTE', :B,
  $$select public.guardar_borrador((select id from facturas where num = 3099), '{"num":3099,"fecha":"2026-01-02","cliente_id":1}'::jsonb, '[]'::jsonb)$$, 'FACTURA_DE_LOTE');
select pg_temp.probar('QB-28e. eliminar_borrador sobre un borrador de carga: FACTURA_DE_LOTE', :B,
  $$select public.eliminar_borrador((select id from facturas where num = 3099))$$, 'FACTURA_DE_LOTE');
select pg_temp.probar('QB-28f. emitir_factura sobre un borrador de carga: FACTURA_DE_LOTE', :B,
  $$select public.emitir_factura((select id from facturas where num = 3099), '{"num":3099,"fecha":"2026-01-02","cliente_id":1}'::jsonb, '[]'::jsonb)$$, 'FACTURA_DE_LOTE');
delete from facturas where num = 3099;
delete from lotes where archivo = 'sintetico.csv';

-- ---------- QB-25 y QB-27. Bloqueos: egresos, tickets y notas ----------
select pg_temp.probar('QB-25a. Lote qb-5 crea 9020 y 9021', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote('qb-5.csv'), jsonb_build_array(
      pg_temp.doc('factura', 'crear', 9020, pg_temp.dia(1, 11), 1, jsonb_build_array(pg_temp.lin('MI:HD:LA', 'Con egreso', 1, 100))),
      pg_temp.doc('factura', 'crear', 9021, pg_temp.dia(1, 11), 1, jsonb_build_array(pg_temp.lin('MI:HD:LA', 'Con ticket', 1, 100)))), '{}'::jsonb)$$, 'OK');
insert into egresos (fecha, proveedor, proveedor_id, monto, subcategoria_id, factura_linea_id, estado, origen, registrado_por, aprobado_por, aprobado_en) values
  (pg_temp.dia(1, 12), 'Prov Uso', 1, 40, 1, pg_temp.linea(9020), 'aprobado', 'sistema',
   '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000c', now());
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, servicio_codigo, horas, descripcion, factura_linea_id) values
  ('T-V2', pg_temp.dia(1, 12), 'ninjaone', 1, 1, 'MI:HD:LA', 1, 'Otro ticket facturado', pg_temp.linea(9021));
select pg_temp.probar_det('QB-25b. Egreso vinculado a una factura del lote: LOTE_CON_EGRESOS con su código', :B,
  $$select public.revertir_lote(pg_temp.lid('qb-5.csv'), 'Motivo suficiente')$$, 'LOTE_CON_EGRESOS', 'E-%');
select pg_temp.afirmar('QB-27a. v_lotes da egresos con el mismo código que el error', :B,
  $$select bloqueo_reversion = 'egresos' and bloqueo_detalle = (select codigo from egresos where factura_linea_id = pg_temp.linea(9020))
      from v_lotes where archivo = 'qb-5.csv'$$);
-- Un egreso anulado también bloquea: la FK no distingue
update egresos set estado = 'anulado', motivo_anulacion = 'Anulado en la prueba', anulado_por = '00000000-0000-0000-0000-00000000000c', anulado_en = now(),
  factura_linea_id = factura_linea_id where factura_linea_id = pg_temp.linea(9020);
select pg_temp.probar('QB-25c. Un egreso anulado que conserva el vínculo también bloquea', :B,
  $$select public.revertir_lote(pg_temp.lid('qb-5.csv'), 'Motivo suficiente')$$, 'LOTE_CON_EGRESOS');
delete from egresos where factura_linea_id = pg_temp.linea(9020);
select pg_temp.probar_det('QB-25d. Ticket vinculado a una factura del lote: LOTE_CON_TICKETS con su código', :B,
  $$select public.revertir_lote(pg_temp.lid('qb-5.csv'), 'Motivo suficiente')$$, 'LOTE_CON_TICKETS', 'T-V2');
select pg_temp.afirmar('QB-27b. v_lotes da tickets con el mismo código que el error', :B,
  $$select bloqueo_reversion = 'tickets' and bloqueo_detalle = 'T-V2' from v_lotes where archivo = 'qb-5.csv'$$);
delete from tickets where codigo = 'T-V2';
select pg_temp.afirmar('QB-27c. Sin vínculos v_lotes ya no marca bloqueo', :B,
  $$select bloqueo_reversion is null from v_lotes where archivo = 'qb-5.csv'$$);
select pg_temp.probar('QB-25e. Sin vínculos, revertir qb-5 funciona', :B, $$select public.revertir_lote(pg_temp.lid('qb-5.csv'), 'Motivo suficiente')$$, 'OK');
select pg_temp.afirmar('QB-25f. 9020 y 9021 ya no existen (con sus líneas)', null,
  $$select not exists (select 1 from facturas where num in (9020, 9021))
      and not exists (select 1 from factura_lineas where descripcion in ('Con egreso', 'Con ticket'))$$);

select pg_temp.probar('QB-25g1. Lote qb-6 crea la factura 9030', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote('qb-6.csv'), jsonb_build_array(
      pg_temp.doc('factura', 'crear', 9030, pg_temp.dia(1, 13), 1, jsonb_build_array(pg_temp.lin('MI:HD:LA', 'Base', 1, 90)))), '{}'::jsonb)$$, 'OK');
select pg_temp.probar('QB-25g2. Lote qb-7 crea la nota 9031 con 9030 de origen', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote('qb-7.csv'), jsonb_build_array(
      pg_temp.doc('nota_credito', 'crear', 9031, pg_temp.dia(1, 14), 1, jsonb_build_array(pg_temp.lin('MI:HD:LA', 'Nota', 1, 10)), '{"factura_origen_num":9030}')), '{}'::jsonb)$$, 'OK');
select pg_temp.probar_det('QB-25h. Nota de otro lote que apunta a una factura del lote: LOTE_CON_NOTAS', :B,
  $$select public.revertir_lote(pg_temp.lid('qb-6.csv'), 'Motivo suficiente')$$, 'LOTE_CON_NOTAS', 'NC:9031');
select pg_temp.afirmar('QB-27d. v_lotes da notas con el mismo detalle que el error', :B,
  $$select bloqueo_reversion = 'notas' and bloqueo_detalle = 'NC:9031' from v_lotes where archivo = 'qb-6.csv'$$);
select pg_temp.probar('QB-25i1. Revertir primero la nota (qb-7)', :B, $$select public.revertir_lote(pg_temp.lid('qb-7.csv'), 'Motivo suficiente')$$, 'OK');
select pg_temp.probar('QB-25i2. Después revertir qb-6 funciona', :B, $$select public.revertir_lote(pg_temp.lid('qb-6.csv'), 'Motivo suficiente')$$, 'OK');

-- ---------- QB-31. Una nota y su factura de origen en el mismo lote ----------
select pg_temp.afirmar('QB-31a. Nota que apunta a una factura creada en el mismo lote (la nota va primero); la RPC devuelve lote y conteos', :B,
  $$select r ->> 'codigo' like 'L-%' and (r ->> 'facturas_creadas')::int = 1 and (r ->> 'notas_creadas')::int = 1
        and (r ->> 'facturas_actualizadas')::int = 0 and (r ->> 'notas_actualizadas')::int = 0 and (r ->> 'omitidas')::int = 0
        and (r ->> 'monto')::numeric = 80 and (r ->> 'lote_id')::bigint = pg_temp.lid('qb-9.csv')
      from (select public.contabilizar_lote_facturas(pg_temp.lote('qb-9.csv'), jsonb_build_array(
        pg_temp.doc('nota_credito', 'crear', 9051, pg_temp.dia(1, 14), 1, jsonb_build_array(pg_temp.lin('MI:HD:LA', 'Nota', 1, 10)), '{"factura_origen_num":9050}'),
        pg_temp.doc('factura', 'crear', 9050, pg_temp.dia(1, 13), 1, jsonb_build_array(pg_temp.lin('MI:HD:LA', 'Base', 1, 90)))), '{}'::jsonb) as r) x$$);
select pg_temp.afirmar('QB-31b. La nota quedó vinculada a la factura del lote', null,
  $$select (select factura_id = (select id from facturas where num = 9050) from notas_credito where num = 9051)$$);
select pg_temp.probar('QB-31c. Revertir el lote que tiene la nota y su factura funciona (primero las notas)', :B,
  $$select public.revertir_lote(pg_temp.lid('qb-9.csv'), 'Motivo suficiente')$$, 'OK');

-- ---------- QB-22. Revertir el lote del camino feliz ----------
select pg_temp.probar('QB-22a. Revertir qb-1 (2 facturas, 2 notas)', :B, $$select public.revertir_lote(pg_temp.lid('qb-1.csv'), 'Archivo de prueba')$$, 'OK');
select pg_temp.afirmar('QB-22b. Lo creado dejó de existir (facturas, notas y líneas) y el lote queda revertido', null,
  $$select not exists (select 1 from facturas where num in (9001, 9002)) and not exists (select 1 from notas_credito)
      and not exists (select 1 from nota_credito_lineas) and not exists (select 1 from factura_lineas where descripcion in ('Visita A', 'Soporte B', 'Soporte C'))
      and (select estado = 'revertido' and motivo_reversion = 'Archivo de prueba' from lotes where archivo = 'qb-1.csv')$$);
select pg_temp.afirmar('QB-22c. Bitácora «Revertir carga» del lote qb-1 con los números creados', null,
  $$select count(*) = 1 and bool_and(datos -> 'nums_facturas_creadas' = '[9001, 9002]'::jsonb and datos -> 'nums_notas_creadas' = '[9003, 9004]'::jsonb)
      from bitacora where accion = 'Revertir carga' and registro = (select codigo from lotes where archivo = 'qb-1.csv')$$);
select pg_temp.afirmar('QB-22d. Los reportes de M1 vuelven a las cifras de antes de cargar (más los 100 de la factura 9010 de otro lote)', :B,
  $$select (select coalesce(sum(ingresos), 0) from v_resultado_mes where mes = pg_temp.mes(1)) = (select v from memo where k = 'ant.res') + 100
      and (select coalesce(sum(ingresos), 0) from v_reporte_clientes_mes where mes = pg_temp.mes(1)) = (select v from memo where k = 'ant.cli') + 100
      and (select coalesce(sum(ingresos), 0) from v_reporte_segmentos_mes where mes = pg_temp.mes(1)) = (select v from memo where k = 'ant.seg') + 100$$);
select pg_temp.afirmar('QB-22e. Los alias creados por la carga se conservan (no se revierten)', null,
  $$select exists (select 1 from cliente_alias where alias = 'ACME SOLUTIONS,INC') and exists (select 1 from servicio_alias where alias = 'Fee')$$);
select pg_temp.afirmar('QB-22f. v_documentos_quickbooks conserva solo 9010 (lote qb-3 vigente)', :B,
  $$select count(*) = 1 and min(num) = 9010 from v_documentos_quickbooks$$);

-- ---------- NC-3, NC-4, QB-10e y QB-21. Mes cerrado como segunda defensa y cierre de mes ----------
select pg_temp.probar('NC-3a. Insert directo de una nota en un mes cerrado: MES_CERRADO', null,
  $$insert into notas_credito (num, fecha, cliente_id) values (8810, pg_temp.dia(3, 5), 1)$$, 'MES_CERRADO');
select pg_temp.probar('QB-10e. La RPC no puede cargar una nota en un mes cerrado: CARGA_MES_CERRADO', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(
      pg_temp.doc('nota_credito', 'crear', 9060, pg_temp.dia(3, 5), 1, jsonb_build_array(pg_temp.lin('MI:HD:LA', 'x', 1, 5)))), '{}'::jsonb)$$, 'CARGA_MES_CERRADO');
select pg_temp.probar('QB-32a. Lote qb-8 deja una factura y una nota en M1 (antes de cerrar el mes)', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote('qb-8.csv'), jsonb_build_array(
      pg_temp.doc('factura', 'crear', 9040, pg_temp.dia(1, 20), 1, jsonb_build_array(pg_temp.lin('MI:HD:LA', 'Base cierre', 1, 500))),
      pg_temp.doc('nota_credito', 'crear', 9041, pg_temp.dia(1, 21), 1, jsonb_build_array(pg_temp.lin('MI:HD:LA', 'Nota cierre', 1, 80)))), '{}'::jsonb)$$, 'OK');
select pg_temp.probar('NC-4a. Update de la fecha de una nota de un mes abierto hacia un mes cerrado: MES_CERRADO', null,
  $$update notas_credito set fecha = pg_temp.dia(3, 5) where num = 9041$$, 'MES_CERRADO');
select pg_temp.afirmar('NC-4b. La nota 9041 sigue en M1', null, $$select fecha = pg_temp.dia(1, 21) from notas_credito where num = 9041$$);
select pg_temp.probar('QB-21pre. Memo: ingresos de M1 antes de cerrar', :B, $$select pg_temp.foto('cie')$$, 'OK');
select pg_temp.probar('QB-21a. El usuario de cierre cierra M2', :G, $$select public.cerrar_mes(pg_temp.ym(2), 'Justificación suficiente de la prueba')$$, 'OK');
select pg_temp.probar('QB-21b. El usuario de cierre cierra M1 (con la factura y la nota de la carga)', :G, $$select public.cerrar_mes(pg_temp.ym(1), 'Justificación suficiente de la prueba')$$, 'OK');
select pg_temp.afirmar('QB-21c. Los ingresos de M1 no cambian al cerrar y reflejan la factura y la nota (500 − 80)', :B,
  $$select (select ingresos from v_resultado_mes where mes = pg_temp.mes(1)) = (select v from memo where k = 'cie.res')
      and (select v from memo where k = 'cie.res') - (select v from memo where k = 'ant.res') = 420 + 100$$);
select pg_temp.probar('QB-21d. Cargar una nota nueva en el mes ya cerrado: CARGA_MES_CERRADO', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(
      pg_temp.doc('nota_credito', 'crear', 9061, pg_temp.dia(1, 22), 1, jsonb_build_array(pg_temp.lin('MI:HD:LA', 'x', 1, 5)))), '{}'::jsonb)$$, 'CARGA_MES_CERRADO');
select pg_temp.probar('NC-3b. Insert directo de una línea en una nota de un mes cerrado: MES_CERRADO', null,
  $$insert into nota_credito_lineas (nota_credito_id, n, servicio_codigo, descripcion, cantidad, precio)
    values ((select id from notas_credito where num = 9041), 9, 'MI:HD:LA', 'Línea tardía', 1, 5)$$, 'MES_CERRADO');
select pg_temp.probar('NC-3c. Borrar una línea de una nota de un mes cerrado: MES_CERRADO', null,
  $$delete from nota_credito_lineas where nota_credito_id = (select id from notas_credito where num = 9041)$$, 'MES_CERRADO');
select pg_temp.probar('NC-3d. Borrar la nota de un mes cerrado: MES_CERRADO', null, $$delete from notas_credito where num = 9041$$, 'MES_CERRADO');
select pg_temp.probar_det('QB-25j. Revertir un lote con documentos en un mes cerrado: LOTE_MES_CERRADO con el mes', :B,
  $$select public.revertir_lote(pg_temp.lid('qb-8.csv'), 'Motivo suficiente')$$, 'LOTE_MES_CERRADO', pg_temp.ym(1));
select pg_temp.afirmar('QB-27e. v_lotes da mes cerrado con el mismo mes que el error', :B,
  $$select bloqueo_reversion = 'mes_cerrado' and bloqueo_detalle = pg_temp.ym(1) from v_lotes where archivo = 'qb-8.csv'$$);
select pg_temp.probar_det('QB-25k. Actualizar una factura con la fecha vieja en un mes cerrado: CARGA_MES_CERRADO', :B,
  $$select public.contabilizar_lote_facturas(pg_temp.lote(), jsonb_build_array(
      pg_temp.doc('factura', 'actualizar', 9040, pg_temp.dia(0, 1), 1, jsonb_build_array(pg_temp.lin('MI:HD:LA', 'Cambio tardío', 1, 510)))), '{}'::jsonb)$$,
  'CARGA_MES_CERRADO', 'F:9040|' || pg_temp.ym(1));
select pg_temp.afirmar('QB-33. v_estado_cierre de M1 hereda los ingresos con notas y el resultado de cierre es consistente', :B,
  $$select ingresos = (select v from memo where k = 'cie.res') from v_estado_cierre where mes = pg_temp.mes(1)$$);
select pg_temp.afirmar('QB-34. La bitácora del cierre de M1 guardó los ingresos con las notas restadas', null,
  $$select (datos ->> 'ingresos')::numeric = (select v from memo where k = 'cie.res') from bitacora where accion = 'Cerrar mes' and registro = (
      select interno.nombre_mes(pg_temp.mes(1)))$$);

-- ---------- QB-35. Alias y lecturas finales ----------
select pg_temp.afirmar('QB-35a. v_lotes: lista todos los lotes con su estado (egresos, contabilizados y revertidos)', :B,
  $$select count(*) = 1 + 9 and count(*) filter (where estado = 'revertido') = 7 and count(*) filter (where estado = 'contabilizado') = 3
      from v_lotes$$);
select pg_temp.afirmar('QB-35b. Todos los lotes de carga son de fuente quickbooks, con hash', :B,
  $$select bool_and(fuente = 'quickbooks' and archivo_hash is not null) from v_lotes where id <> 1$$);

\o
\pset footer off
select n, case when ok then '✅' else '❌' end as r, caso, case when ok then '' else obtenido end as detalle from resultados order by n;
select count(*) filter (where ok) || ' de ' || count(*) || ' ✅' as resumen from resultados;
