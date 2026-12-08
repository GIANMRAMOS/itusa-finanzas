-- Pruebas de humo de la migración 010 (maestro de proveedores, HU-06.4): tabla, RLS, grants por columna, bitácora,
-- registrar_egreso con proveedor_id, errores PROVEEDOR_*, vistas, mes cerrado y permisos.
-- Se ejecuta sobre una BASE NUEVA con stub_supabase.sql + 001 a 010 aplicadas, desde la raíz del repositorio.
-- Todos los casos deben dar ✅:
--   psql -d <base> -f supabase/tests/humo_proveedores.sql
-- El relleno de la 010 sobre egresos existentes se prueba aparte (humo_proveedores_relleno.sql, base 001 a 009).
-- El rollback (P16) se prueba aparte: aplicar supabase/rollback/20261207120000_proveedores.down.sql, comprobar que
-- no existen proveedores ni egresos.proveedor_id, que egresos conserva sus filas y su texto proveedor, que
-- v_egresos_listado vuelve a sus columnas de la 004, y reaplicar la 010 sin errores.
-- Los humos 001 a 009 NO se corren sobre la 010: sus semillas insertan egresos sin proveedor_id.
\set QUIET on
\pset tuples_only off
-- ---------- Datos semilla (usuarios, categorías); los proveedores se crean durante las pruebas ----------
set sifi.migracion = 'on';
insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-00000000000b'),('00000000-0000-0000-0000-00000000000c'),
  ('00000000-0000-0000-0000-00000000000d'),('00000000-0000-0000-0000-00000000000f');
insert into perfiles (id, nombre) values
  ('00000000-0000-0000-0000-00000000000a','Admin'),('00000000-0000-0000-0000-00000000000b','Analista'),
  ('00000000-0000-0000-0000-00000000000c','Maestros'),('00000000-0000-0000-0000-00000000000d','Inactivo'),
  ('00000000-0000-0000-0000-00000000000f','Aprobador');
insert into usuario_roles (usuario_id, rol) values
  ('00000000-0000-0000-0000-00000000000a','admin'),('00000000-0000-0000-0000-00000000000b','analista'),
  ('00000000-0000-0000-0000-00000000000c','maestros'),('00000000-0000-0000-0000-00000000000d','analista'),
  ('00000000-0000-0000-0000-00000000000f','aprobador');
update perfiles set activo = false where nombre = 'Inactivo';
insert into categorias_gasto (categoria, subcategoria, naturaleza, grupo, activo) values
  ('Gastos de Proyectos','Hardware','directo','hardware_materiales',true),
  ('Gastos Administrativos','Telefonía e internet','general',null,true);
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

\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''
\set C '''00000000-0000-0000-0000-00000000000c'''
\set I '''00000000-0000-0000-0000-00000000000d'''
\set P '''00000000-0000-0000-0000-00000000000f'''

-- Id de un proveedor por nombre exacto, y datos válidos de egreso con el proveedor elegido ("sobre" se mezcla encima).
create function pg_temp.pid(nom text) returns bigint language sql as $f$
  select id from public.proveedores where nombre = nom $f$;
create function pg_temp.e(nom text, sobre text default '{}') returns jsonb language sql as $f$
  select ('{"fecha":"2026-11-20","descripcion":"Compra","monto":"100","devolucion":false,"subcategoria_id":1,"categoria":"Gastos de Proyectos"}'::jsonb
          || jsonb_build_object('proveedor_id', pg_temp.pid(nom)) || sobre::jsonb) $f$;
grant execute on function pg_temp.pid(text), pg_temp.e(text, text) to public;

\o /dev/null
-- P2. Objetos
select pg_temp.afirmar('P2a. proveedores tiene RLS y proveedor_id es not null', null,
  $$select (select relrowsecurity from pg_class where oid = 'public.proveedores'::regclass)
      and (select is_nullable = 'NO' from information_schema.columns where table_schema = 'public' and table_name = 'egresos' and column_name = 'proveedor_id')$$);
select pg_temp.afirmar('P2b. Existe egresos_proveedor_idx y ya no existe egresos_dup_idx', null,
  $$select to_regclass('public.egresos_proveedor_idx') is not null and to_regclass('public.egresos_dup_idx') is null$$);
