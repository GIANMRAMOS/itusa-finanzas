-- Matriz rol x acción de la base final (X9): qué rol puede cada RPC y cada escritura con RLS tras la 013 (y la 015 y la 017, que agregan las RPC de cobro y de vínculo de líneas).
-- Se ejecuta sobre base nueva con stub + 001 a 017 aplicadas, desde la raíz del repositorio:
--   psql -d <base> -f supabase/tests/humo_roles_013.sql
-- No repite lo que ya prueba humo_limpieza_alcance.sql (semilla de migración, esquema, rollback). Aquí solo se prueba,
-- con un usuario por cada rol nuevo (admin, finanzas, operaciones, gerencia, consulta), que:
--   1. cada RPC protegida da SIN_PERMISO exactamente a los roles que no figuran en su regla (19 sentencias x 5 roles);
--   2. toda función pública que exige rol en la base está en la tabla de arriba (detecta una RPC nueva sin cobertura);
--   3. las políticas RLS de escritura de los maestros dejan pasar solo a los roles esperados (inserción y edición);
--   4. cerrar mes lo hace finanzas, reabrir solo admin, y contabilizar/revertir un lote de carga lo hace finanzas o admin.
-- La tabla `reglas` es la mitad SQL de la matriz; src/dominio/__tests__/permisosVsSql.spec.ts la compara con permisos.ts.
-- Todos los casos deben dar ✅.
\set QUIET on
\pset tuples_only off

create function pg_temp.hoy() returns date language sql as $f$ select (now() at time zone 'America/New_York')::date $f$;
create function pg_temp.mes(k int) returns date language sql as
  $f$ select (date_trunc('month', pg_temp.hoy()::timestamp) - make_interval(months => k))::date $f$;
create function pg_temp.ym(k int) returns text language sql as $f$ select to_char(pg_temp.mes(k), 'YYYY-MM') $f$;
create function pg_temp.dia(k int, n int) returns date language sql as $f$ select pg_temp.mes(k) + (n - 1) $f$;
create function pg_temp.uid(n text) returns text language sql as $f$ select '00000000-0000-0000-0000-0000000000' || n $f$;
grant execute on function pg_temp.hoy(), pg_temp.mes(int), pg_temp.ym(int), pg_temp.dia(int, int), pg_temp.uid(text) to public;

-- ---------- Semilla mínima: un usuario por rol ----------
-- 01 admin · 02 finanzas · 03 operaciones · 04 gerencia · 05 consulta
set sifi.migracion = 'on';
insert into auth.users (id) values
  (pg_temp.uid('01')::uuid),(pg_temp.uid('02')::uuid),(pg_temp.uid('03')::uuid),(pg_temp.uid('04')::uuid),(pg_temp.uid('05')::uuid);
insert into perfiles (id, nombre) values
  (pg_temp.uid('01')::uuid,'Admin'),(pg_temp.uid('02')::uuid,'Finanzas'),(pg_temp.uid('03')::uuid,'Operaciones'),
  (pg_temp.uid('04')::uuid,'Gerencia'),(pg_temp.uid('05')::uuid,'Consulta');
insert into usuario_roles (usuario_id, rol) values
  (pg_temp.uid('01')::uuid,'admin'),(pg_temp.uid('02')::uuid,'finanzas'),(pg_temp.uid('03')::uuid,'operaciones'),
  (pg_temp.uid('04')::uuid,'gerencia'),(pg_temp.uid('05')::uuid,'consulta');

-- Desde la 016 los servicios son los del catálogo: MI:IM:LA y BI:AL:LA ya existen.
insert into clientes (nombre) values ('Cliente Uno SA'),('Cliente Dos SA');
insert into contratos (cliente_id, servicio_codigo, inicio, fin, fee) values (1,'MI:IM:LA','2026-01-01','2027-12-31',1850);
insert into proyectos (cliente_id, nombre, inicio, estado, venta_presup) values (2,'Proyecto X','2026-01-01','en_curso',5000);
-- Desde la 016 la subcategoría 1 (Gastos de Proyectos · TRAN FEE) ya viene del catálogo.
insert into proveedores (nombre) values ('Prov Uno');
insert into tecnicos (nombre, puesto, tipo, costo_hora) values ('Carlos Medina','Soporte','planilla',34.70);
-- Un movimiento en el mes pasado para que exista como mes cerrable (v_periodos parte del primer movimiento).
insert into facturas (num, fecha, cliente_id, contrato_id, estado, origen, emitida_en) values (3001, pg_temp.dia(1,5), 1, 1, 'emitida', 'sistema', now());
insert into factura_lineas (factura_id, n, servicio_codigo, descripcion, cantidad, precio) select id, 1, 'MI:IM:LA', 'Servicio', 1, 1850 from facturas where num = 3001;
reset sifi.migracion;

