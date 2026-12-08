-- =============================================================================
-- Migración del histórico (EP-10) · CARGA
-- Archivo de origen: muestra-sintetica.xlsx
-- sha256: 72926ddcbf9db226b89ac05aaf87348cf8b93e1a54188a1a78cc61d40a334f27
-- Rango: desde 2025-01-01; cierre hasta 2026-09
-- Contenido: 8 facturas, 12 egresos, 5 clientes.
-- Se aplica con psql, conexión directa o session pooler (nunca el transaction pooler):
--   psql "$SIFI_DB_URL" -v ON_ERROR_STOP=1 -f <este archivo>
-- Una sola transacción: si algo falla o el cuadre no da 0, no queda nada cargado.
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
-- 0b. Ambiente limpio y sin choques. Los clientes y subcategorías que ya cargó «generar-maestros» (migrado) se reutilizan.
do $mig$
begin
  if exists (select 1 from public.parametros where migrado_hasta is not null)
     or exists (select 1 from public.facturas where origen = 'historico')
     or exists (select 1 from public.egresos where origen = 'historico')
     or exists (select 1 from public.migracion_controles) then
    raise exception 'YA_MIGRADO' using errcode = 'P0001',
      detail = 'El histórico ya está migrado: ejecute revertir.sql antes de volver a cargar.';
  end if;
  if exists (select 1 from public.periodos where estado = 'cerrado' and mes between '2025-01-01'::date and '2026-09-01'::date) then
    raise exception 'PERIODO_CERRADO_EN_RANGO' using errcode = 'P0001',
      detail = 'Hay periodos cerrados dentro del rango que se va a cerrar.';
  end if;
  if exists (select 1 from public.contratos where id = any (array[1, 2]::bigint[]))
     or exists (select 1 from public.proyectos where id = any (array[1, 2, 3, 4]::bigint[]))
     or exists (select 1 from public.facturas where num = any (array[1001, 1002, 1003, 1004, 1005, 1006, 1007, 1008]::integer[])) then
    raise exception 'CHOQUE_DE_IDS' using errcode = 'P0001',
      detail = 'Ya existen contratos, proyectos o facturas con los mismos identificadores.';
  end if;
end
$mig$;
do $mig$
declare
  choques text;
begin
  select string_agg(t.n, ', ' order by t.n) into choques from (
    select 'servicio ' || codigo as n from public.servicios where codigo = any (array['MI:IM:LA', 'BI:AL:LI', 'NC:NC:HW', 'AD:DH:LA', 'IN:NU:LA', 'IN:NU:LI']::text[])
    union all
    select 'subcategoría ' || subcategoria from public.categorias_gasto where not migrado and subcategoria = any (array['Compras hardware', 'Licencias software', 'Otros (Gastos de Proyectos)', 'Otros (Gastos Administrativos)', 'Otros (Gastos Financieros)', 'Sueldos']::text[])
    union all
    select 'cliente ' || nombre from public.clientes where not migrado and nombre_norm = any (array(select interno.normalizar(n) from unnest(array['Alfa Servicios SA', 'Beta Comercial', 'Gamma Logística', 'Delta Tech', 'EPSILON INDUSTRIAL']::text[]) as n))
    order by 1 limit 20
  ) t;
  if choques is not null then
    raise exception 'CHOQUE_DE_MAESTROS' using errcode = 'P0001',
      detail = 'Ya existen servicios con los mismos códigos, o clientes/subcategorías creados en la app con los mismos nombres: ' || choques;
  end if;
end
$mig$;
-- 0c. Los clientes y subcategorías migrados antes (generar-maestros) deben seguir en el Excel: si no, el cuadre fallaría al final.
do $mig$
declare
  fuera text;
begin
  select string_agg(t.n, ', ' order by t.n) into fuera from (
    select 'cliente ' || nombre as n from public.clientes where migrado and nombre_norm <> all (array(select interno.normalizar(n) from unnest(array['Alfa Servicios SA', 'Beta Comercial', 'Gamma Logística', 'Delta Tech', 'EPSILON INDUSTRIAL']::text[]) as n))
    union all
    select 'subcategoría ' || subcategoria from public.categorias_gasto where migrado and subcategoria <> all (array['Compras hardware', 'Licencias software', 'Otros (Gastos de Proyectos)', 'Otros (Gastos Administrativos)', 'Otros (Gastos Financieros)', 'Sueldos']::text[])
    order by 1 limit 20
  ) t;
  if fuera is not null then
    raise exception 'MAESTROS_MIGRADOS_FUERA_DEL_EXCEL' using errcode = 'P0001',
      detail = 'Hay clientes o subcategorías migrados que ya no coinciden con el Excel (renombrados en la app o quitados del Excel): ' || fuera;
  end if;
