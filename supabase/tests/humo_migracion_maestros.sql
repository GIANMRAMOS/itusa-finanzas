-- Pruebas de humo de la migración en modo «solo maestros» (EP-10, comando generar-maestros):
-- clientes con sus alias (D31), subcategorías de gasto y proveedores (010), sin decisiones D14.
-- Casos MM1 a MM10: ensayo, primera carga, idempotencia, datos distintos que se conservan y se anotan, carga completa
-- sobre maestros ya cargados, maestros después de la completa, comprobación 0a, reversión, choque con un cliente de
-- la app y maestro migrado que ya no está en el Excel.
-- Se ejecuta sobre una BASE NUEVA con stub_supabase.sql + 001 a 011 aplicadas, desde la RAÍZ del repositorio
-- (los \i y los \! usan rutas relativas a la raíz):
--   psql -d <base> -f supabase/tests/humo_migracion_maestros.sql
-- Todos los casos deben dar ✅. Corre de principio a fin en una sola base y en este orden (cada caso parte del estado
-- que deja el anterior).
-- Requisitos del entorno: sed, mktemp, grep y psql en el PATH, y las variables PG* de la conexión en el entorno
-- (los casos MM9 y MM10 lanzan un psql hijo con la misma conexión: usan la variable DBNAME de esta sesión).
-- Fixtures que usa (se regeneran con: npm run migracion -- generar-muestra; nunca a mano):
--   supabase/tests/fixtures/migracion_maestros_muestra.sql  (carga de solo maestros)
--   supabase/tests/fixtures/migracion_muestra.sql           (carga completa)
-- y el script supabase/tests/fixtures/revertir_migracion.sql.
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

-- Identificador de un cliente por su nombre, para no depender de los ids.
create function pg_temp.cid(nom text) returns bigint language sql as $f$ select id from public.clientes where nombre = nom $f$;
grant execute on function pg_temp.cid(text) to public;

-- Conteos de los maestros en una sola cadena «clientes|alias|subcategorías|proveedores».
create function pg_temp.conteo_maestros() returns text language sql as $f$
  select (select count(*) from public.clientes) || '|' || (select count(*) from public.cliente_alias) || '|'
      || (select count(*) from public.categorias_gasto) || '|' || (select count(*) from public.proveedores) $f$;
grant execute on function pg_temp.conteo_maestros() to public;

-- Id de la última entrada «Migrar maestros» de la bitácora.
create function pg_temp.ultima_migrar_maestros() returns bigint language sql as $f$
  select max(id) from public.bitacora where accion = 'Migrar maestros' and origen = 'migracion' $f$;
grant execute on function pg_temp.ultima_migrar_maestros() to public;

create temp table memo (k text primary key, v numeric);
grant all on memo to public;
create temp table memo_txt (k text primary key, v text);
grant all on memo_txt to public;

\o /dev/null

-- ---------- MM1: ensayo de maestros en base limpia (antes de la carga real) ----------
-- El SQL de ensayo es la muestra con el commit final cambiado por rollback (igual que la variante «ensayo» del generador).
\set ensayo_ruta `mktemp`
\setenv HUMO_ENSAYO :ensayo_ruta
\! sed 's/^commit;$/rollback;/' supabase/tests/fixtures/migracion_maestros_muestra.sql > "$HUMO_ENSAYO"
\i :ensayo_ruta
\set ON_ERROR_STOP off
\! rm -f "$HUMO_ENSAYO"
select pg_temp.afirmar('MM1. Ensayo de maestros: 0 clientes, 0 alias, 0 subcategorías, 0 proveedores y 0 entradas de bitácora de migración', null,
  $$select (select count(*) from public.clientes) = 0 and (select count(*) from public.cliente_alias) = 0
      and (select count(*) from public.categorias_gasto) = 0 and (select count(*) from public.proveedores) = 0
      and (select count(*) from public.bitacora where origen = 'migracion') = 0$$);

