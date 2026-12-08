-- Prueba del RELLENO de la migración 010 (HU-06.4, caso P1): egresos que ya existían con el proveedor como texto.
-- Se ejecuta sobre una BASE NUEVA con stub_supabase.sql + 001 a 009 aplicadas (SIN la 010), desde la RAÍZ del
-- repositorio (usa \i con ruta relativa y lanza un psql hijo con las variables PG* y DBNAME de esta sesión):
--   psql -d <base> -f supabase/tests/humo_proveedores_relleno.sql
-- Siembra egresos de texto «CDW» y «cdw » (mes abierto) e «Insight» (mes CERRADO), prueba primero que un texto
-- inválido aborta la 010 sin dejar nada a medias, y después aplica la 010 y comprueba el relleno.
-- Todos los casos deben dar ✅.
\set QUIET on
\pset tuples_only off
-- ---------- Semilla, como el script de migración ----------
set sifi.migracion = 'on';
insert into categorias_gasto (categoria, subcategoria, naturaleza, grupo, activo) values
  ('Gastos de Proyectos','Hardware','directo','hardware_materiales',true);
insert into egresos (fecha, proveedor, monto, subcategoria_id, estado, origen, aprobado_en) values
  ('2026-11-03', 'CDW',     100, 1, 'aprobado', 'sistema', now()),
  ('2026-11-04', 'cdw ',    200, 1, 'aprobado', 'sistema', now()),
  ('2026-09-05', 'Insight',  80, 1, 'aprobado', 'sistema', now());
insert into periodos (mes, estado, cerrado_en, justificacion) values
  ('2026-09-01','cerrado',now(),'Migración QuickBooks'),('2026-11-01','abierto',null,null);
-- Un egreso con un proveedor de 1 carácter (el check de 001 solo pide que no esté vacío): debe abortar la 010.
insert into egresos (fecha, proveedor, monto, subcategoria_id, estado, origen, aprobado_en) values
  ('2026-11-05', 'X', 5, 1, 'aprobado', 'sistema', now());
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

-- Devuelve el DETAIL del error que produce la sentencia (como el usuario indicado).

\o /dev/null
-- ---------- Intento 1: la 010 aborta con PROVEEDOR_TEXTO_INVALIDO y no deja nada a medias ----------
\setenv HUMO_BASE :DBNAME
\set codigo_010_mala `psql -X -q -d "$HUMO_BASE" -v ON_ERROR_STOP=1 -f supabase/migrations/20261207120000_proveedores.sql >/dev/null 2>&1; echo $?`
select pg_temp.afirmar('P1a. Con un proveedor de 1 carácter la 010 aborta (psql sale con error)', null, 'select ' || :codigo_010_mala || ' <> 0');
select pg_temp.afirmar('P1b. El aborto no dejó nada: sin tabla proveedores, sin columna proveedor_id, trigger habilitado, egresos intactos', null,
  $$select to_regclass('public.proveedores') is null
      and not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'egresos' and column_name = 'proveedor_id')
      and (select tgenabled = 'O' from pg_trigger where tgname = 'egresos_mes_abierto' and tgrelid = 'public.egresos'::regclass)
      and to_regclass('public.egresos_dup_idx') is not null
      and (select count(*) from egresos) = 4$$);
-- Se corrige el egreso a mano, como indica el mensaje, y se aplica la 010 de verdad.
set sifi.migracion = 'on';
delete from egresos where proveedor = 'X';
reset sifi.migracion;
\i supabase/migrations/20261207120000_proveedores.sql
\o

\o /dev/null
-- ---------- P1. Relleno ----------
select pg_temp.afirmar('P1c. Hay 2 proveedores (CDW e Insight), con la grafía del egreso más antiguo y migrado = false', null,
  $$select (select count(*) from proveedores) = 2
      and exists (select 1 from proveedores where nombre = 'CDW' and codigo = 'PRV-0001' and not migrado and activo)
      and exists (select 1 from proveedores where nombre = 'Insight' and codigo = 'PRV-0002' and not migrado and activo)$$);
select pg_temp.afirmar('P1d. Todos los egresos tienen proveedor_id, incluido el del mes cerrado', null,
  $$select (select count(*) from egresos where proveedor_id is null) = 0
      and (select count(*) from egresos) = 3
      and (select count(*) from egresos e join proveedores p on p.id = e.proveedor_id where p.nombre = 'CDW') = 2
      and (select p.nombre from egresos e join proveedores p on p.id = e.proveedor_id where e.fecha = '2026-09-05') = 'Insight'$$);
select pg_temp.afirmar('P1e. El texto original de los egresos no cambió', null,
  $$select (select count(*) from egresos where proveedor in ('CDW', 'cdw ', 'Insight')) = 3$$);
select pg_temp.afirmar('P1f. El trigger egresos_mes_abierto vuelve a estar habilitado', null,
  $$select tgenabled = 'O' from pg_trigger where tgname = 'egresos_mes_abierto' and tgrelid = 'public.egresos'::regclass$$);
select pg_temp.afirmar('P1g. Hay 2 «Crear proveedor» en la bitácora, con origen migración y sin usuario', null,
  $$select (select count(*) from bitacora where accion = 'Crear proveedor' and origen = 'migracion' and usuario_id is null) = 2
      and (select count(*) from bitacora where accion = 'Crear proveedor') = 2$$);
select pg_temp.afirmar('P1h. proveedor_id quedó not null, y egresos_dup_idx fue reemplazado por egresos_proveedor_idx', null,
  $$select (select is_nullable = 'NO' from information_schema.columns where table_schema = 'public' and table_name = 'egresos' and column_name = 'proveedor_id')
      and to_regclass('public.egresos_proveedor_idx') is not null and to_regclass('public.egresos_dup_idx') is null$$);
select pg_temp.afirmar('P1i. El egreso del mes cerrado sigue en su sitio', null,
  $$select exists (select 1 from egresos where fecha = '2026-09-05')$$);
select pg_temp.probar('P1j. Con el trigger de nuevo activo, insertar en el mes cerrado da MES_CERRADO', null,
  $$insert into egresos (fecha, proveedor, proveedor_id, monto, subcategoria_id, estado, origen, aprobado_en) values ('2026-09-06', 'Insight', 2, 5, 1, 'aprobado', 'sistema', now())$$, 'MES_CERRADO');
select pg_temp.afirmar('P1k. La sesión de la 010 no dejó sifi.migracion activo (set local)', null,
  $$select coalesce(current_setting('sifi.migracion', true), '') <> 'on'$$);

\o
\pset footer off
select n, case when ok then '✅' else '❌' end as r, caso, case when ok then '' else obtenido end as detalle from resultados order by n;
select count(*) filter (where ok) || ' de ' || count(*) || ' ✅' as resumen from resultados;