end
$mig$;

-- 0d. Maestros existentes (los que ya cargó «generar-maestros» o la app se reutilizan sin tocarlos)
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

-- 1. servicios
insert into public.servicios (codigo, nombre, unidad, precio_ref, notas, migrado) values
  ('MI:IM:LA', 'Managed IT mensual', 'Mes', 100.00, null, true),
  ('BI:AL:LI', 'Licencia de soporte', 'Unidad', 25.00, null, true),
  ('NC:NC:HW', 'Cableado', 'Unidad', 10.00, null, true),
  ('AD:DH:LA', 'Desarrollo', 'Hora', 60.00, null, true),
  ('IN:NU:LA', 'Infraestructura NSu mano de obra', 'Hora', 70.00, 'Código en QuickBooks: IN:NSu:LA', true),
  ('IN:NU:LI', 'Infraestructura NSu licencia', 'Unidad', 20.00, 'Código en QuickBooks: IN:NSu:LI', true);

-- 2. categorias_gasto
insert into public.categorias_gasto (categoria, subcategoria, naturaleza, grupo, migrado) values
  ('Gastos de Proyectos', 'Compras hardware', 'directo', 'hardware_materiales', true),
  ('Gastos de Proyectos', 'Licencias software', 'directo', 'licencias', true),
  ('Gastos de Proyectos', 'Otros (Gastos de Proyectos)', 'directo', 'otros_directos', true),
  ('Gastos Administrativos', 'Otros (Gastos Administrativos)', 'general', null, true),
  ('Gastos Financieros', 'Otros (Gastos Financieros)', 'no_operativo', null, true),
  ('Gastos de Planilla', 'Sueldos', 'general', null, true)
on conflict (subcategoria) do nothing;

-- 2b. proveedores (uno por nombre normalizado; «Sin proveedor» desactivado; los existentes se reutilizan)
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

-- 4. tecnicos
insert into public.tecnicos (nombre, puesto, tipo, pago, cargas_pct, otros, horas_productivas, notas, migrado) values
  ('Técnico Uno', 'Planilla', 'planilla', 2000.00, 25.00, 100.00, 160.00, null, true),
  ('Técnico Dos', 'Técnico subcontratado (pago por trabajo)', 'subcontratado', 1500.00, 0.00, 0.00, null, null, true);

-- 5. contratos (con su id del Excel; luego se ajusta la secuencia)
insert into public.contratos (id, cliente_id, servicio_codigo, inicio, fin, fee, horas_incluidas, tarifa_extra, notas, migrado)
overriding system value
select v.id::bigint, c.id, v.servicio, v.inicio::date, v.fin::date, v.fee::numeric, v.horas::numeric, v.tarifa::numeric, v.notas, true
from (values
  (1, 'Alfa Servicios SA', 'MI:IM:LA', '2025-01-01', null, 500.00, null, null, null),
  (2, 'Beta Comercial', 'MI:IM:LA', '2025-06-01', null, 300.00, null, null, null)
) as v(id, cliente, servicio, inicio, fin, fee, horas, tarifa, notas)
join public.clientes c on c.nombre_norm = interno.normalizar(v.cliente);
select setval(pg_get_serial_sequence('public.contratos', 'id'), (select max(id) from public.contratos));

-- 6. proyectos (con su id del Excel; luego se ajusta la secuencia)
insert into public.proyectos (id, cliente_id, nombre, inicio, fin, venta_presup, costo_presup, estado, migrado)
overriding system value
select v.id::bigint, c.id, v.nombre, v.inicio::date, v.fin::date, v.venta::numeric, v.costo::numeric, v.estado, true
from (values
  (1, 'Gamma Logística', 'Red de oficina', '2025-03-01', '2025-04-01', null, null, 'cerrado'),
  (2, 'Delta Tech', 'Migración de servidores', '2025-05-01', null, null, null, 'en_curso'),
  (3, 'Delta Tech', 'Cableado de sucursal', '2025-05-15', '2025-05-10', null, null, 'cerrado'),
  (4, 'Alfa Servicios SA', 'Sitio web', '2025-09-01', null, 800.00, 300.00, 'en_curso')
) as v(id, cliente, nombre, inicio, fin, venta, costo, estado)
join public.clientes c on c.nombre_norm = interno.normalizar(v.cliente);
select setval(pg_get_serial_sequence('public.proyectos', 'id'), (select max(id) from public.proyectos));

