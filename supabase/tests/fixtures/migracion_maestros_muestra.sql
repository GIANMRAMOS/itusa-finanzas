-- =============================================================================
-- Migración de maestros (EP-10, solo maestros) · CARGA
-- Archivo de origen: muestra-sintetica.xlsx
-- sha256: 72926ddcbf9db226b89ac05aaf87348cf8b93e1a54188a1a78cc61d40a334f27
-- Contenido: 5 clientes, 1 alias, 6 subcategorías, 11 proveedores.
-- Se aplica con psql, conexión directa o session pooler (nunca el transaction pooler):
--   psql "$SIFI_DB_URL" -v ON_ERROR_STOP=1 -f <este archivo>
-- Idempotente: se puede aplicar más de una vez; lo que ya existe se conserva y se anota.
-- Una sola transacción: si algo falla, no queda nada cargado.
-- =============================================================================
\set ON_ERROR_STOP on
set standard_conforming_strings = on;
begin;
set local statement_timeout = 0;
set local sifi.migracion = 'on';

-- 0. Comprobaciones previas: si algo falla, no se escribe nada.
-- 0a. La migración 010 (proveedores, HU-06.4) debe estar aplicada: el orden en remoto es 009, 010 y esta carga (D-3).
do $mig$
begin
  if to_regclass('public.proveedores') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'egresos' and column_name = 'proveedor_id') then
    raise exception 'FALTA_MIGRACION_010' using errcode = 'P0001',
      detail = 'Aplique la migración 010 (proveedores) antes de cargar el histórico.';
  end if;
end
$mig$;

-- 0b. Maestros existentes
create temp table mig_maestros_claves (tabla text not null, clave text not null, clave2 text) on commit drop;
create temp table mig_maestros_conteo (orden integer not null, tabla text primary key, esperado integer not null, existian integer not null, existian_no_migrados integer not null) on commit drop;
create temp table mig_maestros_diferencias (tabla text not null, clave text not null, campo text not null, existente text, excel text) on commit drop;
insert into pg_temp.mig_maestros_claves (tabla, clave, clave2)
select v.tabla, case when v.tabla = 'categorias_gasto' then v.clave else interno.normalizar(v.clave) end,
       case when v.clave2 is null then null else interno.normalizar(v.clave2) end
