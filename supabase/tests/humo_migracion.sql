-- Pruebas de humo de la migración 009 (migración del histórico, EP-10) y de su adaptación a la 010 (proveedores, HU-06.4):
-- objetos, carga de la muestra sintética, orígenes, códigos, segmento, cierre de los meses migrados, reglas D29 a D34,
-- proveedores migrados (PM1 a PM4), cuadre, movimientos por origen, RPC que rechazan lo histórico, cierre y reapertura,
-- ensayo, reversión y permisos.
-- Se ejecuta sobre una BASE NUEVA con stub_supabase.sql + 001 a 010 aplicadas, desde la RAÍZ del repositorio
-- (los \i y los \! usan rutas relativas a la raíz):
--   psql -d <base> -f supabase/tests/humo_migracion.sql
-- Todos los casos deben dar ✅. Corre de principio a fin en una sola base: el ensayo (caso 18) va antes de la carga
-- real y la reversión (caso 19) va al final, seguida de una nueva carga de la muestra.
-- Requisitos del entorno: sed, mktemp y psql en el PATH, y las variables PG* de la conexión en el entorno
-- (el caso 20 lanza un psql hijo con la misma conexión: usa la variable DBNAME de esta sesión).
-- Las fechas del histórico son fijas (2025-01 a 2026-10). El humo solo supone que hoy es 2026-11-01 o posterior
-- (siempre se cumple) para que 2026-11 esté abierto y no sea futuro.
-- La muestra se regenera con: npm run migracion -- generar-muestra (nunca a mano).
-- El rollback de la 009 se prueba aparte: aplicar supabase/rollback/20261206200000_migracion.down.sql, comprobar que las
-- columnas y objetos ya no están y que facturas y egresos conservan sus filas, y reaplicar la 009.
\set QUIET on
\pset tuples_only off

-- ---------- Ayudas ----------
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

-- Caso 13: descuadra un control dentro de un sub-bloque que se deshace y devuelve «estado|error|detail».
create function pg_temp.descuadrar_facturado_total() returns text language plpgsql as $f$
declare
  v_estado text; v_error text := 'SIN_ERROR'; v_detalle text;
begin
  begin
    update public.migracion_controles set valor_fuente = valor_fuente + 1 where clave = 'facturado_total';
    select c.estado into v_estado from interno.cuadre_migracion() c where c.clave = 'facturado_total';
    begin
      perform interno.verificar_cuadre();
    exception when others then
      v_error := sqlerrm;
      get stacked diagnostics v_detalle = pg_exception_detail;
    end;
    raise exception 'DESHACER_DESCUADRE' using errcode = 'P0001';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'DESHACER_DESCUADRE' then raise; end if;
  end;
  return v_estado || '|' || v_error || '|' || coalesce(v_detalle, '');
end $f$;

-- Identificadores por nombre o número, para no depender de los ids.
create function pg_temp.fid(num int) returns bigint language sql as $f$ select id from public.facturas where facturas.num = $1 $f$;
create function pg_temp.eid(prov text) returns bigint language sql as $f$ select id from public.egresos where proveedor = prov order by id limit 1 $f$;
create function pg_temp.pid(nom text) returns bigint language sql as $f$ select id from public.proveedores where nombre_norm = interno.normalizar($1) $f$;
create function pg_temp.cid(nom text) returns bigint language sql as $f$ select id from public.clientes where nombre = nom $f$;
create function pg_temp.lid(num int, n int) returns bigint language sql as $f$
  select fl.id from public.factura_lineas fl join public.facturas f on f.id = fl.factura_id where f.num = $1 and fl.n = $2 $f$;
grant execute on function pg_temp.fid(int), pg_temp.eid(text), pg_temp.pid(text), pg_temp.cid(text), pg_temp.lid(int, int) to public;

create temp table memo (k text primary key, v numeric);
grant all on memo to public;

\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''
\set C '''00000000-0000-0000-0000-00000000000c'''
\set K '''00000000-0000-0000-0000-00000000000d'''
\set G '''00000000-0000-0000-0000-00000000000e'''
\set I '''00000000-0000-0000-0000-00000000000f'''

\o /dev/null

-- ---------- Caso 1: objetos de la 009 (antes de cargar nada) ----------
select pg_temp.afirmar('1a. migracion_controles existe con RLS activo y su política de lectura', null,
  $$select c.relrowsecurity and exists (select 1 from pg_policies where tablename = 'migracion_controles' and policyname = 'migracion_controles_leer')
      from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = 'migracion_controles'$$);
select pg_temp.afirmar('1b. Existen las 2 vistas v_cuadre_migracion y v_movimientos_origen (security_invoker)', null,
  $$select count(*) = 2 and bool_and(coalesce(c.reloptions, '{}') @> array['security_invoker=true'])
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'v' and c.relname in ('v_cuadre_migracion', 'v_movimientos_origen')$$);
select pg_temp.afirmar('1c. Existen las 2 funciones interno.cuadre_migracion e interno.verificar_cuadre', null,
  $$select count(*) = 2 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'interno' and p.proname in ('cuadre_migracion', 'verificar_cuadre')$$);
select pg_temp.afirmar('1d. servicios.migrado y categorias_gasto.migrado son boolean not null con valor por defecto false', null,
  $$select count(*) = 2 and bool_and(data_type = 'boolean' and is_nullable = 'NO' and column_default = 'false')
      from information_schema.columns
     where table_schema = 'public' and column_name = 'migrado' and table_name in ('servicios', 'categorias_gasto')$$);