-- 7. facturas y líneas
insert into public.facturas (num, fecha, cliente_id, contrato_id, proyecto_id, desde, hasta, estado, origen, emitida_en)
select v.num::integer, v.fecha::date, c.id, v.contrato::bigint, v.proyecto::bigint, v.desde::date, v.hasta::date, 'emitida', 'historico',
       (v.fecha::date + time '12:00') at time zone 'America/New_York'
from (values
  (1001, '2025-01-31', 'Alfa Servicios SA', 1, null, null, null),
  (1002, '2025-02-10', 'Beta Comercial', null, null, null, null),
  (1003, '2025-03-05', 'Gamma Logística', null, 1, null, null),
  (1004, '2025-06-10', 'Delta Tech', null, 2, null, null),
  (1005, '2026-02-01', 'Alfa Servicios SA', 1, null, null, null),
  (1006, '2026-10-15', 'Beta Comercial', 2, null, null, null),
  (1007, '2025-09-15', 'EPSILON INDUSTRIAL', null, null, null, null),
  (1008, '2025-10-20', 'Alfa Servicios SA', null, 4, null, null)
) as v(num, fecha, cliente, contrato, proyecto, desde, hasta)
join public.clientes c on c.nombre_norm = interno.normalizar(v.cliente)
order by v.num;
insert into public.factura_lineas (factura_id, n, servicio_codigo, descripcion, cantidad, precio)
select f.id, v.n::smallint, v.servicio, v.descripcion, v.cantidad::numeric, v.precio::numeric
from (values
  (1001, 1, 'MI:IM:LA', 'Servicio de prueba 1001-1', 1.00, 500.00),
  (1002, 1, 'BI:AL:LI', 'Servicio de prueba 1002-1', 2.00, 25.00),
  (1002, 2, 'NC:NC:HW', 'Servicio de prueba 1002-2', 1.00, 10.00),
  (1003, 1, 'AD:DH:LA', 'Servicio de prueba 1003-1', 10.00, 60.00),
  (1004, 1, 'AD:DH:LA', 'Servicio de prueba 1004-1', 5.00, 60.00),
  (1004, 2, 'NC:NC:HW', 'Servicio de prueba 1004-2', 10.00, 10.00),
  (1004, 3, 'BI:AL:LI', 'Servicio de prueba 1004-3', 1.00, 25.00),
  (1005, 1, 'MI:IM:LA', 'Servicio de prueba 1005-1 [QB: 3 × 33.3333]', 1.00, 100.00),
  (1006, 1, 'MI:IM:LA', 'Servicio de prueba 1006-1', 1.00, 300.00),
  (1007, 1, 'IN:NU:LA', 'Servicio de prueba 1007-1', 2.00, 50.00),
  (1007, 2, 'IN:NU:LI', 'Servicio de prueba 1007-2', 1.00, -25.00),
  (1007, 3, 'MI:IM:LA', 'Servicio de prueba 1007-3', 1.00, -20.00),
  (1008, 1, 'AD:DH:LA', 'Servicio de prueba 1008-1', 2.00, 50.00),
  (1008, 2, 'MI:IM:LA', 'Servicio de prueba 1008-2', 1.00, 100.00)
) as v(num, n, servicio, descripcion, cantidad, precio)
join public.facturas f on f.num = v.num::integer;

-- 8. egresos (con los _cierre de los meses que se cerrarán)
insert into public.egresos (fecha, proveedor, proveedor_id, descripcion, monto, devolucion, subcategoria_id, factura_linea_id, cliente_id, contrato_id, proyecto_id,
                            estado, motivo_rechazo, origen, metodo_pago, qbo_ref, qbo_clase, qbo_aprobacion, cliente_origen, observacion,
                            naturaleza_cierre, grupo_cierre)
select v.fecha::date, v.proveedor, pv.id, v.descripcion, v.monto::numeric, v.devolucion::boolean, sc.id, fl.id, c.id, v.contrato::bigint, v.proyecto::bigint,
       v.estado, v.motivo, 'historico', v.metodo, v.qbo_ref, v.qbo_clase, v.qbo_aprobacion, v.cliente_origen, v.observacion,
       v.naturaleza_cierre, v.grupo_cierre