create temp table resultados (n serial, caso text, ok boolean, obtenido text);
grant all on resultados to public; grant all on resultados_n_seq to public;

create temp table usuarios_rol (rol text primary key, uid text);
insert into usuarios_rol values ('admin', pg_temp.uid('01')), ('finanzas', pg_temp.uid('02')), ('operaciones', pg_temp.uid('03')),
  ('gerencia', pg_temp.uid('04')), ('consulta', pg_temp.uid('05'));

-- Regla por RPC: la sentencia que se lanza, la función que ejercita y los roles que la pueden usar.
-- (clave = acción de permisos.ts a la que corresponde; las que no tienen acción de la matriz van con '-').
create temp table reglas (clave text, funcion text, sentencia text, roles text[]);
insert into reglas values
  ('egreso.registrar', 'registrar_egreso', $$select public.registrar_egreso('{"fecha":"2000-01-01","proveedor_id":1,"monto":"1","subcategoria_id":1}'::jsonb, '{"modo":"ninguno"}'::jsonb)$$, '{finanzas,admin}'),
  ('egreso.aprobar', 'aprobar_egreso', $$select public.aprobar_egreso(1)$$, '{finanzas,admin}'),
  ('egreso.aprobar', 'rechazar_egreso', $$select public.rechazar_egreso(1, 'Motivo de rechazo')$$, '{finanzas,admin}'),
  ('egreso.vincular', 'vincular_egreso', $$select public.vincular_egreso(1, '{"modo":"ninguno"}'::jsonb)$$, '{finanzas,admin}'),
  ('egreso.eliminar', 'eliminar_egreso', $$select public.eliminar_egreso(1)$$, '{finanzas,admin}'),
  ('egreso.anular', 'anular_egreso', $$select public.anular_egreso(1, 'Motivo de anulación')$$, '{finanzas,admin}'),
  ('mes.cerrar', 'cerrar_mes', $$select public.cerrar_mes('2000-01', null)$$, '{finanzas,admin}'),
  ('mes.reabrir', 'reabrir_mes', $$select public.reabrir_mes('2000-01', 'Motivo de reapertura')$$, '{admin}'),
  ('carga.contabilizar', 'contabilizar_lote_facturas', $$select public.contabilizar_lote_facturas('{}'::jsonb, '[]'::jsonb, '{}'::jsonb)$$, '{finanzas,admin}'),
  ('lote.revertir', 'revertir_lote', $$select public.revertir_lote(1, 'Motivo de reversión')$$, '{finanzas,admin}'),
  ('maestros.editar', 'guardar_cliente', $$select public.guardar_cliente(null, '{"nombre":"Cliente Sin Permiso"}'::jsonb)$$, '{admin}'),
  ('maestros.eliminar', 'eliminar_maestro', $$select public.eliminar_maestro('cliente', '1')$$, '{admin}'),
  ('maestros.eliminar', 'eliminar_maestro', $$select public.eliminar_maestro('tecnico', '1')$$, '{admin}'),
  ('referencias.editar', 'eliminar_maestro', $$select public.eliminar_maestro('contrato', '1')$$, '{admin,operaciones}'),
  ('referencias.editar', 'eliminar_maestro', $$select public.eliminar_maestro('proyecto', '1')$$, '{admin,operaciones}'),
  ('factura.cobro', 'marcar_facturas_cobradas', $$select public.marcar_facturas_cobradas(array[1]::bigint[], '2026-01-01')$$, '{finanzas,admin}'),
  ('factura.cobro', 'quitar_cobro_facturas', $$select public.quitar_cobro_facturas(array[1]::bigint[], 'Motivo de prueba')$$, '{finanzas,admin}'),
  ('factura.asignar', 'asignar_lineas_factura', $$select public.asignar_lineas_factura(array[1]::bigint[], 1, null)$$, '{finanzas,admin}'),
  ('factura.asignar', 'quitar_lineas_factura', $$select public.quitar_lineas_factura(array[1]::bigint[], 'Motivo de prueba')$$, '{finanzas,admin}');