-- La 011 agrega después las columnas de anulación: se exige que las 4 de proveedores
-- vayan juntas y en orden, detrás de las originales, no que sean las últimas.
select pg_temp.afirmar('P2c. Existe v_proveedores y v_egresos_listado trae las 4 columnas nuevas juntas y en orden tras las originales (proveedor sigue en la posición 5)', null,
  $$select to_regclass('public.v_proveedores') is not null
      and (select array_agg(ordinal_position::int order by ordinal_position) from information_schema.columns
            where table_schema = 'public' and table_name = 'v_egresos_listado'
              and column_name in ('proveedor_id', 'proveedor_codigo', 'proveedor_activo', 'proveedor_original'))
          = (select array_agg(n order by n)
               from (select ordinal_position::int pos from information_schema.columns
                      where table_schema = 'public' and table_name = 'v_egresos_listado' and column_name = 'proveedor_id') p,
                    generate_series(p.pos, p.pos + 3) n)
      and (select array_agg(column_name::text order by ordinal_position) from information_schema.columns
            where table_schema = 'public' and table_name = 'v_egresos_listado'
              and column_name in ('proveedor_id', 'proveedor_codigo', 'proveedor_activo', 'proveedor_original'))
          = array['proveedor_id', 'proveedor_codigo', 'proveedor_activo', 'proveedor_original']
      and (select max(ordinal_position) from information_schema.columns
            where table_schema = 'public' and table_name = 'v_egresos_listado'
              and column_name not in ('proveedor_id', 'proveedor_codigo', 'proveedor_activo', 'proveedor_original',
                                      'motivo_anulacion', 'anulado_en', 'anulado_por', 'anulado_por_nombre'))
          < (select ordinal_position from information_schema.columns
              where table_schema = 'public' and table_name = 'v_egresos_listado' and column_name = 'proveedor_id')
      and (select column_name from information_schema.columns where table_schema = 'public' and table_name = 'v_egresos_listado' and ordinal_position = 5) = 'proveedor'$$);
select pg_temp.afirmar('P2d. v_egresos no cambió (no tiene proveedor_id)', null,
  $$select not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'v_egresos' and column_name = 'proveedor_id')$$);
select pg_temp.afirmar('P2e. Trigger egresos_mes_abierto habilitado y proveedores_bitacora presente', null,
  $$select (select tgenabled = 'O' from pg_trigger where tgname = 'egresos_mes_abierto' and tgrelid = 'public.egresos'::regclass)
      and exists (select 1 from pg_trigger where tgname = 'proveedores_bitacora' and tgrelid = 'public.proveedores'::regclass)$$);

-- P3. Esc. 1 (CP-06.4.1): el administrador de maestros crea un proveedor
select pg_temp.probar('P3a. Maestros inserta «CDW Corporation»', :C, $$insert into proveedores (nombre) values ('CDW Corporation')$$, 'OK');
select pg_temp.afirmar('P3b. Queda con código PRV-0001, activo, no migrado', null,
  $$select codigo = 'PRV-0001' and activo and not migrado and nombre_norm = 'cdw corporation' from proveedores where nombre = 'CDW Corporation'$$);
select pg_temp.afirmar('P3c. Bitácora «Crear proveedor» con registro PRV-0001, usuario Maestros y origen app', null,
  $$select exists (select 1 from bitacora b where b.accion = 'Crear proveedor' and b.entidad = 'proveedores' and b.registro = 'PRV-0001'
      and b.usuario_id = '00000000-0000-0000-0000-00000000000c' and b.origen = 'app')$$);
select pg_temp.probar('P3d. No se puede dar el código en el alta (columna generada)', :C, $$insert into proveedores (codigo, nombre) values ('PRV-0099', 'Con código')$$, 'column "codigo"');

-- P4. Esc. 2 (BD): largo del nombre
select pg_temp.probar('P4a. 101 caracteres: proveedores_nombre_largo', :C, $$insert into proveedores (nombre) values (repeat('x', 101))$$, 'proveedores_nombre_largo');
select pg_temp.probar('P4b. 1 carácter: proveedores_nombre_largo', :C, $$insert into proveedores (nombre) values ('A')$$, 'proveedores_nombre_largo');
select pg_temp.probar('P4c. Solo espacios: proveedores_nombre_largo', :C, $$insert into proveedores (nombre) values ('    ')$$, 'proveedores_nombre_largo');
select pg_temp.probar('P4d. 100 caracteres: OK', :C, $$insert into proveedores (nombre) values (repeat('y', 100))$$, 'OK');
select pg_temp.probar('P4e. Un migrado puede pasar de 100 (D34), como dueño', null, $$set local sifi.migracion = 'on'; insert into proveedores (nombre, migrado) values (repeat('z', 150), true)$$, 'OK');