from (values
  (1, '2025-01-10', 'Planilla enero', 'Concepto de prueba', 1000.00, false, 'Sueldos', null, null, null, null, null, 'aprobado', null, null, null, null, 'José', null, null, 'general', null),
  (2, '2025-02-12', 'Proveedor hardware', 'Concepto de prueba', 30.00, false, 'Compras hardware', 1002, 1, null, null, null, 'aprobado', null, null, null, null, 'approved', null, null, 'directo', 'hardware_materiales'),
  (3, '2025-03-06', 'Proveedor licencias', 'Concepto de prueba', 120.00, false, 'Licencias software', null, null, 'Gamma Logística', null, 1, 'aprobado', null, null, null, null, 'Approved', null, null, 'directo', 'licencias'),
  (4, '2025-06-11', 'Banco', 'Concepto de prueba', -15.00, true, 'Otros (Gastos Financieros)', null, null, null, null, null, 'aprobado', null, null, null, null, null, null, null, 'no_operativo', null),
  (5, '2025-07-01', 'Papelería', 'Concepto de prueba', 45.50, false, 'Otros (Gastos Administrativos)', null, null, null, null, null, 'aprobado', null, null, null, null, 'Itusa', null, null, 'general', null),
  (6, '2025-08-02', 'Pendiente de revisión A', 'Concepto de prueba', 70.00, false, 'Otros (Gastos de Proyectos)', null, null, null, null, null, 'aprobado', null, null, null, null, 'NOT approved', null, null, 'directo', 'otros_directos'),
  (7, '2025-08-03', 'Pendiente de revisión B', 'Concepto de prueba', 90.00, false, 'Otros (Gastos de Proyectos)', null, null, null, null, null, 'rechazado', 'Rechazo de prueba (dato sintético)', null, null, null, 'NOT approved', null, null, 'directo', 'otros_directos'),
  (8, '2025-09-16', 'Proveedor infraestructura', 'Concepto de prueba', 40.00, false, 'Compras hardware', 1007, 1, null, null, null, 'aprobado', null, null, null, null, 'approved', null, null, 'directo', 'hardware_materiales'),
  (9, '2025-09-20', 'Sin proveedor', 'Concepto de prueba', 12.34, false, 'Otros (Gastos Administrativos)', null, null, null, null, null, 'aprobado', null, null, null, null, 'approved', null, null, 'general', null),
  (10, '2025-10-25', 'Redondeo', 'Concepto de prueba', 10.01, false, 'Otros (Gastos Administrativos)', null, null, null, null, null, 'aprobado', null, null, null, null, 'approved', null, null, 'general', null),
  (11, '2026-09-30', 'Proveedor Uno', 'Concepto de prueba', 60.00, false, 'Otros (Gastos Administrativos)', null, null, null, null, null, 'aprobado', null, null, null, null, 'josé', null, null, 'general', null),
  (12, '2026-10-05', 'proveedor  uno', 'Concepto de prueba', 25.00, false, 'Licencias software', null, null, 'Beta Comercial', 2, null, 'aprobado', null, null, null, null, 'approved', null, null, null, null)
) as v(pos, fecha, proveedor, descripcion, monto, devolucion, subcategoria, factura_num, factura_linea, cliente, contrato, proyecto,
       estado, motivo, metodo, qbo_ref, qbo_clase, qbo_aprobacion, cliente_origen, observacion, naturaleza_cierre, grupo_cierre)
join public.categorias_gasto sc on sc.subcategoria = v.subcategoria
join public.proveedores pv on pv.nombre_norm = interno.normalizar(v.proveedor)
left join public.clientes c on c.nombre_norm = interno.normalizar(v.cliente)
left join (public.factura_lineas fl join public.facturas f on f.id = fl.factura_id)
  on f.num = v.factura_num::integer and fl.n = v.factura_linea::smallint
order by v.pos;
-- Comprobaciones internas: los códigos siguen el orden de carga y no se perdió ningún vínculo.
do $mig$
begin
  if exists (select 1 from (select fecha, lag(fecha) over (order by id) as previa from public.egresos where origen = 'historico') t where t.fecha < t.previa) then
    raise exception 'ORDEN_EGRESOS' using errcode = 'P0001', detail = 'Los códigos de egreso no siguen el orden de fecha de la carga.';
  end if;
  if (select count(*) filter (where factura_linea_id is not null) from public.egresos where origen = 'historico') <> 2
     or (select count(*) filter (where cliente_id is not null) from public.egresos where origen = 'historico') <> 2
     or (select count(*) filter (where contrato_id is not null) from public.egresos where origen = 'historico') <> 1
     or (select count(*) filter (where proyecto_id is not null) from public.egresos where origen = 'historico') <> 1 then
    raise exception 'VINCULOS_PERDIDOS' using errcode = 'P0001', detail = 'Algún egreso quedó sin su vínculo (línea, cliente, contrato o proyecto).';
  end if;
  if (select count(*) from public.egresos where origen = 'historico') <> 12
     or (select count(distinct proveedor_id) from public.egresos where origen = 'historico') <> 11 then
    raise exception 'PROVEEDORES_PERDIDOS' using errcode = 'P0001', detail = 'Algún egreso quedó sin proveedor o los proveedores enlazados no son los esperados.';
  end if;