grant select on reglas, usuarios_rol to public;

-- Ejecuta una sentencia como el usuario, siempre deshaciéndola. Devuelve el mensaje del error ('OK' si no hubo).
create function pg_temp.como(p_uid text, p_sql text) returns text language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', p_uid, true);
  execute 'set local role authenticated';
  execute p_sql;
  raise exception 'FIN_OK';
exception when others then
  execute 'reset role';
  return case when sqlerrm = 'FIN_OK' then 'OK' else sqlerrm end;
end $f$;
grant execute on function pg_temp.como(text, text) to public;

-- Caso: la sentencia da SIN_PERMISO si y solo si el rol no está permitido (si pasa, cualquier otro error vale).
create function pg_temp.puerta(caso text, p_rol text, p_sql text, permitido boolean) returns void language plpgsql as $f$
declare got text; denegado boolean;
begin
  got := pg_temp.como((select uid from usuarios_rol where rol = p_rol), p_sql);
  denegado := got ilike '%SIN_PERMISO%';
  insert into resultados (caso, ok, obtenido) values (caso, denegado = not permitido,
    case when denegado = not permitido then '' else format('esperado %s, obtenido: %s', case when permitido then 'permitido' else 'SIN_PERMISO' end, left(got, 120)) end);
end $f$;

-- Caso de RLS: la escritura se rechaza por seguridad por filas si y solo si el rol no está permitido.
create function pg_temp.rls(caso text, p_rol text, p_sql text, permitido boolean) returns void language plpgsql as $f$
declare got text; denegado boolean;
begin
  got := pg_temp.como((select uid from usuarios_rol where rol = p_rol), p_sql);
  denegado := got ilike '%row-level security%';
  insert into resultados (caso, ok, obtenido) values (caso, denegado = not permitido,
    case when denegado = not permitido then '' else format('esperado %s, obtenido: %s', case when permitido then 'permitido' else 'row-level security' end, left(got, 120)) end);
end $f$;

-- Caso de edición con RLS: el UPDATE toca una fila si y solo si el rol está permitido (la RLS filtra en silencio).
create function pg_temp.edita(caso text, p_rol text, p_update text, permitido boolean) returns void language plpgsql as $f$
declare got int := 0; err text := '';
begin
  begin
    perform set_config('request.jwt.claim.sub', (select uid from usuarios_rol where rol = p_rol), true);
    execute 'set local role authenticated';
    execute 'with u as (' || p_update || ' returning 1) select count(*) from u' into got;
    execute 'reset role';
  exception when others then
    err := sqlerrm; execute 'reset role';
  end;
  insert into resultados (caso, ok, obtenido) values (caso, err = '' and ((got = 1) = permitido),
    case when err <> '' then err else format('filas tocadas: %s', got) end);
end $f$;

-- ---------- 1. RPC protegidas: 19 sentencias x 5 roles ----------
select pg_temp.puerta('R1. ' || r.rol || ' × ' || x.funcion || ' ' || left(regexp_replace(x.sentencia, '^select public\.[a-z_]+', ''), 28),
                      r.rol, x.sentencia, r.rol = any (x.roles))
from reglas x cross join usuarios_rol r
order by x.clave, x.sentencia, r.rol;

-- ---------- 2. Deriva: toda función pública que exige rol está en la tabla de reglas ----------
create temp table sin_cubrir as
  select p.proname::text as funcion
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prokind = 'f'
    and (pg_get_functiondef(p.oid) ilike '%interno.tiene_rol(%' or pg_get_functiondef(p.oid) ilike '%interno.tiene_algun_rol(%')
    and p.proname::text not in (select funcion from reglas);