select pg_temp.afirmar('1e. El trigger de precio de línea existe y el check de precio y proyectos_check ya no (D30, D34)', null,
  $$select exists (select 1 from pg_trigger where tgname = 'factura_lineas_validar_precio' and tgenabled = 'O')
      and not exists (select 1 from pg_constraint where conname in ('factura_lineas_precio_check', 'proyectos_check'))
      and exists (select 1 from pg_constraint where conname = 'proyectos_fin_check')$$);

-- ---------- Caso 18: ensayo en base limpia (antes de la carga real) ----------
-- El SQL de ensayo es la muestra con el commit final cambiado por rollback (igual que la variante «ensayo» del generador).
\set ensayo_ruta `mktemp`
\setenv HUMO_ENSAYO :ensayo_ruta
\! sed 's/^commit;$/rollback;/' supabase/tests/fixtures/migracion_muestra.sql > "$HUMO_ENSAYO"
\i :ensayo_ruta
\set ON_ERROR_STOP off
\! rm -f "$HUMO_ENSAYO"
select pg_temp.afirmar('18a. Ensayo: 0 facturas, líneas, egresos y controles; migrado_hasta nulo', null,
  $$select (select count(*) from public.facturas) = 0 and (select count(*) from public.factura_lineas) = 0
      and (select count(*) from public.egresos) = 0 and (select count(*) from public.migracion_controles) = 0
      and (select migrado_hasta from public.parametros where id = 1) is null$$);
select pg_temp.afirmar('18b. Ensayo: 0 maestros migrados, 0 proveedores, 0 alias, 0 periodos y 0 entradas de bitácora de migración', null,
  $$select (select count(*) from public.clientes) = 0 and (select count(*) from public.contratos) = 0
      and (select count(*) from public.proyectos) = 0 and (select count(*) from public.tecnicos) = 0
      and (select count(*) from public.servicios where migrado) = 0 and (select count(*) from public.categorias_gasto where migrado) = 0
      and (select count(*) from public.cliente_alias) = 0 and (select count(*) from public.periodos) = 0
      and (select count(*) from public.proveedores) = 0
      and (select count(*) from public.bitacora where origen = 'migracion') = 0$$);

-- ---------- Datos semilla: usuarios y roles (como el script de migración, sin sesión) ----------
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
reset sifi.migracion;

-- ---------- Caso 2: cargar la muestra ----------
\i supabase/tests/fixtures/migracion_muestra.sql
\set ON_ERROR_STOP off
select pg_temp.afirmar('2a. La muestra se cargó y confirmó: 8 facturas, 14 líneas, 12 egresos (conteos de la fuente sintética)', null,
  $$select (select count(*) from public.facturas) = 8 and (select count(*) from public.factura_lineas) = 14
      and (select count(*) from public.egresos) = 12$$);
select pg_temp.afirmar('2b. Maestros: 5 clientes, 1 alias, 2 contratos, 4 proyectos, 6 servicios, 6 subcategorías, 2 técnicos', null,
  $$select (select count(*) from public.clientes) = 5 and (select count(*) from public.cliente_alias) = 1
      and (select count(*) from public.contratos) = 2 and (select count(*) from public.proyectos) = 4
      and (select count(*) from public.servicios) = 6 and (select count(*) from public.categorias_gasto) = 6
      and (select count(*) from public.tecnicos) = 2$$);
select pg_temp.afirmar('2c. 36 controles cargados y 21 periodos cerrados', null,
  $$select (select count(*) from public.migracion_controles) = 36
      and (select count(*) from public.periodos where estado = 'cerrado') = 21$$);

-- ---------- Caso 3: orígenes ----------
select pg_temp.afirmar('3a. Todas las facturas y egresos son origen histórico', null,
  $$select (select bool_and(origen = 'historico') from public.facturas) and (select bool_and(origen = 'historico') from public.egresos)$$);
select pg_temp.afirmar('3b. Todos los maestros cargados tienen migrado = true', null,
  $$select (select bool_and(migrado) from public.clientes) and (select bool_and(migrado) from public.contratos)
      and (select bool_and(migrado) from public.proyectos) and (select bool_and(migrado) from public.tecnicos)
      and (select bool_and(migrado) from public.servicios) and (select bool_and(migrado) from public.categorias_gasto)
      and (select bool_and(migrado) from public.proveedores)$$);
select pg_temp.afirmar('3c. Bitácora de migración: 1 «Migrar histórico», 2 «Decidir egreso migrado (D14)» y 21 «Cerrar mes»', null,
  $$select count(*) filter (where accion = 'Migrar histórico') = 1
      and count(*) filter (where accion = 'Decidir egreso migrado (D14)') = 2
      and count(*) filter (where accion = 'Cerrar mes') = 21
      from public.bitacora where origen = 'migracion'$$);

-- ---------- Caso 4: códigos ----------
select pg_temp.afirmar('4a. Los contratos y proyectos conservan su id del Excel: CTR-001, CTR-002 y PRY-1001 a PRY-1004', null,
  $$select (select array_agg(codigo order by id) from public.contratos) = array['CTR-001', 'CTR-002']
      and (select array_agg(codigo order by id) from public.proyectos) = array['PRY-1001', 'PRY-1002', 'PRY-1003', 'PRY-1004']$$);