end
$mig$;

-- 9. valores de control de la fuente
insert into public.migracion_controles (clave, orden, grupo, descripcion, tipo, valor_fuente, bloqueante, nota) values
  ('facturas_n', 1, 'facturas', 'Facturas migradas', 'conteo', 8.00, true, 'sha256 del archivo: 72926ddcbf9db226b89ac05aaf87348cf8b93e1a54188a1a78cc61d40a334f27'),
  ('lineas_n', 2, 'facturas', 'Líneas de factura migradas', 'conteo', 14.00, true, null),
  ('facturado_total', 3, 'facturas', 'Facturado total (Σ subtotal)', 'monto', 2240.00, true, null),
  ('facturado_2025', 4, 'facturas', 'Facturado 2025', 'monto', 1840.00, true, null),
  ('facturado_2026', 5, 'facturas', 'Facturado 2026', 'monto', 400.00, true, null),
  ('facturado_recurrente', 6, 'facturas', 'Facturado recurrente (columna Segmento del Excel)', 'monto', 1000.00, false, 'Informativo: con referencias distintas por línea el segmento de la factura puede diferir.'),
  ('facturado_proyecto', 7, 'facturas', 'Facturado de proyecto (columna Segmento del Excel)', 'monto', 1100.00, false, 'Informativo: con referencias distintas por línea el segmento de la factura puede diferir.'),
  ('facturado_a_demanda', 8, 'facturas', 'Facturado a demanda (columna Segmento del Excel)', 'monto', 140.00, false, 'Informativo: con referencias distintas por línea el segmento de la factura puede diferir.'),
  ('egresos_fuente_n', 9, 'egresos', 'Egresos en el Excel (todas las filas de Costos)', 'conteo', 14.00, false, 'Solo referencia: fuente = migrados + excluidos + filas no movimiento.'),
  ('egresos_fuente_monto', 10, 'egresos', 'Monto de los egresos en el Excel', 'monto', 1567.85, false, null),
  ('egresos_excluidos_n', 11, 'egresos', 'Egresos excluidos por rango (antes de 2025-01-01)', 'conteo', 2.00, false, null),
  ('egresos_excluidos_monto', 12, 'egresos', 'Monto de los egresos excluidos por rango', 'monto', 80.00, false, null),
  ('egresos_no_movimiento_n', 13, 'egresos', 'Filas no movimiento (vacías o totales) ignoradas', 'conteo', 0.00, false, null),
  ('egresos_n', 14, 'egresos', 'Egresos migrados', 'conteo', 12.00, true, null),
  ('egresos_monto', 15, 'egresos', 'Monto de los egresos migrados (con signo)', 'monto', 1487.85, true, null),
  ('not_approved_n', 16, 'egresos', 'Egresos «NOT approved» migrados', 'conteo', 2.00, true, null),
  ('not_approved_excluidos_n', 17, 'egresos', 'Egresos «NOT approved» excluidos por rango', 'conteo', 1.00, false, 'Fuera del rango (antes de 2025-01-01): no se migran.'),
  ('egresos_aprobado_monto', 18, 'egresos', 'Monto de egresos aprobados', 'monto', 1397.85, true, null),
  ('not_approved_rechazado_n', 19, 'egresos', '«NOT approved» rechazados (D14)', 'conteo', 1.00, true, null),
  ('not_approved_rechazado_monto', 20, 'egresos', 'Monto de los «NOT approved» rechazados (D14)', 'monto', 90.00, true, null),
  ('egresos_pendientes_historicos', 21, 'egresos', 'Egresos históricos pendientes', 'conteo', 0.00, true, 'D14: no debe quedar ninguno pendiente.'),
  ('egresos_cierre_nulo', 22, 'cierre', 'Egresos de meses cerrados con naturaleza de cierre nula', 'conteo', 0.00, true, 'H-R1'),
  ('aprobacion_approved_n', 23, 'egresos', 'Egresos con «Aprobación (origen)» = «approved» / «Approved»', 'conteo', 6.00, false, null),
  ('aprobacion_itusa_n', 24, 'egresos', 'Egresos con «Aprobación (origen)» = «Itusa»', 'conteo', 1.00, false, null),
  ('aprobacion_jose_n', 25, 'egresos', 'Egresos con «Aprobación (origen)» = «josé» / «José»', 'conteo', 2.00, false, null),
  ('aprobacion_not_approved_n', 26, 'egresos', 'Egresos con «Aprobación (origen)» = «NOT approved»', 'conteo', 2.00, false, null),
  ('aprobacion_vacio_n', 27, 'egresos', 'Egresos con «Aprobación (origen)» = «(vacío)»', 'conteo', 1.00, false, null),
  ('meses_cerrados', 28, 'cierre', 'Meses cerrados (2025-01 a 2026-09)', 'conteo', 21.00, true, null),
  ('clientes_n', 29, 'maestros', 'Clientes migrados', 'conteo', 5.00, true, 'Filas del Excel (6) menos 1 unificada(s) por nombre repetido al normalizar (D31): se cuentan los clientes resultantes.'),
  ('contratos_n', 30, 'maestros', 'Contratos migrados', 'conteo', 2.00, true, null),
  ('proyectos_n', 31, 'maestros', 'Proyectos migrados', 'conteo', 4.00, true, null),
  ('servicios_n', 32, 'maestros', 'Servicios migrados', 'conteo', 6.00, true, null),
  ('categorias_n', 33, 'maestros', 'Subcategorías de gasto migrados', 'conteo', 6.00, true, null),
  ('tecnicos_n', 34, 'maestros', 'Técnicos migrados', 'conteo', 2.00, true, null),
  ('resumen_ingresos_2026_01_10', 35, 'fuente', 'Ingresos de la hoja Resumen (2026, meses 1 a 10)', 'monto', 1560.00, false, 'Informativo: la hoja Resumen aplica su propio criterio a los «NOT approved» y prorratea costos.'),
  ('fecha_corte', 36, 'fuente', 'Fecha de corte de los datos (AAAAMMDD)', 'conteo', 20261030.00, false, null);