-- ---------- MM2: primera carga de maestros ----------
\i supabase/tests/fixtures/migracion_maestros_muestra.sql
\set ON_ERROR_STOP off
select pg_temp.afirmar('MM2a. 5 clientes, 1 alias (en «EPSILON INDUSTRIAL»), 6 subcategorías y 11 proveedores, todos migrados; «Sin proveedor» desactivado', null,
  $$select pg_temp.conteo_maestros() = '5|1|6|11'
      and (select bool_and(migrado) from public.clientes) and (select bool_and(migrado) from public.categorias_gasto)
      and (select bool_and(migrado) from public.proveedores)
      and exists (select 1 from public.cliente_alias a join public.clientes c on c.id = a.cliente_id
                   where c.nombre = 'EPSILON INDUSTRIAL' and a.alias = 'Épsilon Industrial')
      and (select count(*) = 1 and bool_and(not activo) from public.proveedores where nombre = 'Sin proveedor')
      and (select count(*) = 10 from public.proveedores where activo)$$);
select pg_temp.afirmar('MM2b. No carga nada más: 0 servicios, técnicos, contratos, proyectos, facturas, líneas, egresos, controles y periodos; migrado_hasta nulo', null,
  $$select (select count(*) from public.servicios) = 0 and (select count(*) from public.tecnicos) = 0
      and (select count(*) from public.contratos) = 0 and (select count(*) from public.proyectos) = 0
      and (select count(*) from public.facturas) = 0 and (select count(*) from public.factura_lineas) = 0
      and (select count(*) from public.egresos) = 0 and (select count(*) from public.migracion_controles) = 0
      and (select count(*) from public.periodos) = 0
      and (select migrado_hasta from public.parametros where id = 1) is null$$);
select pg_temp.afirmar('MM2c. Bitácora: 1 «Migrar maestros» con 5 clientes insertados; 5 «Crear cliente», 6 «Crear subcategoría», 11 «Crear proveedor» y 1 «Crear alias», todas con origen migración', null,
  $$select (select count(*) = 1 from public.bitacora where accion = 'Migrar maestros' and origen = 'migracion')
      and (select datos -> 'conteo' -> 'clientes' ->> 'insertados' = '5' from public.bitacora where id = pg_temp.ultima_migrar_maestros())
      and (select count(*) filter (where accion = 'Crear cliente') = 5
              and count(*) filter (where accion = 'Crear subcategoría') = 6
              and count(*) filter (where accion = 'Crear proveedor') = 11
              and count(*) filter (where accion = 'Crear alias') = 1
              and bool_and(origen = 'migracion')
             from public.bitacora where accion like 'Crear %')$$);
-- Para comprobar en MM5 que la carga completa reutiliza este cliente y no crea otro.
insert into memo select 'cliente_epsilon', id from public.clientes where nombre = 'EPSILON INDUSTRIAL';
insert into memo select 'bitacora_crear', count(*) from public.bitacora where accion like 'Crear %' and origen = 'migracion';

-- ---------- MM3: segunda carga (idempotencia) ----------
\i supabase/tests/fixtures/migracion_maestros_muestra.sql
\set ON_ERROR_STOP off
select pg_temp.afirmar('MM3a. Segunda carga: no falla, mismos conteos (5|1|6|11) y el mismo id de «EPSILON INDUSTRIAL»', null,
  $$select pg_temp.conteo_maestros() = '5|1|6|11'
      and pg_temp.cid('EPSILON INDUSTRIAL') = (select v from memo where k = 'cliente_epsilon')$$);
select pg_temp.afirmar('MM3b. Hay 2 «Migrar maestros» y la segunda trae 0 insertados en las 4 tablas', null,
  $$select (select count(*) = 2 from public.bitacora where accion = 'Migrar maestros' and origen = 'migracion')
      and (select count(*) = 4 and bool_and((e.v ->> 'insertados')::int = 0)
             from public.bitacora b, jsonb_each(b.datos -> 'conteo') e (k, v) where b.id = pg_temp.ultima_migrar_maestros())$$);