-- Los maestros escriben en la bitácora, que sin sesión exige la marca de migración.
-- «Cliente del sistema», «Servicio del sistema» y «Proveedor del sistema» no son migrados: así la reversión (caso 19) no los toca.
set sifi.migracion = 'on';
insert into public.clientes (nombre) values ('Cliente del sistema');
insert into public.proveedores (nombre) values ('Proveedor del sistema');
insert into public.servicios (codigo, nombre, unidad) values ('MI:ST:LA', 'Servicio del sistema', 'Hora');
insert into public.contratos (cliente_id, servicio_codigo, inicio, fee) values (pg_temp.cid('Cliente del sistema'), 'MI:ST:LA', date '2026-11-01', 100);
insert into public.proyectos (cliente_id, nombre, inicio, estado) values (pg_temp.cid('Cliente del sistema'), 'Proyecto del sistema', date '2026-11-01', 'en_curso');
select pg_temp.afirmar('4b. Un contrato y un proyecto nuevos reciben el código siguiente (setval): CTR-003 y PRY-1005, no migrados', null,
  $$select exists (select 1 from public.contratos where codigo = 'CTR-003' and not migrado)
      and exists (select 1 from public.proyectos where codigo = 'PRY-1005' and not migrado)$$);
delete from public.contratos where codigo = 'CTR-003';
delete from public.proyectos where codigo = 'PRY-1005';
reset sifi.migracion;

-- ---------- Caso 5: segmento ----------
select pg_temp.afirmar('5a. Factura con CTR (1001): recurrente', null, $$select segmento = 'recurrente' from public.facturas where num = 1001$$);
select pg_temp.afirmar('5b. Factura con PRY (1003): proyecto', null, $$select segmento = 'proyecto' from public.facturas where num = 1003$$);
select pg_temp.afirmar('5c. Factura sin referencia (1002): a_demanda', null, $$select segmento = 'a_demanda' from public.facturas where num = 1002$$);

-- ---------- Caso 6 (Esc. 3, CP-10.1.3): periodos ----------
select pg_temp.afirmar('6a. v_periodos: 2025-01 a 2026-09 cerrados (21) con la nota «Migración QuickBooks (EP-10)»', :A,
  $$select count(*) = 21 and bool_and(nota = 'Migración QuickBooks (EP-10)')
      from v_periodos where mes between date '2025-01-01' and date '2026-09-01' and estado = 'cerrado'$$);
select pg_temp.afirmar('6b. 2026-10 abierto y sin nota; migrado_hasta = 2026-09-01', :A,
  $$select (select estado = 'abierto' and nota is null from v_periodos where mes = date '2026-10-01')
      and (select migrado_hasta = date '2026-09-01' from public.parametros where id = 1)$$);
select pg_temp.afirmar('6c. La serie empieza en 2025-01 (no hay 2024) y no hay huecos', :A,
  $$select min(mes) = date '2025-01-01' and count(*) = (extract(year from age(max(mes), min(mes))) * 12
         + extract(month from age(max(mes), min(mes))) + 1) from v_periodos$$);

-- ---------- Caso 7 (H-R1): _cierre ----------
select pg_temp.afirmar('7a. 0 egresos de meses cerrados con naturaleza_cierre nulo', null,
  $$select count(*) = 0 from public.egresos e join public.periodos p on p.mes = e.mes
     where p.estado = 'cerrado' and e.naturaleza_cierre is null$$);
select pg_temp.afirmar('7b. Los egresos de 2026-10 (abierto) tienen naturaleza_cierre nula', null,
  $$select count(*) = 1 and bool_and(naturaleza_cierre is null) from public.egresos where mes = date '2026-10-01'$$);

-- ---------- Caso 8: D6 sobre lo migrado ----------
select pg_temp.probar('8.0. Se guardan los costos directos de 2025-03 y 2026-10 antes de reclasificar', :A,
  $$insert into memo
      select 'directo_2025_03', costo_directo from public.v_resultado_mes where mes = date '2025-03-01'
      union all select 'directo_2026_10', costo_directo from public.v_resultado_mes where mes = date '2026-10-01'$$, 'OK');
set sifi.migracion = 'on';
update public.categorias_gasto set naturaleza = 'general', grupo = null where subcategoria = 'Licencias software';
reset sifi.migracion;
select pg_temp.afirmar('8a. Reclasificar «Licencias software»: v_resultado_mes de 2025-03 (cerrado) no cambia', :A,
  $$select costo_directo = (select v from memo where k = 'directo_2025_03') and costo_directo = 120
      from public.v_resultado_mes where mes = date '2025-03-01'$$);
select pg_temp.afirmar('8b. Reclasificar «Licencias software»: v_resultado_mes de 2026-10 (abierto) sí cambia', :A,
  $$select costo_directo <> (select v from memo where k = 'directo_2026_10') and costo_directo = 0
      from public.v_resultado_mes where mes = date '2026-10-01'$$);
set sifi.migracion = 'on';
update public.categorias_gasto set naturaleza = 'directo', grupo = 'licencias' where subcategoria = 'Licencias software';
reset sifi.migracion;

-- ---------- Caso 9 (Esc. 2): RPC que rechazan lo histórico ----------
select pg_temp.probar('9a. anular_factura de una histórica de 2026-10 (abierto): FACTURA_HISTORICA', :B,
  $$select public.anular_factura(pg_temp.fid(1006), 'Motivo de prueba')$$, 'FACTURA_HISTORICA');
select pg_temp.probar('9b. anular_factura de una histórica de 2025-03 (cerrado): FACTURA_HISTORICA, antes que MES_CERRADO', :B,
  $$select public.anular_factura(pg_temp.fid(1003), 'Motivo de prueba')$$, 'FACTURA_HISTORICA');
select pg_temp.probar('9c. eliminar_borrador de una histórica (siempre emitida): FACTURA_NO_BORRADOR', :B,
  $$select public.eliminar_borrador(pg_temp.fid(1006))$$, 'FACTURA_NO_BORRADOR');
-- Un borrador histórico forzado (no existe en datos reales) llega a la defensa FACTURA_HISTORICA.
insert into public.facturas (num, fecha, cliente_id, estado, origen) values (9900, date '2026-11-02', pg_temp.cid('Alfa Servicios SA'), 'borrador', 'historico');
select pg_temp.probar('9d. eliminar_borrador de un borrador histórico forzado: FACTURA_HISTORICA', :B,
  $$select public.eliminar_borrador(pg_temp.fid(9900))$$, 'FACTURA_HISTORICA');