-- 10. bitácora de la migración
select interno.registrar('Migrar histórico', 'migracion', 'EP-10', 'Archivo muestra-sintetica.xlsx (sha256 72926ddcbf9db226b89ac05aaf87348cf8b93e1a54188a1a78cc61d40a334f27): 8 facturas, 12 egresos, 21 meses cerrados', '{"archivo":"muestra-sintetica.xlsx","sha256":"72926ddcbf9db226b89ac05aaf87348cf8b93e1a54188a1a78cc61d40a334f27","facturas":8,"lineas":14,"egresos":12,"clientes":5,"contratos":2,"proyectos":4,"servicios":6,"categorias":6,"proveedores":11,"tecnicos":2,"decisiones_d14":2,"rechazados_d14":1,"meses_cerrados":21}'::jsonb
  || jsonb_build_object(
       'maestros_existentes', (select coalesce(jsonb_object_agg(tabla, jsonb_build_object('esperado', esperado, 'existian', existian, 'existian_no_migrados', existian_no_migrados)), '{}'::jsonb) from pg_temp.mig_maestros_conteo),
       'conservados_con_diferencias', (select coalesce(jsonb_agg(to_jsonb(d)), '[]'::jsonb) from pg_temp.mig_maestros_diferencias d)));
select interno.registrar('Decidir egreso migrado (D14)', 'egresos', e.codigo,
         case when v.decision = 'rechazado' then 'Rechazado: ' || v.motivo else 'Aprobado' end,
         jsonb_build_object('decision', v.decision, 'motivo', v.motivo, 'decidido_por', v.decidido_por, 'fila_excel', v.fila))
from (values
  (6, 11, 'aprobado', null, 'Revisor de prueba'),
  (7, 12, 'rechazado', 'Rechazo de prueba (dato sintético)', 'Revisor de prueba')
) as v(pos, fila, decision, motivo, decidido_por)
join (select codigo, row_number() over (order by id) as pos from public.egresos where origen = 'historico') e on e.pos = v.pos::bigint
order by v.pos;