select pg_temp.afirmar('MM3c. Los «Crear …» de la bitácora no aumentan con la segunda carga', null,
  $$select count(*) = (select v from memo where k = 'bitacora_crear')
      from public.bitacora where accion like 'Crear %' and origen = 'migracion'$$);

-- ---------- MM4: datos distintos se conservan y se anotan ----------
insert into memo_txt select 'industria_beta', industria from public.clientes where nombre = 'Beta Comercial';
insert into memo_txt select 'naturaleza_licencias', naturaleza from public.categorias_gasto where subcategoria = 'Licencias software';
insert into memo_txt select 'grupo_licencias', grupo from public.categorias_gasto where subcategoria = 'Licencias software';
set sifi.migracion = 'on';
update public.clientes set industria = 'Editada en la app' where nombre = 'Beta Comercial';
update public.categorias_gasto set naturaleza = 'general', grupo = null where subcategoria = 'Licencias software';
reset sifi.migracion;
\i supabase/tests/fixtures/migracion_maestros_muestra.sql
\set ON_ERROR_STOP off
select pg_temp.afirmar('MM4a. La carga no pisa lo editado: la industria del cliente y la naturaleza y el grupo de la subcategoría siguen como se editaron', null,
  $$select (select industria = 'Editada en la app' from public.clientes where nombre = 'Beta Comercial')
      and (select naturaleza = 'general' and grupo is null from public.categorias_gasto where subcategoria = 'Licencias software')$$);
select pg_temp.afirmar('MM4b. La tercera «Migrar maestros» anota en conservados_con_diferencias: (clientes, Beta Comercial, industria), (categorias_gasto, Licencias software, naturaleza) y (…, grupo)', null,
  $$select count(*) filter (where d ->> 'tabla' = 'clientes' and interno.normalizar(d ->> 'clave') = interno.normalizar('Beta Comercial') and d ->> 'campo' = 'industria') = 1
      and count(*) filter (where d ->> 'tabla' = 'categorias_gasto' and interno.normalizar(d ->> 'clave') = interno.normalizar('Licencias software') and d ->> 'campo' = 'naturaleza') = 1
      and count(*) filter (where d ->> 'tabla' = 'categorias_gasto' and interno.normalizar(d ->> 'clave') = interno.normalizar('Licencias software') and d ->> 'campo' = 'grupo') = 1
      from public.bitacora b, jsonb_array_elements(b.datos -> 'conservados_con_diferencias') d
     where b.id = pg_temp.ultima_migrar_maestros()$$);
select pg_temp.afirmar('MM4c. Hay 3 «Migrar maestros» y la tercera no insertó nada', null,
  $$select (select count(*) = 3 from public.bitacora where accion = 'Migrar maestros' and origen = 'migracion')
      and (select count(*) = 4 and bool_and((e.v ->> 'insertados')::int = 0)
             from public.bitacora b, jsonb_each(b.datos -> 'conteo') e (k, v) where b.id = pg_temp.ultima_migrar_maestros())
      and pg_temp.conteo_maestros() = '5|1|6|11'$$);
-- Se restauran los valores originales para que los casos siguientes partan de lo mismo que trae el Excel.
set sifi.migracion = 'on';
update public.clientes set industria = (select v from memo_txt where k = 'industria_beta') where nombre = 'Beta Comercial';
update public.categorias_gasto
   set naturaleza = (select v from memo_txt where k = 'naturaleza_licencias'), grupo = (select v from memo_txt where k = 'grupo_licencias')
 where subcategoria = 'Licencias software';
reset sifi.migracion;
select pg_temp.afirmar('MM4d. Los valores editados se restauraron (naturaleza directo y grupo licencias, como en el Excel)', null,
  $$select naturaleza = 'directo' and grupo = 'licencias' from public.categorias_gasto where subcategoria = 'Licencias software'$$);