select pg_temp.probar('9e. guardar_borrador sobre un borrador histórico forzado: FACTURA_HISTORICA', :B,
  $$select public.guardar_borrador(pg_temp.fid(9900), '{}'::jsonb, '[]'::jsonb)$$, 'FACTURA_HISTORICA');
delete from public.facturas where num = 9900;
select pg_temp.probar('9f. aprobar_egreso de un egreso histórico: EGRESO_HISTORICO', :C,
  $$select public.aprobar_egreso(pg_temp.eid('Pendiente de revisión A'))$$, 'EGRESO_HISTORICO');
select pg_temp.probar('9g. rechazar_egreso de un egreso histórico: EGRESO_HISTORICO', :C,
  $$select public.rechazar_egreso(pg_temp.eid('Pendiente de revisión A'), 'Motivo de prueba')$$, 'EGRESO_HISTORICO');
select pg_temp.probar('9h. vincular_egreso de un egreso histórico: EGRESO_HISTORICO', :B,
  $$select public.vincular_egreso(pg_temp.eid('proveedor  uno'), '{"modo":"ninguno"}'::jsonb)$$, 'EGRESO_HISTORICO');

-- ---------- Caso 10 (Esc. 4): base de HU-04.2 ----------
select pg_temp.probar('10a. guardar_borrador con un número migrado (1001): FACTURA_DUPLICADA', :B,
  $$select public.guardar_borrador(null,
      jsonb_build_object('num', '1001', 'fecha', '2026-11-01', 'cliente_id', pg_temp.cid('Alfa Servicios SA')),
      jsonb_build_array(jsonb_build_object('servicio_codigo', 'MI:IM:LA', 'descripcion', 'Prueba', 'cantidad', '1', 'precio', '10')))$$,
  'FACTURA_DUPLICADA');
select pg_temp.probar('10b. Insertar un egreso en 2025-03 (cerrado), como dueño: MES_CERRADO', null,
  $$insert into public.egresos (fecha, proveedor, proveedor_id, monto, subcategoria_id, estado, origen)
    values (date '2025-03-20', 'Intruso', pg_temp.pid('Banco'), 10, (select id from public.categorias_gasto where subcategoria = 'Sueldos'), 'pendiente', 'sistema')$$,
  'MES_CERRADO');

-- ---------- Caso 11: volver a cargar (copia del paso 0 del SQL generado) ----------
select pg_temp.probar('11a. Paso 0 de nuevo: YA_MIGRADO', null,
  $paso0$do $mig$
begin
  if exists (select 1 from public.parametros where migrado_hasta is not null)
     or exists (select 1 from public.facturas where origen = 'historico')
     or exists (select 1 from public.egresos where origen = 'historico')
     or exists (select 1 from public.migracion_controles) then
    raise exception 'YA_MIGRADO' using errcode = 'P0001',
      detail = 'El histórico ya está migrado: ejecute revertir.sql antes de volver a cargar.';
  end if;
end
$mig$$paso0$, 'YA_MIGRADO');
select pg_temp.afirmar('11b. Los conteos no cambian tras el intento', null,
  $$select (select count(*) from public.facturas) = 8 and (select count(*) from public.egresos) = 12
      and (select count(*) from public.migracion_controles) = 36$$);

-- ---------- Caso 12 (CP-10.2.1): cuadre ----------
select pg_temp.afirmar('12a. v_cuadre_migracion (gerencia): 36 controles, todos los bloqueantes en «cuadra» con diferencia 0', :G,
  $$select count(*) = 36 and count(*) filter (where bloqueante) = 20
      and bool_and(estado = 'cuadra' and diferencia = 0) filter (where bloqueante)
      from v_cuadre_migracion$$);
select pg_temp.afirmar('12b. Los no bloqueantes salen como «informativo»', :G,
  $$select bool_and(estado = 'informativo') filter (where not bloqueante) from v_cuadre_migracion$$);

-- ---------- Caso 13: descuadre ----------
select pg_temp.afirmar('13a. Un control descuadrado da estado «diferencia» y verificar_cuadre lanza CUADRE_FALLIDO con detail facturado_total', null,
  $$select pg_temp.descuadrar_facturado_total() = 'diferencia|CUADRE_FALLIDO|facturado_total'$$);
select pg_temp.afirmar('13b. El descuadre se deshizo: facturado_total sigue en 2240 y cuadra', null,
  $$select (select valor_fuente from public.migracion_controles where clave = 'facturado_total') = 2240.00
      and (select estado from interno.cuadre_migracion() where clave = 'facturado_total') = 'cuadra'$$);

-- ---------- Caso 14 (CP-10.2.2): movimientos por origen ----------
-- Un lote contabilizado con una factura en 2026-11 y una factura del sistema (mes abierto), como dueño.
insert into public.lotes (tipo, archivo, estado, filas, monto) values ('facturas', 'humo_migracion.csv', 'contabilizado', 1, 300);
insert into public.facturas (num, fecha, cliente_id, estado, origen, emitida_en) values
  (9001, date '2026-11-01', pg_temp.cid('Cliente del sistema'), 'emitida', 'sistema', now());
insert into public.facturas (num, fecha, cliente_id, estado, origen, lote_id, emitida_en)
  select 9002, date '2026-11-01', pg_temp.cid('Cliente del sistema'), 'emitida', 'carga', l.id, now() from public.lotes l where l.archivo = 'humo_migracion.csv';
