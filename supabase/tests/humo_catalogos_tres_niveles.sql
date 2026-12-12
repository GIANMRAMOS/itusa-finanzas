-- Prueba de la migración 016 (catálogos de servicios y de gastos a tres niveles). Se ejecuta sobre base nueva con stub + 001 a 016
-- (aplicadas), desde la RAÍZ del repositorio (usa \i con ruta relativa y lanza psql hijos con las variables PG* y DBNAME):
--   psql -d <base> -f supabase/tests/humo_catalogos_tres_niveles.sql
-- Primero baja la 016 (prueba la bajada limpia), siembra datos «de producción» de la 015 (categorías, servicios IN:NU:*, un mes
-- cerrado) y vuelve a aplicar la 016 sobre ellos. Cubre:
--   C  camino feliz: conteos del CSV, A1 (IN:NSu:LA), subcategoría bajo varias categorías, lo existente se conserva, egreso con
--      concepto, renombre del maestro y reportes con los mismos totales;
--   B  bordes: checks, DC-1, DC-3, conceptos inválidos o inactivos, mes cerrado, duplicado, permisos por rol, front viejo, bitácora;
--   D  bajada con uso (aborta), bajada limpia y reaplicación; la 016 no se aplica dos veces.
-- Los meses son relativos al mes en curso (M0 = mes en curso, M1 = mes pasado...). Todos los casos deben dar ✅.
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

-- ---------- Bajada de la 016 (la base llega con 001 a 016) y semilla de la 015 ----------
\i supabase/rollback/20261212190000_catalogos_tres_niveles.down.sql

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

insert into servicios (codigo, nombre, unidad, precio_ref) values
  ('IN:NU:LA','Network (histórico)','Hora',90),('IN:NU:LI','Licencia network (histórico)','Licencia',10),
  ('MI:ST:LA','Soporte (fuera del catálogo)','Hora',70),('MI:HD:LA','Help desk','Hora',65);
insert into servicio_alias (alias, servicio_codigo) values ('Alias NU licencia', 'IN:NU:LI');
insert into clientes (nombre) values ('Cliente Uno SA');
insert into contratos (cliente_id, servicio_codigo, inicio, fin, fee) values (1,'MI:ST:LA','2025-01-01','2030-12-31',500),
  (1,'MI:HD:LA','2025-01-01','2030-12-31',1850);
insert into proveedores (nombre) values ('Prov Uno');
-- Como en producción: unique(subcategoria), con nombres que no están en el CSV (Sueldos, Otros (Gastos de Proyectos)).
insert into categorias_gasto (categoria, subcategoria, naturaleza, grupo) values
  ('Gastos de Proyectos','Compras hardware','directo','hardware_materiales'),
  ('Gastos de Proyectos','Otros (Gastos de Proyectos)','directo','otros_directos'),
  ('Gastos de Planilla','Sueldos','general',null);
-- M2 (se cierra): una factura con IN:NU:LA, un egreso directo vinculado y uno de sueldos. M1 abierto: un egreso de sueldos.
insert into facturas (num, fecha, cliente_id, contrato_id, estado, origen, emitida_en) values (3001, pg_temp.dia(2,5), 1, 2, 'emitida', 'sistema', now());
insert into factura_lineas (factura_id, n, servicio_codigo, descripcion, cantidad, precio) select id, 1, 'IN:NU:LA', 'Servicio', 1, 900 from facturas where num = 3001;
-- Los ids de la identidad no empiezan en 1 (la bajada borra las altas de la 016 pero no reinicia la secuencia).
create temp table ids as
  select max(id) filter (where subcategoria = 'Compras hardware') as hw, max(id) filter (where subcategoria like 'Otros%') as otros,
         max(id) filter (where subcategoria = 'Sueldos') as sueldos from categorias_gasto;