insert into resultados (caso, ok, obtenido)
select 'R2. Toda función pública con regla de rol figura en la tabla de reglas (una RPC nueva sin cobertura falla aquí)',
       not exists (select 1 from sin_cubrir), coalesce((select string_agg(funcion, ', ') from sin_cubrir), '');
insert into resultados (caso, ok, obtenido)
select 'R3. Todas las funciones de la tabla de reglas existen en la base',
       not exists (select 1 from reglas r where not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                                                              where n.nspname = 'public' and p.proname::text = r.funcion)),
       coalesce((select string_agg(distinct funcion, ', ') from reglas r where not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                                                              where n.nspname = 'public' and p.proname::text = r.funcion)), '');
insert into resultados (caso, ok, obtenido)
select 'R4. Los roles de usuario_roles son solo los cinco nuevos',
       not exists (select 1 from usuario_roles where rol not in ('admin','finanzas','operaciones','gerencia','consulta')), '';

-- ---------- 3. RLS de escritura de los maestros ----------
create temp table politicas (tabla text, inserta text, edita text, roles text[]);
insert into politicas values
  ('clientes', $$insert into clientes (nombre) values ('Cliente RLS')$$, $$update clientes set notas = 'x' where id = 1$$, '{admin}'),
  ('servicios', $$insert into servicios (codigo, nombre, unidad) values ('BI:AL:HW', 'Servicio RLS', 'Hora')$$, $$update servicios set nombre = nombre where codigo = 'MI:IM:LA'$$, '{admin}'),
  ('proveedores', $$insert into proveedores (nombre) values ('Prov RLS')$$, $$update proveedores set nombre = 'Prov Uno' where id = 1$$, '{admin}'),
  ('categorias_gasto', $$insert into categorias_gasto (categoria, subcategoria, naturaleza, grupo) values ('Préstamos Otorgados','Bank account','general',null)$$, $$update categorias_gasto set grupo = 'licencias' where id = 1$$, '{admin}'),
  ('parametros', $$insert into parametros (id) values (2)$$, $$update parametros set alerta_dias = 30 where id = 1$$, '{admin}'),
  ('contratos', $$insert into contratos (cliente_id, servicio_codigo, inicio, fin, fee) values (1,'BI:AL:LA','2026-01-01','2027-12-31',100)$$, $$update contratos set notas = 'x' where id = 1$$, '{admin,operaciones}'),
  ('proyectos', $$insert into proyectos (cliente_id, nombre, inicio) values (1, 'Proyecto RLS', '2026-01-01')$$, $$update proyectos set nombre = nombre where id = 1$$, '{admin,operaciones}'),
  ('tecnicos', $$insert into tecnicos (nombre, puesto, tipo, costo_hora) values ('Tec RLS','Soporte','planilla',20)$$, $$update tecnicos set puesto = 'Soporte' where id = 1$$, '{admin,finanzas}');
grant select on politicas to public;

select pg_temp.rls('R5. ' || p.tabla || ': ' || r.rol || ' inserta', r.rol, p.inserta, r.rol = any (p.roles))
from politicas p cross join usuarios_rol r where p.tabla <> 'parametros' order by p.tabla, r.rol;
select pg_temp.edita('R6. ' || p.tabla || ': ' || r.rol || ' edita', r.rol, p.edita, r.rol = any (p.roles))
from politicas p cross join usuarios_rol r order by p.tabla, r.rol;

-- ---------- 4. Cierre, reapertura y carga, con efectos reales ----------
-- Ejecuta la sentencia de verdad (sin deshacerla) como el usuario; el caso pasa si el mensaje contiene lo esperado.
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
create function pg_temp.afirma(caso text, consulta text) returns void language plpgsql as $f$
declare got boolean;
begin
  execute consulta into got;
  insert into resultados (caso, ok, obtenido) values (caso, coalesce(got, false), got::text);
end $f$;