insert into public.factura_lineas (factura_id, n, servicio_codigo, descripcion, cantidad, precio) values
  (pg_temp.fid(9001), 1, 'MI:ST:LA', 'Servicio del sistema', 2, 100),
  (pg_temp.fid(9002), 1, 'MI:ST:LA', 'Servicio de lote', 1, 300);
select pg_temp.afirmar('14a. v_movimientos_origen: 3 filas (histórico, sistema, L-001)', :G,
  $$select count(*) = 3 and array_agg(origen order by origen) = array['carga', 'historico', 'sistema']
      and exists (select 1 from v_movimientos_origen where origen = 'carga' and lote_codigo = 'L-001')
      from v_movimientos_origen$$);
select pg_temp.afirmar('14b. Montos: histórico 8 facturas por 2240.00 y 12 egresos (aprobado 1397.85, 1 rechazado)', :G,
  $$select facturas_n = 8 and facturas_emitidas_n = 8 and facturado_emitido = 2240.00 and lote_id is null
      and egresos_n = 12 and egresos_aprobado_monto = 1397.85 and egresos_rechazado_n = 1
      from v_movimientos_origen where origen = 'historico'$$);
select pg_temp.afirmar('14c. Montos: sistema 1 factura por 200.00 y lote L-001 con 1 factura por 300.00', :G,
  $$select (select facturas_n = 1 and facturado_emitido = 200.00 and egresos_n = 0 from v_movimientos_origen where origen = 'sistema')
      and (select facturas_n = 1 and facturado_emitido = 300.00 from v_movimientos_origen where origen = 'carga')$$);

-- ---------- Caso 15 (CP-10.2.3): «NOT approved» ----------
select pg_temp.afirmar('15a. Los 2 «NOT approved» migrados: 1 aprobado, 1 rechazado y ninguno pendiente', null,
  $$select count(*) = 2 and count(*) filter (where estado = 'aprobado') = 1 and count(*) filter (where estado = 'rechazado') = 1
      and count(*) filter (where estado = 'pendiente') = 0
      from public.egresos where interno.normalizar(qbo_aprobacion) = 'not approved'$$);
select pg_temp.afirmar('15b. El rechazado conserva su motivo y no suma en v_resultado_mes (2025-08: directos 70, no 160)', :A,
  $$select (select motivo_rechazo = 'Rechazo de prueba (dato sintético)' from public.egresos where proveedor = 'Pendiente de revisión B')
      and (select costo_directo = 70 from v_resultado_mes where mes = date '2025-08-01')$$);
select pg_temp.afirmar('15c. Los controles not_approved_n, not_approved_rechazado_n/monto y pendientes históricos cuadran', :G,
  $$select count(*) = 4 and bool_and(estado = 'cuadra') from v_cuadre_migracion
     where clave in ('not_approved_n', 'not_approved_rechazado_n', 'not_approved_rechazado_monto', 'egresos_pendientes_historicos')$$);

-- ---------- Proveedores migrados (HU-06.4, D35 y D36) ----------
select pg_temp.afirmar('PM1. 11 proveedores migrados (uno por nombre normalizado distinto), con migrado y códigos PRV-#### consecutivos en orden alfabético (el ensayo ya consumió ids)', null,
  $$select count(*) = 11 and bool_and(migrado)
      and max(id) - min(id) = 10 and bool_and(codigo = 'PRV-' || lpad(id::text, 4, '0'))
      and array_agg(nombre_norm order by id) = array_agg(nombre_norm order by nombre_norm)
      from public.proveedores where migrado$$);
select pg_temp.afirmar('PM1b. Todos los egresos históricos tienen proveedor_id y su texto original en proveedor; hay 11 proveedores distintos enlazados', null,
  $$select count(*) = 12 and count(proveedor_id) = 12 and count(distinct proveedor_id) = 11
      from public.egresos where origen = 'historico'$$);
select pg_temp.afirmar('PM2. «Sin proveedor» queda migrado y desactivado, y su egreso lo muestra en v_egresos_listado', :A,
  $$select (select count(*) = 1 and bool_and(migrado and not activo) from public.proveedores where nombre = 'Sin proveedor')
      and (select count(*) = 1 and bool_and(proveedor_activo is false and proveedor_codigo is not null)
             from public.v_egresos_listado where proveedor = 'Sin proveedor')
      and (select count(*) = 10 from public.proveedores where activo and migrado)$$);
select pg_temp.afirmar('PM3. «Proveedor Uno» y «proveedor  uno» dan un solo proveedor; cada egreso conserva su texto en proveedor_original', :A,
  $$select (select count(*) from public.proveedores where nombre_norm = 'proveedor uno') = 1
      and (select nombre from public.proveedores where nombre_norm = 'proveedor uno') = 'Proveedor Uno'
      and (select count(distinct proveedor_id) = 1 and array_agg(proveedor_original order by fecha) = array['Proveedor Uno', 'proveedor  uno']
             and bool_and(proveedor = 'Proveedor Uno')
             from public.v_egresos_listado where proveedor_original in ('Proveedor Uno', 'proveedor  uno'))$$);
-- Copia de la comprobación 0a del SQL generado, con la tabla renombrada para simular una base sin la 010.
select pg_temp.probar('PM4. Sin la 010, el paso 0 da FALTA_MIGRACION_010', null,
  $pm4$alter table public.proveedores rename to proveedores_010;
do $mig$
begin
  if to_regclass('public.proveedores') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'egresos' and column_name = 'proveedor_id') then
    raise exception 'FALTA_MIGRACION_010' using errcode = 'P0001',
      detail = 'Aplique la migración 010 (proveedores) antes de cargar el histórico.';
  end if;