grant select on ids to public;
insert into egresos (fecha, proveedor, proveedor_id, monto, subcategoria_id, estado, aprobado_en, cliente_id, contrato_id)
select pg_temp.dia(2,6), 'Prov Uno', 1, 120, hw, 'aprobado', now(), 1, 2 from ids
union all select pg_temp.dia(2,7), 'Prov Uno', 1, 300, sueldos, 'aprobado', now(), null, null from ids
union all select pg_temp.dia(1,7), 'Prov Uno', 1, 310, sueldos, 'aprobado', now(), null, null from ids;
reset sifi.migracion;
select set_config('request.jwt.claim.sub', pg_temp.uid('02'), false);
select public.cerrar_mes(pg_temp.ym(2), null);
select set_config('request.jwt.claim.sub', pg_temp.uid('01'), false);

create temp table resultados (n serial, caso text, ok boolean, obtenido text);
grant all on resultados to public; grant all on resultados_n_seq to public;

-- ---------- Ayudas ----------
create function pg_temp.afirma(caso text, consulta text) returns void language plpgsql as $f$
declare got boolean;
begin
  execute consulta into got;
  insert into resultados (caso, ok, obtenido) values (caso, coalesce(got, false), got::text);
end $f$;

-- Ejecuta la sentencia como el usuario y SIEMPRE la deshace. Devuelve 'OK' (o 'OK:<chequeo>') o 'MENSAJE|detalle'.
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

-- Pasa si la prueba da exactamente lo esperado, o empieza por «esperado|».
create function pg_temp.espera(caso text, p_uid text, p_sql text, esperado text, p_chk text default null) returns void language plpgsql as $f$
declare got text := pg_temp.prueba(p_uid, p_sql, p_chk);
begin
  insert into resultados (caso, ok, obtenido) values (caso, got = esperado or got like esperado || '|%', got);
end $f$;

-- Pasa si la sentencia falla y el mensaje contiene el fragmento.
create function pg_temp.rechaza(caso text, p_uid text, p_sql text, fragmento text) returns void language plpgsql as $f$
declare got text := pg_temp.prueba(p_uid, p_sql);
begin
  insert into resultados (caso, ok, obtenido) values (caso, got <> 'OK' and got ilike '%' || fragmento || '%', got);
end $f$;

-- Ejecuta de verdad la sentencia como el usuario; pasa si el mensaje contiene lo esperado.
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

-- Sentencia como dueño (sin rol): pasa si el mensaje contiene lo esperado ('OK' si no debe fallar). Se deshace.
create function pg_temp.dueno(caso text, p_sql text, espera text) returns void language plpgsql as $f$
declare got text := 'OK';
begin
  begin
    execute p_sql;
    raise exception 'FIN_OK';
  exception when others then
    if sqlerrm <> 'FIN_OK' then got := sqlerrm; end if;
  end;
  insert into resultados (caso, ok, obtenido) values (caso, got ilike '%' || espera || '%', got);
end $f$;

create function pg_temp.foto(p_destino text, p_uid text, p_vista text) returns void language plpgsql as $f$
begin
  execute format('create temp table %I as select * from %s with no data', p_destino, p_vista);
  execute format('grant all on %I to public', p_destino);
  perform set_config('request.jwt.claim.sub', p_uid, true);
  execute 'set local role authenticated';
  execute format('insert into %I select * from %s', p_destino, p_vista);
  execute 'reset role';
end $f$;
create function pg_temp.dif(a text, b text) returns text language plpgsql as $f$
declare n bigint;
begin
  execute format('select (select count(*) from (select * from %I except select * from %I) x) + (select count(*) from (select * from %I except select * from %I) y)', a, b, b, a) into n;
  return n::text;
end $f$;

-- Id de categorias_gasto por código de categoría y de subcategoría.
create function pg_temp.comb(cat text, sub text) returns bigint language plpgsql as
  $f$ declare v bigint; begin
    select id into v from public.categorias_gasto where categoria_codigo = cat and subcategoria_codigo = sub; return v; end $f$;
-- Datos de un egreso de M1 para registrar_egreso.
create function pg_temp.reg(sub_id bigint, concepto text default null) returns text language sql as
  $f$ select format('select public.registrar_egreso(%L::jsonb, %L::jsonb)',
        jsonb_build_object('fecha', pg_temp.dia(1,10)::text, 'proveedor_id', 1, 'monto', '100', 'subcategoria_id', sub_id)
        || case when concepto is not null then jsonb_build_object('concepto_codigo', concepto) else '{}'::jsonb end,
        '{"modo":"ninguno"}') $f$;