-- P5. Esc. 3 (CP-06.4.5): nombre repetido tras normalizar
select pg_temp.probar('P5a. «cdw  corporation» (dobles espacios): proveedores_nombre_unico', :C, $$insert into proveedores (nombre) values ('cdw  corporation')$$, 'proveedores_nombre_unico');
select pg_temp.probar('P5b. «CDW CORPORATIÓN» (tilde y mayúsculas): proveedores_nombre_unico', :C, $$insert into proveedores (nombre) values ('CDW CORPORATIÓN')$$, 'proveedores_nombre_unico');
select pg_temp.probar('P5c. «CDW, Inc» y «CDW Inc» son distintos (H-P1)', :C, $$insert into proveedores (nombre) values ('CDW, Inc'), ('CDW Inc')$$, 'OK');

-- P6. Esc. 4 (CP-06.4.6): editar y desactivar
select pg_temp.probar('P6a. Maestros crea «Prov Edit»', :C, $$insert into proveedores (nombre) values ('Prov Edit')$$, 'OK');
select pg_temp.probar('P6b. Cambia el nombre', :C, $$update proveedores set nombre = 'Prov Editado' where nombre = 'Prov Edit'$$, 'OK');
select pg_temp.probar('P6c. Lo desactiva', :C, $$update proveedores set activo = false where nombre = 'Prov Editado'$$, 'OK');
select pg_temp.afirmar('P6d. 2 entradas «Modificar proveedor»; la de desactivar trae activo true → false', null,
  $$select (select count(*) from bitacora b join proveedores p on p.codigo = b.registro where b.accion = 'Modificar proveedor' and p.nombre = 'Prov Editado') = 2
      and exists (select 1 from bitacora b join proveedores p on p.codigo = b.registro
                   where b.accion = 'Modificar proveedor' and p.nombre = 'Prov Editado'
                     and b.datos -> 'activo' = '{"antes": true, "despues": false}'::jsonb)$$);
select pg_temp.probar('P6e. update codigo: rechazado (columna generada, fuera del grant)', :C, $$update proveedores set codigo = 'PRV-0500' where nombre = 'Prov Editado'$$, 'column "codigo"');
select pg_temp.afirmar('P6e2. Grants por columna: authenticated solo escribe nombre (y activo al editar)', null,
  $$select has_column_privilege('authenticated', 'public.proveedores', 'nombre', 'insert')
      and has_column_privilege('authenticated', 'public.proveedores', 'activo', 'update')
      and not has_column_privilege('authenticated', 'public.proveedores', 'activo', 'insert')
      and not has_column_privilege('authenticated', 'public.proveedores', 'codigo', 'update')
      and not has_column_privilege('authenticated', 'public.proveedores', 'migrado', 'update')
      and not has_column_privilege('authenticated', 'public.proveedores', 'migrado', 'insert')
      and not has_table_privilege('authenticated', 'public.proveedores', 'delete')$$);
select pg_temp.probar('P6f. update migrado: permission denied', :C, $$update proveedores set migrado = true where nombre = 'Prov Editado'$$, 'permission denied');
select pg_temp.probar('P6g. delete: permission denied', :C, $$delete from proveedores where nombre = 'Prov Editado'$$, 'permission denied');
select pg_temp.probar('P6h. update nombre a uno existente: proveedores_nombre_unico', :C, $$update proveedores set nombre = 'cdw corporation' where nombre = 'Prov Editado'$$, 'proveedores_nombre_unico');

-- P7. Roles
select pg_temp.probar('P7a. Analista no inserta (RLS)', :B, $$insert into proveedores (nombre) values ('Del analista')$$, 'row-level security');
select pg_temp.afirmar('P7b. Analista no actualiza: 0 filas', :B,
  $$with u as (update proveedores set activo = false where nombre = 'CDW Corporation' returning 1) select (select count(*) from u) = 0$$);
select pg_temp.afirmar('P7c. CDW Corporation sigue activo', null, $$select activo from proveedores where nombre = 'CDW Corporation'$$);
select pg_temp.afirmar('P7d. Usuario inactivo ve 0 filas en proveedores y en v_proveedores', :I,
  $$select (select count(*) from proveedores) = 0 and (select count(*) from v_proveedores) = 0$$);