from (values
  ('categorias_gasto', 'Compras hardware', null),
  ('categorias_gasto', 'Licencias software', null),
  ('categorias_gasto', 'Otros (Gastos de Proyectos)', null),
  ('categorias_gasto', 'Otros (Gastos Administrativos)', null),
  ('categorias_gasto', 'Otros (Gastos Financieros)', null),
  ('categorias_gasto', 'Sueldos', null),
  ('proveedores', 'Banco', null),
  ('proveedores', 'Papelería', null),
  ('proveedores', 'Pendiente de revisión A', null),
  ('proveedores', 'Pendiente de revisión B', null),
  ('proveedores', 'Planilla enero', null),
  ('proveedores', 'Proveedor hardware', null),
  ('proveedores', 'Proveedor infraestructura', null),
  ('proveedores', 'Proveedor licencias', null),
  ('proveedores', 'Proveedor Uno', null),
  ('proveedores', 'Redondeo', null),
  ('proveedores', 'Sin proveedor', null),
  ('clientes', 'Alfa Servicios SA', null),
  ('clientes', 'Beta Comercial', null),
  ('clientes', 'Gamma Logística', null),
  ('clientes', 'Delta Tech', null),
  ('clientes', 'EPSILON INDUSTRIAL', null),
  ('cliente_alias', 'EPSILON INDUSTRIAL', 'Épsilon Industrial')
) as v(tabla, clave, clave2);
insert into pg_temp.mig_maestros_conteo (orden, tabla, esperado, existian, existian_no_migrados)
select v.orden, v.tabla, v.esperado, p.presentes, p.no_migrados
from (values
  (1, 'categorias_gasto', 6),
  (2, 'proveedores', 11),
  (3, 'clientes', 5),
  (4, 'cliente_alias', 1)
) as v(orden, tabla, esperado)
join (
  select 'categorias_gasto'::text as tabla, count(*) as presentes, count(*) filter (where not g.migrado) as no_migrados
    from public.categorias_gasto g
    where g.subcategoria in (select k.clave from pg_temp.mig_maestros_claves k where k.tabla = 'categorias_gasto')
  union all
  select 'proveedores', count(*), count(*) filter (where not p.migrado)
    from public.proveedores p
    where p.nombre_norm in (select k.clave from pg_temp.mig_maestros_claves k where k.tabla = 'proveedores')
  union all
  select 'clientes', count(*), count(*) filter (where not c.migrado)
    from public.clientes c
    where c.nombre_norm in (select k.clave from pg_temp.mig_maestros_claves k where k.tabla = 'clientes')
  union all
  select 'cliente_alias', count(*), 0::bigint
    from public.cliente_alias a
    join public.clientes c on c.id = a.cliente_id
    join pg_temp.mig_maestros_claves k on k.tabla = 'cliente_alias' and k.clave = c.nombre_norm and k.clave2 = a.alias_norm
) p on p.tabla = v.tabla;
insert into pg_temp.mig_maestros_diferencias (tabla, clave, campo, existente, excel)
select 'categorias_gasto', v.subcategoria, d.campo, d.existente, d.excel
from (values
  ('Compras hardware', 'Gastos de Proyectos', 'directo', 'hardware_materiales'),
  ('Licencias software', 'Gastos de Proyectos', 'directo', 'licencias'),
  ('Otros (Gastos de Proyectos)', 'Gastos de Proyectos', 'directo', 'otros_directos'),
  ('Otros (Gastos Administrativos)', 'Gastos Administrativos', 'general', null),
  ('Otros (Gastos Financieros)', 'Gastos Financieros', 'no_operativo', null),
  ('Sueldos', 'Gastos de Planilla', 'general', null)
) as v(subcategoria, categoria, naturaleza, grupo)
join public.categorias_gasto g on g.subcategoria = v.subcategoria
cross join lateral (values
  ('categoria', g.categoria, v.categoria),
  ('naturaleza', g.naturaleza, v.naturaleza),
  ('grupo', g.grupo, v.grupo),
  ('migrado', g.migrado::text, 'true')
) as d(campo, existente, excel)
where d.existente is distinct from d.excel;
insert into pg_temp.mig_maestros_diferencias (tabla, clave, campo, existente, excel)
select 'proveedores', v.nombre, d.campo, d.existente, d.excel
from (values
  ('Banco', 'true'),
  ('Papelería', 'true'),
  ('Pendiente de revisión A', 'true'),
  ('Pendiente de revisión B', 'true'),
  ('Planilla enero', 'true'),
  ('Proveedor hardware', 'true'),
  ('Proveedor infraestructura', 'true'),
  ('Proveedor licencias', 'true'),
  ('Proveedor Uno', 'true'),
  ('Redondeo', 'true'),
  ('Sin proveedor', 'false')
) as v(nombre, activo)
join public.proveedores p on p.nombre_norm = interno.normalizar(v.nombre)
cross join lateral (values
  ('nombre', p.nombre, v.nombre),
  ('activo', p.activo::text, v.activo),
  ('migrado', p.migrado::text, 'true')
) as d(campo, existente, excel)
where d.existente is distinct from d.excel;
insert into pg_temp.mig_maestros_diferencias (tabla, clave, campo, existente, excel)
select 'clientes', v.nombre, d.campo, d.existente, d.excel
from (values
  ('Alfa Servicios SA', 'recurrente', null, null, null),
  ('Beta Comercial', 'nuevo', null, null, null),
  ('Gamma Logística', 'golondrino', null, null, null),
  ('Delta Tech', null, null, null, null),
  ('EPSILON INDUSTRIAL', null, 'Industria de prueba', null, null)
) as v(nombre, tipo, industria, contacto, notas)
join public.clientes c on c.nombre_norm = interno.normalizar(v.nombre)
cross join lateral (values
  ('nombre', c.nombre, v.nombre),
  ('tipo', c.tipo, v.tipo),
  ('industria', c.industria, v.industria),
  ('contacto', c.contacto, v.contacto),
  ('notas', c.notas, v.notas),
  ('migrado', c.migrado::text, 'true')
) as d(campo, existente, excel)
where d.existente is distinct from d.excel;