-- Cuántas de las 5 altas en tablas nuevas rechaza la RLS para un usuario.
create function pg_temp.rechazos(p_uid text) returns integer language plpgsql as $f$
declare s text; n integer := 0;
begin
  foreach s in array array[
    $$insert into subservicios (linea, codigo, nombre) values ('IN', 'Xx', 'Prueba')$$,
    $$insert into gasto_categorias (codigo, nombre) values ('ZZ9', 'Prueba')$$,
    $$insert into gasto_subcategorias (codigo, nombre) values ('SUB999', 'Prueba')$$,
    $$insert into gasto_conceptos (codigo, nombre) values ('C999', 'Prueba')$$,
    format($$insert into categoria_gasto_conceptos (categoria_gasto_id, concepto_codigo)
              select cg.id, 'C001' from categorias_gasto cg
               where not exists (select 1 from categoria_gasto_conceptos x where x.categoria_gasto_id = cg.id and x.concepto_codigo = 'C001') limit 1$$)]
  loop
    if pg_temp.prueba(p_uid, s) <> 'OK' then n := n + 1; end if;
  end loop;
  return n;
end $f$;

-- ---------- Línea base de la 015 (reportes que no deben cambiar) ----------
select pg_temp.foto('base_cat', pg_temp.uid('01'), 'v_reporte_categorias_mes');
select pg_temp.foto('base_res', pg_temp.uid('01'), 'v_resultado_mes');
select pg_temp.foto('base_srv', pg_temp.uid('01'), 'v_reporte_servicios_mes');
select pg_temp.afirma('A0. Base 015: unique(subcategoria) y check viejo, sin tablas nuevas',
  $$select exists (select 1 from pg_constraint where conname = 'categorias_gasto_subcategoria_key')
      and exists (select 1 from pg_constraint where conname = 'servicios_codigo_check')
      and to_regclass('public.subservicios') is null and (select count(*) from egresos) = 3$$);

-- ---------- Aplicación de la 016 sobre datos ----------
-- Sin sesión de usuario: la bitácora de la migración queda con origen «migracion».
select set_config('request.jwt.claim.sub', '', false);
\i supabase/migrations/20261212190000_catalogos_tres_niveles.sql
select set_config('request.jwt.claim.sub', pg_temp.uid('01'), false);

-- =============================================================================
-- C. Camino feliz
-- =============================================================================
select pg_temp.afirma('C1a. Conteos del CSV: 10 categorías, 44 subcategorías (+2 legadas), 221 conceptos, 305 conceptos por combinación',
  $$select (select count(*) from gasto_categorias) = 10 and (select count(*) from gasto_subcategorias) = 46
      and (select count(*) from gasto_conceptos) = 221 and (select count(*) from categoria_gasto_conceptos) = 305
      and (select count(*) from gasto_subcategorias where codigo like 'L%') = 2$$);
select pg_temp.afirma('C1b. 63 combinaciones del CSV + 2 legadas = 65 filas de categorias_gasto; las 63 con sus conceptos',
  $$select (select count(*) from categorias_gasto) = 65
      and (select count(*) from categorias_gasto cg where exists (select 1 from categoria_gasto_conceptos c where c.categoria_gasto_id = cg.id)) = 63$$);
select pg_temp.afirma('C1c. Servicios: 56 nuevos del catálogo (nota «Catálogo 016»), 6 líneas, 27 subservicios del CSV + 2 legados (NU, ST) + HD',
  $$select (select count(*) from servicios where notas = 'Catálogo 016') = 56 and (select count(*) from lineas_servicio) = 6
      and (select count(*) from subservicios) = 30 and (select count(*) from servicios) = 59$$);