select pg_temp.afirmar('P7e. El analista sí lee el maestro', :B, $$select (select count(*) from v_proveedores) >= 1$$);
select pg_temp.probar('P7f. Anon no lee proveedores', null, $$set local role anon; select 1 from proveedores$$, 'permission denied');
select pg_temp.probar('P7g. Anon no lee v_proveedores', null, $$set local role anon; select 1 from v_proveedores$$, 'permission denied');
select pg_temp.probar('P7h. Anon no inserta', null, $$set local role anon; insert into proveedores (nombre) values ('Anon')$$, 'permission denied');

-- Sembrado (como dueño, antes de cerrar septiembre): un egreso de septiembre con proveedor «Insight»
set sifi.migracion = 'on';
insert into proveedores (nombre) values ('Insight'), ('Old Vendor Inc'), ('Rename Prov'), ('Pend Prov'), ('Sin Egresos');
insert into egresos (fecha, proveedor, proveedor_id, monto, subcategoria_id, estado, origen, aprobado_en)
values ('2026-09-05', 'Insight', pg_temp.pid('Insight'), 80, 1, 'aprobado', 'sistema', now());
insert into periodos (mes, estado, cerrado_en, justificacion) values
  ('2026-09-01','cerrado',now(),'Migración QuickBooks'),('2026-11-01','abierto',null,null);
reset sifi.migracion;

-- P8. Esc. 8 (CP-06.4.11): la RPC exige un proveedor del maestro
select pg_temp.probar('P8a. Sin proveedor_id: PROVEEDOR_REQUERIDO', :B,
  $$select public.registrar_egreso('{"fecha":"2026-11-20","monto":"100","subcategoria_id":1}'::jsonb, '{"modo":"ninguno"}')$$, 'PROVEEDOR_REQUERIDO');
select pg_temp.probar('P8b. Id inexistente: PROVEEDOR_NO_EXISTE', :B,
  $$select public.registrar_egreso(pg_temp.e('CDW Corporation', '{"proveedor_id":999999}'), '{"modo":"ninguno"}')$$, 'PROVEEDOR_NO_EXISTE');
select pg_temp.probar('P8c. Formato antiguo {"proveedor":"Texto libre"}: PROVEEDOR_REQUERIDO', :B,
  $$select public.registrar_egreso('{"fecha":"2026-11-20","proveedor":"Texto libre","monto":"100","subcategoria_id":1}'::jsonb, '{"modo":"ninguno"}')$$, 'PROVEEDOR_REQUERIDO');
select pg_temp.probar('P8d. proveedor_id no numérico: PROVEEDOR_REQUERIDO', :B,
  $$select public.registrar_egreso(pg_temp.e('CDW Corporation', '{"proveedor_id":"abc"}'), '{"modo":"ninguno"}')$$, 'PROVEEDOR_REQUERIDO');
select pg_temp.afirmar('P8e. Los intentos fallidos no dejaron egresos', null, $$select count(*) = 1 from egresos$$);

-- P10. Camino feliz de la RPC (antes que P9, para que CDW Corporation tenga un solo egreso)
select pg_temp.probar('P10a. Analista registra con un proveedor activo', :B,
  $$select public.registrar_egreso(pg_temp.e('CDW Corporation', '{"descripcion":"p10"}'), '{"modo":"ninguno"}')$$, 'OK');
select pg_temp.afirmar('P10b. El egreso tiene proveedor_id y proveedor igual al nombre del maestro', null,
  $$select proveedor_id = pg_temp.pid('CDW Corporation') and proveedor = 'CDW Corporation' and estado = 'aprobado'
      from egresos where descripcion = 'p10'$$);
select pg_temp.afirmar('P10c. Bitácora «Registrar egreso»: detalle con el nombre y datos con proveedor_codigo', null,
  $$select exists (select 1 from bitacora b join egresos e on e.codigo = b.registro
      where b.accion = 'Registrar egreso' and e.descripcion = 'p10' and b.detalle = 'CDW Corporation $100.00 · aprobado'
        and b.datos ->> 'proveedor_codigo' = 'PRV-0001')$$);
select pg_temp.afirmar('P10d. El listado muestra proveedor, código, activo y texto original', :B,
  $$select proveedor = 'CDW Corporation' and proveedor_codigo = 'PRV-0001' and proveedor_activo and proveedor_original = 'CDW Corporation'
      and proveedor_id = pg_temp.pid('CDW Corporation') from v_egresos_listado where descripcion = 'p10'$$);