-- Cierre: gerencia, consulta y operaciones no cierran; finanzas sí; admin sí en otro mes; solo admin reabre.
select pg_temp.hace('R7a. gerencia no cierra un mes', pg_temp.uid('04'), format($$select public.cerrar_mes('%s', null)$$, pg_temp.ym(1)), 'SIN_PERMISO');
select pg_temp.hace('R7b. consulta no cierra un mes', pg_temp.uid('05'), format($$select public.cerrar_mes('%s', null)$$, pg_temp.ym(1)), 'SIN_PERMISO');
select pg_temp.hace('R7c. operaciones no cierra un mes', pg_temp.uid('03'), format($$select public.cerrar_mes('%s', null)$$, pg_temp.ym(1)), 'SIN_PERMISO');
select pg_temp.afirma('R7d. Tras los intentos denegados el mes sigue abierto',
  format($$select not exists (select 1 from periodos where mes = '%s' and estado = 'cerrado')$$, pg_temp.mes(1)));
select pg_temp.hace('R7e. finanzas cierra el mes pasado', pg_temp.uid('02'), format($$select public.cerrar_mes('%s', null)$$, pg_temp.ym(1)), 'OK');
select pg_temp.afirma('R7f. El mes quedó cerrado por finanzas',
  format($$select exists (select 1 from periodos where mes = '%s' and estado = 'cerrado' and cerrado_por = '%s')$$, pg_temp.mes(1), pg_temp.uid('02')));
select pg_temp.hace('R7g. finanzas no reabre el mes (solo admin)', pg_temp.uid('02'), format($$select public.reabrir_mes('%s', 'Reapertura de prueba')$$, pg_temp.ym(1)), 'SIN_PERMISO');
select pg_temp.hace('R7h. operaciones no reabre el mes', pg_temp.uid('03'), format($$select public.reabrir_mes('%s', 'Reapertura de prueba')$$, pg_temp.ym(1)), 'SIN_PERMISO');
select pg_temp.afirma('R7i. El mes sigue cerrado tras los intentos de reapertura denegados',
  format($$select exists (select 1 from periodos where mes = '%s' and estado = 'cerrado')$$, pg_temp.mes(1)));
select pg_temp.hace('R7j. admin reabre el mes con motivo corto: se rechaza el motivo, no el permiso', pg_temp.uid('01'), format($$select public.reabrir_mes('%s', 'corto')$$, pg_temp.ym(1)), 'MOTIVO_REAPERTURA_CORTO');
select pg_temp.hace('R7k. admin reabre el mes', pg_temp.uid('01'), format($$select public.reabrir_mes('%s', 'Reapertura de prueba')$$, pg_temp.ym(1)), 'OK');
select pg_temp.afirma('R7l. El mes quedó abierto',
  format($$select exists (select 1 from periodos where mes = '%s' and estado = 'abierto')$$, pg_temp.mes(1)));
select pg_temp.hace('R7m. admin cierra el mes (también puede)', pg_temp.uid('01'), format($$select public.cerrar_mes('%s', null)$$, pg_temp.ym(1)), 'OK');
select pg_temp.hace('R7n. un mes cerrado no se cierra otra vez', pg_temp.uid('02'), format($$select public.cerrar_mes('%s', null)$$, pg_temp.ym(1)), 'MES');

-- Carga de QuickBooks
create function pg_temp.lin(serv text, descr text, cant numeric, precio numeric) returns jsonb language sql as
  $f$ select jsonb_build_object('servicio_codigo', serv, 'descripcion', descr, 'cantidad', cant, 'precio', precio, 'monto', round(cant * precio, 2)) $f$;
create function pg_temp.doc(num int, fecha date) returns jsonb language sql as
  $f$ select jsonb_build_object('tipo', 'factura', 'accion', 'crear', 'num', num, 'fecha', fecha, 'cliente_id', 1,
                                'lineas', jsonb_build_array(pg_temp.lin('MI:IM:LA', 'Servicio cargado', 1, 200))) $f$;
create function pg_temp.lote(archivo text, hash text) returns jsonb language sql as
  $f$ select jsonb_build_object('archivo', archivo, 'hash', hash, 'periodo_reporte', 'Periodo de prueba', 'base', 'accrual', 'filas', 1, 'rechazadas', 0) $f$;
grant execute on function pg_temp.lin(text, text, numeric, numeric), pg_temp.doc(int, date), pg_temp.lote(text, text) to public;