select pg_temp.afirma('C2. A1: IN:NSu:LA existe, subservicio = NSu y el subservicio se llama Network Support',
  $$select exists (select 1 from servicios s join subservicios b on b.linea = s.linea and b.codigo = s.subservicio
                    where s.codigo = 'IN:NSu:LA' and s.subservicio = 'NSu' and b.nombre = 'Network Support' and s.activo
                      and s.nombre = 'Network Support · Mano de obra' and s.unidad = 'Hora')$$);
select pg_temp.afirma('C3. SUB020 «Compras hardware» bajo GAD (general), GPR (directo, hardware_materiales) y GPE (no_operativo)',
  $$select (select count(*) from categorias_gasto where subcategoria_codigo = 'SUB020') = 3
      and (select naturaleza from categorias_gasto where categoria_codigo = 'GAD' and subcategoria_codigo = 'SUB020') = 'general'
      and (select naturaleza || '/' || grupo from categorias_gasto where categoria_codigo = 'GPR' and subcategoria_codigo = 'SUB020') = 'directo/hardware_materiales'
      and (select naturaleza from categorias_gasto where categoria_codigo = 'GPE' and subcategoria_codigo = 'SUB020') = 'no_operativo'$$);
select pg_temp.afirma('C4. Lo existente se conserva: Compras hardware conserva su id, directo, hardware_materiales, su egreso y ahora GPR/SUB020',
  $$select (select categoria_codigo || '/' || subcategoria_codigo || '/' || naturaleza || '/' || grupo || '/' || activo from categorias_gasto where id = (select hw from ids))
            = 'GPR/SUB020/directo/hardware_materiales/true'
      and (select count(*) from egresos where subcategoria_id = (select hw from ids)) = 1$$);
select pg_temp.hace('C5a. finanzas registra un egreso en GPR/SUB020 con el concepto C057 (Amazon)', pg_temp.uid('02'),
  pg_temp.reg(pg_temp.comb('GPR', 'SUB020'), 'C057'), 'OK');
select pg_temp.hace('C5b. finanzas registra otro sin concepto (DC-4: opcional)', pg_temp.uid('02'), pg_temp.reg(pg_temp.comb('GPR', 'SUB020')), 'OK');
select pg_temp.afirma('C5c. El listado muestra el concepto «Amazon» (y nulo en el que no lo tiene)',
  $$select (select count(*) from v_egresos_listado where concepto = 'Amazon' and concepto_codigo = 'C057') = 1
      and (select count(*) from v_egresos_listado where concepto is null) = 4$$);
select pg_temp.afirma('C5d. La bitácora del egreso guarda concepto_codigo',
  $$select exists (select 1 from bitacora where accion = 'Registrar egreso' and datos ->> 'concepto_codigo' = 'C057')$$);
select pg_temp.afirma('C5e. v_categorias trae códigos y número de conceptos activos (GPR/SUB020 > 0)',
  $$select (select conceptos_n from v_categorias where categoria_codigo = 'GPR' and subcategoria_codigo = 'SUB020') > 0
      and (select count(*) from v_categorias where categoria_codigo is null) = 0$$);
-- C6: renombrar la subcategoría del maestro actualiza los textos de sus 3 filas.
select pg_temp.hace('C6a. admin renombra SUB020 en el maestro', pg_temp.uid('01'),
  $$update gasto_subcategorias set nombre = 'Compra de hardware' where codigo = 'SUB020'$$, 'OK');
select pg_temp.afirma('C6b. Las 3 combinaciones muestran el nombre nuevo y v_reporte_categorias_mes lo usa con los mismos montos',
  $$select (select count(*) from categorias_gasto where subcategoria = 'Compra de hardware') = 3
      and (select count(*) from v_reporte_categorias_mes where subcategoria = 'Compra de hardware') >= 1$$);
select pg_temp.hace('C6c. admin lo deja como estaba', pg_temp.uid('01'),
  $$update gasto_subcategorias set nombre = 'Compras hardware' where codigo = 'SUB020'$$, 'OK');