-- 1. categorias_gasto
insert into public.categorias_gasto (categoria, subcategoria, naturaleza, grupo, migrado) values
  ('Gastos de Proyectos', 'Compras hardware', 'directo', 'hardware_materiales', true),
  ('Gastos de Proyectos', 'Licencias software', 'directo', 'licencias', true),
  ('Gastos de Proyectos', 'Otros (Gastos de Proyectos)', 'directo', 'otros_directos', true),
  ('Gastos Administrativos', 'Otros (Gastos Administrativos)', 'general', null, true),
  ('Gastos Financieros', 'Otros (Gastos Financieros)', 'no_operativo', null, true),
  ('Gastos de Planilla', 'Sueldos', 'general', null, true)
on conflict (subcategoria) do nothing;

-- 2. proveedores (uno por nombre normalizado; «Sin proveedor» desactivado; los existentes se reutilizan)
insert into public.proveedores (nombre, activo, migrado) values
  ('Banco', true, true),
  ('Papelería', true, true),
  ('Pendiente de revisión A', true, true),
  ('Pendiente de revisión B', true, true),
  ('Planilla enero', true, true),
  ('Proveedor hardware', true, true),
  ('Proveedor infraestructura', true, true),
  ('Proveedor licencias', true, true),
  ('Proveedor Uno', true, true),
  ('Redondeo', true, true),
  ('Sin proveedor', false, true)
on conflict on constraint proveedores_nombre_unico do nothing;

-- 3. clientes (y el alias de los nombres unificados, D31)
insert into public.clientes (nombre, tipo, industria, contacto, notas, migrado) values
  ('Alfa Servicios SA', 'recurrente', null, null, null, true),
  ('Beta Comercial', 'nuevo', null, null, null, true),
  ('Gamma Logística', 'golondrino', null, null, null, true),
  ('Delta Tech', null, null, null, null, true),
  ('EPSILON INDUSTRIAL', null, 'Industria de prueba', null, null, true)
on conflict on constraint clientes_nombre_unico do nothing;
insert into public.cliente_alias (cliente_id, alias)
select c.id, v.alias
from (values
  ('EPSILON INDUSTRIAL', 'Épsilon Industrial')
) as v(nombre, alias)
join public.clientes c on c.nombre_norm = interno.normalizar(v.nombre)
on conflict on constraint cliente_alias_unico do nothing;

-- 4. bitácora de la migración de maestros
with r as (
  select c.orden, c.tabla, c.esperado, c.existian, p.presentes - c.existian as insertados, p.presentes, c.existian_no_migrados,
         case when p.presentes = c.esperado then 'completo' else 'FALTAN' end as estado
  from pg_temp.mig_maestros_conteo c
  join (
  select 'categorias_gasto'::text as tabla, count(*) as presentes, count(*) filter (where not g.migrado) as no_migrados
    from public.categorias_gasto g
    where g.subcategoria in (select k.clave from pg_temp.mig_maestros_claves k where k.tabla = 'categorias_gasto')
  union all
  select 'proveedores', count(*), count(*) filter (where not p.migrado)
    from public.proveedores p
    where p.nombre_norm in (select k.clave from pg_temp.mig_maestros_claves k where k.tabla = 'proveedores')
  union all
  select 'clientes', count(*), count(*) filter (where not c.migrado)
    from public.clientes c
    where c.nombre_norm in (select k.clave from pg_temp.mig_maestros_claves k where k.tabla = 'clientes')
  union all
  select 'cliente_alias', count(*), 0::bigint
    from public.cliente_alias a
    join public.clientes c on c.id = a.cliente_id
    join pg_temp.mig_maestros_claves k on k.tabla = 'cliente_alias' and k.clave = c.nombre_norm and k.clave2 = a.alias_norm
  ) p on p.tabla = c.tabla
)
select interno.registrar('Migrar maestros', 'migracion', 'EP-10',
  'Archivo muestra-sintetica.xlsx (sha256 72926ddcbf9db226b89ac05aaf87348cf8b93e1a54188a1a78cc61d40a334f27): solo maestros, ' || format('%s clientes, %s subcategorías, %s proveedores y %s alias nuevos',
    (select insertados from r where tabla = 'clientes'), (select insertados from r where tabla = 'categorias_gasto'),
    (select insertados from r where tabla = 'proveedores'), (select insertados from r where tabla = 'cliente_alias')),
  '{"archivo":"muestra-sintetica.xlsx","sha256":"72926ddcbf9db226b89ac05aaf87348cf8b93e1a54188a1a78cc61d40a334f27","modo":"maestros"}'::jsonb
    || jsonb_build_object(
         'conteo', (select jsonb_object_agg(tabla, jsonb_build_object('esperado', esperado, 'existian', existian, 'insertados', insertados)) from r),
         'conservados_con_diferencias', (select coalesce(jsonb_agg(to_jsonb(d)), '[]'::jsonb) from pg_temp.mig_maestros_diferencias d)));