-- ---------- MM5: carga completa sobre maestros ya cargados ----------
\i supabase/tests/fixtures/migracion_muestra.sql
\set ON_ERROR_STOP off
select pg_temp.afirmar('MM5a. La carga completa no aborta ni duplica maestros: siguen 5 clientes, 1 alias, 6 subcategorías y 11 proveedores', null,
  $$select pg_temp.conteo_maestros() = '5|1|6|11'$$);
select pg_temp.afirmar('MM5b. Se cargó el histórico: 6 servicios, 2 contratos, 4 proyectos, 8 facturas, 14 líneas y 12 egresos', null,
  $$select (select count(*) from public.servicios) = 6 and (select count(*) from public.contratos) = 2
      and (select count(*) from public.proyectos) = 4 and (select count(*) from public.facturas) = 8
      and (select count(*) from public.factura_lineas) = 14 and (select count(*) from public.egresos) = 12$$);
select pg_temp.afirmar('MM5c. Cuadre: 36 controles y todos los bloqueantes en «cuadra» con diferencia 0', null,
  $$select count(*) = 36 and bool_and(estado = 'cuadra' and diferencia = 0) filter (where bloqueante)
      from interno.cuadre_migracion()$$);
select pg_temp.afirmar('MM5d. clientes_n y categorias_n cuadran (los maestros reutilizados cuentan como migrados)', null,
  $$select count(*) = 2 and bool_and(estado = 'cuadra' and diferencia = 0)
      from interno.cuadre_migracion() where clave in ('clientes_n', 'categorias_n')$$);
select pg_temp.afirmar('MM5e. Los 12 egresos tienen proveedor_id y se enlazan 11 proveedores distintos', null,
  $$select count(*) = 12 and count(proveedor_id) = 12 and count(distinct proveedor_id) = 11
      from public.egresos where origen = 'historico'$$);
select pg_temp.afirmar('MM5f. La factura de «EPSILON INDUSTRIAL» apunta al cliente cargado en MM2 (mismo id) y no hay otro con ese nombre', null,
  $$select pg_temp.cid('EPSILON INDUSTRIAL') = (select v from memo where k = 'cliente_epsilon')
      and (select count(*) from public.clientes where nombre_norm = interno.normalizar('EPSILON INDUSTRIAL')) = 1
      and (select count(*) from public.facturas where cliente_id = (select v from memo where k = 'cliente_epsilon')) = 1$$);
select pg_temp.afirmar('MM5g. La bitácora «Migrar histórico» anota maestros_existentes con existian = esperado en las 4 tablas', null,
  $$select count(*) = 4 and bool_and((e.v ->> 'existian')::int = (e.v ->> 'esperado')::int and (e.v ->> 'existian')::int > 0)
      from public.bitacora b, jsonb_each(b.datos -> 'maestros_existentes') e (k, v)
     where b.accion = 'Migrar histórico' and b.origen = 'migracion'$$);

-- ---------- MM6: maestros después de la completa ----------
\i supabase/tests/fixtures/migracion_maestros_muestra.sql
\set ON_ERROR_STOP off
select pg_temp.afirmar('MM6a. Cargar maestros después de la carga completa no falla (no comprueba YA_MIGRADO) y no inserta nada', null,
  $$select pg_temp.conteo_maestros() = '5|1|6|11'
      and (select count(*) = 4 and bool_and((e.v ->> 'insertados')::int = 0)
             from public.bitacora b, jsonb_each(b.datos -> 'conteo') e (k, v) where b.id = pg_temp.ultima_migrar_maestros())
      and (select count(*) from public.facturas where origen = 'historico') = 8
      and (select count(*) from public.egresos where origen = 'historico') = 12$$);