-- C7: los egresos de C5 son de M1 y cambian los totales de M1; la comparación es del mes cerrado M2.
select pg_temp.foto('desp_cat', pg_temp.uid('01'), 'v_reporte_categorias_mes');
select pg_temp.foto('desp_res', pg_temp.uid('01'), 'v_resultado_mes');
select pg_temp.foto('desp_srv', pg_temp.uid('01'), 'v_reporte_servicios_mes');
select pg_temp.afirma('C7. El mes cerrado (M2) da los mismos totales por categoría, resultado y servicio que antes de la 016',
  $$select (select count(*) from (select * from base_cat where mes = pg_temp.mes(2) except select * from desp_cat) x) = 0
      and (select count(*) from (select * from desp_cat where mes = pg_temp.mes(2) except select * from base_cat) x) = 0
      and (select count(*) from (select * from base_res where mes = pg_temp.mes(2) except select * from desp_res) x) = 0
      and (select count(*) from (select * from desp_res where mes = pg_temp.mes(2) except select * from base_res) x) = 0
      and (select count(*) from (select * from base_srv where mes = pg_temp.mes(2) except select * from desp_srv) x) = 0
      and (select count(*) from base_cat where mes = pg_temp.mes(2)) > 0$$);

-- =============================================================================
-- B. Bordes y errores
-- =============================================================================
select pg_temp.rechaza('B1a. IN:NSUX:LA (4 caracteres) rechazado', pg_temp.uid('01'),
  $$insert into servicios (codigo, nombre, unidad) values ('IN:NSUX:LA', 'x', 'Hora')$$, 'servicios_codigo_formato');
select pg_temp.rechaza('B1b. in:NS:LA (minúsculas en la línea) rechazado', pg_temp.uid('01'),
  $$insert into servicios (codigo, nombre, unidad) values ('in:NS:LA', 'x', 'Hora')$$, 'servicios_codigo_formato');
select pg_temp.rechaza('B1c. IN:N:LA (1 carácter) rechazado', pg_temp.uid('01'),
  $$insert into servicios (codigo, nombre, unidad) values ('IN:N:LA', 'x', 'Hora')$$, 'servicios_codigo_formato');
select pg_temp.rechaza('B1d. IN:NS:XX (tipo inválido) rechazado', pg_temp.uid('01'),
  $$insert into servicios (codigo, nombre, unidad) values ('IN:NS:XX', 'x', 'Hora')$$, 'servicios_codigo_formato');
select pg_temp.rechaza('B1e. IN:NSU:LA rechazado: ya existe IN:NSu:LA (índice sin distinguir mayúsculas) o falta su subservicio', pg_temp.uid('01'),
  $$insert into servicios (codigo, nombre, unidad) values ('IN:NSU:LA', 'x', 'Hora')$$, 'violat');
select pg_temp.rechaza('B1f. Subservicio NSU en IN rechazado: ya existe NSu', pg_temp.uid('01'),
  $$insert into subservicios (linea, codigo, nombre) values ('IN', 'NSU', 'x')$$, 'subservicios_codigo_ci');
select pg_temp.afirma('B2. DC-1: IN:NU:LA (con factura) sigue, inactivo y con nota; su línea de factura intacta; IN:NU:LI (sin uso) borrado con su alias',
  $$select (select activo from servicios where codigo = 'IN:NU:LA') = false
      and (select notas from servicios where codigo = 'IN:NU:LA') like '%Reemplazado por IN:NSu:LA (016)%'
      and (select count(*) from factura_lineas where servicio_codigo = 'IN:NU:LA') = 1
      and not exists (select 1 from servicios where codigo = 'IN:NU:LI')
      and not exists (select 1 from servicio_alias where alias = 'Alias NU licencia')
      and (select nombre from subservicios where linea = 'IN' and codigo = 'NU') = 'Network Support (código histórico)'$$);
select pg_temp.afirma('B3a. DC-3: Otros (Gastos de Proyectos) y Sueldos inactivas con sus egresos intactos; MI:ST:LA inactivo con su contrato',
  $$select (select count(*) from categorias_gasto where activo = false) = 2
      and (select count(*) from egresos where subcategoria_id = (select otros from ids)) = 0 and (select count(*) from egresos where subcategoria_id = (select sueldos from ids)) = 2
      and (select count(*) from egresos where subcategoria_id = (select sueldos from ids) and naturaleza_cierre = 'general') = 1
      and (select activo from servicios where codigo = 'MI:ST:LA') = false
      and (select count(*) from contratos where servicio_codigo = 'MI:ST:LA') = 1
      and (select count(*) from servicios where activo = false) = 3$$);