end
$mig$$pm4$, 'FALTA_MIGRACION_010');
select pg_temp.afirmar('PM4b. Con la 010 aplicada el paso 0 pasa (la tabla sigue existiendo tras el intento deshecho)', null,
  $$select to_regclass('public.proveedores') is not null$$);
select pg_temp.afirmar('PM5. Las altas de proveedores quedan en la bitácora con origen migración: 11 «Crear proveedor»', null,
  $$select count(*) = 11 from public.bitacora where accion = 'Crear proveedor' and origen = 'migracion' and usuario_id is null
      and registro in (select codigo from public.proveedores where migrado)$$);

-- ---------- Caso 21: permisos ----------
select pg_temp.probar('21a. Anon no lee v_cuadre_migracion', null, $$set local role anon; select 1 from public.v_cuadre_migracion$$, 'permission denied');
select pg_temp.probar('21b. Anon no lee v_movimientos_origen', null, $$set local role anon; select 1 from public.v_movimientos_origen$$, 'permission denied');
select pg_temp.probar('21c. Anon no lee migracion_controles', null, $$set local role anon; select 1 from public.migracion_controles$$, 'permission denied');
select pg_temp.probar('21d. Authenticated no inserta en migracion_controles', :K,
  $$insert into public.migracion_controles (clave, orden, grupo, descripcion, tipo, valor_fuente) values ('x', 99, 'fuente', 'x', 'conteo', 1)$$, 'permission denied');
select pg_temp.probar('21e. Authenticated no modifica ni borra migracion_controles', :K,
  $$update public.migracion_controles set valor_fuente = 0$$, 'permission denied');
select pg_temp.probar('21f. Authenticated no ejecuta interno.verificar_cuadre', :K, $$select interno.verificar_cuadre()$$, 'permission denied');
select pg_temp.afirmar('21g. Un usuario activo lee migracion_controles (36 filas)', :G, $$select count(*) = 36 from public.migracion_controles$$);
select pg_temp.afirmar('21h. Un usuario inactivo ve 0 filas en las 2 vistas y en migracion_controles', :I,
  $$select (select count(*) from public.v_cuadre_migracion) = 0 and (select count(*) from public.v_movimientos_origen) = 0
      and (select count(*) from public.migracion_controles) = 0$$);

-- ---------- Caso 22: search_path ----------
select pg_temp.afirmar('22a. Las 2 funciones nuevas fijan search_path = ""', null,
  $$select count(*) = 2 and bool_and('search_path=""' = any (coalesce(p.proconfig, '{}')))
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'interno' and p.proname in ('cuadre_migracion', 'verificar_cuadre')$$);
select pg_temp.afirmar('22b. La función del trigger de precio (D30) también fija search_path = ""', null,
  $$select count(*) = 1 and bool_and('search_path=""' = any (coalesce(p.proconfig, '{}')))
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'interno' and p.proname = 'validar_precio_linea'$$);

-- ---------- D29: servicios IN:NU ----------
select pg_temp.afirmar('D29. IN:NU:LA e IN:NU:LI migrados, con la nota del código de QuickBooks y usados por la factura 1007', null,
  $$select (select notas = 'Código en QuickBooks: IN:NSu:LA' and migrado from public.servicios where codigo = 'IN:NU:LA')
      and (select notas = 'Código en QuickBooks: IN:NSu:LI' and migrado from public.servicios where codigo = 'IN:NU:LI')
      and (select count(*) = 2 from public.factura_lineas where factura_id = pg_temp.fid(1007) and servicio_codigo in ('IN:NU:LA', 'IN:NU:LI'))$$);

-- ---------- D30: líneas negativas ----------
select pg_temp.afirmar('D30a. Hay 2 líneas históricas con precio negativo (−45.00 en total) y el facturado_total las incluye (2240.00)', null,
  $$select count(*) filter (where fl.precio < 0) = 2 and sum(fl.subtotal) filter (where fl.precio < 0) = -45.00
      and sum(fl.subtotal) = 2240.00 and sum(fl.subtotal) filter (where fl.precio >= 0) = 2285.00
      from public.factura_lineas fl join public.facturas f on f.id = fl.factura_id where f.origen = 'historico'$$);
select pg_temp.afirmar('D30b. El control facturado_total (2240.00) cuadra con las líneas negativas incluidas', :G,
  $$select estado = 'cuadra' and valor_fuente = 2240.00 and valor_sistema = 2240.00 from v_cuadre_migracion where clave = 'facturado_total'$$);
select pg_temp.probar('D30c. Insertar una línea negativa en una factura del sistema: PRECIO_NEGATIVO', null,
  $$insert into public.factura_lineas (factura_id, n, servicio_codigo, descripcion, cantidad, precio)
    values (pg_temp.fid(9001), 2, 'MI:ST:LA', 'Descuento no permitido', 1, -5)$$, 'PRECIO_NEGATIVO');
select pg_temp.probar('D30d. Hacer negativa la línea de una factura de lote (update): PRECIO_NEGATIVO', null,
  $$update public.factura_lineas set precio = -1 where factura_id = pg_temp.fid(9002)$$, 'PRECIO_NEGATIVO');
select pg_temp.probar('D30e. Una línea positiva en una factura del sistema sigue entrando', null,
  $$insert into public.factura_lineas (factura_id, n, servicio_codigo, descripcion, cantidad, precio)
    values (pg_temp.fid(9001), 2, 'MI:ST:LA', 'Línea normal', 1, 5)$$, 'OK');
delete from public.factura_lineas where factura_id = pg_temp.fid(9001) and n = 2;