select pg_temp.probar('P10e. Un egreso sin proveedor_id (dueño): not null', null,
  $$insert into egresos (fecha, proveedor, monto, subcategoria_id, estado, origen, aprobado_en) values ('2026-11-21', 'X', 1, 1, 'aprobado', 'sistema', now())$$, 'proveedor_id');

-- P9. Esc. 9 (CP-06.4.12): proveedor desactivado
select pg_temp.probar('P9a. Analista registra un egreso de Old Vendor Inc (aún activo)', :B,
  $$select public.registrar_egreso(pg_temp.e('Old Vendor Inc', '{"descripcion":"p9"}'), '{"modo":"ninguno"}')$$, 'OK');
select pg_temp.probar('P9b. Maestros desactiva Old Vendor Inc', :C, $$update proveedores set activo = false where nombre = 'Old Vendor Inc'$$, 'OK');
select pg_temp.probar('P9c. Registrar con el desactivado: PROVEEDOR_INACTIVO', :B,
  $$select public.registrar_egreso(pg_temp.e('Old Vendor Inc'), '{"modo":"ninguno"}')$$, 'PROVEEDOR_INACTIVO');
select pg_temp.afirmar('P9d. El egreso anterior sigue en el listado con su nombre y proveedor_activo = false', :B,
  $$select proveedor = 'Old Vendor Inc' and not proveedor_activo from v_egresos_listado where descripcion = 'p9'$$);

-- P11. D-2: renombrar el proveedor no toca egresos.proveedor
select pg_temp.probar('P11a. Egreso de Rename Prov', :B,
  $$select public.registrar_egreso(pg_temp.e('Rename Prov', '{"descripcion":"p11"}'), '{"modo":"ninguno"}')$$, 'OK');
select pg_temp.probar('P11b. Maestros renombra a «Rename Prov SA»', :C, $$update proveedores set nombre = 'Rename Prov SA' where nombre = 'Rename Prov'$$, 'OK');
select pg_temp.afirmar('P11c. El listado muestra el nombre nuevo y proveedor_original el anterior', :B,
  $$select proveedor = 'Rename Prov SA' and proveedor_original = 'Rename Prov' from v_egresos_listado where descripcion = 'p11'$$);
select pg_temp.afirmar('P11d. egresos.proveedor no cambió', null, $$select proveedor = 'Rename Prov' from egresos where descripcion = 'p11'$$);

-- P12. Mes cerrado
select pg_temp.probar('P12a. Renombrar un proveedor con egresos en mes cerrado: OK', :C, $$update proveedores set nombre = 'Insight Corp' where nombre = 'Insight'$$, 'OK');
select pg_temp.probar('P12b. Desactivarlo: OK', :C, $$update proveedores set activo = false where nombre = 'Insight Corp'$$, 'OK');
select pg_temp.afirmar('P12c. El egreso de septiembre muestra el nombre nuevo y conserva el original', :B,
  $$select proveedor = 'Insight Corp' and proveedor_original = 'Insight' and not proveedor_activo from v_egresos_listado where mes = '2026-09-01'$$);
select pg_temp.probar('P12d. Insertar un egreso en el mes cerrado (dueño): MES_CERRADO', null,
  $$insert into egresos (fecha, proveedor, proveedor_id, monto, subcategoria_id, estado, origen, aprobado_en)
    values ('2026-09-06', 'Insight', pg_temp.pid('Insight Corp'), 5, 1, 'aprobado', 'sistema', now())$$, 'MES_CERRADO');
select pg_temp.probar('P12e. Cambiar proveedor_id de un egreso de mes cerrado (dueño): MES_CERRADO', null,
  $$update egresos set proveedor_id = pg_temp.pid('Sin Egresos') where fecha = '2026-09-05'$$, 'MES_CERRADO');
select pg_temp.probar('P12f. registrar_egreso con fecha en mes cerrado: MES_CERRADO', :B,
  $$select public.registrar_egreso(pg_temp.e('CDW Corporation', '{"fecha":"2026-09-10"}'), '{"modo":"ninguno"}')$$, 'MES_CERRADO');

-- P13. Aprobación sin cambios
select pg_temp.probar('P13a. Analista registra 1200 y 1300 de Pend Prov (pendientes)', :B,
  $$select public.registrar_egreso(pg_temp.e('Pend Prov', '{"descripcion":"p13a","monto":"1200"}'), '{"modo":"ninguno"}'),
           public.registrar_egreso(pg_temp.e('Pend Prov', '{"descripcion":"p13b","monto":"1300"}'), '{"modo":"ninguno"}')$$, 'OK');