-- 5. conteo: MAESTROS_INCOMPLETOS deshace todo si falta alguno
select r.tabla, r.esperado, r.existian, r.insertados, r.presentes, r.existian_no_migrados, r.estado
from (
  select c.orden, c.tabla, c.esperado, c.existian, p.presentes - c.existian as insertados, p.presentes, c.existian_no_migrados,
         case when p.presentes = c.esperado then 'completo' else 'FALTAN' end as estado
  from pg_temp.mig_maestros_conteo c
  join (
  select 'categorias_gasto'::text as tabla, count(*) as presentes, count(*) filter (where not g.migrado) as no_migrados
    from public.categorias_gasto g
    where g.subcategoria in (select k.clave from pg_temp.mig_maestros_claves k where k.tabla = 'categorias_gasto')
  union all
  select 'proveedores', count(*), count(*) filter (where not p.migrado)
    from public.proveedores p
    where p.nombre_norm in (select k.clave from pg_temp.mig_maestros_claves k where k.tabla = 'proveedores')
  union all
  select 'clientes', count(*), count(*) filter (where not c.migrado)
    from public.clientes c
    where c.nombre_norm in (select k.clave from pg_temp.mig_maestros_claves k where k.tabla = 'clientes')
  union all
  select 'cliente_alias', count(*), 0::bigint
    from public.cliente_alias a
    join public.clientes c on c.id = a.cliente_id
    join pg_temp.mig_maestros_claves k on k.tabla = 'cliente_alias' and k.clave = c.nombre_norm and k.clave2 = a.alias_norm
  ) p on p.tabla = c.tabla
) r
order by r.orden;
-- Conservados con datos distintos del Excel (se conserva lo existente):
select tabla, clave, campo, existente, excel from pg_temp.mig_maestros_diferencias order by tabla, clave, campo;
do $mig$
declare
  faltan text;
begin
  select string_agg(r.tabla, ', ' order by r.orden) into faltan from (
    select c.orden, c.tabla, c.esperado, c.existian, p.presentes - c.existian as insertados, p.presentes, c.existian_no_migrados,
         case when p.presentes = c.esperado then 'completo' else 'FALTAN' end as estado
  from pg_temp.mig_maestros_conteo c
  join (
  select 'categorias_gasto'::text as tabla, count(*) as presentes, count(*) filter (where not g.migrado) as no_migrados
    from public.categorias_gasto g
    where g.subcategoria in (select k.clave from pg_temp.mig_maestros_claves k where k.tabla = 'categorias_gasto')
  union all
  select 'proveedores', count(*), count(*) filter (where not p.migrado)
    from public.proveedores p
    where p.nombre_norm in (select k.clave from pg_temp.mig_maestros_claves k where k.tabla = 'proveedores')
  union all
  select 'clientes', count(*), count(*) filter (where not c.migrado)
    from public.clientes c
    where c.nombre_norm in (select k.clave from pg_temp.mig_maestros_claves k where k.tabla = 'clientes')
  union all
  select 'cliente_alias', count(*), 0::bigint
    from public.cliente_alias a
    join public.clientes c on c.id = a.cliente_id
    join pg_temp.mig_maestros_claves k on k.tabla = 'cliente_alias' and k.clave = c.nombre_norm and k.clave2 = a.alias_norm
  ) p on p.tabla = c.tabla
  ) r
  where r.estado = 'FALTAN';
  if faltan is not null then
    raise exception 'MAESTROS_INCOMPLETOS' using errcode = 'P0001',
      detail = 'Faltan maestros por cargar en: ' || faltan;
  end if;
end
$mig$;

commit;