-- ---------- D31: cliente unificado con alias ----------
select pg_temp.afirmar('D31. «EPSILON INDUSTRIAL» tiene facturas y su alias «Épsilon Industrial»; no existe otro cliente con ese nombre', null,
  $$select (select count(*) from public.facturas where cliente_id = pg_temp.cid('EPSILON INDUSTRIAL')) = 1
      and (select count(*) from public.cliente_alias where cliente_id = pg_temp.cid('EPSILON INDUSTRIAL') and alias = 'Épsilon Industrial') = 1
      and (select count(*) from public.clientes where nombre_norm = interno.normalizar('Épsilon Industrial')) = 1$$);

-- ---------- D32: egreso sin proveedor ----------
select pg_temp.afirmar('D32. El egreso sin proveedor se migró con proveedor «Sin proveedor» (12.34, aprobado, histórico)', null,
  $$select count(*) = 1 and bool_and(monto = 12.34 and estado = 'aprobado' and origen = 'historico')
      from public.egresos where proveedor = 'Sin proveedor'$$);

-- ---------- D34: proyectos con fin anterior al inicio ----------
select pg_temp.afirmar('D34a. Existe un proyecto migrado con fin < inicio, con las fechas tal cual (PRY-1003)', null,
  $$select count(*) = 1 and bool_and(codigo = 'PRY-1003' and inicio = date '2025-05-15' and fin = date '2025-05-10')
      from public.proyectos where migrado and fin < inicio$$);
select pg_temp.probar('D34b. Un proyecto NO migrado con fin < inicio falla proyectos_fin_check', null,
  $$insert into public.proyectos (cliente_id, nombre, inicio, fin, estado, migrado)
    values (pg_temp.cid('Cliente del sistema'), 'Fechas invertidas', date '2026-11-10', date '2026-11-01', 'en_curso', false)$$, 'proyectos_fin_check');
set sifi.migracion = 'on';
select pg_temp.probar('D34c. Un proyecto no migrado con fin >= inicio sigue entrando', null,
  $$insert into public.proyectos (cliente_id, nombre, inicio, fin, estado)
    values (pg_temp.cid('Cliente del sistema'), 'Fechas válidas', date '2026-11-01', date '2026-11-10', 'en_curso')$$, 'OK');
delete from public.proyectos where nombre = 'Fechas válidas';
reset sifi.migracion;

-- ---------- Caso 16: cerrar 2026-10 ----------
-- Un directo histórico sin vínculo en 2026-10 (abierto) para que cuente como observación.
insert into public.egresos (fecha, proveedor, proveedor_id, descripcion, monto, subcategoria_id, estado, origen)
  select date '2026-10-20', 'Directo sin vínculo', pg_temp.pid('Banco'), 'Concepto de prueba', 33, id, 'aprobado', 'historico'
    from public.categorias_gasto where subcategoria = 'Licencias software';
select pg_temp.afirmar('16a. Antes de cerrar: 2026-10 sin bloqueos y con 1 directo sin vínculo (33.00) en las observaciones', :K,
  $$select bloqueos = 0 and directos_sin_vinculo_n = 1 and directos_sin_vinculo_monto = 33 and observaciones >= 1 and not anterior_abierto
      from v_estado_cierre where mes = date '2026-10-01'$$);
select pg_temp.probar('16b. Cerrar 2026-10 sin justificación: JUSTIFICACION_CORTA (hay observaciones)', :K,
  $$select public.cerrar_mes('2026-10')$$, 'JUSTIFICACION_CORTA');
select pg_temp.probar('16c. Cerrar 2026-10 con justificación: OK', :K,
  $$select public.cerrar_mes('2026-10', 'Directo sin vínculo de la muestra, se vincula después')$$, 'OK');
select pg_temp.afirmar('16d. 2026-10 queda cerrado y congeló los _cierre de sus 2 egresos históricos', :K,
  $$select (select estado = 'cerrado' from v_periodos where mes = date '2026-10-01')
      and (select count(*) = 2 and count(*) filter (where naturaleza_cierre is null) = 0 from public.egresos where mes = date '2026-10-01')
      and (select naturaleza_cierre = 'directo' and grupo_cierre = 'licencias' from public.egresos where proveedor = 'proveedor  uno')$$);
select pg_temp.afirmar('16e. La bitácora del cierre cuenta el directo sin vínculo y es de la app (no de migración)', null,
  $$select (datos -> 'observaciones' -> 'directos_sin_vinculo' ->> 'n')::int = 1 and origen = 'app'
      from public.bitacora where accion = 'Cerrar mes' and registro = interno.nombre_mes(date '2026-10-01') and origen = 'app'$$);

-- ---------- Caso 17 (H-C3): reabrir 2026-09 ----------
select pg_temp.probar('17a. Reabrir 2026-09 con 2026-10 cerrado: MES_POSTERIOR_CERRADO', :K,
  $$select public.reabrir_mes('2026-09', 'Motivo suficiente')$$, 'MES_POSTERIOR_CERRADO');
select pg_temp.probar('17b. Reabrir 2026-10: OK', :K, $$select public.reabrir_mes('2026-10', 'Motivo suficiente')$$, 'OK');
select pg_temp.probar('17c. Reabrir 2026-09 (migrado): OK', :K, $$select public.reabrir_mes('2026-09', 'Motivo suficiente')$$, 'OK');
select pg_temp.afirmar('17d. Los _cierre de 2026-09 y 2026-10 quedaron nulos', null,
  $$select count(*) = 3 and bool_and(naturaleza_cierre is null and grupo_cierre is null)
      from public.egresos where mes in (date '2026-09-01', date '2026-10-01')$$);
select pg_temp.afirmar('17e. egresos_cierre_nulo sigue en «cuadra» (solo cuenta los meses cerrados)', :G,
  $$select estado = 'cuadra' and valor_sistema = 0 from v_cuadre_migracion where clave = 'egresos_cierre_nulo'$$);