select pg_temp.probar('P13b. Se desactiva Pend Prov', :C, $$update proveedores set activo = false where nombre = 'Pend Prov'$$, 'OK');
select pg_temp.probar('P13c. Aprobador aprueba el pendiente de un proveedor desactivado', :P,
  $$select public.aprobar_egreso((select id from egresos where descripcion = 'p13a'))$$, 'OK');
select pg_temp.probar('P13d. Aprobador rechaza el otro', :P,
  $$select public.rechazar_egreso((select id from egresos where descripcion = 'p13b'), 'Motivo de prueba')$$, 'OK');
select pg_temp.afirmar('P13e. Quedaron aprobado y rechazado, con su proveedor intacto', null,
  $$select (select estado from egresos where descripcion = 'p13a') = 'aprobado'
      and (select estado from egresos where descripcion = 'p13b') = 'rechazado'
      and (select count(*) from egresos where descripcion in ('p13a', 'p13b') and proveedor_id = pg_temp.pid('Pend Prov')) = 2$$);

-- P14. v_proveedores
select pg_temp.afirmar('P14a. CDW Corporation: 1 egreso y último egreso 2026-11-20', :B,
  $$select egresos_n = 1 and ultimo_egreso = '2026-11-20' from v_proveedores where nombre = 'CDW Corporation'$$);
select pg_temp.afirmar('P14b. Pend Prov: 2 egresos; Sin Egresos: 0 y nulo', :B,
  $$select (select egresos_n from v_proveedores where nombre = 'Pend Prov') = 2
      and (select egresos_n = 0 and ultimo_egreso is null from v_proveedores where nombre = 'Sin Egresos')$$);
select pg_temp.afirmar('P14c. La suma de egresos_n cuadra con el total de egresos', :B,
  $$select (select sum(egresos_n) from v_proveedores) = (select count(*) from egresos)$$);

-- P15. search_path y grants
select pg_temp.afirmar('P15a. registrar_egreso conserva search_path vacío y security definer', null,
  $$select p.prosecdef and 'search_path=""' = any (coalesce(p.proconfig, '{}'))
      from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'registrar_egreso'$$);
select pg_temp.afirmar('P15b. Toda función security definer tiene search_path vacío', null,
  $$select not exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where p.prosecdef and n.nspname in ('public', 'interno')
         and not ('search_path=""' = any (coalesce(p.proconfig, '{}'))))$$);
select pg_temp.probar('P15c. Anon no ejecuta registrar_egreso', null, $$set local role anon; select public.registrar_egreso('{}'::jsonb, '{}'::jsonb)$$, 'permission denied');
select pg_temp.probar('P15d. Anon no lee v_egresos_listado', null, $$set local role anon; select 1 from v_egresos_listado$$, 'permission denied');
select pg_temp.probar('P15e. Authenticated no inserta directo en egresos', :B,
  $$insert into egresos (fecha, proveedor, proveedor_id, monto, subcategoria_id, estado) values ('2026-11-22', 'X', 1, 1, 1, 'aprobado')$$, 'permission denied');
select pg_temp.afirmar('P15f. Las vistas nuevas son security_invoker', null,
  $$select count(*) = 2 and bool_and(coalesce(c.reloptions, '{}') @> array['security_invoker=true'])
      from pg_class c where c.oid in ('public.v_proveedores'::regclass, 'public.v_egresos_listado'::regclass)$$);

-- P17. Código sin truncar desde el id 10,000 (H-P2)
alter table public.proveedores alter column id restart with 9999;
set sifi.migracion = 'on';
insert into proveedores (nombre) values ('Límite A'), ('Límite B');
reset sifi.migracion;
select pg_temp.afirmar('P17. Los ids 9999 y 10000 dan PRV-9999 y PRV-10000 (sin truncar)', null,
  $$select (select codigo from proveedores where nombre = 'Límite A') = 'PRV-9999'
      and (select codigo from proveedores where nombre = 'Límite B') = 'PRV-10000'$$);

\o
\pset footer off
select n, case when ok then '✅' else '❌' end as r, caso, case when ok then '' else obtenido end as detalle from resultados order by n;
select count(*) filter (where ok) || ' de ' || count(*) || ' ✅' as resumen from resultados;