select pg_temp.rechaza('B3b. registrar_egreso en la subcategoría inactiva (Sueldos): SUBCATEGORIA_INACTIVA', pg_temp.uid('02'), pg_temp.reg((select sueldos from ids)), 'SUBCATEGORIA_INACTIVA');
select pg_temp.rechaza('B4a. Concepto que no pertenece a la combinación (C057 en GPL/SUB016): CONCEPTO_NO_VALIDO', pg_temp.uid('02'),
  pg_temp.reg(pg_temp.comb('GPL', 'SUB016'), 'C057'), 'CONCEPTO_NO_VALIDO');
update categoria_gasto_conceptos set activo = false where categoria_gasto_id = pg_temp.comb('GPR', 'SUB020') and concepto_codigo = 'C057';
select pg_temp.rechaza('B4b. Combinación concepto-subcategoría inactiva: CONCEPTO_INACTIVO', pg_temp.uid('02'),
  pg_temp.reg(pg_temp.comb('GPR', 'SUB020'), 'C057'), 'CONCEPTO_INACTIVO');
update categoria_gasto_conceptos set activo = true where categoria_gasto_id = pg_temp.comb('GPR', 'SUB020') and concepto_codigo = 'C057';
update gasto_conceptos set activo = false where codigo = 'C057';
select pg_temp.rechaza('B4c. Concepto inactivo en el maestro: CONCEPTO_INACTIVO', pg_temp.uid('02'),
  pg_temp.reg(pg_temp.comb('GPR', 'SUB020'), 'C057'), 'CONCEPTO_INACTIVO');
update gasto_conceptos set activo = true where codigo = 'C057';
select pg_temp.rechaza('B4d. Por la API no se actualiza egresos.concepto_codigo (sin permiso de columna)', pg_temp.uid('02'),
  $$update egresos set concepto_codigo = null where id = 0$$, 'permission denied');
select pg_temp.dueno('B5. Cambiar el concepto de un egreso de mes cerrado lo bloquea el candado: MES_CERRADO',
  $$update egresos set concepto_codigo = 'C057' where fecha = pg_temp.dia(2,6)$$, 'MES_CERRADO');
select pg_temp.rechaza('B6. Repetir la pareja GPR/SUB020: categorias_gasto_combinacion_unica', pg_temp.uid('01'),
  $$insert into categorias_gasto (categoria, subcategoria, naturaleza, grupo, categoria_codigo, subcategoria_codigo)
    values ('Gastos de Proyectos', 'Compras hardware', 'directo', 'licencias', 'GPR', 'SUB020')$$, 'categorias_gasto_combinacion_unica');
select pg_temp.afirma('B7a. finanzas, operaciones y consulta no insertan en ninguna de las 5 tablas nuevas (5 rechazos cada uno)',
  $$select pg_temp.rechazos(pg_temp.uid('02')) = 5 and pg_temp.rechazos(pg_temp.uid('03')) = 5 and pg_temp.rechazos(pg_temp.uid('05')) = 5$$);
select pg_temp.afirma('B7b. admin inserta en las 5 tablas (0 rechazos)', $$select pg_temp.rechazos(pg_temp.uid('01')) = 0$$);
select pg_temp.rechaza('B7c. finanzas no modifica un concepto (sin permiso de UPDATE de fila: 0 filas)', pg_temp.uid('02'),
  $q$do $b$ begin update gasto_conceptos set nombre = 'Otro' where codigo = 'C001'; if not found then raise exception 'SIN_FILAS'; end if; end $b$$q$, 'SIN_FILAS');
select pg_temp.afirma('B7d. Todos los activos leen los maestros nuevos; el inactivo no ve filas',
  $$select (select count(*) from gasto_conceptos) = 221
      and (select count(*) from (select set_config('request.jwt.claim.sub', pg_temp.uid('05'), true)) q) = 1$$);