-- ---------- MM7: comprobación 0a (copia del bloque del SQL generado, con la tabla renombrada) ----------
select pg_temp.probar('MM7. Sin la 010, el paso 0 da FALTA_MIGRACION_010', null,
  $mm7$alter table public.proveedores rename to proveedores_010;
do $mig$
begin
  if to_regclass('public.proveedores') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'egresos' and column_name = 'proveedor_id') then
    raise exception 'FALTA_MIGRACION_010' using errcode = 'P0001',
      detail = 'Aplique la migración 010 (proveedores) antes de cargar el histórico.';
  end if;
end
$mig$$mm7$, 'FALTA_MIGRACION_010');
select pg_temp.afirmar('MM7b. Con la 010 aplicada el paso 0 pasa (la tabla sigue existiendo tras el intento deshecho)', null,
  $$select to_regclass('public.proveedores') is not null$$);

-- ---------- MM8: reversión ----------
\i supabase/tests/fixtures/revertir_migracion.sql
\set ON_ERROR_STOP off
select pg_temp.afirmar('MM8a. Tras revertir: 0 clientes, alias, subcategorías y proveedores migrados; 0 histórico; migrado_hasta nulo', null,
  $$select pg_temp.conteo_maestros() = '0|0|0|0'
      and (select count(*) from public.facturas) = 0 and (select count(*) from public.egresos) = 0
      and (select count(*) from public.migracion_controles) = 0
      and (select migrado_hasta from public.parametros where id = 1) is null$$);
select pg_temp.afirmar('MM8b. La bitácora conserva sus filas (4 «Migrar maestros» de MM2, MM3, MM4 y MM6) y deja 1 «Revertir migración»', null,
  $$select (select count(*) = 1 from public.bitacora where accion = 'Revertir migración')
      and (select count(*) = 4 from public.bitacora where accion = 'Migrar maestros' and origen = 'migracion')$$);

-- ---------- MM9: choque con un cliente creado en la app (DP-8) ----------
set sifi.migracion = 'on';
insert into public.clientes (nombre) values ('Beta Comercial');
reset sifi.migracion;
\i supabase/tests/fixtures/migracion_maestros_muestra.sql
\set ON_ERROR_STOP off
select pg_temp.afirmar('MM9a. La carga de maestros no falla con un cliente de la app del mismo nombre: lo reutiliza (sigue sin migrar), crea los otros 4 clientes y anota el campo migrado', null,
  $$select (select count(*) = 1 and bool_and(not migrado) from public.clientes where nombre = 'Beta Comercial')
      and (select count(*) from public.clientes) = 5 and (select count(*) from public.clientes where migrado) = 4
      and (select (datos -> 'conteo' -> 'clientes' ->> 'existian')::int = 1 and (datos -> 'conteo' -> 'clientes' ->> 'insertados')::int = 4
            from public.bitacora where id = pg_temp.ultima_migrar_maestros())
      and (select count(*) = 1
             from public.bitacora b, jsonb_array_elements(b.datos -> 'conservados_con_diferencias') d
            where b.id = pg_temp.ultima_migrar_maestros() and d ->> 'tabla' = 'clientes'
              and interno.normalizar(d ->> 'clave') = interno.normalizar('Beta Comercial') and d ->> 'campo' = 'migrado')$$);
-- La carga completa corre en un psql hijo con la misma base: ON_ERROR_STOP del script lo hace salir con código distinto de 0.
\set salida_ruta `mktemp`
\setenv HUMO_SALIDA :salida_ruta
\setenv HUMO_BASE :DBNAME
\set codigo_mm9 `psql -X -q -d "$HUMO_BASE" -f supabase/tests/fixtures/migracion_muestra.sql >"$HUMO_SALIDA" 2>&1; echo $?`
\set choque_mm9 `(grep -c CHOQUE_DE_MAESTROS "$HUMO_SALIDA" || true)`
\! rm -f "$HUMO_SALIDA"
insert into memo values ('codigo_mm9', :codigo_mm9), ('choque_mm9', :choque_mm9);
select pg_temp.afirmar('MM9b. La carga completa aborta (psql sale con código distinto de 0) con CHOQUE_DE_MAESTROS', null,
  $$select (select v <> 0 from memo where k = 'codigo_mm9') and (select v > 0 from memo where k = 'choque_mm9')$$);