-- 11 y 12. migrado_hasta y cierre de los meses migrados (al final, para que el trigger de mes cerrado no estorbe)
update public.parametros set migrado_hasta = '2026-09-01'::date where id = 1;
insert into public.periodos (mes, estado, cerrado_en, cerrado_por, justificacion) values ('2025-01-01'::date, 'cerrado', now(), null, 'Migración QuickBooks (EP-10)');
select interno.registrar('Cerrar mes', 'periodos', interno.nombre_mes('2025-01-01'::date), 'Migración del histórico (EP-10)', jsonb_build_object('mes', '2025-01', 'migracion', true));
insert into public.periodos (mes, estado, cerrado_en, cerrado_por, justificacion) values ('2025-02-01'::date, 'cerrado', now(), null, 'Migración QuickBooks (EP-10)');
select interno.registrar('Cerrar mes', 'periodos', interno.nombre_mes('2025-02-01'::date), 'Migración del histórico (EP-10)', jsonb_build_object('mes', '2025-02', 'migracion', true));
insert into public.periodos (mes, estado, cerrado_en, cerrado_por, justificacion) values ('2025-03-01'::date, 'cerrado', now(), null, 'Migración QuickBooks (EP-10)');
select interno.registrar('Cerrar mes', 'periodos', interno.nombre_mes('2025-03-01'::date), 'Migración del histórico (EP-10)', jsonb_build_object('mes', '2025-03', 'migracion', true));
insert into public.periodos (mes, estado, cerrado_en, cerrado_por, justificacion) values ('2025-04-01'::date, 'cerrado', now(), null, 'Migración QuickBooks (EP-10)');
select interno.registrar('Cerrar mes', 'periodos', interno.nombre_mes('2025-04-01'::date), 'Migración del histórico (EP-10)', jsonb_build_object('mes', '2025-04', 'migracion', true));
insert into public.periodos (mes, estado, cerrado_en, cerrado_por, justificacion) values ('2025-05-01'::date, 'cerrado', now(), null, 'Migración QuickBooks (EP-10)');
select interno.registrar('Cerrar mes', 'periodos', interno.nombre_mes('2025-05-01'::date), 'Migración del histórico (EP-10)', jsonb_build_object('mes', '2025-05', 'migracion', true));
insert into public.periodos (mes, estado, cerrado_en, cerrado_por, justificacion) values ('2025-06-01'::date, 'cerrado', now(), null, 'Migración QuickBooks (EP-10)');
select interno.registrar('Cerrar mes', 'periodos', interno.nombre_mes('2025-06-01'::date), 'Migración del histórico (EP-10)', jsonb_build_object('mes', '2025-06', 'migracion', true));
insert into public.periodos (mes, estado, cerrado_en, cerrado_por, justificacion) values ('2025-07-01'::date, 'cerrado', now(), null, 'Migración QuickBooks (EP-10)');
select interno.registrar('Cerrar mes', 'periodos', interno.nombre_mes('2025-07-01'::date), 'Migración del histórico (EP-10)', jsonb_build_object('mes', '2025-07', 'migracion', true));
insert into public.periodos (mes, estado, cerrado_en, cerrado_por, justificacion) values ('2025-08-01'::date, 'cerrado', now(), null, 'Migración QuickBooks (EP-10)');
select interno.registrar('Cerrar mes', 'periodos', interno.nombre_mes('2025-08-01'::date), 'Migración del histórico (EP-10)', jsonb_build_object('mes', '2025-08', 'migracion', true));
insert into public.periodos (mes, estado, cerrado_en, cerrado_por, justificacion) values ('2025-09-01'::date, 'cerrado', now(), null, 'Migración QuickBooks (EP-10)');
select interno.registrar('Cerrar mes', 'periodos', interno.nombre_mes('2025-09-01'::date), 'Migración del histórico (EP-10)', jsonb_build_object('mes', '2025-09', 'migracion', true));
insert into public.periodos (mes, estado, cerrado_en, cerrado_por, justificacion) values ('2025-10-01'::date, 'cerrado', now(), null, 'Migración QuickBooks (EP-10)');
select interno.registrar('Cerrar mes', 'periodos', interno.nombre_mes('2025-10-01'::date), 'Migración del histórico (EP-10)', jsonb_build_object('mes', '2025-10', 'migracion', true));
insert into public.periodos (mes, estado, cerrado_en, cerrado_por, justificacion) values ('2025-11-01'::date, 'cerrado', now(), null, 'Migración QuickBooks (EP-10)');
select interno.registrar('Cerrar mes', 'periodos', interno.nombre_mes('2025-11-01'::date), 'Migración del histórico (EP-10)', jsonb_build_object('mes', '2025-11', 'migracion', true));
insert into public.periodos (mes, estado, cerrado_en, cerrado_por, justificacion) values ('2025-12-01'::date, 'cerrado', now(), null, 'Migración QuickBooks (EP-10)');
select interno.registrar('Cerrar mes', 'periodos', interno.nombre_mes('2025-12-01'::date), 'Migración del histórico (EP-10)', jsonb_build_object('mes', '2025-12', 'migracion', true));
insert into public.periodos (mes, estado, cerrado_en, cerrado_por, justificacion) values ('2026-01-01'::date, 'cerrado', now(), null, 'Migración QuickBooks (EP-10)');
select interno.registrar('Cerrar mes', 'periodos', interno.nombre_mes('2026-01-01'::date), 'Migración del histórico (EP-10)', jsonb_build_object('mes', '2026-01', 'migracion', true));
insert into public.periodos (mes, estado, cerrado_en, cerrado_por, justificacion) values ('2026-02-01'::date, 'cerrado', now(), null, 'Migración QuickBooks (EP-10)');
select interno.registrar('Cerrar mes', 'periodos', interno.nombre_mes('2026-02-01'::date), 'Migración del histórico (EP-10)', jsonb_build_object('mes', '2026-02', 'migracion', true));
insert into public.periodos (mes, estado, cerrado_en, cerrado_por, justificacion) values ('2026-03-01'::date, 'cerrado', now(), null, 'Migración QuickBooks (EP-10)');
select interno.registrar('Cerrar mes', 'periodos', interno.nombre_mes('2026-03-01'::date), 'Migración del histórico (EP-10)', jsonb_build_object('mes', '2026-03', 'migracion', true));
insert into public.periodos (mes, estado, cerrado_en, cerrado_por, justificacion) values ('2026-04-01'::date, 'cerrado', now(), null, 'Migración QuickBooks (EP-10)');
select interno.registrar('Cerrar mes', 'periodos', interno.nombre_mes('2026-04-01'::date), 'Migración del histórico (EP-10)', jsonb_build_object('mes', '2026-04', 'migracion', true));
insert into public.periodos (mes, estado, cerrado_en, cerrado_por, justificacion) values ('2026-05-01'::date, 'cerrado', now(), null, 'Migración QuickBooks (EP-10)');
select interno.registrar('Cerrar mes', 'periodos', interno.nombre_mes('2026-05-01'::date), 'Migración del histórico (EP-10)', jsonb_build_object('mes', '2026-05', 'migracion', true));
insert into public.periodos (mes, estado, cerrado_en, cerrado_por, justificacion) values ('2026-06-01'::date, 'cerrado', now(), null, 'Migración QuickBooks (EP-10)');
select interno.registrar('Cerrar mes', 'periodos', interno.nombre_mes('2026-06-01'::date), 'Migración del histórico (EP-10)', jsonb_build_object('mes', '2026-06', 'migracion', true));
insert into public.periodos (mes, estado, cerrado_en, cerrado_por, justificacion) values ('2026-07-01'::date, 'cerrado', now(), null, 'Migración QuickBooks (EP-10)');
select interno.registrar('Cerrar mes', 'periodos', interno.nombre_mes('2026-07-01'::date), 'Migración del histórico (EP-10)', jsonb_build_object('mes', '2026-07', 'migracion', true));
insert into public.periodos (mes, estado, cerrado_en, cerrado_por, justificacion) values ('2026-08-01'::date, 'cerrado', now(), null, 'Migración QuickBooks (EP-10)');
select interno.registrar('Cerrar mes', 'periodos', interno.nombre_mes('2026-08-01'::date), 'Migración del histórico (EP-10)', jsonb_build_object('mes', '2026-08', 'migracion', true));
insert into public.periodos (mes, estado, cerrado_en, cerrado_por, justificacion) values ('2026-09-01'::date, 'cerrado', now(), null, 'Migración QuickBooks (EP-10)');
select interno.registrar('Cerrar mes', 'periodos', interno.nombre_mes('2026-09-01'::date), 'Migración del histórico (EP-10)', jsonb_build_object('mes', '2026-09', 'migracion', true));

-- 13. verificación del cuadre: CUADRE_FALLIDO deshace todo
select interno.verificar_cuadre();

-- 14. cuadre completo (queda en la salida de psql)
select clave, descripcion, valor_fuente, valor_sistema, diferencia, estado, bloqueante from interno.cuadre_migracion() order by orden;

-- 15. maestros reutilizados (informativo; el cuadre ya los verifica)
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

commit;