select pg_temp.hace('R8a. gerencia no contabiliza un lote', pg_temp.uid('04'),
  format($$select public.contabilizar_lote_facturas(pg_temp.lote('g.csv', repeat('b', 64)), jsonb_build_array(pg_temp.doc(9201, '%s')), '{}'::jsonb)$$, pg_temp.dia(0,2)), 'SIN_PERMISO');
select pg_temp.hace('R8b. consulta no contabiliza un lote', pg_temp.uid('05'),
  format($$select public.contabilizar_lote_facturas(pg_temp.lote('c.csv', repeat('c', 64)), jsonb_build_array(pg_temp.doc(9202, '%s')), '{}'::jsonb)$$, pg_temp.dia(0,2)), 'SIN_PERMISO');
select pg_temp.hace('R8c. operaciones no contabiliza un lote', pg_temp.uid('03'),
  format($$select public.contabilizar_lote_facturas(pg_temp.lote('o.csv', repeat('d', 64)), jsonb_build_array(pg_temp.doc(9203, '%s')), '{}'::jsonb)$$, pg_temp.dia(0,2)), 'SIN_PERMISO');
select pg_temp.afirma('R8d. Los intentos denegados no dejaron lotes ni facturas',
  $$select (select count(*) from lotes) = 0 and not exists (select 1 from facturas where num in (9201, 9202, 9203))$$);
select pg_temp.hace('R8e. finanzas contabiliza un lote', pg_temp.uid('02'),
  format($$select public.contabilizar_lote_facturas(pg_temp.lote('f.csv', repeat('e', 64)), jsonb_build_array(pg_temp.doc(9204, '%s')), '{}'::jsonb)$$, pg_temp.dia(0,2)), 'OK');
select pg_temp.hace('R8f. admin contabiliza otro lote', pg_temp.uid('01'),
  format($$select public.contabilizar_lote_facturas(pg_temp.lote('a.csv', repeat('f', 64)), jsonb_build_array(pg_temp.doc(9205, '%s')), '{}'::jsonb)$$, pg_temp.dia(0,3)), 'OK');
select pg_temp.afirma('R8g. Quedaron dos lotes y sus dos facturas de origen carga',
  $$select (select count(*) from lotes) = 2 and (select count(*) from facturas where num in (9204, 9205) and origen = 'carga') = 2$$);
select pg_temp.hace('R8h. gerencia no revierte un lote', pg_temp.uid('04'), $$select public.revertir_lote((select id from lotes where archivo = 'f.csv'), 'Reversión de prueba')$$, 'SIN_PERMISO');
select pg_temp.hace('R8i. consulta no revierte un lote', pg_temp.uid('05'), $$select public.revertir_lote((select id from lotes where archivo = 'f.csv'), 'Reversión de prueba')$$, 'SIN_PERMISO');
select pg_temp.hace('R8j. operaciones no revierte un lote', pg_temp.uid('03'), $$select public.revertir_lote((select id from lotes where archivo = 'f.csv'), 'Reversión de prueba')$$, 'SIN_PERMISO');
select pg_temp.afirma('R8k. Los lotes siguen vigentes tras las reversiones denegadas',
  $$select (select count(*) from lotes where estado <> 'revertido') = 2$$);
select pg_temp.hace('R8l. finanzas revierte el lote de admin', pg_temp.uid('02'), $$select public.revertir_lote((select id from lotes where archivo = 'a.csv'), 'Reversión de prueba')$$, 'OK');
select pg_temp.hace('R8m. admin revierte el lote de finanzas', pg_temp.uid('01'), $$select public.revertir_lote((select id from lotes where archivo = 'f.csv'), 'Reversión de prueba')$$, 'OK');
select pg_temp.afirma('R8n. Los dos lotes quedaron revertidos y sus facturas ya no existen',
  $$select (select count(*) from lotes where estado = 'revertido') = 2 and not exists (select 1 from facturas where num in (9204, 9205))$$);

\o
\pset footer off
select n, case when ok then '✅' else '❌' end as r, caso, case when ok then '' else obtenido end as detalle from resultados order by n;
select count(*) filter (where ok) || ' de ' || count(*) || ' ✅' as resumen from resultados;