select pg_temp.afirmar('MM9c. No se cargó nada del histórico: 0 facturas, 0 egresos, 0 controles, migrado_hasta nulo; los maestros siguen igual', null,
  $$select (select count(*) from public.facturas) = 0 and (select count(*) from public.egresos) = 0
      and (select count(*) from public.migracion_controles) = 0
      and (select migrado_hasta from public.parametros where id = 1) is null
      and pg_temp.conteo_maestros() = '5|1|6|11'$$);

-- ---------- MM10: maestro migrado que ya no está en el Excel (DP-9) ----------
-- Se limpia lo migrado con revertir.sql y se borra el cliente de la app; luego se cargan los maestros desde cero.
\i supabase/tests/fixtures/revertir_migracion.sql
\set ON_ERROR_STOP off
set sifi.migracion = 'on';
delete from public.clientes where nombre = 'Beta Comercial';
reset sifi.migracion;
select pg_temp.afirmar('MM10a. Base limpia de maestros antes del caso', null, $$select pg_temp.conteo_maestros() = '0|0|0|0'$$);
\i supabase/tests/fixtures/migracion_maestros_muestra.sql
\set ON_ERROR_STOP off
set sifi.migracion = 'on';
update public.clientes set nombre = 'Delta Tech Renombrado' where nombre = 'Delta Tech';
reset sifi.migracion;
select pg_temp.afirmar('MM10b. Maestros cargados y «Delta Tech» renombrado en la app (sigue migrado)', null,
  $$select pg_temp.conteo_maestros() = '5|1|6|11'
      and (select count(*) = 1 and bool_and(migrado) from public.clientes where nombre = 'Delta Tech Renombrado')$$);
\set salida_ruta `mktemp`
\setenv HUMO_SALIDA :salida_ruta
\set codigo_mm10 `psql -X -q -d "$HUMO_BASE" -f supabase/tests/fixtures/migracion_muestra.sql >"$HUMO_SALIDA" 2>&1; echo $?`
\set fuera_mm10 `(grep -c MAESTROS_MIGRADOS_FUERA_DEL_EXCEL "$HUMO_SALIDA" || true)`
\set choque_mm10 `(grep -c CHOQUE_DE_MAESTROS "$HUMO_SALIDA" || true)`
\! rm -f "$HUMO_SALIDA"
insert into memo values ('codigo_mm10', :codigo_mm10), ('fuera_mm10', :fuera_mm10), ('choque_mm10', :choque_mm10);
select pg_temp.afirmar('MM10c. La carga completa aborta con MAESTROS_MIGRADOS_FUERA_DEL_EXCEL (y no con CHOQUE_DE_MAESTROS)', null,
  $$select (select v <> 0 from memo where k = 'codigo_mm10') and (select v > 0 from memo where k = 'fuera_mm10')
      and (select v = 0 from memo where k = 'choque_mm10')$$);
select pg_temp.afirmar('MM10d. No se cargó nada del histórico y los maestros siguen igual', null,
  $$select (select count(*) from public.facturas) = 0 and (select count(*) from public.egresos) = 0
      and (select count(*) from public.migracion_controles) = 0
      and (select migrado_hasta from public.parametros where id = 1) is null
      and pg_temp.conteo_maestros() = '5|1|6|11'$$);

\o
\pset footer off
select n, case when ok then '✅' else '❌' end as r, caso, case when ok then '' else obtenido end as detalle from resultados order by n;
select count(*) filter (where ok) || ' de ' || count(*) || ' ✅' as resumen from resultados;