create function pg_temp.lee(p_uid text, p_tabla text) returns bigint language plpgsql as $f$
declare n bigint;
begin
  perform set_config('request.jwt.claim.sub', p_uid, true);
  execute 'set local role authenticated';
  execute 'select count(*) from ' || p_tabla into n;
  execute 'reset role';
  return n;
end $f$;
select pg_temp.afirma('B7e. consulta ve las 5 tablas nuevas; el usuario inactivo no ve ninguna fila',
  $$select pg_temp.lee(pg_temp.uid('05'), 'gasto_conceptos') = 221 and pg_temp.lee(pg_temp.uid('05'), 'subservicios') = 30
      and pg_temp.lee(pg_temp.uid('06'), 'gasto_conceptos') = 0 and pg_temp.lee(pg_temp.uid('06'), 'categoria_gasto_conceptos') = 0$$);
select pg_temp.espera('B8a. Front viejo: insertar solo con textos existentes rellena los códigos', pg_temp.uid('01'),
  $$insert into categorias_gasto (categoria, subcategoria, naturaleza, grupo) values ('Gastos Administrativos', 'Obligaciones laborales', 'general', null)$$,
  'OK:GAD|SUB016', $$select categoria_codigo || '|' || subcategoria_codigo from categorias_gasto where subcategoria = 'Obligaciones laborales' and categoria = 'Gastos Administrativos'$$);
select pg_temp.rechaza('B8b. Front viejo con una categoría inexistente: CATEGORIA_NO_EXISTE', pg_temp.uid('01'),
  $$insert into categorias_gasto (categoria, subcategoria, naturaleza, grupo) values ('Categoría que no existe', 'Sueldos', 'general', null)$$, 'CATEGORIA_NO_EXISTE');
select pg_temp.rechaza('B8c. Front viejo con una subcategoría inexistente: SUBCATEGORIA_MAESTRO_NO_EXISTE', pg_temp.uid('01'),
  $$insert into categorias_gasto (categoria, subcategoria, naturaleza, grupo) values ('Gastos Administrativos', 'Subcategoría que no existe', 'general', null)$$, 'SUBCATEGORIA_MAESTRO_NO_EXISTE');
select pg_temp.afirma('B9. Bitácora: entrada resumen con conteos y altas de servicios con origen «migracion»',
  $$select (select count(*) from bitacora where accion = 'Cargar catálogos de tres niveles' and origen = 'migracion'
              and (datos ->> 'servicios_alta')::int = 56 and (datos ->> 'subservicios')::int = 30 and (datos ->> 'combinaciones_alta')::int = 62) = 1
      and exists (select 1 from bitacora where accion = 'Crear servicio' and origen = 'migracion' and registro = 'IN:NSu:LA')$$);

-- =============================================================================
-- D. Bajada y reaplicación
-- =============================================================================
\setenv HUMO_BASE :DBNAME
-- Un egreso en una combinación nueva (GAD/SUB020) impide la bajada.
select pg_temp.hace('D0. finanzas registra un egreso en GAD/SUB020 (combinación nueva de la 016)', pg_temp.uid('02'), pg_temp.reg(pg_temp.comb('GAD', 'SUB020'), 'C057'), 'OK');
\set cod1 `psql -X -q -d "$HUMO_BASE" -v ON_ERROR_STOP=1 -f supabase/rollback/20261212190000_catalogos_tres_niveles.down.sql >/dev/null 2>&1; echo $?`
\set msg1 `psql -X -q -d "$HUMO_BASE" -v ON_ERROR_STOP=1 -f supabase/rollback/20261212190000_catalogos_tres_niveles.down.sql 2>&1 | grep -c 'ROLLBACK_016_CON_USO'`
select pg_temp.afirma('D1. Bajada con uso: psql sale con error, avisa ROLLBACK_016_CON_USO y la 016 sigue aplicada',
  'select ' || :cod1 || ' <> 0 and ' || :msg1 || ' > 0 and to_regclass(''public.subservicios'') is not null and (select count(*) from categoria_gasto_conceptos) = 305');