-- ---------- Caso 20: reversión bloqueada por una dependencia ----------
-- Un egreso del sistema vinculado a una línea histórica impide borrar las facturas históricas.
insert into public.egresos (fecha, proveedor, proveedor_id, descripcion, monto, subcategoria_id, factura_linea_id, estado, origen, aprobado_en)
  select date '2026-11-01', 'Egreso del sistema sobre línea histórica', pg_temp.pid('Banco'), 'Concepto de prueba', 15, id, pg_temp.lid(1006, 1), 'aprobado', 'sistema', now()
    from public.categorias_gasto where subcategoria = 'Licencias software';
-- Un psql hijo con la misma base: ON_ERROR_STOP del script lo hace salir con código distinto de 0.
\setenv HUMO_BASE :DBNAME
\set codigo_revertir `psql -X -q -d "$HUMO_BASE" -f supabase/tests/fixtures/revertir_migracion.sql >/dev/null 2>&1; echo $?`
insert into memo values ('codigo_revertir', :codigo_revertir);
select pg_temp.afirmar('20a. La reversión aborta (psql sale con código distinto de 0)', null,
  $$select v <> 0 from memo where k = 'codigo_revertir'$$);
select pg_temp.afirmar('20b. No se borró nada: facturas, egresos históricos, maestros, controles y periodos intactos', null,
  $$select (select count(*) from public.facturas where origen = 'historico') = 8
      and (select count(*) from public.egresos where origen = 'historico') = 13
      and (select count(*) from public.clientes where migrado) = 5 and (select count(*) from public.proyectos where migrado) = 4
      and (select count(*) from public.migracion_controles) = 36
      and (select count(*) from public.periodos where estado = 'cerrado') = 20
      and (select migrado_hasta from public.parametros where id = 1) = date '2026-09-01'
      and not exists (select 1 from public.bitacora where accion = 'Revertir migración')$$);
delete from public.egresos where proveedor = 'Egreso del sistema sobre línea histórica';

-- ---------- Caso 19: reversión ----------
insert into memo values ('bitacora_antes', (select count(*) from public.bitacora));
\i supabase/tests/fixtures/revertir_migracion.sql
\set ON_ERROR_STOP off
select pg_temp.afirmar('19a. Tras revertir: 0 facturas, líneas y egresos históricos; 0 maestros y 0 proveedores migrados (el no migrado queda); 0 alias y 0 controles', null,
  $$select (select count(*) from public.facturas where origen = 'historico') = 0
      and (select count(*) from public.factura_lineas fl join public.facturas f on f.id = fl.factura_id where f.origen = 'historico') = 0
      and (select count(*) from public.egresos where origen = 'historico') = 0
      and (select count(*) from public.clientes where migrado) = 0 and (select count(*) from public.contratos where migrado) = 0
      and (select count(*) from public.proyectos where migrado) = 0 and (select count(*) from public.tecnicos where migrado) = 0
      and (select count(*) from public.servicios where migrado) = 0 and (select count(*) from public.categorias_gasto where migrado) = 0
      and (select count(*) from public.proveedores where migrado) = 0
      and (select count(*) from public.proveedores where not migrado and nombre = 'Proveedor del sistema') = 1
      and (select count(*) from public.cliente_alias) = 0 and (select count(*) from public.migracion_controles) = 0$$);
select pg_temp.afirmar('19b. 0 periodos en el rango de la migración y migrado_hasta nulo', null,
  $$select (select count(*) from public.periodos where mes between date '2025-01-01' and date '2026-09-01') = 0
      and (select migrado_hasta from public.parametros where id = 1) is null$$);
select pg_temp.afirmar('19c. La bitácora conserva sus filas y suma «Revertir migración» (con los conteos revertidos)', null,
  $$select (select count(*) from public.bitacora) > (select v from memo where k = 'bitacora_antes')
      and (select count(*) from public.bitacora where origen = 'migracion' and accion = 'Migrar histórico') = 1
      and (select count(*) from public.bitacora where origen = 'migracion' and accion = 'Cerrar mes') = 21
      and exists (select 1 from public.bitacora where accion = 'Revertir migración' and (datos ->> 'facturas')::int = 8 and (datos ->> 'egresos')::int = 13)$$);
select pg_temp.afirmar('19d. Lo que no es histórico queda: facturas del sistema y de lote, el lote y el cliente del sistema', null,
  $$select (select count(*) from public.facturas) = 2 and (select count(*) from public.lotes) = 1
      and (select count(*) from public.clientes where nombre = 'Cliente del sistema' and not migrado) = 1$$);

-- La muestra se vuelve a cargar sin errores y el cuadre vuelve a dar 0.
\i supabase/tests/fixtures/migracion_muestra.sql
\set ON_ERROR_STOP off
select pg_temp.afirmar('19e. La muestra se vuelve a cargar sin errores: 8 facturas históricas, 12 egresos y los 21 meses cerrados', null,
  $$select (select count(*) from public.facturas where origen = 'historico') = 8
      and (select count(*) from public.egresos where origen = 'historico') = 12
      and (select count(*) from public.periodos where estado = 'cerrado') = 21$$);
select pg_temp.afirmar('19f. Tras recargar, todos los controles bloqueantes cuadran', :G,
  $$select count(*) = 36 and bool_and(estado = 'cuadra' and diferencia = 0) filter (where bloqueante) from v_cuadre_migracion$$);

\o
\pset footer off
select n, case when ok then '✅' else '❌' end as r, caso, case when ok then '' else obtenido end as detalle from resultados order by n;
select count(*) filter (where ok) || ' de ' || count(*) || ' ✅' as resumen from resultados;