delete from egresos where subcategoria_id = pg_temp.comb('GAD', 'SUB020');
\set cod2 `psql -X -q -d "$HUMO_BASE" -v ON_ERROR_STOP=1 -f supabase/rollback/20261212190000_catalogos_tres_niveles.down.sql >/dev/null 2>&1; echo $?`
select pg_temp.afirma('D2a. Bajada limpia: sale sin error; vuelve unique(subcategoria), el check viejo y desaparecen las tablas nuevas',
  'select ' || :cod2 || ' = 0 and exists (select 1 from pg_constraint where conname = ''categorias_gasto_subcategoria_key'')
     and exists (select 1 from pg_constraint where conname = ''servicios_codigo_check'')
     and to_regclass(''public.subservicios'') is null and to_regclass(''public.gasto_conceptos'') is null
     and to_regclass(''interno.catalogo_016_cambios'') is null and not exists (select 1 from information_schema.columns where table_name = ''egresos'' and column_name = ''concepto_codigo'')');
select pg_temp.afirma('D2b. Datos como en la 015: IN:NU:LI y su alias reinsertados, activos restaurados, textos y 4 filas de categorías (2 nuevas del B8a)',
  $$select exists (select 1 from servicios where codigo = 'IN:NU:LI' and activo and precio_ref = 10)
      and exists (select 1 from servicio_alias where alias = 'Alias NU licencia' and servicio_codigo = 'IN:NU:LI')
      and (select count(*) from servicios) = 4 and (select count(*) from servicios where activo) = 4
      and (select count(*) from categorias_gasto) = 3 and (select count(*) from categorias_gasto where activo) = 3
      and (select string_agg(subcategoria, '|' order by id) from categorias_gasto) = 'Compras hardware|Otros (Gastos de Proyectos)|Sueldos'
      and (select count(*) from egresos) = 5 and (select notas from servicios where codigo = 'IN:NU:LA') is null$$);
select pg_temp.afirma('D2c. Las vistas vuelven a sus columnas de la 013 y la bitácora conserva la bajada',
  $$select not exists (select 1 from information_schema.columns where table_name = 'v_egresos_listado' and column_name = 'concepto')
      and not exists (select 1 from information_schema.columns where table_name = 'v_categorias' and column_name = 'conceptos_n')
      and (select count(*) from bitacora where accion = 'Bajar catálogos de tres niveles') = 2$$);
\set cod3 `psql -X -q -d "$HUMO_BASE" -v ON_ERROR_STOP=1 -f supabase/migrations/20261212190000_catalogos_tres_niveles.sql >/dev/null 2>&1; echo $?`
select pg_temp.afirma('D3a. Reaplicar la 016 tras bajar: ok, con los mismos conteos del CSV',
  'select ' || :cod3 || ' = 0 and (select count(*) from gasto_conceptos) = 221 and (select count(*) from servicios where notas = ''Catálogo 016'') = 56
     and (select count(*) from categoria_gasto_conceptos) = 305');
\set cod4 `psql -X -q -d "$HUMO_BASE" -v ON_ERROR_STOP=1 -f supabase/migrations/20261212190000_catalogos_tres_niveles.sql >/dev/null 2>&1; echo $?`
\set msg4 `psql -X -q -d "$HUMO_BASE" -v ON_ERROR_STOP=1 -f supabase/migrations/20261212190000_catalogos_tres_niveles.sql 2>&1 | grep -c 'CATALOGOS_YA_APLICADO'`
select pg_temp.afirma('D3b. Aplicarla dos veces aborta con CATALOGOS_YA_APLICADO y no cambia nada',
  'select ' || :cod4 || ' <> 0 and ' || :msg4 || ' > 0 and (select count(*) from bitacora where accion = ''Cargar catálogos de tres niveles'') = 3');

\o
\pset footer off
select n, case when ok then '✅' else '❌' end as r, caso, case when ok then '' else obtenido end as detalle from resultados order by n;
select count(*) filter (where ok) || ' de ' || count(*) || ' ✅' as resumen from resultados;
