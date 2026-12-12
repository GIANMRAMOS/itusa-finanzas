-- =============================================================================
-- Rollback de 20261211120000_limpieza_alcance.sql (migración 013: limpieza de alcance X1 a X10)
-- Repone el esquema de la 012 y los datos desde el esquema respaldo_013. ABORTA con ROLLBACK_SIN_RESPALDO si ese
-- esquema no existe. La vía preferida en producción sigue siendo restaurar el respaldo (pg_dump) previo a la 013.
-- Lo hecho después de la 013 se conserva con estas pérdidas:
--   · técnicos creados después: sin pago, cargas ni otros (quedan en 0 y su costo hora calculado pasa a 0 o nulo);
--     el costo hora registrado después se pierde.
--   · usuarios creados después de la 013 (sin respaldo) se mapean: finanzas → analista + aprobador + cierre,
--     operaciones → maestros, consulta → gerencia, gerencia → gerencia, admin → admin. Los usuarios que ya existían
--     recuperan EXACTAMENTE sus roles de antes de la 013 (se pierde lo que se les asignó después).
--   · egresos: vuelven a su línea de factura solo los que conservan el vínculo que puso la 013 (cliente, contrato y
--     proyecto de su factura) y cuya línea sigue existiendo; los demás quedan con su vínculo actual.
--   · tickets: se reponen ajuste, vínculo a factura y valores de cobro congelados; los de meses cerrados después de
--     la 013 reciben horas a cobrar y tarifa calculadas con los parámetros y la tarifa extra repuestos.
--   · facturas y clientes: la 013 exige que ninguna factura esté borrador o anulada ni que haya clientes unificados,
--     así que las columnas repuestas quedan nulas (nada que reponer).
-- No repone el texto histórico de la bitácora (es inmutable) ni borra las entradas «Limpieza de alcance».
-- Reaplicar la 013 después es posible: el esquema respaldo_013 se borra al final de este rollback.
-- =============================================================================
begin;

do $$
begin
  if to_regnamespace('respaldo_013') is null then
    raise exception 'ROLLBACK_SIN_RESPALDO' using errcode = 'P0001',
      detail = 'No existe el esquema respaldo_013: restaura el respaldo externo.';
  end if;
end $$;

-- Bitácora sin sesión = origen «Migración» (los triggers de maestros registran lo que se repone).
set local sifi.migracion = 'on';

-- -----------------------------------------------------------------------------
-- 1. Se sueltan las vistas y los helpers de la 013 (sin cascade)
-- -----------------------------------------------------------------------------
drop view public.v_documentos_quickbooks;
drop view public.v_notas_credito;
drop view public.v_reporte_clientes_mes;
drop view public.v_reporte_tecnicos_mes;
drop view public.v_reporte_contratos_mes;
drop view public.v_reporte_categorias_mes;
drop view public.v_reporte_servicios_mes;
drop view public.v_pendientes_inicio;
drop view public.v_estado_cierre;
drop view public.v_resultado_mes;
drop view public.v_clientes_listado;
drop view public.v_categorias;
drop view public.v_proyectos;
drop view public.v_contratos;
drop view public.v_tickets_listado;
drop view public.v_egresos_listado;
drop view public.v_factura_lineas;
drop view public.v_facturas_listado;
drop view public.v_facturas;
drop view public.v_egresos;
drop view public.v_tickets;

drop function interno.texto_vinculo_egreso(bigint, bigint);
drop function interno.leer_vinculo_egreso(jsonb, boolean);

-- -----------------------------------------------------------------------------
-- 2. Tablas y columnas (los triggers de mes cerrado de egresos y tickets se deshabilitan SOLO en esta transacción,
--    como en la 010 (H-P4): se reponen datos de meses cerrados sin abrirlos)
-- -----------------------------------------------------------------------------
alter table public.egresos disable trigger egresos_mes_abierto;
alter table public.tickets disable trigger tickets_mes_abierto;

-- X10 · técnicos: pago, cargas y otros
alter table public.tecnicos
  add column pago       numeric(12,2) not null default 0 check (pago >= 0),
  add column cargas_pct numeric(5,2)  not null default 0 check (cargas_pct between 0 and 100),
  add column otros      numeric(12,2) not null default 0 check (otros >= 0);
alter table public.tecnicos rename column horas_disponibles to horas_productivas;
update public.tecnicos t
   set pago = r.pago, cargas_pct = r.cargas_pct, otros = r.otros
  from respaldo_013.tecnicos_costo r
 where r.id = t.id;
alter table public.tecnicos drop column costo_hora;

-- X8 · clientes: unificado_en y sus reglas
alter table public.clientes add column unificado_en bigint references public.clientes (id);
alter table public.clientes
  add constraint clientes_no_unificado_consigo check (unificado_en is distinct from id),
  add constraint clientes_unificado_inactivo check (unificado_en is null or estado = 'inactivo');

-- X1 · facturas: borrador, anulada y sus datos
alter table public.facturas drop constraint facturas_estado_valido;
alter table public.facturas
  add column motivo_anulacion text,
  add column anulada_en timestamptz,
  add constraint facturas_estado_check check (estado in ('borrador', 'emitida', 'anulada')),
  add constraint facturas_anulada_motivo
    check ((estado = 'anulada') = (motivo_anulacion is not null and length(btrim(motivo_anulacion)) > 0));
alter table public.facturas alter column estado set default 'borrador';
create index facturas_borrador_idx on public.facturas (mes) where estado = 'borrador';

-- X5 · egresos: el vínculo a una línea de factura
alter table public.egresos add column factura_linea_id bigint references public.factura_lineas (id);
update public.egresos e
   set factura_linea_id = r.factura_linea_id, cliente_id = null, contrato_id = null, proyecto_id = null
  from respaldo_013.egresos_vinculo r
  join public.factura_lineas fl on fl.id = r.factura_linea_id
  join public.facturas f on f.id = fl.factura_id
 where e.id = r.id
   and e.cliente_id = f.cliente_id
   and e.contrato_id is not distinct from f.contrato_id
   and e.proyecto_id is not distinct from f.proyecto_id;
alter table public.egresos
  add check (factura_linea_id is null or (cliente_id is null and contrato_id is null and proyecto_id is null));
create index egresos_linea_idx on public.egresos (factura_linea_id) where factura_linea_id is not null;

-- X2/X3 · contratos y parámetros
alter table public.contratos rename column horas_referenciales to horas_incluidas;
alter table public.contratos add column tarifa_extra numeric(10,2) check (tarifa_extra > 0);
update public.contratos k
   set tarifa_extra = r.tarifa_extra
  from respaldo_013.contratos_cobro r
 where r.id = k.id;

alter table public.parametros
  add column fraccion numeric(4,2)  not null default 0.25 check (fraccion > 0 and fraccion <= 1),
  add column minimo   numeric(4,2)  not null default 0.50 check (minimo >= 0),
  add column tarifa   numeric(10,2) not null default 65.00 check (tarifa > 0);
update public.parametros pa
   set fraccion = r.fraccion, minimo = r.minimo, tarifa = r.tarifa
  from respaldo_013.parametros_cobro r
 where pa.id = 1;
grant update (fraccion, minimo, tarifa) on public.parametros to authenticated;

-- X2/X3 · tickets: ajuste, vínculo a factura y valores de cobro congelados
alter table public.tickets
  add column ajuste numeric(5,2) check (ajuste >= 0),
  add column factura_linea_id bigint references public.factura_lineas (id) on delete set null,
  add column horas_cobrar_cierre numeric(6,2),
  add column tarifa_cierre numeric(10,2);
update public.tickets t
   set ajuste = r.ajuste,
       factura_linea_id = (select fl.id from public.factura_lineas fl where fl.id = r.factura_linea_id),
       horas_cobrar_cierre = r.horas_cobrar_cierre,
       tarifa_cierre = r.tarifa_cierre
  from respaldo_013.tickets_cobro r
 where r.id = t.id;
-- Mes reabierto después de la 013: sin costo congelado, tampoco horas a cobrar ni tarifa.
update public.tickets
   set horas_cobrar_cierre = null, tarifa_cierre = null
 where costo_hora_cierre is null and (horas_cobrar_cierre is not null or tarifa_cierre is not null);
-- Mes cerrado después de la 013: solo trae costo hora; se completan los otros dos valores con las reglas de la 005.
update public.tickets t
   set horas_cobrar_cierre = coalesce(t.ajuste, greatest(pa.minimo, ceil(t.horas / pa.fraccion) * pa.fraccion)),
       tarifa_cierre = coalesce((select k.tarifa_extra from public.contratos k where k.id = t.contrato_id), pa.tarifa)
  from public.parametros pa
 where pa.id = 1 and t.costo_hora_cierre is not null and t.horas_cobrar_cierre is null;
alter table public.tickets
  add check (num_nulls(horas_cobrar_cierre, tarifa_cierre, costo_hora_cierre) in (0, 3));
create index tickets_linea_idx on public.tickets (factura_linea_id) where factura_linea_id is not null;
create index tickets_sin_facturar_idx on public.tickets (cliente_id) where factura_linea_id is null and contrato_id is null;

alter table public.egresos enable trigger egresos_mes_abierto;
alter table public.tickets enable trigger tickets_mes_abierto;

-- X2 · excedentes facturados (con sus filas, si la factura y el contrato siguen existiendo)
create table public.excedentes_facturados (
  contrato_id  bigint not null references public.contratos (id),
  mes          date not null check (extract(day from mes) = 1),
  factura_id   bigint not null references public.facturas (id) on delete cascade,
  primary key (contrato_id, mes)
);
create index excedentes_factura_idx on public.excedentes_facturados (factura_id);
insert into public.excedentes_facturados (contrato_id, mes, factura_id)
select r.contrato_id, r.mes, r.factura_id
  from respaldo_013.excedentes_facturados r
 where exists (select 1 from public.contratos k where k.id = r.contrato_id)
   and exists (select 1 from public.facturas f where f.id = r.factura_id);
create trigger excedentes_mes_abierto before insert or update or delete on public.excedentes_facturados
  for each row execute function interno.exigir_mes_abierto();
alter table public.excedentes_facturados enable row level security;
create policy excedentes_facturados_leer on public.excedentes_facturados for select to authenticated
  using (interno.usuario_activo());
revoke all on public.excedentes_facturados from anon, authenticated;
grant select on public.excedentes_facturados to authenticated;

-- X6 · controles de la migración
create table public.migracion_controles (
  clave         text primary key,
  orden         smallint not null,
  grupo         text not null check (grupo in ('facturas', 'egresos', 'maestros', 'cierre', 'fuente')),
  descripcion   text not null check (length(btrim(descripcion)) > 0),
  tipo          text not null check (tipo in ('conteo', 'monto')),
  valor_fuente  numeric(14,2) not null,
  bloqueante    boolean not null default true,
  nota          text,
  cargado_en    timestamptz not null default now()
);
insert into public.migracion_controles (clave, orden, grupo, descripcion, tipo, valor_fuente, bloqueante, nota, cargado_en)
select r.clave, r.orden, r.grupo, r.descripcion, r.tipo, r.valor_fuente, r.bloqueante, r.nota, r.cargado_en
  from respaldo_013.migracion_controles r;
alter table public.migracion_controles enable row level security;
create policy migracion_controles_leer on public.migracion_controles for select to authenticated
  using (interno.usuario_activo());
revoke all on public.migracion_controles from anon, authenticated;
grant select on public.migracion_controles to authenticated;

-- X9 · roles. Los usuarios con respaldo recuperan los suyos; los nuevos se mapean (ver cabecera).
create temp table _roles_restaurar on commit drop as
select r.usuario_id, r.rol, r.asignado_en, r.asignado_por
  from respaldo_013.usuario_roles r
 where exists (select 1 from public.perfiles p where p.id = r.usuario_id)
   and (r.asignado_por is null or exists (select 1 from public.perfiles p where p.id = r.asignado_por));
insert into _roles_restaurar (usuario_id, rol, asignado_en, asignado_por)
select distinct on (a.usuario_id, m.viejo) a.usuario_id, m.viejo, a.asignado_en, a.asignado_por
  from public.usuario_roles a
  join (values ('finanzas', 'analista'), ('finanzas', 'aprobador'), ('finanzas', 'cierre'),
               ('operaciones', 'maestros'), ('consulta', 'gerencia'), ('gerencia', 'gerencia'), ('admin', 'admin')) m(nuevo, viejo)
    on m.nuevo = a.rol
 where not exists (select 1 from respaldo_013.usuario_roles r where r.usuario_id = a.usuario_id)
 order by a.usuario_id, m.viejo;

alter table public.usuario_roles drop constraint usuario_roles_rol_valido;
insert into public.usuario_roles (usuario_id, rol, asignado_en, asignado_por)
select r.usuario_id, r.rol, r.asignado_en, r.asignado_por from _roles_restaurar r
on conflict (usuario_id, rol) do nothing;
delete from public.usuario_roles ur
 where not exists (select 1 from _roles_restaurar r where r.usuario_id = ur.usuario_id and r.rol = ur.rol);
-- El trigger diferido «un administrador» se evalúa ya (si no queda uno, aborta); si no, ALTER TABLE falla por eventos pendientes.
set constraints usuario_roles_un_admin immediate;
alter table public.usuario_roles add constraint usuario_roles_rol_check
  check (rol in ('analista', 'aprobador', 'cierre', 'maestros', 'gerencia', 'admin'));

-- -----------------------------------------------------------------------------
-- 3. Vistas: se reponen las definiciones de la 012, en el orden de sus dependencias. Van ANTES de las funciones
--    porque algunas declaran variables con el tipo de una vista (v_costo_hora, v_tickets).
-- -----------------------------------------------------------------------------

create view public.v_clientes with (security_invoker = true) as
select c.*,
       coalesce(c.unificado_en, c.id) as cliente_efectivo_id
from public.clientes c;

create view public.v_costo_hora with (security_invoker = true) as
select t.*,
       case when t.tipo = 'planilla' and t.horas_productivas > 0
            then round((t.pago * (1 + t.cargas_pct / 100) + t.otros) / t.horas_productivas, 2)
       end as costo_hora
from public.tecnicos t;

create view public.v_tickets with (security_invoker = true) as
with p as (select * from public.parametros where id = 1),
calc as (
  select tk.*,
         coalesce(tk.ajuste, greatest(p.minimo, ceil(tk.horas / p.fraccion) * p.fraccion)) as horas_cobrar_vivo,
         coalesce(k.tarifa_extra, p.tarifa) as tarifa_vivo,
         coalesce(ch.costo_hora, 0) as costo_hora_vivo,
         (k.horas_incluidas is not null) as en_bolsa,
         ch.tipo as tipo_tecnico
  from public.tickets tk
  cross join p
  left join public.contratos k on k.id = tk.contrato_id
  join public.v_costo_hora ch on ch.id = tk.tecnico_id
)
select c.id, c.codigo, c.fecha, c.mes, c.origen, c.tecnico_id, c.cliente_id, c.contrato_id, c.proyecto_id,
       c.servicio_codigo, c.horas, c.ajuste, c.descripcion, c.factura_linea_id, c.lote_id, c.en_bolsa, c.tipo_tecnico,
       coalesce(c.horas_cobrar_cierre, c.horas_cobrar_vivo) as horas_cobrar,
       coalesce(c.tarifa_cierre, c.tarifa_vivo)             as tarifa,
       coalesce(c.costo_hora_cierre, c.costo_hora_vivo)     as costo_hora,
       round(coalesce(c.horas_cobrar_cierre, c.horas_cobrar_vivo) * coalesce(c.tarifa_cierre, c.tarifa_vivo), 2) as valor,
       round(c.horas * coalesce(c.costo_hora_cierre, c.costo_hora_vivo), 2) as costo,
       case when f.estado = 'emitida' then 'facturado'
            when c.en_bolsa then 'bolsa'
            else 'sin_facturar' end as estado_facturacion
from calc c
left join public.factura_lineas fl on fl.id = c.factura_linea_id
left join public.facturas f on f.id = fl.factura_id;

create view public.v_egresos with (security_invoker = true) as
select e.id, e.codigo, e.fecha, e.mes, e.proveedor, e.descripcion, e.monto, e.devolucion, e.subcategoria_id,
       e.factura_linea_id, e.cliente_id, e.contrato_id, e.proyecto_id, e.estado, e.motivo_rechazo, e.origen, e.lote_id,
       e.registrado_por, e.aprobado_por, e.aprobado_en, e.metodo_pago, e.qbo_ref, e.qbo_clase, e.qbo_aprobacion,
       e.cliente_origen, e.observacion, e.naturaleza_cierre, e.grupo_cierre, e.creado_en,
       coalesce(e.naturaleza_cierre, cg.naturaleza) as naturaleza,
       case when e.naturaleza_cierre is not null then e.grupo_cierre else cg.grupo end as grupo,
       cg.categoria, cg.subcategoria,
       coalesce(e.cliente_id, f.cliente_id) as cliente_vinculo_id,
       (coalesce(e.naturaleza_cierre, cg.naturaleza) = 'directo'
         and e.factura_linea_id is null and e.contrato_id is null and e.proyecto_id is null) as directo_sin_vinculo
from public.egresos e
join public.categorias_gasto cg on cg.id = e.subcategoria_id
left join public.factura_lineas fl on fl.id = e.factura_linea_id
left join public.facturas f on f.id = fl.factura_id;

create view public.v_facturas with (security_invoker = true) as
select f.*,
       coalesce(c.unificado_en, c.id) as cliente_efectivo_id,
       coalesce(tot.total, 0) as total,
       coalesce(cd.costo_directo, 0) as costo_directo,
       coalesce(mo.mano_obra, 0) as mano_obra,
       coalesce(tot.total, 0) - coalesce(cd.costo_directo, 0) - coalesce(mo.mano_obra, 0) as margen
from public.facturas f
join public.clientes c on c.id = f.cliente_id
left join lateral (select sum(subtotal) as total from public.factura_lineas where factura_id = f.id) tot on true
left join lateral (
  select sum(e.monto) as costo_directo
  from public.egresos e join public.factura_lineas fl on fl.id = e.factura_linea_id
  where fl.factura_id = f.id and e.estado = 'aprobado'
) cd on true
left join lateral (
  select sum(t.costo) as mano_obra
  from public.v_tickets t join public.factura_lineas fl on fl.id = t.factura_linea_id
  where fl.factura_id = f.id
) mo on true;

create view public.v_clientes_listado with (security_invoker = true) as
select c.id, c.codigo, c.nombre, c.tipo, c.estado, c.industria, c.contacto, c.correo, c.notas,
       c.unificado_en, c.migrado,
       u.nombre as unificado_en_nombre,
       coalesce(a.alias, '{}'::text[]) as alias,
       coalesce(h.facturas, 0)::integer as facturas,
       coalesce(h.facturado, 0) as facturado
from public.clientes c
left join public.clientes u on u.id = c.unificado_en
left join lateral (
  select array_agg(ca.alias order by ca.alias) as alias
  from public.cliente_alias ca where ca.cliente_id = c.id
) a on true
left join lateral (
  select count(*) filter (where f.estado <> 'anulada') as facturas,
         coalesce(sum(t.total) filter (where f.estado = 'emitida'), 0) as facturado
  from public.facturas f
  join public.clientes cl on cl.id = f.cliente_id
  left join lateral (select sum(fl.subtotal) as total from public.factura_lineas fl where fl.factura_id = f.id) t on true
  where coalesce(cl.unificado_en, cl.id) = c.id
) h on true;

create view public.v_contratos with (security_invoker = true) as
select k.*,
       ce.id as cliente_efectivo_id,
       ce.nombre as cliente_nombre,
       s.nombre as servicio_nombre,
       k.fee * 12 as valor_anual,
       case when k.fin is null then 'sin_fecha_fin'
            when k.fin < h.hoy then 'vencido'
            when k.fin - h.hoy <= p.alerta_dias then 'por_vencer'
            else 'vigente' end as estado,
       (k.fin is null or k.horas_incluidas is null) as incompleto
from public.contratos k
join public.clientes c on c.id = k.cliente_id
join public.clientes ce on ce.id = coalesce(c.unificado_en, c.id)
join public.servicios s on s.codigo = k.servicio_codigo
cross join (select alerta_dias from public.parametros where id = 1) p
cross join (select interno.hoy() as hoy) h;

create view public.v_proyectos with (security_invoker = true) as
with fact as (
  select f.proyecto_id,
         count(distinct f.id) as n_facturas,
         coalesce(sum(fl.subtotal), 0) as facturado
  from public.facturas f
  left join public.factura_lineas fl on fl.factura_id = f.id
  where f.estado = 'emitida' and f.proyecto_id is not null
  group by f.proyecto_id
),
tk as (
  select t.proyecto_id, sum(t.horas) as horas, sum(t.costo) as mano_obra
  from public.v_tickets t
  where t.proyecto_id is not null
  group by t.proyecto_id
),
eg as (
  select coalesce(e.proyecto_id, f.proyecto_id) as proyecto_id,
         sum(e.monto) filter (where e.estado = 'aprobado' and e.naturaleza = 'directo' and e.grupo = 'licencias') as licencias,
         sum(e.monto) filter (where e.estado = 'aprobado' and e.naturaleza = 'directo' and e.grupo = 'hardware_materiales') as hardware_materiales,
         sum(e.monto) filter (where e.estado = 'aprobado' and e.naturaleza = 'directo' and e.grupo = 'tecnicos_subcontratistas') as tecnicos_subcontratistas,
         sum(e.monto) filter (where e.estado = 'aprobado' and e.naturaleza = 'directo'
                                and (e.grupo = 'otros_directos' or e.grupo is null)) as otros_directos,
         sum(e.monto) filter (where e.estado = 'pendiente') as pendientes
  from public.v_egresos e
  left join public.factura_lineas fl on fl.id = e.factura_linea_id
  left join public.facturas f on f.id = fl.factura_id
  where coalesce(e.proyecto_id, f.proyecto_id) is not null
  group by coalesce(e.proyecto_id, f.proyecto_id)
),
base as (
  select p.*,
         ce.id as cliente_efectivo_id,
         ce.nombre as cliente_nombre,
         coalesce(fact.facturado, 0) as facturado,
         coalesce(fact.n_facturas, 0)::integer as n_facturas,
         coalesce(tk.horas, 0) as horas,
         coalesce(tk.mano_obra, 0) as mano_obra,
         coalesce(eg.licencias, 0) as licencias,
         coalesce(eg.hardware_materiales, 0) as hardware_materiales,
         coalesce(eg.tecnicos_subcontratistas, 0) as tecnicos_subcontratistas,
         coalesce(eg.otros_directos, 0) as otros_directos,
         coalesce(eg.pendientes, 0) as pendientes
  from public.proyectos p
  join public.clientes c on c.id = p.cliente_id
  join public.clientes ce on ce.id = coalesce(c.unificado_en, c.id)
  left join fact on fact.proyecto_id = p.id
  left join tk on tk.proyecto_id = p.id
  left join eg on eg.proyecto_id = p.id
),
total as (
  select b.*,
         b.mano_obra + b.licencias + b.hardware_materiales + b.tecnicos_subcontratistas + b.otros_directos as costo_total
  from base b
)
select t.*,
       t.facturado - t.costo_total as utilidad,
       case when t.facturado <> 0 then (t.facturado - t.costo_total) / t.facturado end as margen,
       case when t.costo_presup is not null then t.costo_total - t.costo_presup end as desvio_costo,
       case when t.venta_presup > 0 then t.facturado / t.venta_presup end as avance_venta,
       (t.costo_presup is not null and t.costo_total > t.costo_presup) as sobrecosto
from total t;

create view public.v_categorias with (security_invoker = true) as
select cg.id, cg.categoria, cg.subcategoria, cg.naturaleza, cg.grupo, cg.activo,
       count(e.id)::integer as registros,
       coalesce(sum(e.monto) filter (where e.estado = 'aprobado'), 0) as monto_aprobado,
       (count(e.id) filter (where e.estado = 'aprobado' and e.naturaleza_cierre is null))::integer as abiertos_n,
       coalesce(sum(e.monto) filter (where e.estado = 'aprobado' and e.naturaleza_cierre is null), 0) as abiertos_monto,
       (count(e.id) filter (where e.estado = 'aprobado' and e.naturaleza_cierre is null
                              and (e.factura_linea_id is not null or e.contrato_id is not null or e.proyecto_id is not null)))::integer as abiertos_vinculados
from public.categorias_gasto cg
left join public.egresos e on e.subcategoria_id = cg.id
group by cg.id;

create view public.v_facturas_listado with (security_invoker = true) as
select f.id, f.num, f.fecha, f.mes, f.cliente_id, f.contrato_id, f.proyecto_id, f.segmento,
       f.desde, f.hasta, f.estado, f.origen, f.lote_id, f.motivo_anulacion, f.registrado_por,
       f.creado_en, f.emitida_en, f.anulada_en,
       c.nombre as cliente_nombre,
       f.cliente_efectivo_id,
       ce.nombre as cliente_efectivo_nombre,
       k.codigo as contrato_codigo,
       p.codigo as proyecto_codigo,
       coalesce(k.codigo, p.codigo) as referencia,
       l.codigo as lote_codigo,
       f.total, f.costo_directo, f.mano_obra,
       f.costo_directo + f.mano_obra as costo_vinculado,
       f.margen,
       case when f.total <> 0 then f.margen / f.total end as margen_pct,
       coalesce(ln.n_lineas, 0)::integer as n_lineas,
       ln.descripciones,
       coalesce(ev.egresos_vinculados, 0)::integer as egresos_vinculados,
       coalesce(pe.estado = 'cerrado', false) as mes_cerrado
from public.v_facturas f
join public.clientes c on c.id = f.cliente_id
join public.clientes ce on ce.id = f.cliente_efectivo_id
left join public.contratos k on k.id = f.contrato_id
left join public.proyectos p on p.id = f.proyecto_id
left join public.lotes l on l.id = f.lote_id
left join public.periodos pe on pe.mes = f.mes
left join lateral (
  select count(*) as n_lineas, string_agg(fl.descripcion, ' · ' order by fl.n) as descripciones
  from public.factura_lineas fl where fl.factura_id = f.id
) ln on true
left join lateral (
  select count(*) as egresos_vinculados
  from public.egresos e join public.factura_lineas fl on fl.id = e.factura_linea_id
  where fl.factura_id = f.id and e.estado <> 'rechazado'
) ev on true;

create view public.v_factura_lineas with (security_invoker = true) as
select fl.id, fl.factura_id, fl.n, fl.servicio_codigo,
       left(fl.servicio_codigo, 2) as linea,
       right(fl.servicio_codigo, 2) as tipo,
       ls.nombre_corto as linea_nombre_corto,
       fl.descripcion, fl.cantidad, fl.precio, fl.subtotal,
       coalesce(cd.costo_directo, 0) as costo_directo,
       coalesce(mo.mano_obra, 0) as mano_obra,
       coalesce(fl.subtotal, 0) - coalesce(cd.costo_directo, 0) - coalesce(mo.mano_obra, 0) as margen,
       case when coalesce(fl.subtotal, 0) <> 0
            then (coalesce(fl.subtotal, 0) - coalesce(cd.costo_directo, 0) - coalesce(mo.mano_obra, 0)) / fl.subtotal
       end as margen_pct,
       coalesce(ev.egresos_vinculados, 0)::integer as egresos_vinculados,
       coalesce(mo.tickets, 0)::integer as tickets
from public.factura_lineas fl
left join public.lineas_servicio ls on ls.codigo = left(fl.servicio_codigo, 2)
left join lateral (
  select sum(e.monto) as costo_directo
  from public.egresos e where e.factura_linea_id = fl.id and e.estado = 'aprobado'
) cd on true
left join lateral (
  select sum(t.costo) as mano_obra, count(*) as tickets
  from public.v_tickets t where t.factura_linea_id = fl.id
) mo on true
left join lateral (
  select count(*) as egresos_vinculados
  from public.egresos e where e.factura_linea_id = fl.id and e.estado <> 'rechazado'
) ev on true;

create view public.v_egresos_listado with (security_invoker = true) as
select v.id, v.codigo, v.fecha, v.mes, pv.nombre as proveedor, v.descripcion, v.monto, v.devolucion,
       v.subcategoria_id, v.categoria, v.subcategoria, v.naturaleza, v.grupo,
       v.estado, v.motivo_rechazo, v.origen, v.lote_id, v.registrado_por, v.aprobado_por, v.aprobado_en,
       v.creado_en, v.metodo_pago, v.qbo_ref, v.qbo_clase, v.qbo_aprobacion, v.cliente_origen,
       v.observacion, v.directo_sin_vinculo,
       -- Vínculo a una línea de factura
       v.factura_linea_id, fl.factura_id, f.num as factura_num, fl.n as linea_n,
       fl.servicio_codigo, left(fl.servicio_codigo, 2) as linea_servicio,
       ls.nombre_corto as linea_nombre_corto, right(fl.servicio_codigo, 2) as tipo_linea,
       fl.descripcion as linea_descripcion,
       -- Vínculo a una referencia
       v.cliente_id, v.contrato_id, v.proyecto_id,
       k.codigo as contrato_codigo, p.codigo as proyecto_codigo,
       -- Derivados
       case when v.factura_linea_id is not null then f.num::text || '-' || fl.n::text
            else coalesce(k.codigo, p.codigo) end as vinculo,
       coalesce(k.codigo, p.codigo, fk.codigo, fp.codigo) as referencia,
       case when v.factura_linea_id is not null then f.segmento
            when v.contrato_id is not null then 'recurrente'
            when v.proyecto_id is not null then 'proyecto' end as segmento,
       ce.id as cliente_efectivo_id,
       ce.nombre as cliente_efectivo_nombre,
       l.codigo as lote_codigo,
       pr.nombre as registrado_por_nombre,
       pa.nombre as aprobado_por_nombre,
       coalesce(pe.estado = 'cerrado', false) as mes_cerrado,
       -- HU-06.4: el proveedor del maestro
       eg.proveedor_id,
       pv.codigo as proveedor_codigo,
       pv.activo as proveedor_activo,
       v.proveedor as proveedor_original,
       -- Anulación (011): columnas nuevas, siempre al final
       eg.motivo_anulacion,
       eg.anulado_en,
       eg.anulado_por,
       pan.nombre as anulado_por_nombre
from public.v_egresos v
join public.egresos eg on eg.id = v.id
join public.proveedores pv on pv.id = eg.proveedor_id
left join public.factura_lineas fl on fl.id = v.factura_linea_id
left join public.facturas f on f.id = fl.factura_id
left join public.lineas_servicio ls on ls.codigo = left(fl.servicio_codigo, 2)
left join public.contratos k on k.id = v.contrato_id
left join public.proyectos p on p.id = v.proyecto_id
left join public.contratos fk on fk.id = f.contrato_id
left join public.proyectos fp on fp.id = f.proyecto_id
left join public.clientes cv on cv.id = v.cliente_vinculo_id
left join public.clientes ce on ce.id = coalesce(cv.unificado_en, cv.id)
left join public.lotes l on l.id = v.lote_id
left join public.perfiles pr on pr.id = v.registrado_por
left join public.perfiles pa on pa.id = v.aprobado_por
left join public.perfiles pan on pan.id = eg.anulado_por
left join public.periodos pe on pe.mes = v.mes;

create view public.v_tickets_listado with (security_invoker = true) as
select t.id, t.codigo, t.fecha, t.mes, t.origen, t.tecnico_id, t.cliente_id, t.contrato_id, t.proyecto_id,
       t.servicio_codigo, t.horas, t.ajuste, t.descripcion, t.factura_linea_id, t.lote_id,
       t.en_bolsa, t.tipo_tecnico, t.horas_cobrar, t.tarifa, t.costo_hora, t.valor, t.costo,
       t.estado_facturacion,
       t.valor - t.costo as margen,
       (t.tipo_tecnico = 'subcontratado') as subcontratado,
       case when t.contrato_id is not null then 'recurrente'
            when t.proyecto_id is not null then 'proyecto'
            else 'a_demanda' end as segmento,
       left(t.servicio_codigo, 2) as linea_servicio,
       ls.nombre_corto as linea_nombre_corto,
       tec.codigo as tecnico_codigo, tec.nombre as tecnico_nombre, tec.puesto as tecnico_puesto,
       c.nombre as cliente_nombre,
       ce.id as cliente_efectivo_id,
       ce.nombre as cliente_efectivo_nombre,
       k.codigo as contrato_codigo,
       p.codigo as proyecto_codigo,
       coalesce(k.codigo, p.codigo) as referencia,
       f.id as factura_id, f.num as factura_num, fl.n as linea_n,
       case when fl.id is not null then f.num::text || '-' || fl.n::text end as linea_factura,
       f.estado as factura_estado,
       l.codigo as lote_codigo,
       pr.nombre as registrado_por_nombre,
       tk.creado_en,
       coalesce(pe.estado = 'cerrado', false) as mes_cerrado
from public.v_tickets t
join public.tickets tk on tk.id = t.id
join public.tecnicos tec on tec.id = t.tecnico_id
join public.clientes c on c.id = t.cliente_id
join public.clientes ce on ce.id = coalesce(c.unificado_en, c.id)
left join public.lineas_servicio ls on ls.codigo = left(t.servicio_codigo, 2)
left join public.contratos k on k.id = t.contrato_id
left join public.proyectos p on p.id = t.proyecto_id
left join public.factura_lineas fl on fl.id = t.factura_linea_id
left join public.facturas f on f.id = fl.factura_id
left join public.lotes l on l.id = t.lote_id
left join public.perfiles pr on pr.id = tk.registrado_por
left join public.periodos pe on pe.mes = t.mes;

create view public.v_horas_a_demanda with (security_invoker = true) as
select l.cliente_efectivo_id,
       l.cliente_efectivo_nombre,
       count(*)::integer as tickets,
       sum(l.horas_cobrar) as horas_cobrar,
       sum(l.valor) as monto,
       array_agg(l.id order by l.fecha, l.codigo) as ticket_ids
from public.v_tickets_listado l
where l.contrato_id is null and l.proyecto_id is null and l.estado_facturacion = 'sin_facturar'
group by l.cliente_efectivo_id, l.cliente_efectivo_nombre;

create view public.v_bolsas_mes with (security_invoker = true) as
select k.id as contrato_id,
       k.codigo as contrato_codigo,
       k.cliente_id,
       ce.id as cliente_efectivo_id,
       ce.nombre as cliente_efectivo_nombre,
       k.servicio_codigo,
       b.mes,
       k.horas_incluidas as incluidas,
       b.consumidas,
       b.tickets,
       b.mano_obra,
       greatest(0, b.consumidas - k.horas_incluidas) as excedente,
       b.tarifa,
       round(greatest(0, b.consumidas - k.horas_incluidas) * b.tarifa, 2) as monto,
       (ex.contrato_id is not null) as facturado,
       ex.factura_id,
       f.num as factura_num,
       coalesce(pe.estado = 'cerrado', false) as mes_cerrado
from (
  select t.contrato_id, t.mes,
         sum(t.horas) as consumidas,
         count(*)::integer as tickets,
         sum(t.costo) as mano_obra,
         max(t.tarifa)::numeric(10,2) as tarifa
  from public.v_tickets t
  where t.contrato_id is not null
  group by t.contrato_id, t.mes
) b
join public.contratos k on k.id = b.contrato_id and k.horas_incluidas is not null
join public.clientes c on c.id = k.cliente_id
join public.clientes ce on ce.id = coalesce(c.unificado_en, c.id)
left join public.excedentes_facturados ex on ex.contrato_id = b.contrato_id and ex.mes = b.mes
left join public.facturas f on f.id = ex.factura_id
left join public.periodos pe on pe.mes = b.mes;

create view public.v_resultado_mes with (security_invoker = true) as
with ing as (
  select f.mes, sum(l.subtotal) as monto
  from public.facturas f
  join public.factura_lineas l on l.factura_id = f.id
  where f.estado = 'emitida'
  group by f.mes
),
notas as (
  select n.mes, sum(l.subtotal) as monto
  from public.notas_credito n
  join public.nota_credito_lineas l on l.nota_credito_id = n.id
  group by n.mes
),
egr as (
  select e.mes,
         sum(e.monto) filter (where e.naturaleza = 'directo') as costo_directo,
         sum(e.monto) filter (where e.naturaleza = 'general') as generales,
         sum(e.monto) filter (where e.naturaleza = 'no_operativo') as no_operativo
  from public.v_egresos e
  where e.estado = 'aprobado'
  group by e.mes
),
mo as (
  select t.mes, sum(t.costo) as monto
  from public.v_tickets t
  group by t.mes
),
base as (
  select p.mes,
         round(coalesce(ing.monto, 0) - coalesce(notas.monto, 0), 2) as ingresos,
         round(coalesce(egr.costo_directo, 0), 2) as costo_directo,
         round(coalesce(mo.monto, 0), 2) as mano_obra,
         round(coalesce(egr.generales, 0), 2) as generales,
         round(coalesce(egr.no_operativo, 0), 2) as no_operativo
  from public.v_periodos p
  left join ing on ing.mes = p.mes
  left join notas on notas.mes = p.mes
  left join egr on egr.mes = p.mes
  left join mo on mo.mes = p.mes
)
select b.mes, b.ingresos, b.costo_directo, b.mano_obra, b.generales, b.no_operativo,
       b.ingresos - b.costo_directo - b.mano_obra as utilidad_bruta,
       b.generales - b.mano_obra as generales_netos,
       (b.ingresos - b.costo_directo - b.mano_obra) - (b.generales - b.mano_obra) as utilidad_operativa,
       (b.ingresos - b.costo_directo - b.mano_obra) - (b.generales - b.mano_obra) - b.no_operativo as resultado
from base b;

create view public.v_estado_cierre with (security_invoker = true) as
with per as (
  select p.*,
         coalesce(bool_or(p.estado = 'abierto') over (order by p.mes rows between unbounded preceding and 1 preceding), false) as anterior_abierto,
         coalesce(bool_or(p.estado = 'cerrado') over (order by p.mes rows between 1 following and unbounded following), false) as posterior_cerrado,
         min(p.mes) filter (where p.estado = 'abierto') over () as primer_abierto
  from public.v_periodos p
),
borr as (
  select f.mes, count(distinct f.id)::integer as n, coalesce(sum(l.subtotal), 0) as monto
  from public.facturas f
  left join public.factura_lineas l on l.factura_id = f.id
  where f.estado = 'borrador'
  group by f.mes
),
pend as (
  select e.mes, count(*)::integer as n, sum(e.monto) as monto
  from public.egresos e
  where e.estado = 'pendiente'
  group by e.mes
),
dsv as (
  select e.mes, count(*)::integer as n, sum(e.monto) as monto
  from public.v_egresos e
  where e.estado not in ('rechazado', 'anulado') and e.directo_sin_vinculo
  group by e.mes
),
dem as (
  select t.mes, count(*)::integer as n, sum(t.valor) as monto
  from public.v_tickets t
  where t.contrato_id is null and t.proyecto_id is null and t.estado_facturacion = 'sin_facturar'
  group by t.mes
),
exc as (
  select b.mes, count(*)::integer as n, sum(b.monto) as monto
  from public.v_bolsas_mes b
  where b.excedente > 0 and not b.facturado
  group by b.mes
),
calc as (
  select per.mes, per.estado, per.en_curso, per.cerrado_en, per.cerrado_el, per.cerrado_por_nombre,
         per.justificacion, per.nota,
         r.ingresos, r.utilidad_operativa,
         coalesce(borr.n, 0) as borradores_n, coalesce(borr.monto, 0) as borradores_monto,
         coalesce(pend.n, 0) as pendientes_n, coalesce(pend.monto, 0) as pendientes_monto,
         per.anterior_abierto, per.primer_abierto,
         coalesce(dsv.n, 0) as directos_sin_vinculo_n, coalesce(dsv.monto, 0) as directos_sin_vinculo_monto,
         coalesce(dem.n, 0) as horas_demanda_n, coalesce(dem.monto, 0) as horas_demanda_monto,
         coalesce(exc.n, 0) as excedentes_n, coalesce(exc.monto, 0) as excedentes_monto,
         per.posterior_cerrado
  from per
  join public.v_resultado_mes r on r.mes = per.mes
  left join borr on borr.mes = per.mes
  left join pend on pend.mes = per.mes
  left join dsv on dsv.mes = per.mes
  left join dem on dem.mes = per.mes
  left join exc on exc.mes = per.mes
)
select c.mes, c.estado, c.en_curso, c.cerrado_en, c.cerrado_el, c.cerrado_por_nombre, c.justificacion, c.nota,
       c.ingresos, c.utilidad_operativa,
       c.borradores_n, c.borradores_monto, c.pendientes_n, c.pendientes_monto,
       c.anterior_abierto, c.primer_abierto,
       c.directos_sin_vinculo_n, c.directos_sin_vinculo_monto,
       c.horas_demanda_n, c.horas_demanda_monto,
       c.excedentes_n, c.excedentes_monto,
       case when c.estado = 'abierto' then c.borradores_n + c.pendientes_n + c.anterior_abierto::integer end as bloqueos,
       case when c.estado = 'abierto' then c.directos_sin_vinculo_n + c.horas_demanda_n + c.excedentes_n end as observaciones,
       c.posterior_cerrado
from calc c;

create view public.v_pendientes_inicio with (security_invoker = true) as
select public.fecha_hoy() as hoy,
       (select pa.umbral from public.parametros pa where pa.id = 1) as umbral,
       (select count(*) from public.egresos e where e.estado = 'pendiente')::integer as egresos_por_aprobar_n,
       (select count(*) from public.facturas f where f.estado = 'borrador')::integer as borradores_n,
       (select count(*) from public.v_egresos e
         where e.directo_sin_vinculo and e.estado not in ('rechazado', 'anulado')
           and not exists (select 1 from public.periodos p where p.mes = e.mes and p.estado = 'cerrado'))::integer as directos_sin_vinculo_n,
       (select coalesce(sum(e.monto), 0) from public.v_egresos e
         where e.directo_sin_vinculo and e.estado not in ('rechazado', 'anulado')
           and not exists (select 1 from public.periodos p where p.mes = e.mes and p.estado = 'cerrado')) as directos_sin_vinculo_monto,
       (select count(*) from public.v_tickets t
         where t.contrato_id is null and t.proyecto_id is null and t.estado_facturacion = 'sin_facturar')::integer as horas_demanda_tickets,
       (select coalesce(sum(t.horas_cobrar), 0) from public.v_tickets t
         where t.contrato_id is null and t.proyecto_id is null and t.estado_facturacion = 'sin_facturar') as horas_demanda_horas,
       (select coalesce(sum(t.valor), 0) from public.v_tickets t
         where t.contrato_id is null and t.proyecto_id is null and t.estado_facturacion = 'sin_facturar') as horas_demanda_monto,
       (select count(*) from public.v_contratos k where k.estado <> 'vigente')::integer as contratos_atencion_n,
       (select count(*) from public.proyectos py
         where py.estado = 'en_curso' and coalesce(py.venta_presup, 0) = 0)::integer as proyectos_sin_presupuesto_n,
       (select count(*) from public.tecnicos tk
         where tk.tipo = 'planilla' and tk.horas_productivas is null)::integer as tecnicos_sin_costo_n,
       coalesce((select array_agg(pe.mes order by pe.mes) from public.v_periodos pe where pe.estado = 'abierto'),
                '{}'::date[]) as meses_abiertos
where interno.usuario_activo();

create view public.v_reporte_servicios_mes with (security_invoker = true) as
with mov as (
  select f.mes, fl.servicio_codigo,
         fl.subtotal as ingresos, 0::numeric as mano_obra, 0::numeric as costo_directo,
         0::numeric as horas_invertidas, 0::numeric as horas_cobrar, 0 as tickets, 0::numeric as valor_tarifa
  from public.facturas f
  join public.factura_lineas fl on fl.factura_id = f.id
  where f.estado = 'emitida'
  union all
  select n.mes, nl.servicio_codigo,
         -nl.subtotal, 0, 0, 0, 0, 0, 0
  from public.notas_credito n
  join public.nota_credito_lineas nl on nl.nota_credito_id = n.id
  union all
  select t.mes, t.servicio_codigo,
         0, t.costo, 0, t.horas, t.horas_cobrar, 1, t.valor
  from public.v_tickets t
  union all
  select e.mes, fl.servicio_codigo,
         0, 0, e.monto, 0, 0, 0, 0
  from public.v_egresos e
  left join public.factura_lineas fl on fl.id = e.factura_linea_id
  where e.estado = 'aprobado' and e.naturaleza = 'directo'
)
select m.mes,
       m.servicio_codigo,
       s.nombre as servicio_nombre,
       left(m.servicio_codigo, 2) as linea,
       round(coalesce(sum(m.ingresos), 0), 2) as ingresos,
       round(coalesce(sum(m.mano_obra), 0), 2) as mano_obra,
       round(coalesce(sum(m.costo_directo), 0), 2) as costo_directo,
       round(coalesce(sum(m.horas_invertidas), 0), 2) as horas_invertidas,
       round(coalesce(sum(m.horas_cobrar), 0), 2) as horas_cobrar,
       sum(m.tickets)::integer as tickets,
       round(coalesce(sum(m.valor_tarifa), 0), 2) as valor_tarifa
from mov m
left join public.servicios s on s.codigo = m.servicio_codigo
where interno.usuario_activo()
group by m.mes, m.servicio_codigo, s.nombre;

create view public.v_reporte_segmentos_mes with (security_invoker = true) as
with mov as (
  select f.mes, f.segmento,
         sum(fl.subtotal) as ingresos, 0::numeric as mano_obra, 0::numeric as costo_directo,
         0::numeric as horas_invertidas, 0::numeric as horas_cobrar, 0 as tickets
  from public.facturas f
  join public.factura_lineas fl on fl.factura_id = f.id
  where f.estado = 'emitida'
  group by f.mes, f.segmento
  union all
  select n.mes, coalesce(fo.segmento, 'a_demanda'),
         -sum(nl.subtotal), 0, 0, 0, 0, 0
  from public.notas_credito n
  join public.nota_credito_lineas nl on nl.nota_credito_id = n.id
  left join public.facturas fo on fo.id = n.factura_id
  group by n.mes, coalesce(fo.segmento, 'a_demanda')
  union all
  select t.mes,
         case when t.contrato_id is not null then 'recurrente'
              when t.proyecto_id is not null then 'proyecto'
              else 'a_demanda' end,
         0, t.costo, 0, t.horas, t.horas_cobrar, 1
  from public.v_tickets t
  union all
  select e.mes,
         case when e.factura_linea_id is not null then f.segmento
              when e.contrato_id is not null then 'recurrente'
              when e.proyecto_id is not null then 'proyecto' end,
         0, 0, e.monto, 0, 0, 0
  from public.v_egresos e
  left join public.factura_lineas fl on fl.id = e.factura_linea_id
  left join public.facturas f on f.id = fl.factura_id
  where e.estado = 'aprobado' and e.naturaleza = 'directo'
)
select m.mes,
       m.segmento,
       round(coalesce(sum(m.ingresos), 0), 2) as ingresos,
       round(coalesce(sum(m.mano_obra), 0), 2) as mano_obra,
       round(coalesce(sum(m.costo_directo), 0), 2) as costo_directo,
       round(coalesce(sum(m.horas_invertidas), 0), 2) as horas_invertidas,
       round(coalesce(sum(m.horas_cobrar), 0), 2) as horas_cobrar,
       sum(m.tickets)::integer as tickets
from mov m
where interno.usuario_activo()
group by m.mes, m.segmento;

create view public.v_reporte_categorias_mes with (security_invoker = true) as
select e.mes,
       e.categoria,
       e.subcategoria,
       e.naturaleza,
       e.grupo,
       round(sum(e.monto), 2) as monto,
       count(*)::integer as registros
from public.v_egresos e
where e.estado = 'aprobado'
  and interno.usuario_activo()
group by e.mes, e.categoria, e.subcategoria, e.naturaleza, e.grupo;

create view public.v_reporte_contratos_mes with (security_invoker = true) as
with mov as (
  select f.mes, f.contrato_id,
         sum(fl.subtotal) as facturado, 0::numeric as horas_invertidas, 0 as tickets, 0::numeric as mano_obra,
         0::numeric as licencias, 0::numeric as otros_directos
  from public.facturas f
  join public.factura_lineas fl on fl.factura_id = f.id
  where f.estado = 'emitida' and f.contrato_id is not null
  group by f.mes, f.contrato_id
  union all
  select n.mes, fo.contrato_id,
         -sum(nl.subtotal), 0, 0, 0, 0, 0
  from public.notas_credito n
  join public.nota_credito_lineas nl on nl.nota_credito_id = n.id
  join public.facturas fo on fo.id = n.factura_id
  where fo.contrato_id is not null
  group by n.mes, fo.contrato_id
  union all
  select t.mes, t.contrato_id,
         0, t.horas, 1, t.costo, 0, 0
  from public.v_tickets t
  where t.contrato_id is not null
  union all
  select e.mes, coalesce(e.contrato_id, f.contrato_id),
         0, 0, 0, 0,
         case when e.grupo = 'licencias' then e.monto else 0 end,
         case when e.grupo is distinct from 'licencias' then e.monto else 0 end
  from public.v_egresos e
  left join public.factura_lineas fl on fl.id = e.factura_linea_id
  left join public.facturas f on f.id = fl.factura_id
  where e.estado = 'aprobado' and e.naturaleza = 'directo'
    and coalesce(e.contrato_id, f.contrato_id) is not null
),
agr as (
  select m.mes, m.contrato_id,
         round(coalesce(sum(m.facturado), 0), 2) as facturado,
         round(coalesce(sum(m.horas_invertidas), 0), 2) as horas_invertidas,
         sum(m.tickets)::integer as tickets,
         round(coalesce(sum(m.mano_obra), 0), 2) as mano_obra,
         round(coalesce(sum(m.licencias), 0), 2) as licencias,
         round(coalesce(sum(m.otros_directos), 0), 2) as otros_directos
  from mov m
  group by m.mes, m.contrato_id
)
select a.mes,
       a.contrato_id,
       k.codigo as contrato_codigo,
       a.facturado,
       a.horas_invertidas,
       a.tickets,
       a.mano_obra,
       a.licencias,
       a.otros_directos,
       k.horas_incluidas,
       case when k.horas_incluidas is null then null
            else least(coalesce(b.consumidas, 0), k.horas_incluidas) end as consumo_bolsa,
       coalesce(b.excedente, 0) as excedente_horas,
       coalesce(b.monto, 0) as excedente_monto,
       case when b.facturado is false then b.monto else 0 end as excedente_por_facturar,
       (a.mes >= date_trunc('month', k.inicio::timestamp)::date
        and (k.fin is null or a.mes <= k.fin)) as en_vigencia
from agr a
join public.contratos k on k.id = a.contrato_id
left join public.v_bolsas_mes b on b.contrato_id = a.contrato_id and b.mes = a.mes
where interno.usuario_activo();

create view public.v_reporte_tecnicos_mes with (security_invoker = true) as
select t.mes,
       t.tecnico_id,
       round(sum(t.horas), 2) as horas_invertidas,
       round(sum(t.horas_cobrar), 2) as horas_cobrar,
       count(*)::integer as tickets,
       round(sum(t.costo), 2) as mano_obra,
       round(sum(t.valor), 2) as valor_tarifa
from public.v_tickets t
where interno.usuario_activo()
group by t.mes, t.tecnico_id;

create view public.v_reporte_clientes_mes with (security_invoker = true) as
with mov as (
  select f.mes, coalesce(c.unificado_en, c.id) as cliente_efectivo_id,
         sum(fl.subtotal) as ingresos, 0::numeric as costo_directo, 0::numeric as mano_obra,
         0::numeric as horas, 0 as tickets
  from public.facturas f
  join public.factura_lineas fl on fl.factura_id = f.id
  join public.clientes c on c.id = f.cliente_id
  where f.estado = 'emitida'
  group by f.mes, coalesce(c.unificado_en, c.id)
  union all
  select n.mes, coalesce(c.unificado_en, c.id),
         -sum(nl.subtotal), 0, 0, 0, 0
  from public.notas_credito n
  join public.nota_credito_lineas nl on nl.nota_credito_id = n.id
  join public.clientes c on c.id = n.cliente_id
  group by n.mes, coalesce(c.unificado_en, c.id)
  union all
  select t.mes, coalesce(c.unificado_en, c.id),
         0, 0, t.costo, t.horas, 1
  from public.v_tickets t
  join public.clientes c on c.id = t.cliente_id
  union all
  select e.mes, coalesce(c.unificado_en, c.id),
         0, e.monto, 0, 0, 0
  from public.v_egresos e
  join public.clientes c on c.id = e.cliente_vinculo_id
  where e.estado = 'aprobado' and e.naturaleza = 'directo'
)
select m.mes,
       m.cliente_efectivo_id,
       ce.nombre as cliente_efectivo_nombre,
       ce.tipo as cliente_tipo,
       round(coalesce(sum(m.ingresos), 0), 2) as ingresos,
       round(coalesce(sum(m.costo_directo), 0), 2) as costo_directo,
       round(coalesce(sum(m.mano_obra), 0), 2) as mano_obra,
       round(coalesce(sum(m.horas), 0), 2) as horas,
       sum(m.tickets)::integer as tickets
from mov m
join public.clientes ce on ce.id = m.cliente_efectivo_id
where interno.usuario_activo()
group by m.mes, m.cliente_efectivo_id, ce.nombre, ce.tipo;

create view public.v_movimientos_origen with (security_invoker = true) as
with fac as (
  select f.origen, f.lote_id,
         count(*)                                         as facturas_n,
         count(*) filter (where f.estado = 'emitida')     as facturas_emitidas_n,
         coalesce(sum(t.subtotal) filter (where f.estado = 'emitida'), 0) as facturado_emitido
  from public.facturas f
  left join (select fl.factura_id, sum(fl.subtotal) as subtotal
             from public.factura_lineas fl group by fl.factura_id) t on t.factura_id = f.id
  group by f.origen, f.lote_id
),
egr as (
  select e.origen, e.lote_id,
         count(*)                                                          as egresos_n,
         coalesce(sum(e.monto) filter (where e.estado = 'aprobado'), 0)    as egresos_aprobado_monto,
         count(*) filter (where e.estado = 'rechazado')                    as egresos_rechazado_n
  from public.egresos e
  group by e.origen, e.lote_id
)
select coalesce(fac.origen, egr.origen)                    as origen,
       coalesce(fac.lote_id, egr.lote_id)                  as lote_id,
       l.codigo                                            as lote_codigo,
       coalesce(fac.facturas_n, 0)::integer                as facturas_n,
       coalesce(fac.facturas_emitidas_n, 0)::integer       as facturas_emitidas_n,
       round(coalesce(fac.facturado_emitido, 0), 2)        as facturado_emitido,
       coalesce(egr.egresos_n, 0)::integer                 as egresos_n,
       round(coalesce(egr.egresos_aprobado_monto, 0), 2)   as egresos_aprobado_monto,
       coalesce(egr.egresos_rechazado_n, 0)::integer       as egresos_rechazado_n
from fac
full join egr on egr.origen = fac.origen and egr.lote_id is not distinct from fac.lote_id
left join public.lotes l on l.id = coalesce(fac.lote_id, egr.lote_id)
where interno.usuario_activo();

create view public.v_notas_credito with (security_invoker = true) as
select n.id, n.num, n.fecha, n.mes, n.cliente_id, n.factura_id, n.origen, n.lote_id, n.registrado_por, n.creado_en,
       coalesce((select sum(l.subtotal) from public.nota_credito_lineas l where l.nota_credito_id = n.id), 0) as total,
       c.nombre as cliente_nombre,
       ce.id as cliente_efectivo_id,
       ce.nombre as cliente_efectivo_nombre,
       f.num as factura_num,
       lo.codigo as lote_codigo
from public.notas_credito n
join public.clientes c on c.id = n.cliente_id
join public.clientes ce on ce.id = coalesce(c.unificado_en, c.id)
left join public.facturas f on f.id = n.factura_id
left join public.lotes lo on lo.id = n.lote_id
where interno.usuario_activo();

create view public.v_documentos_quickbooks with (security_invoker = true) as
select 'factura'::text as tipo, f.id as documento_id, f.num, f.fecha, f.mes,
       f.cliente_id, c.nombre as cliente_nombre, ce.id as cliente_efectivo_id, ce.nombre as cliente_efectivo_nombre,
       coalesce((select sum(l.subtotal) from public.factura_lineas l where l.factura_id = f.id), 0) as total,
       f.lote_id, lo.codigo as lote_codigo
from public.facturas f
join public.lotes lo on lo.id = f.lote_id and lo.fuente = 'quickbooks' and lo.estado = 'contabilizado'
join public.clientes c on c.id = f.cliente_id
join public.clientes ce on ce.id = coalesce(c.unificado_en, c.id)
where f.origen = 'carga' and f.estado = 'emitida' and interno.usuario_activo()
union all
select 'nota_credito'::text, n.id, n.num, n.fecha, n.mes,
       n.cliente_id, c.nombre, ce.id, ce.nombre,
       coalesce((select sum(l.subtotal) from public.nota_credito_lineas l where l.nota_credito_id = n.id), 0),
       n.lote_id, lo.codigo
from public.notas_credito n
join public.lotes lo on lo.id = n.lote_id and lo.fuente = 'quickbooks' and lo.estado = 'contabilizado'
join public.clientes c on c.id = n.cliente_id
join public.clientes ce on ce.id = coalesce(c.unificado_en, c.id)
where n.origen = 'carga' and interno.usuario_activo();


-- -----------------------------------------------------------------------------
-- 4. Funciones: se reponen las definiciones de la 012 (copia textual de la última versión de cada una)
-- -----------------------------------------------------------------------------

create or replace function interno.exigir_mes_abierto() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_mes_old date;
  v_mes_new date;
begin
  if tg_table_name = 'factura_lineas' then
    if tg_op <> 'INSERT' then select f.mes into v_mes_old from public.facturas f where f.id = old.factura_id; end if;
    if tg_op <> 'DELETE' then select f.mes into v_mes_new from public.facturas f where f.id = new.factura_id; end if;
  elsif tg_table_name = 'excedentes_facturados' then
    -- D15: el excedente es un vínculo; cuenta el mes de la factura (como D10 para tickets).
    if tg_op <> 'INSERT' then select f.mes into v_mes_old from public.facturas f where f.id = old.factura_id; end if;
    if tg_op <> 'DELETE' then select f.mes into v_mes_new from public.facturas f where f.id = new.factura_id; end if;
  else
    -- Se calcula desde fecha: en un trigger BEFORE las columnas generadas (mes) aún no están calculadas.
    if tg_op <> 'INSERT' then v_mes_old := date_trunc('month', old.fecha::timestamp)::date; end if;
    if tg_op <> 'DELETE' then v_mes_new := date_trunc('month', new.fecha::timestamp)::date; end if;
  end if;

  if tg_table_name = 'tickets' and tg_op = 'UPDATE'
     and (to_jsonb(new) - array['factura_linea_id', 'mes']) = (to_jsonb(old) - array['factura_linea_id', 'mes']) then
    return new;
  end if;

  if tg_table_name = 'egresos' and tg_op = 'UPDATE'
     and (to_jsonb(new) - array['factura_linea_id', 'cliente_id', 'contrato_id', 'proyecto_id', 'mes', 'codigo'])
       = (to_jsonb(old) - array['factura_linea_id', 'cliente_id', 'contrato_id', 'proyecto_id', 'mes', 'codigo']) then
    return new;
  end if;

  if (v_mes_old is not null and interno.mes_cerrado(v_mes_old))
     or (v_mes_new is not null and interno.mes_cerrado(v_mes_new)) then
    raise exception 'MES_CERRADO' using errcode = 'P0001',
      detail = format('%s: el mes %s está cerrado.', tg_table_name, to_char(coalesce(v_mes_new, v_mes_old), 'YYYY-MM'));
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;


create or replace function interno.validar_alias() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.clientes c
    where c.nombre_norm = new.alias_norm
      and c.id <> new.cliente_id
      and c.unificado_en is distinct from new.cliente_id
  ) then
    raise exception 'ALIAS_ES_OTRO_CLIENTE' using errcode = 'P0001',
      detail = 'El alias coincide con el nombre de otro cliente.';
  end if;
  return new;
end;
$$;


create or replace function interno.validar_unificacion() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.unificado_en is not null and exists (
    select 1 from public.clientes where id = new.unificado_en and unificado_en is not null
  ) then
    raise exception 'UNIFICACION_EN_CADENA' using errcode = 'P0001';
  end if;
  if new.unificado_en is not null and exists (
    select 1 from public.clientes where unificado_en = new.id
  ) then
    raise exception 'UNIFICACION_EN_CADENA' using errcode = 'P0001',
      detail = 'Otro cliente ya está unificado en este.';
  end if;
  return new;
end;
$$;


create trigger clientes_validar_unificacion before insert or update of unificado_en on public.clientes
  for each row execute function interno.validar_unificacion();


create or replace function interno.validar_cierre_proyecto() returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_pendiente numeric;
begin
  if new.estado = 'cerrado' and old.estado is distinct from 'cerrado' then
    select coalesce(sum(e.monto), 0) into v_pendiente
      from public.egresos e
      left join public.factura_lineas fl on fl.id = e.factura_linea_id
      left join public.facturas f on f.id = fl.factura_id
     where e.estado = 'pendiente'
       and coalesce(e.proyecto_id, f.proyecto_id) = new.id;
    if v_pendiente > 0 then
      raise exception 'PROYECTO_CON_PENDIENTES' using errcode = 'P0001', detail = v_pendiente::text;
    end if;
  end if;
  return new;
end;
$$;


create or replace function public.guardar_cliente(
  p_id bigint,
  p_datos jsonb,
  p_alias text[] default '{}',
  p_parecidos text[] default '{}'
) returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id          bigint;
  v_codigo      text;
  v_unificado   bigint;
  v_nombre      text := nullif(btrim(p_datos ->> 'nombre'), '');
  v_tipo        text := lower(nullif(btrim(p_datos ->> 'tipo'), ''));
  v_estado      text := coalesce(lower(nullif(btrim(p_datos ->> 'estado'), '')), 'activo');
  v_industria   text := nullif(btrim(p_datos ->> 'industria'), '');
  v_contacto    text := nullif(btrim(p_datos ->> 'contacto'), '');
  v_correo      text := nullif(btrim(p_datos ->> 'correo'), '');
  v_notas       text := nullif(btrim(p_datos ->> 'notas'), '');
  v_alias       text;
  v_alias_norm  text[];
  v_parecidos   text[];
  v_restriccion text;
begin
  if not interno.tiene_rol('maestros') then
    raise exception 'SIN_PERMISO' using errcode = 'P0001';
  end if;
  -- Regla del formulario: al menos 3 letras.
  if v_nombre is null or length(regexp_replace(v_nombre, '[^A-Za-zÁÉÍÓÚÑáéíóúñ]', '', 'g')) < 3 then
    raise exception 'NOMBRE_INVALIDO' using errcode = 'P0001';
  end if;

  begin
    if p_id is null then
      insert into public.clientes (nombre, tipo, estado, industria, contacto, correo, notas)
      values (v_nombre, v_tipo, v_estado, v_industria, v_contacto, v_correo, v_notas)
      returning id, codigo into v_id, v_codigo;
    else
      select c.unificado_en, c.codigo into v_unificado, v_codigo
        from public.clientes c where c.id = p_id for update;
      if not found then
        raise exception 'CLIENTE_NO_EXISTE' using errcode = 'P0001';
      end if;
      if v_unificado is not null then
        raise exception 'CLIENTE_YA_UNIFICADO' using errcode = 'P0001';
      end if;
      update public.clientes
         set nombre = v_nombre, tipo = v_tipo, estado = v_estado, industria = v_industria,
             contacto = v_contacto, correo = v_correo, notas = v_notas
       where id = p_id;
      v_id := p_id;
    end if;

    -- Alias: se quitan los que ya no están y se agregan los nuevos.
    select coalesce(array_agg(distinct interno.normalizar(a)), '{}')
      into v_alias_norm
      from unnest(coalesce(p_alias, '{}')) a
     where btrim(a) <> '';
    delete from public.cliente_alias
     where cliente_id = v_id and not (alias_norm = any (v_alias_norm));
    foreach v_alias in array coalesce(p_alias, '{}')
    loop
      if btrim(v_alias) <> '' then
        insert into public.cliente_alias (cliente_id, alias)
        select v_id, btrim(v_alias)
         where not exists (
           select 1 from public.cliente_alias ca
            where ca.cliente_id = v_id and ca.alias_norm = interno.normalizar(v_alias));
      end if;
    end loop;
  exception when unique_violation then
    get stacked diagnostics v_restriccion = constraint_name;
    if v_restriccion = 'clientes_nombre_unico' then
      raise exception 'CLIENTE_DUPLICADO' using errcode = 'P0001';
    elsif v_restriccion = 'cliente_alias_unico' then
      raise exception 'ALIAS_DUPLICADO' using errcode = 'P0001';
    end if;
    raise;
  end;

  select coalesce(array_agg(btrim(x)), '{}') into v_parecidos
    from unnest(coalesce(p_parecidos, '{}')) x where btrim(x) <> '';
  if cardinality(v_parecidos) > 0 then
    perform interno.registrar(
      'Parecido revisado', 'clientes', v_codigo,
      'Se parece a ' || (select string_agg('«' || x || '»', ', ') from unnest(v_parecidos) x)
        || '. Confirmado como cliente distinto.',
      jsonb_build_object('parecidos', to_jsonb(v_parecidos)));
  end if;

  return v_id;
end;
$$;


create or replace function public.unificar_clientes(p_origen bigint, p_destino bigint)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_origen  public.clientes;
  v_destino public.clientes;
  v_n       integer;
  v_monto   numeric(14,2);
begin
  if not interno.tiene_rol('maestros') then
    raise exception 'SIN_PERMISO' using errcode = 'P0001';
  end if;
  if p_origen is not distinct from p_destino then
    raise exception 'UNIFICAR_MISMO_CLIENTE' using errcode = 'P0001';
  end if;

  -- Bloqueo en orden de id para evitar interbloqueos.
  perform 1 from public.clientes where id in (p_origen, p_destino) order by id for update;
  select * into v_origen from public.clientes where id = p_origen;
  if not found then raise exception 'CLIENTE_NO_EXISTE' using errcode = 'P0001'; end if;
  select * into v_destino from public.clientes where id = p_destino;
  if not found then raise exception 'CLIENTE_NO_EXISTE' using errcode = 'P0001'; end if;

  if v_origen.unificado_en is not null then
    raise exception 'CLIENTE_YA_UNIFICADO' using errcode = 'P0001';
  end if;
  if v_destino.unificado_en is not null then
    raise exception 'UNIFICACION_EN_CADENA' using errcode = 'P0001';
  end if;

  -- Historial que pasa al destino: facturas del origen (y de los ya unificados en él).
  select count(*) filter (where f.estado <> 'anulada'),
         coalesce(sum(t.total) filter (where f.estado = 'emitida'), 0)
    into v_n, v_monto
    from public.facturas f
    join public.clientes c on c.id = f.cliente_id
    left join lateral (select sum(fl.subtotal) as total from public.factura_lineas fl where fl.factura_id = f.id) t on true
   where coalesce(c.unificado_en, c.id) = p_origen;

  -- Primero el origen: el check exige estado inactivo y unificado_en en el mismo update.
  update public.clientes set estado = 'inactivo', unificado_en = p_destino where id = p_origen;
  -- Los alias se mueven (alias_norm es único) y el nombre del origen queda como alias.
  update public.cliente_alias set cliente_id = p_destino where cliente_id = p_origen;
  insert into public.cliente_alias (cliente_id, alias) values (p_destino, v_origen.nombre)
  on conflict on constraint cliente_alias_unico do nothing;

  perform interno.registrar(
    'Unificar clientes', 'clientes', v_origen.nombre || ' → ' || v_destino.nombre,
    format('%s facturas y %s pasan al destino; «%s» queda como alias',
           v_n, to_char(v_monto, 'FM$999,999,990.00'), v_origen.nombre),
    jsonb_build_object('origen_id', p_origen, 'destino_id', p_destino, 'facturas', v_n, 'monto', v_monto));

  return jsonb_build_object('facturas', v_n, 'monto', v_monto);
end;
$$;


create or replace function interno.leer_factura_datos(p_datos jsonb, p_emitir boolean, p_id bigint)
returns table (
  o_num         integer,
  o_fecha       date,
  o_cliente_id  bigint,
  o_contrato_id bigint,
  o_proyecto_id bigint,
  o_desde       date,
  o_hasta       date
)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_num_txt   text := btrim(coalesce(p_datos ->> 'num', ''));
  v_num       integer;
  v_fecha     date;
  v_cliente   public.clientes;
  v_contrato  public.contratos;
  v_proyecto  public.proyectos;
  v_destino   text;
  v_contrato_id bigint;
  v_proyecto_id bigint;
  v_cliente_id  bigint;
  v_desde     date;
  v_hasta     date;
  v_desde_txt text := nullif(btrim(coalesce(p_datos ->> 'desde', '')), '');
  v_hasta_txt text := nullif(btrim(coalesce(p_datos ->> 'hasta', '')), '');
begin
  -- 1. Número
  if v_num_txt !~ '^[0-9]{1,9}$' or v_num_txt::integer <= 0 then
    raise exception 'FACTURA_NUM_INVALIDO' using errcode = 'P0001';
  end if;
  v_num := v_num_txt::integer;
  if exists (select 1 from public.facturas f where f.num = v_num and f.id is distinct from p_id) then
    raise exception 'FACTURA_DUPLICADA' using errcode = 'P0001', detail = v_num::text;
  end if;

  -- 2. Fecha
  v_fecha := interno.a_fecha(p_datos ->> 'fecha');
  if v_fecha is null then
    raise exception 'FECHA_INVALIDA' using errcode = 'P0001';
  end if;
  if v_fecha > interno.hoy() then
    raise exception 'FECHA_FUTURA' using errcode = 'P0001';
  end if;
  if interno.mes_cerrado(v_fecha) then
    raise exception 'MES_CERRADO' using errcode = 'P0001',
      detail = format('facturas: el mes %s está cerrado.', to_char(v_fecha, 'YYYY-MM'));
  end if;

  -- 3. Cliente
  v_cliente_id := case when interno.a_numero(p_datos ->> 'cliente_id') between 1 and 999999999999999
                   then interno.a_numero(p_datos ->> 'cliente_id')::bigint end;
  select * into v_cliente from public.clientes c where c.id = v_cliente_id;
  if not found then
    raise exception 'CLIENTE_NO_EXISTE' using errcode = 'P0001';
  end if;
  if v_cliente.unificado_en is not null then
    select c.nombre into v_destino from public.clientes c where c.id = v_cliente.unificado_en;
    raise exception 'CLIENTE_UNIFICADO' using errcode = 'P0001', detail = v_destino;
  end if;
  if v_cliente.estado <> 'activo' then
    raise exception 'CLIENTE_INACTIVO' using errcode = 'P0001';
  end if;

  -- 4. Referencia (contrato o proyecto, del mismo cliente)
  v_contrato_id := case when interno.a_numero(p_datos ->> 'contrato_id') between 1 and 999999999999999
                   then interno.a_numero(p_datos ->> 'contrato_id')::bigint end;
  v_proyecto_id := case when interno.a_numero(p_datos ->> 'proyecto_id') between 1 and 999999999999999
                   then interno.a_numero(p_datos ->> 'proyecto_id')::bigint end;
  if v_contrato_id is not null and v_proyecto_id is not null then
    raise exception 'REFERENCIA_DOBLE' using errcode = 'P0001';
  end if;
  if v_contrato_id is not null then
    select * into v_contrato from public.contratos k where k.id = v_contrato_id;
    if not found or v_contrato.cliente_id <> v_cliente.id then
      raise exception 'REFERENCIA_OTRO_CLIENTE' using errcode = 'P0001',
        detail = coalesce(v_contrato.codigo, 'CTR-' || lpad(v_contrato_id::text, 3, '0'));
    end if;
    if p_emitir then
      if v_contrato.inicio > v_fecha then
        raise exception 'CONTRATO_NO_INICIA' using errcode = 'P0001', detail = v_contrato.inicio::text;
      end if;
      if v_contrato.fin is not null and v_contrato.fin < v_fecha then
        raise exception 'CONTRATO_VENCIDO' using errcode = 'P0001', detail = v_contrato.fin::text;
      end if;
    end if;
  end if;
  if v_proyecto_id is not null then
    select * into v_proyecto from public.proyectos p where p.id = v_proyecto_id;
    if not found or v_proyecto.cliente_id <> v_cliente.id then
      raise exception 'REFERENCIA_OTRO_CLIENTE' using errcode = 'P0001',
        detail = coalesce(v_proyecto.codigo, 'PRY-' || (1000 + v_proyecto_id)::text);
    end if;
    -- Un proyecto suspendido no bloquea: en el prototipo es solo una advertencia.
    if p_emitir and v_proyecto.estado = 'cerrado' then
      raise exception 'PROYECTO_CERRADO' using errcode = 'P0001';
    end if;
  end if;

  -- 5. Periodo de servicio
  v_desde := interno.a_fecha(v_desde_txt);
  v_hasta := interno.a_fecha(v_hasta_txt);
  if (v_desde_txt is not null and v_desde is null) or (v_hasta_txt is not null and v_hasta is null) then
    raise exception 'FECHA_INVALIDA' using errcode = 'P0001';
  end if;
  if v_desde is not null and v_hasta is not null and v_hasta < v_desde then
    raise exception 'PERIODO_INVERTIDO' using errcode = 'P0001';
  end if;
  if p_emitir and (v_desde is null) <> (v_hasta is null) then
    raise exception 'PERIODO_INCOMPLETO' using errcode = 'P0001';
  end if;

  return query select v_num, v_fecha, v_cliente.id, v_contrato_id, v_proyecto_id, v_desde, v_hasta;
end;
$$;


create or replace function interno.escribir_lineas(p_factura_id bigint, p_lineas jsonb, p_emitir boolean)
returns numeric
language plpgsql security definer
set search_path = ''
as $$
declare
  v_elem    jsonb;
  v_n       integer;
  v_codigo  text;
  v_desc    text;
  v_cant    numeric;
  v_precio  numeric;
  v_total   numeric := 0;
begin
  if p_lineas is null or jsonb_typeof(p_lineas) = 'null' then
    p_lineas := '[]'::jsonb;
  end if;
  if jsonb_typeof(p_lineas) <> 'array' then
    raise exception 'LINEA_INVALIDA' using errcode = 'P0001', detail = '1';
  end if;
  if p_emitir and jsonb_array_length(p_lineas) = 0 then
    raise exception 'FACTURA_SIN_LINEAS' using errcode = 'P0001';
  end if;

  delete from public.factura_lineas where factura_id = p_factura_id;

  for v_elem, v_n in
    select e.value, e.ordinality::integer from jsonb_array_elements(p_lineas) with ordinality as e
  loop
    v_codigo := nullif(btrim(v_elem ->> 'servicio_codigo'), '');
    v_desc   := btrim(coalesce(v_elem ->> 'descripcion', ''));
    v_cant   := round(interno.a_numero(v_elem ->> 'cantidad'), 2);
    v_precio := round(interno.a_numero(v_elem ->> 'precio'), 2);

    if v_codigo is null
       or not exists (select 1 from public.servicios s where s.codigo = v_codigo)
       or v_desc = ''
       or v_cant is null or v_cant <= 0 or v_cant >= 100000000
       or v_precio is null or v_precio < 0 or v_precio >= 10000000000
       or round(v_cant * v_precio, 2) >= 10000000000 then
      raise exception 'LINEA_INVALIDA' using errcode = 'P0001', detail = v_n::text;
    end if;

    insert into public.factura_lineas (factura_id, n, servicio_codigo, descripcion, cantidad, precio)
    values (p_factura_id, v_n, v_codigo, v_desc, v_cant, v_precio);
    v_total := v_total + round(v_cant * v_precio, 2);
  end loop;

  if p_emitir and v_total <= 0 then
    raise exception 'TOTAL_CERO' using errcode = 'P0001';
  end if;
  return v_total;
end;
$$;


create or replace function public.guardar_borrador(
  p_id bigint,
  p_datos jsonb,
  p_lineas jsonb,
  p_advertencias text[] default '{}'
) returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  v_f       public.facturas;
  v_d       record;
  v_id      bigint;
  v_total   numeric;
  v_cliente text;
  v_advert  text[];
  v_restriccion text;
begin
  if not interno.tiene_rol('analista') then
    raise exception 'SIN_PERMISO' using errcode = 'P0001';
  end if;

  if p_id is not null then
    select * into v_f from public.facturas f where f.id = p_id for update;
    if not found then
      raise exception 'FACTURA_NO_EXISTE' using errcode = 'P0001';
    end if;
    if v_f.estado <> 'borrador' then
      raise exception 'FACTURA_NO_BORRADOR' using errcode = 'P0001';
    end if;
    if v_f.origen = 'historico' then
      raise exception 'FACTURA_HISTORICA' using errcode = 'P0001';
    elsif v_f.origen = 'carga' then
      raise exception 'FACTURA_DE_LOTE' using errcode = 'P0001';
    end if;
    if interno.mes_cerrado(v_f.fecha) then
      raise exception 'MES_CERRADO' using errcode = 'P0001',
        detail = format('facturas: el mes %s está cerrado.', to_char(v_f.fecha, 'YYYY-MM'));
    end if;
  end if;

  select * into v_d from interno.leer_factura_datos(p_datos, false, p_id);

  begin
    if p_id is null then
      insert into public.facturas (num, fecha, cliente_id, contrato_id, proyecto_id, desde, hasta,
                                   estado, origen, registrado_por)
      values (v_d.o_num, v_d.o_fecha, v_d.o_cliente_id, v_d.o_contrato_id, v_d.o_proyecto_id,
              v_d.o_desde, v_d.o_hasta, 'borrador', 'sistema', auth.uid())
      returning id into v_id;
    else
      update public.facturas
         set num = v_d.o_num, fecha = v_d.o_fecha, cliente_id = v_d.o_cliente_id,
             contrato_id = v_d.o_contrato_id, proyecto_id = v_d.o_proyecto_id,
             desde = v_d.o_desde, hasta = v_d.o_hasta
       where id = p_id;
      v_id := p_id;
    end if;
  exception when unique_violation then
    get stacked diagnostics v_restriccion = constraint_name;
    if v_restriccion = 'facturas_num_key' then
      raise exception 'FACTURA_DUPLICADA' using errcode = 'P0001', detail = v_d.o_num::text;
    end if;
    raise;
  end;

  v_total := interno.escribir_lineas(v_id, p_lineas, false);

  select c.nombre into v_cliente from public.clientes c where c.id = v_d.o_cliente_id;
  select coalesce(array_agg(btrim(x)), '{}') into v_advert
    from unnest(coalesce(p_advertencias, '{}')) x where btrim(x) <> '';
  perform interno.registrar(
    'Guardar borrador', 'facturas', 'Factura ' || v_d.o_num,
    v_cliente || ' · ' || to_char(v_total, 'FM$999,999,990.00')
      || case when cardinality(v_advert) > 0 then ' · advertencias revisadas' else '' end,
    jsonb_build_object('id', v_id, 'num', v_d.o_num, 'total', v_total, 'advertencias', to_jsonb(v_advert)));

  return v_id;
end;
$$;


create or replace function public.emitir_factura(
  p_id bigint,
  p_datos jsonb,
  p_lineas jsonb,
  p_advertencias text[] default '{}'
) returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  v_f       public.facturas;
  v_d       record;
  v_id      bigint;
  v_total   numeric;
  v_cliente text;
  v_segmento text;
  v_advert  text[];
  v_restriccion text;
  -- Tickets
  v_elem        jsonb;
  v_n           integer;
  v_ticket_json jsonb;
  v_ticket_val  jsonb;
  v_ticket_id   bigint;
  v_ids         bigint[] := '{}';
  v_ns          integer[] := '{}';
  v_vistos      bigint[] := '{}';
  v_i           integer;
  v_tk          record;
  v_vinculados  integer := 0;
  -- Excedente
  v_exc         jsonb := p_datos -> 'excedente';
  v_exc_contrato bigint;
  v_exc_mes_txt text;
  v_exc_mes     date;
  v_exc_k       public.contratos;
  v_exc_horas   numeric;
  v_exc_datos   jsonb;
begin
  if not interno.tiene_rol('analista') then
    raise exception 'SIN_PERMISO' using errcode = 'P0001';
  end if;

  if p_id is not null then
    select * into v_f from public.facturas f where f.id = p_id for update;
    if not found then
      raise exception 'FACTURA_NO_EXISTE' using errcode = 'P0001';
    end if;
    if v_f.estado <> 'borrador' then
      raise exception 'FACTURA_NO_BORRADOR' using errcode = 'P0001';
    end if;
    if v_f.origen = 'historico' then
      raise exception 'FACTURA_HISTORICA' using errcode = 'P0001';
    elsif v_f.origen = 'carga' then
      raise exception 'FACTURA_DE_LOTE' using errcode = 'P0001';
    end if;
    if interno.mes_cerrado(v_f.fecha) then
      raise exception 'MES_CERRADO' using errcode = 'P0001',
        detail = format('facturas: el mes %s está cerrado.', to_char(v_f.fecha, 'YYYY-MM'));
    end if;
  end if;

  select * into v_d from interno.leer_factura_datos(p_datos, true, p_id);

  begin
    if p_id is null then
      insert into public.facturas (num, fecha, cliente_id, contrato_id, proyecto_id, desde, hasta,
                                   estado, origen, registrado_por, emitida_en)
      values (v_d.o_num, v_d.o_fecha, v_d.o_cliente_id, v_d.o_contrato_id, v_d.o_proyecto_id,
              v_d.o_desde, v_d.o_hasta, 'emitida', 'sistema', auth.uid(), now())
      returning id, segmento into v_id, v_segmento;
    else
      update public.facturas
         set num = v_d.o_num, fecha = v_d.o_fecha, cliente_id = v_d.o_cliente_id,
             contrato_id = v_d.o_contrato_id, proyecto_id = v_d.o_proyecto_id,
             desde = v_d.o_desde, hasta = v_d.o_hasta,
             estado = 'emitida', emitida_en = now()
       where id = p_id
      returning id, segmento into v_id, v_segmento;
    end if;
  exception when unique_violation then
    get stacked diagnostics v_restriccion = constraint_name;
    if v_restriccion = 'facturas_num_key' then
      raise exception 'FACTURA_DUPLICADA' using errcode = 'P0001', detail = v_d.o_num::text;
    end if;
    raise;
  end;

  v_total := interno.escribir_lineas(v_id, p_lineas, true);

  -- a) Tickets de cada línea. escribir_lineas ya comprobó que p_lineas es un arreglo de líneas válidas.
  for v_elem, v_n in
    select e.value, e.ordinality::integer from jsonb_array_elements(p_lineas) with ordinality as e
  loop
    v_ticket_json := v_elem -> 'tickets';
    if v_ticket_json is null or jsonb_typeof(v_ticket_json) = 'null' then
      continue;
    end if;
    if jsonb_typeof(v_ticket_json) <> 'array' then
      raise exception 'LINEA_INVALIDA' using errcode = 'P0001', detail = v_n::text;
    end if;
    for v_ticket_val in select e2.value from jsonb_array_elements(v_ticket_json) as e2 loop
      if jsonb_typeof(v_ticket_val) <> 'number' or (v_ticket_val #>> '{}') !~ '^[0-9]{1,15}$'
         or (v_ticket_val #>> '{}')::bigint <= 0 then
        raise exception 'LINEA_INVALIDA' using errcode = 'P0001', detail = v_n::text;
      end if;
      v_ids := v_ids || (v_ticket_val #>> '{}')::bigint;
      v_ns := v_ns || v_n;
    end loop;
  end loop;

  if cardinality(v_ids) > 0 then
    -- Se bloquean antes de revisarlos: dos facturas simultáneas no pueden facturar el mismo ticket.
    perform 1 from public.tickets t where t.id = any (v_ids) order by t.id for update;

    for v_i in 1 .. cardinality(v_ids) loop
      v_ticket_id := v_ids[v_i];
      select tk.id, tk.codigo, tk.contrato_id, tk.proyecto_id, tk.factura_linea_id,
             coalesce(c.unificado_en, c.id) as cliente_efectivo_id,
             (k.horas_incluidas is not null) as en_bolsa
        into v_tk
        from public.tickets tk
        join public.clientes c on c.id = tk.cliente_id
        left join public.contratos k on k.id = tk.contrato_id
       where tk.id = v_ticket_id;
      if not found then
        raise exception 'TICKET_NO_EXISTE' using errcode = 'P0001', detail = v_ticket_id::text;
      end if;
      if v_ticket_id = any (v_vistos) then
        raise exception 'TICKET_REPETIDO' using errcode = 'P0001', detail = v_tk.codigo;
      end if;
      v_vistos := v_vistos || v_ticket_id;
      if v_tk.cliente_efectivo_id <> v_d.o_cliente_id then
        raise exception 'TICKET_OTRO_CLIENTE' using errcode = 'P0001', detail = v_tk.codigo;
      end if;
      if v_tk.factura_linea_id is not null then
        raise exception 'TICKET_YA_FACTURADO' using errcode = 'P0001', detail = v_tk.codigo;
      end if;
      if v_tk.en_bolsa then
        raise exception 'TICKET_EN_BOLSA' using errcode = 'P0001', detail = v_tk.codigo;
      end if;
      if v_tk.contrato_id is distinct from v_d.o_contrato_id
         or v_tk.proyecto_id is distinct from v_d.o_proyecto_id then
        raise exception 'TICKET_OTRA_REFERENCIA' using errcode = 'P0001', detail = v_tk.codigo;
      end if;

      -- D10: el trigger de mes cerrado permite cambiar solo factura_linea_id en un ticket.
      update public.tickets
         set factura_linea_id = (select fl.id from public.factura_lineas fl
                                  where fl.factura_id = v_id and fl.n = v_ns[v_i])
       where id = v_ticket_id;
      v_vinculados := v_vinculados + 1;
    end loop;
  end if;

  -- b) Excedente de la bolsa de un contrato en un mes (HU-03.4)
  if v_exc is not null and jsonb_typeof(v_exc) <> 'null' then
    if jsonb_typeof(v_exc) <> 'object' then
      raise exception 'EXCEDENTE_INVALIDO' using errcode = 'P0001';
    end if;
    v_exc_contrato := case when interno.a_numero(v_exc ->> 'contrato_id') between 1 and 999999999999999
                        then interno.a_numero(v_exc ->> 'contrato_id')::bigint end;
    v_exc_mes_txt := btrim(coalesce(v_exc ->> 'mes', ''));
    if v_exc_contrato is null or v_exc_mes_txt !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then
      raise exception 'EXCEDENTE_INVALIDO' using errcode = 'P0001';
    end if;
    v_exc_mes := (v_exc_mes_txt || '-01')::date;

    select * into v_exc_k from public.contratos k where k.id = v_exc_contrato;
    if not found or v_exc_k.horas_incluidas is null then
      raise exception 'EXCEDENTE_SIN_BOLSA' using errcode = 'P0001';
    end if;
    if v_d.o_contrato_id is distinct from v_exc_contrato then
      raise exception 'EXCEDENTE_OTRO_CONTRATO' using errcode = 'P0001', detail = v_exc_k.codigo;
    end if;
    select b.excedente into v_exc_horas
      from public.v_bolsas_mes b where b.contrato_id = v_exc_contrato and b.mes = v_exc_mes;
    if v_exc_horas is null or v_exc_horas <= 0 then
      raise exception 'EXCEDENTE_SIN_HORAS' using errcode = 'P0001',
        detail = v_exc_k.codigo || '|' || v_exc_mes_txt;
    end if;

    begin
      insert into public.excedentes_facturados (contrato_id, mes, factura_id)
      values (v_exc_contrato, v_exc_mes, v_id);
    exception when unique_violation then
      raise exception 'EXCEDENTE_YA_FACTURADO' using errcode = 'P0001',
        detail = v_exc_k.codigo || '|' || v_exc_mes_txt;
    end;
    v_exc_datos := jsonb_build_object('contrato', v_exc_k.codigo, 'mes', v_exc_mes_txt);
  end if;

  -- c) Bitácora: mismo accion, registro y detalle que la 003; datos agrega tickets y excedente.
  select c.nombre into v_cliente from public.clientes c where c.id = v_d.o_cliente_id;
  select coalesce(array_agg(btrim(x)), '{}') into v_advert
    from unnest(coalesce(p_advertencias, '{}')) x where btrim(x) <> '';
  perform interno.registrar(
    'Emitir factura', 'facturas', 'Factura ' || v_d.o_num,
    v_cliente || ' · ' || to_char(v_total, 'FM$999,999,990.00')
      || case when cardinality(v_advert) > 0 then ' · advertencias revisadas' else '' end,
    jsonb_build_object('id', v_id, 'num', v_d.o_num, 'total', v_total, 'segmento', v_segmento,
                       'advertencias', to_jsonb(v_advert),
                       'tickets', v_vinculados, 'excedente', v_exc_datos));

  return v_id;
end;
$$;


create or replace function public.eliminar_borrador(p_id bigint) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_f     public.facturas;
  v_total numeric;
begin
  if not interno.tiene_rol('analista') then
    raise exception 'SIN_PERMISO' using errcode = 'P0001';
  end if;

  select * into v_f from public.facturas f where f.id = p_id for update;
  if not found then
    raise exception 'FACTURA_NO_EXISTE' using errcode = 'P0001';
  end if;
  if v_f.estado <> 'borrador' then
    raise exception 'FACTURA_NO_BORRADOR' using errcode = 'P0001';
  end if;
  if v_f.origen = 'historico' then
    raise exception 'FACTURA_HISTORICA' using errcode = 'P0001';
  elsif v_f.origen = 'carga' then
    raise exception 'FACTURA_DE_LOTE' using errcode = 'P0001';
  end if;
  if interno.mes_cerrado(v_f.fecha) then
    raise exception 'MES_CERRADO' using errcode = 'P0001',
      detail = format('facturas: el mes %s está cerrado.', to_char(v_f.fecha, 'YYYY-MM'));
  end if;

  select coalesce(sum(fl.subtotal), 0) into v_total from public.factura_lineas fl where fl.factura_id = p_id;
  delete from public.facturas where id = p_id;

  perform interno.registrar(
    'Eliminar borrador', 'facturas', 'Factura ' || v_f.num,
    'Borrador sin efecto en el resultado',
    jsonb_build_object('id', p_id, 'num', v_f.num, 'total', v_total));
end;
$$;


create or replace function public.anular_factura(p_id bigint, p_motivo text) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_f         public.facturas;
  v_motivo    text := btrim(coalesce(p_motivo, ''));
  v_egresos   integer;
  v_total     numeric;
  v_tickets   integer;
  v_excedentes integer;
begin
  if not interno.tiene_rol('analista') then
    raise exception 'SIN_PERMISO' using errcode = 'P0001';
  end if;
  if length(v_motivo) < 5 then
    raise exception 'MOTIVO_CORTO' using errcode = 'P0001';
  end if;

  select * into v_f from public.facturas f where f.id = p_id for update;
  if not found then
    raise exception 'FACTURA_NO_EXISTE' using errcode = 'P0001';
  end if;
  if v_f.origen = 'historico' then
    raise exception 'FACTURA_HISTORICA' using errcode = 'P0001';
  elsif v_f.origen = 'carga' then
    raise exception 'FACTURA_DE_LOTE' using errcode = 'P0001';
  end if;
  if v_f.estado <> 'emitida' then
    raise exception 'FACTURA_NO_EMITIDA' using errcode = 'P0001';
  end if;
  if interno.mes_cerrado(v_f.fecha) then
    raise exception 'MES_CERRADO' using errcode = 'P0001',
      detail = format('facturas: el mes %s está cerrado.', to_char(v_f.fecha, 'YYYY-MM'));
  end if;

  select count(*) into v_egresos
    from public.egresos e
    join public.factura_lineas fl on fl.id = e.factura_linea_id
   where fl.factura_id = p_id and e.estado <> 'rechazado';
  if v_egresos > 0 then
    raise exception 'FACTURA_CON_EGRESOS' using errcode = 'P0001', detail = v_egresos::text;
  end if;

  select coalesce(sum(fl.subtotal), 0) into v_total from public.factura_lineas fl where fl.factura_id = p_id;

  -- D10: el trigger de mes cerrado permite cambiar solo factura_linea_id en un ticket.
  update public.tickets set factura_linea_id = null
   where factura_linea_id in (select fl.id from public.factura_lineas fl where fl.factura_id = p_id);
  get diagnostics v_tickets = row_count;

  delete from public.excedentes_facturados where factura_id = p_id;
  get diagnostics v_excedentes = row_count;

  update public.facturas
     set estado = 'anulada', motivo_anulacion = v_motivo, anulada_en = now()
   where id = p_id;

  perform interno.registrar(
    'Anular factura', 'facturas', 'Factura ' || v_f.num, v_motivo,
    jsonb_build_object('id', p_id, 'num', v_f.num, 'total', v_total,
                       'tickets_liberados', v_tickets, 'excedentes_borrados', v_excedentes));
end;
$$;


create or replace function interno.texto_vinculo_egreso(p_linea bigint, p_contrato bigint, p_proyecto bigint)
returns text
language sql stable security definer
set search_path = ''
as $$
  select coalesce(
    (select f.num::text || '-' || fl.n::text
       from public.factura_lineas fl join public.facturas f on f.id = fl.factura_id
      where fl.id = p_linea),
    (select k.codigo from public.contratos k where k.id = p_contrato),
    (select p.codigo from public.proyectos p where p.id = p_proyecto),
    'sin vínculo');
$$;


create or replace function interno.leer_vinculo_egreso(p_vinculo jsonb, p_directo boolean)
returns table (
  o_factura_linea_id bigint,
  o_cliente_id       bigint,
  o_contrato_id      bigint,
  o_proyecto_id      bigint
)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_modo        text := coalesce(p_vinculo ->> 'modo', 'ninguno');
  v_num_txt     text;
  v_factura     public.facturas;
  v_linea_n     numeric;
  v_linea_id    bigint;
  v_cliente_id  bigint;
  v_contrato_id bigint;
  v_proyecto_id bigint;
  v_contrato    public.contratos;
  v_proyecto    public.proyectos;
begin
  if v_modo not in ('factura', 'referencia', 'ninguno') then
    raise exception 'VINCULO_INVALIDO' using errcode = 'P0001';
  end if;
  if not p_directo and v_modo <> 'ninguno' then
    raise exception 'EGRESO_NO_DIRECTO' using errcode = 'P0001';
  end if;

  if v_modo = 'factura' then
    v_num_txt := btrim(coalesce(p_vinculo ->> 'factura_num', ''));
    if v_num_txt !~ '^[0-9]{1,9}$' then
      raise exception 'VINCULO_FACTURA_NO_EXISTE' using errcode = 'P0001',
        detail = coalesce(nullif(v_num_txt, ''), '(vacía)');
    end if;
    select * into v_factura from public.facturas f where f.num = v_num_txt::integer;
    if not found then
      raise exception 'VINCULO_FACTURA_NO_EXISTE' using errcode = 'P0001', detail = v_num_txt;
    end if;
    if v_factura.estado <> 'emitida' then
      raise exception 'VINCULO_FACTURA_NO_EMITIDA' using errcode = 'P0001', detail = v_num_txt;
    end if;
    v_linea_n := interno.a_numero(p_vinculo ->> 'linea_n');
    if v_linea_n is not null and v_linea_n = trunc(v_linea_n) and v_linea_n between 1 and 999999 then
      select fl.id into v_linea_id from public.factura_lineas fl
       where fl.factura_id = v_factura.id and fl.n = v_linea_n::integer;
    end if;
    if v_linea_id is null then
      raise exception 'VINCULO_LINEA_NO_EXISTE' using errcode = 'P0001',
        detail = v_num_txt || '-' || coalesce(nullif(btrim(p_vinculo ->> 'linea_n'), ''), '?');
    end if;
    return query select v_linea_id, null::bigint, null::bigint, null::bigint;

  elsif v_modo = 'referencia' then
    v_cliente_id := case when interno.a_numero(p_vinculo ->> 'cliente_id') between 1 and 999999999999999
                    then interno.a_numero(p_vinculo ->> 'cliente_id')::bigint end;
    if v_cliente_id is null then
      raise exception 'VINCULO_SIN_CLIENTE' using errcode = 'P0001';
    end if;
    if not exists (select 1 from public.clientes c where c.id = v_cliente_id) then
      raise exception 'CLIENTE_NO_EXISTE' using errcode = 'P0001';
    end if;
    v_contrato_id := case when interno.a_numero(p_vinculo ->> 'contrato_id') between 1 and 999999999999999
                     then interno.a_numero(p_vinculo ->> 'contrato_id')::bigint end;
    v_proyecto_id := case when interno.a_numero(p_vinculo ->> 'proyecto_id') between 1 and 999999999999999
                     then interno.a_numero(p_vinculo ->> 'proyecto_id')::bigint end;
    if v_contrato_id is not null and v_proyecto_id is not null then
      raise exception 'REFERENCIA_DOBLE' using errcode = 'P0001';
    end if;
    if v_contrato_id is null and v_proyecto_id is null then
      raise exception 'VINCULO_SIN_REFERENCIA' using errcode = 'P0001';
    end if;
    if v_contrato_id is not null then
      select * into v_contrato from public.contratos k where k.id = v_contrato_id;
      if not found or v_contrato.cliente_id <> v_cliente_id then
        raise exception 'REFERENCIA_OTRO_CLIENTE' using errcode = 'P0001',
          detail = coalesce(v_contrato.codigo, 'CTR-' || lpad(v_contrato_id::text, 3, '0'));
      end if;
    else
      select * into v_proyecto from public.proyectos p where p.id = v_proyecto_id;
      if not found or v_proyecto.cliente_id <> v_cliente_id then
        raise exception 'REFERENCIA_OTRO_CLIENTE' using errcode = 'P0001',
          detail = coalesce(v_proyecto.codigo, 'PRY-' || (1000 + v_proyecto_id)::text);
      end if;
      if v_proyecto.estado = 'cerrado' then
        raise exception 'PROYECTO_CERRADO' using errcode = 'P0001';
      end if;
    end if;
    return query select null::bigint, v_cliente_id, v_contrato_id, v_proyecto_id;

  else
    return query select null::bigint, null::bigint, null::bigint, null::bigint;
  end if;
end;
$$;


create or replace function public.registrar_egreso(
  p_datos jsonb,
  p_vinculo jsonb,
  p_advertencias text[] default '{}'
) returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  v_fecha       date;
  v_prov_id     bigint;
  v_proveedor   public.proveedores;
  v_monto_leido numeric;
  v_devolucion  boolean := coalesce(p_datos ->> 'devolucion', 'false') = 'true';
  v_monto       numeric;
  v_sub_id      bigint;
  v_cat         public.categorias_gasto;
  v_categoria   text := nullif(btrim(coalesce(p_datos ->> 'categoria', '')), '');
  v_vinculo     record;
  v_umbral      numeric;
  v_estado      text;
  v_id          bigint;
  v_codigo      text;
  v_advert      text[];
  v_vinculo_txt text;
begin
  if not interno.tiene_rol('analista') then
    raise exception 'SIN_PERMISO' using errcode = 'P0001';
  end if;

  -- 1. Fecha
  v_fecha := interno.a_fecha(p_datos ->> 'fecha');
  if v_fecha is null then
    raise exception 'FECHA_INVALIDA' using errcode = 'P0001';
  end if;
  if interno.mes_cerrado(v_fecha) then
    raise exception 'MES_CERRADO' using errcode = 'P0001',
      detail = format('egresos: el mes %s está cerrado.', to_char(v_fecha, 'YYYY-MM'));
  end if;
  if v_fecha > interno.hoy() then
    raise exception 'FECHA_FUTURA' using errcode = 'P0001';
  end if;

  -- 2. Proveedor
  v_prov_id := case when interno.a_numero(p_datos ->> 'proveedor_id') between 1 and 999999999999999
                 then interno.a_numero(p_datos ->> 'proveedor_id')::bigint end;
  if v_prov_id is null then
    raise exception 'PROVEEDOR_REQUERIDO' using errcode = 'P0001';
  end if;
  select * into v_proveedor from public.proveedores pv where pv.id = v_prov_id;
  if not found then
    raise exception 'PROVEEDOR_NO_EXISTE' using errcode = 'P0001';
  end if;
  if not v_proveedor.activo then
    raise exception 'PROVEEDOR_INACTIVO' using errcode = 'P0001';
  end if;

  -- 3. Monto
  v_monto_leido := round(interno.a_numero(p_datos ->> 'monto'), 2);
  if v_monto_leido is null or v_monto_leido = 0 or abs(v_monto_leido) >= 10000000000 then
    raise exception 'MONTO_INVALIDO' using errcode = 'P0001';
  end if;
  if v_monto_leido < 0 and not v_devolucion then
    raise exception 'MONTO_NEGATIVO_SIN_DEVOLUCION' using errcode = 'P0001';
  end if;
  v_monto := case when v_devolucion then -abs(v_monto_leido) else v_monto_leido end;

  -- 4. Subcategoría
  v_sub_id := case when interno.a_numero(p_datos ->> 'subcategoria_id') between 1 and 999999999999999
                then interno.a_numero(p_datos ->> 'subcategoria_id')::bigint end;
  select * into v_cat from public.categorias_gasto cg where cg.id = v_sub_id;
  if not found then
    raise exception 'SUBCATEGORIA_NO_EXISTE' using errcode = 'P0001';
  end if;
  if not v_cat.activo then
    raise exception 'SUBCATEGORIA_INACTIVA' using errcode = 'P0001';
  end if;
  if v_categoria is not null and v_categoria <> v_cat.categoria then
    raise exception 'SUBCATEGORIA_OTRA_CATEGORIA' using errcode = 'P0001',
      detail = v_cat.subcategoria || '|' || v_categoria;
  end if;

  -- 5. Vínculo (solo los costos directos se vinculan)
  select * into v_vinculo from interno.leer_vinculo_egreso(p_vinculo, v_cat.naturaleza = 'directo');

  select pa.umbral into v_umbral from public.parametros pa where pa.id = 1;
  v_estado := case when abs(v_monto) >= v_umbral then 'pendiente' else 'aprobado' end;

  -- D-2: egresos.proveedor guarda el nombre del maestro al momento de registrar (texto original congelado).
  insert into public.egresos (fecha, proveedor, proveedor_id, descripcion, monto, devolucion, subcategoria_id,
                              factura_linea_id, cliente_id, contrato_id, proyecto_id,
                              estado, origen, registrado_por, aprobado_en)
  values (v_fecha, v_proveedor.nombre, v_proveedor.id, nullif(btrim(coalesce(p_datos ->> 'descripcion', '')), ''), v_monto,
          v_devolucion, v_cat.id,
          v_vinculo.o_factura_linea_id, v_vinculo.o_cliente_id, v_vinculo.o_contrato_id, v_vinculo.o_proyecto_id,
          v_estado, 'sistema', auth.uid(),
          case when v_estado = 'aprobado' then now() end)
  returning id, codigo into v_id, v_codigo;

  v_vinculo_txt := interno.texto_vinculo_egreso(v_vinculo.o_factura_linea_id, v_vinculo.o_contrato_id,
                                                v_vinculo.o_proyecto_id);
  select coalesce(array_agg(btrim(x)), '{}') into v_advert
    from unnest(coalesce(p_advertencias, '{}')) x where btrim(x) <> '';
  perform interno.registrar(
    'Registrar egreso', 'egresos', v_codigo,
    v_proveedor.nombre || ' ' || interno.monto_texto(v_monto)
      || case when v_estado = 'aprobado' then ' · aprobado' else ' · pendiente de aprobación' end
      || case when cardinality(v_advert) > 0 then ' · advertencias revisadas' else '' end,
    jsonb_build_object('id', v_id, 'codigo', v_codigo, 'monto', v_monto, 'estado', v_estado,
                       'vinculo', v_vinculo_txt, 'advertencias', to_jsonb(v_advert),
                       'proveedor_codigo', v_proveedor.codigo));

  return v_id;
end;
$$;


create or replace function public.aprobar_egreso(p_id bigint) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_e public.egresos;
begin
  if not interno.tiene_rol('aprobador') then
    raise exception 'SIN_PERMISO' using errcode = 'P0001';
  end if;

  select * into v_e from public.egresos e where e.id = p_id for update;
  if not found then
    raise exception 'EGRESO_NO_EXISTE' using errcode = 'P0001';
  end if;
  if v_e.origen = 'historico' then
    raise exception 'EGRESO_HISTORICO' using errcode = 'P0001';
  end if;
  if v_e.estado <> 'pendiente' then
    raise exception 'EGRESO_NO_PENDIENTE' using errcode = 'P0001';
  end if;
  if interno.mes_cerrado(v_e.fecha) then
    raise exception 'MES_CERRADO' using errcode = 'P0001',
      detail = format('egresos: el mes %s está cerrado.', to_char(v_e.fecha, 'YYYY-MM'));
  end if;

  update public.egresos
     set estado = 'aprobado', aprobado_por = auth.uid(), aprobado_en = now()
   where id = p_id;

  perform interno.registrar(
    'Aprobar egreso', 'egresos', v_e.codigo,
    v_e.proveedor || ' ' || interno.monto_texto(v_e.monto),
    jsonb_build_object('id', p_id, 'codigo', v_e.codigo, 'monto', v_e.monto,
                       'registrado_por', v_e.registrado_por,
                       'autoaprobado', v_e.registrado_por is not distinct from auth.uid()));
end;
$$;


create or replace function public.rechazar_egreso(p_id bigint, p_motivo text) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_e      public.egresos;
  v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  if not interno.tiene_rol('aprobador') then
    raise exception 'SIN_PERMISO' using errcode = 'P0001';
  end if;
  if length(v_motivo) < 5 then
    raise exception 'MOTIVO_CORTO' using errcode = 'P0001';
  end if;

  select * into v_e from public.egresos e where e.id = p_id for update;
  if not found then
    raise exception 'EGRESO_NO_EXISTE' using errcode = 'P0001';
  end if;
  if v_e.origen = 'historico' then
    raise exception 'EGRESO_HISTORICO' using errcode = 'P0001';
  end if;
  if v_e.estado <> 'pendiente' then
    raise exception 'EGRESO_NO_PENDIENTE' using errcode = 'P0001';
  end if;
  if interno.mes_cerrado(v_e.fecha) then
    raise exception 'MES_CERRADO' using errcode = 'P0001',
      detail = format('egresos: el mes %s está cerrado.', to_char(v_e.fecha, 'YYYY-MM'));
  end if;

  update public.egresos set estado = 'rechazado', motivo_rechazo = v_motivo where id = p_id;

  perform interno.registrar(
    'Rechazar egreso', 'egresos', v_e.codigo,
    v_e.proveedor || ' ' || interno.monto_texto(v_e.monto) || ' · ' || v_motivo,
    jsonb_build_object('id', p_id, 'codigo', v_e.codigo, 'monto', v_e.monto, 'motivo', v_motivo));
end;
$$;


create or replace function public.vincular_egreso(p_id bigint, p_vinculo jsonb) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_e         public.egresos;
  v_naturaleza text;
  v_nuevo     record;
  v_antes     text;
  v_despues   text;
begin
  if not interno.tiene_rol('analista') then
    raise exception 'SIN_PERMISO' using errcode = 'P0001';
  end if;

  select * into v_e from public.egresos e where e.id = p_id for update;
  if not found then
    raise exception 'EGRESO_NO_EXISTE' using errcode = 'P0001';
  end if;
  if v_e.origen = 'historico' then
    raise exception 'EGRESO_HISTORICO' using errcode = 'P0001';
  end if;
  if v_e.estado = 'rechazado' then
    raise exception 'EGRESO_RECHAZADO' using errcode = 'P0001';
  end if;
  if v_e.estado = 'anulado' then
    raise exception 'EGRESO_ANULADO' using errcode = 'P0001';
  end if;
  -- D6: se usa la naturaleza efectiva (la congelada al cerrar el mes, si existe).
  select coalesce(v_e.naturaleza_cierre, cg.naturaleza) into v_naturaleza
    from public.categorias_gasto cg where cg.id = v_e.subcategoria_id;
  if v_naturaleza <> 'directo' then
    raise exception 'EGRESO_NO_DIRECTO' using errcode = 'P0001';
  end if;

  select * into v_nuevo from interno.leer_vinculo_egreso(p_vinculo, true);

  -- Sin cambio: no se escribe nada ni se deja bitácora.
  if v_nuevo.o_factura_linea_id is not distinct from v_e.factura_linea_id
     and v_nuevo.o_cliente_id is not distinct from v_e.cliente_id
     and v_nuevo.o_contrato_id is not distinct from v_e.contrato_id
     and v_nuevo.o_proyecto_id is not distinct from v_e.proyecto_id then
    return;
  end if;

  v_antes   := interno.texto_vinculo_egreso(v_e.factura_linea_id, v_e.contrato_id, v_e.proyecto_id);
  v_despues := interno.texto_vinculo_egreso(v_nuevo.o_factura_linea_id, v_nuevo.o_contrato_id, v_nuevo.o_proyecto_id);

  update public.egresos
     set factura_linea_id = v_nuevo.o_factura_linea_id, cliente_id = v_nuevo.o_cliente_id,
         contrato_id = v_nuevo.o_contrato_id, proyecto_id = v_nuevo.o_proyecto_id
   where id = p_id;

  perform interno.registrar(
    'Corregir vínculo', 'egresos', v_e.codigo,
    v_antes || ' → ' || v_despues,
    jsonb_build_object('id', p_id, 'codigo', v_e.codigo,
      'antes', jsonb_build_object('linea', v_e.factura_linea_id, 'cliente', v_e.cliente_id,
                                  'contrato', v_e.contrato_id, 'proyecto', v_e.proyecto_id),
      'despues', jsonb_build_object('linea', v_nuevo.o_factura_linea_id, 'cliente', v_nuevo.o_cliente_id,
                                    'contrato', v_nuevo.o_contrato_id, 'proyecto', v_nuevo.o_proyecto_id),
      'mes_cerrado', interno.mes_cerrado(v_e.fecha)));
end;
$$;


create or replace function public.eliminar_egreso(p_id bigint) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_e         public.egresos;
  v_proveedor text;
  v_prov_cod  text;
  v_subcat    text;
  v_vinculo   text;
begin
  if not interno.tiene_rol('analista') then
    raise exception 'SIN_PERMISO' using errcode = 'P0001';
  end if;

  select * into v_e from public.egresos e where e.id = p_id for update;
  if not found then
    raise exception 'EGRESO_NO_EXISTE' using errcode = 'P0001';
  end if;
  if v_e.origen = 'historico' then
    raise exception 'EGRESO_HISTORICO' using errcode = 'P0001';
  elsif v_e.origen = 'carga' then
    raise exception 'EGRESO_DE_LOTE' using errcode = 'P0001';
  end if;
  if v_e.estado <> 'pendiente' then
    raise exception 'EGRESO_NO_PENDIENTE' using errcode = 'P0001';
  end if;
  if interno.mes_cerrado(v_e.fecha) then
    raise exception 'MES_CERRADO' using errcode = 'P0001',
      detail = format('egresos: el mes %s está cerrado.', to_char(v_e.fecha, 'YYYY-MM'));
  end if;

  select coalesce(pv.nombre, v_e.proveedor), pv.codigo into v_proveedor, v_prov_cod
    from (select 1) x left join public.proveedores pv on pv.id = v_e.proveedor_id;
  select cg.subcategoria into v_subcat from public.categorias_gasto cg where cg.id = v_e.subcategoria_id;
  v_vinculo := interno.texto_vinculo_egreso(v_e.factura_linea_id, v_e.contrato_id, v_e.proyecto_id);

  delete from public.egresos where id = p_id;

  perform interno.registrar(
    'Eliminar egreso', 'egresos', v_e.codigo,
    v_proveedor || ' ' || interno.monto_texto(v_e.monto) || ' · pendiente sin efecto en el resultado',
    jsonb_build_object('id', p_id, 'codigo', v_e.codigo, 'fecha', v_e.fecha, 'monto', v_e.monto,
                       'proveedor_codigo', v_prov_cod, 'subcategoria', v_subcat, 'vinculo', v_vinculo,
                       'registrado_por', v_e.registrado_por));
end;
$$;


create or replace function public.anular_egreso(p_id bigint, p_motivo text) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_e         public.egresos;
  v_motivo    text := btrim(coalesce(p_motivo, ''));
  v_proveedor text;
  v_vinculo   text;
begin
  if not interno.tiene_rol('aprobador') then
    raise exception 'SIN_PERMISO' using errcode = 'P0001';
  end if;
  if length(v_motivo) < 5 then
    raise exception 'MOTIVO_CORTO' using errcode = 'P0001';
  end if;

  select * into v_e from public.egresos e where e.id = p_id for update;
  if not found then
    raise exception 'EGRESO_NO_EXISTE' using errcode = 'P0001';
  end if;
  if v_e.origen = 'historico' then
    raise exception 'EGRESO_HISTORICO' using errcode = 'P0001';
  elsif v_e.origen = 'carga' then
    raise exception 'EGRESO_DE_LOTE' using errcode = 'P0001';
  end if;
  if v_e.estado <> 'aprobado' then
    raise exception 'EGRESO_NO_APROBADO' using errcode = 'P0001';
  end if;
  if interno.mes_cerrado(v_e.fecha) then
    raise exception 'MES_CERRADO' using errcode = 'P0001',
      detail = format('egresos: el mes %s está cerrado.', to_char(v_e.fecha, 'YYYY-MM'));
  end if;

  select coalesce(pv.nombre, v_e.proveedor) into v_proveedor
    from (select 1) x left join public.proveedores pv on pv.id = v_e.proveedor_id;
  v_vinculo := interno.texto_vinculo_egreso(v_e.factura_linea_id, v_e.contrato_id, v_e.proyecto_id);

  update public.egresos
     set estado = 'anulado', motivo_anulacion = v_motivo, anulado_por = auth.uid(), anulado_en = now(),
         factura_linea_id = null, cliente_id = null, contrato_id = null, proyecto_id = null
   where id = p_id;

  perform interno.registrar(
    'Anular egreso', 'egresos', v_e.codigo, v_motivo,
    jsonb_build_object('id', p_id, 'codigo', v_e.codigo, 'monto', v_e.monto, 'proveedor', v_proveedor,
                       'motivo', v_motivo, 'vinculo_anterior', v_vinculo,
                       'vinculo_anterior_ids', jsonb_build_object(
                         'linea', v_e.factura_linea_id, 'cliente', v_e.cliente_id,
                         'contrato', v_e.contrato_id, 'proyecto', v_e.proyecto_id),
                       'aprobado_por', v_e.aprobado_por,
                       'autoaprobado', v_e.aprobado_por is not null and v_e.aprobado_por is not distinct from v_e.registrado_por,
                       'bajo_umbral', v_e.aprobado_por is null));
end;
$$;


create or replace function interno.texto_horas(n numeric) returns text
language sql stable
set search_path = ''
as $$
  select to_char(n, 'FM9990.00');
$$;


create or replace function interno.leer_ticket_datos(p_datos jsonb)
returns table (
  o_codigo      text,
  o_fecha       date,
  o_tecnico_id  bigint,
  o_cliente_id  bigint,
  o_contrato_id bigint,
  o_proyecto_id bigint,
  o_servicio    text,
  o_horas       numeric,
  o_ajuste      numeric,
  o_descripcion text,
  o_origen      text
)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_codigo     text := btrim(coalesce(p_datos ->> 'codigo', ''));
  v_fecha      date;
  v_tecnico_id bigint;
  v_tecnico    public.v_costo_hora;
  v_cliente_id bigint;
  v_cliente    public.clientes;
  v_destino    text;
  v_contrato_id bigint;
  v_proyecto_id bigint;
  v_contrato   public.contratos;
  v_proyecto   public.proyectos;
  v_servicio   text := nullif(btrim(coalesce(p_datos ->> 'servicio_codigo', '')), '');
  v_horas      numeric;
  v_ajuste_txt text := nullif(btrim(coalesce(p_datos ->> 'ajuste', '')), '');
  v_ajuste     numeric;
begin
  -- 1. Código del ticket (regla 2: sin distinguir mayúsculas ni espacios)
  if v_codigo = '' or length(v_codigo) > 30 then
    raise exception 'TICKET_CODIGO_INVALIDO' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.tickets t where lower(btrim(t.codigo)) = lower(v_codigo)) then
    raise exception 'TICKET_DUPLICADO' using errcode = 'P0001', detail = v_codigo;
  end if;

  -- 2. Fecha
  v_fecha := interno.a_fecha(p_datos ->> 'fecha');
  if v_fecha is null then
    raise exception 'FECHA_INVALIDA' using errcode = 'P0001';
  end if;
  if interno.mes_cerrado(v_fecha) then
    raise exception 'MES_CERRADO' using errcode = 'P0001',
      detail = format('tickets: el mes %s está cerrado.', to_char(v_fecha, 'YYYY-MM'));
  end if;
  if v_fecha > interno.hoy() then
    raise exception 'FECHA_FUTURA' using errcode = 'P0001';
  end if;

  -- 3. Técnico
  v_tecnico_id := case when interno.a_numero(p_datos ->> 'tecnico_id') between 1 and 999999999999999
                    then interno.a_numero(p_datos ->> 'tecnico_id')::bigint end;
  select * into v_tecnico from public.v_costo_hora t where t.id = v_tecnico_id;
  if not found then
    raise exception 'TECNICO_NO_EXISTE' using errcode = 'P0001';
  end if;
  if not v_tecnico.activo then
    raise exception 'TECNICO_INACTIVO' using errcode = 'P0001';
  end if;
  if v_tecnico.tipo = 'planilla' and v_tecnico.costo_hora is null then
    raise exception 'TECNICO_SIN_COSTO_HORA' using errcode = 'P0001', detail = v_tecnico.nombre;
  end if;

  -- 4. Cliente (mismos códigos que la 003)
  v_cliente_id := case when interno.a_numero(p_datos ->> 'cliente_id') between 1 and 999999999999999
                    then interno.a_numero(p_datos ->> 'cliente_id')::bigint end;
  select * into v_cliente from public.clientes c where c.id = v_cliente_id;
  if not found then
    raise exception 'CLIENTE_NO_EXISTE' using errcode = 'P0001';
  end if;
  if v_cliente.unificado_en is not null then
    select c.nombre into v_destino from public.clientes c where c.id = v_cliente.unificado_en;
    raise exception 'CLIENTE_UNIFICADO' using errcode = 'P0001', detail = v_destino;
  end if;
  if v_cliente.estado <> 'activo' then
    raise exception 'CLIENTE_INACTIVO' using errcode = 'P0001';
  end if;

  -- 5. Referencia (contrato o proyecto, del mismo cliente). Contrato y proyecto se evalúan
  --    con la fecha del ticket, no con "hoy".
  v_contrato_id := case when interno.a_numero(p_datos ->> 'contrato_id') between 1 and 999999999999999
                     then interno.a_numero(p_datos ->> 'contrato_id')::bigint end;
  v_proyecto_id := case when interno.a_numero(p_datos ->> 'proyecto_id') between 1 and 999999999999999
                     then interno.a_numero(p_datos ->> 'proyecto_id')::bigint end;
  if v_contrato_id is not null and v_proyecto_id is not null then
    raise exception 'REFERENCIA_DOBLE' using errcode = 'P0001';
  end if;
  if v_contrato_id is not null then
    select * into v_contrato from public.contratos k where k.id = v_contrato_id;
    if not found or v_contrato.cliente_id <> v_cliente.id then
      raise exception 'REFERENCIA_OTRO_CLIENTE' using errcode = 'P0001',
        detail = coalesce(v_contrato.codigo, 'CTR-' || lpad(v_contrato_id::text, 3, '0'));
    end if;
    if v_contrato.inicio > v_fecha then
      raise exception 'CONTRATO_NO_INICIA' using errcode = 'P0001', detail = v_contrato.inicio::text;
    end if;
    if v_contrato.fin is not null and v_contrato.fin < v_fecha then
      raise exception 'CONTRATO_VENCIDO' using errcode = 'P0001', detail = v_contrato.fin::text;
    end if;
  end if;
  if v_proyecto_id is not null then
    select * into v_proyecto from public.proyectos p where p.id = v_proyecto_id;
    if not found or v_proyecto.cliente_id <> v_cliente.id then
      raise exception 'REFERENCIA_OTRO_CLIENTE' using errcode = 'P0001',
        detail = coalesce(v_proyecto.codigo, 'PRY-' || (1000 + v_proyecto_id)::text);
    end if;
    if v_proyecto.estado <> 'en_curso' then
      raise exception 'PROYECTO_NO_EN_CURSO' using errcode = 'P0001', detail = v_proyecto.codigo;
    end if;
  end if;

  -- 6. Servicio
  if v_servicio is null or not exists (select 1 from public.servicios s where s.codigo = v_servicio) then
    raise exception 'SERVICIO_NO_EXISTE' using errcode = 'P0001', detail = coalesce(v_servicio, '(vacío)');
  end if;

  -- 7. Horas y ajuste
  v_horas := round(interno.a_numero(p_datos ->> 'horas'), 2);
  if v_horas is null or v_horas <= 0 then
    raise exception 'HORAS_INVALIDAS' using errcode = 'P0001';
  end if;
  if v_horas > 12 then
    raise exception 'HORAS_MAXIMO' using errcode = 'P0001';
  end if;
  if v_ajuste_txt is not null then
    v_ajuste := round(interno.a_numero(v_ajuste_txt), 2);
    if v_ajuste is null or v_ajuste < 0 or v_ajuste >= 1000 then
      raise exception 'AJUSTE_INVALIDO' using errcode = 'P0001';
    end if;
  end if;

  -- 8. Origen deducido de la referencia (no existe "Otro": el check de la tabla solo admite dos)
  return query select v_codigo, v_fecha, v_tecnico.id, v_cliente.id, v_contrato_id, v_proyecto_id,
                      v_servicio, v_horas, v_ajuste, nullif(btrim(coalesce(p_datos ->> 'descripcion', '')), ''),
                      case when v_proyecto_id is not null then 'proyecto' else 'ninjaone' end;
end;
$$;


create or replace function public.registrar_horas(
  p_datos jsonb,
  p_advertencias text[] default '{}'
) returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  v_d         record;
  v_linea_txt text := btrim(coalesce(p_datos ->> 'linea_factura', ''));
  v_linea_id  bigint;
  v_factura   public.facturas;
  v_cliente_factura bigint;
  v_id        bigint;
  v_v         public.v_tickets;
  v_cliente   text;
  v_tecnico   text;
  v_advert    text[];
begin
  if not interno.tiene_rol('analista') then
    raise exception 'SIN_PERMISO' using errcode = 'P0001';
  end if;

  select * into v_d from interno.leer_ticket_datos(p_datos);

  -- Vínculo opcional a una línea de factura
  if v_linea_txt <> '' then
    if v_linea_txt !~ '^[0-9]{1,9}-[0-9]{1,4}$' then
      raise exception 'LINEA_FACTURA_INVALIDA' using errcode = 'P0001';
    end if;
    select * into v_factura from public.facturas f where f.num = split_part(v_linea_txt, '-', 1)::integer;
    if found then
      select fl.id into v_linea_id from public.factura_lineas fl
       where fl.factura_id = v_factura.id and fl.n = split_part(v_linea_txt, '-', 2)::integer;
    end if;
    if v_linea_id is null then
      raise exception 'LINEA_FACTURA_NO_EXISTE' using errcode = 'P0001', detail = v_linea_txt;
    end if;
    if v_factura.estado <> 'emitida' then
      raise exception 'LINEA_FACTURA_NO_EMITIDA' using errcode = 'P0001', detail = v_linea_txt;
    end if;
    select coalesce(c.unificado_en, c.id) into v_cliente_factura
      from public.clientes c where c.id = v_factura.cliente_id;
    if v_cliente_factura <> v_d.o_cliente_id then
      raise exception 'LINEA_OTRO_CLIENTE' using errcode = 'P0001', detail = v_linea_txt;
    end if;
  end if;

  begin
    insert into public.tickets (codigo, fecha, origen, tecnico_id, cliente_id, contrato_id, proyecto_id,
                                servicio_codigo, horas, ajuste, descripcion, factura_linea_id, registrado_por)
    values (v_d.o_codigo, v_d.o_fecha, v_d.o_origen, v_d.o_tecnico_id, v_d.o_cliente_id, v_d.o_contrato_id,
            v_d.o_proyecto_id, v_d.o_servicio, v_d.o_horas, v_d.o_ajuste, v_d.o_descripcion, v_linea_id,
            auth.uid())
    returning id into v_id;
  exception when unique_violation then
    raise exception 'TICKET_DUPLICADO' using errcode = 'P0001', detail = v_d.o_codigo;
  end;

  select * into v_v from public.v_tickets t where t.id = v_id;
  select c.nombre into v_cliente from public.clientes c where c.id = v_d.o_cliente_id;
  select t.codigo into v_tecnico from public.tecnicos t where t.id = v_d.o_tecnico_id;
  select coalesce(array_agg(btrim(x)), '{}') into v_advert
    from unnest(coalesce(p_advertencias, '{}')) x where btrim(x) <> '';

  perform interno.registrar(
    'Registrar horas', 'tickets', v_d.o_codigo,
    v_cliente || ' · ' || interno.texto_horas(v_v.horas_cobrar) || ' h'
      || case when cardinality(v_advert) > 0 then ' · advertencias revisadas' else '' end,
    jsonb_build_object('id', v_id, 'codigo', v_d.o_codigo, 'horas', v_d.o_horas, 'ajuste', v_d.o_ajuste,
                       'horas_cobrar', v_v.horas_cobrar, 'tarifa', v_v.tarifa, 'valor', v_v.valor,
                       'costo', v_v.costo, 'tecnico', v_tecnico,
                       'linea_factura', nullif(v_linea_txt, ''), 'advertencias', to_jsonb(v_advert)));

  return v_id;
end;
$$;


create or replace function public.cerrar_mes(p_mes text, p_justificacion text default null) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_mes      date;
  v_actual   date := date_trunc('month', interno.hoy()::timestamp)::date;
  v_desde    date;
  v_e        record;
  v_just     text := nullif(btrim(coalesce(p_justificacion, '')), '');
  v_largo    integer := char_length(coalesce(btrim(p_justificacion), ''));
  v_bloqueos integer;
  v_tickets  integer;
  v_egresos  integer;
  v_res      record;
begin
  if not interno.tiene_rol('cierre') then
    raise exception 'SIN_PERMISO' using errcode = 'P0001';
  end if;

  v_mes := interno.leer_mes(p_mes);

  -- Nadie escribe en los movimientos mientras se valida y se congela (H-C2). Primero periodos,
  -- después los movimientos, siempre en este orden, para evitar interbloqueos.
  lock table public.periodos in share row exclusive mode;
  lock table public.facturas, public.factura_lineas, public.egresos, public.tickets in share row exclusive mode;

  select min(p.mes) into v_desde from public.v_periodos p;
  if v_mes > v_actual then
    raise exception 'MES_FUTURO' using errcode = 'P0001', detail = to_char(v_mes, 'YYYY-MM');
  end if;
  if v_desde is null or v_mes < v_desde then
    raise exception 'MES_INVALIDO' using errcode = 'P0001', detail = to_char(v_mes, 'YYYY-MM');
  end if;
  if v_mes = v_actual then
    raise exception 'MES_EN_CURSO' using errcode = 'P0001', detail = to_char(v_mes, 'YYYY-MM');
  end if;

  select * into v_e from public.v_estado_cierre c where c.mes = v_mes;
  if not found then
    raise exception 'MES_INVALIDO' using errcode = 'P0001', detail = to_char(v_mes, 'YYYY-MM');
  end if;
  if v_e.estado = 'cerrado' then
    raise exception 'MES_YA_CERRADO' using errcode = 'P0001', detail = to_char(v_mes, 'YYYY-MM');
  end if;
  if v_e.anterior_abierto then
    raise exception 'MES_ANTERIOR_ABIERTO' using errcode = 'P0001', detail = to_char(v_e.primer_abierto, 'YYYY-MM');
  end if;

  v_bloqueos := v_e.borradores_n + v_e.pendientes_n;
  if v_bloqueos > 0 then
    raise exception 'MES_CON_BLOQUEOS' using errcode = 'P0001', detail = v_bloqueos::text;
  end if;

  -- Sin observaciones la justificación se ignora (la nota queda "Sin observaciones").
  if v_e.observaciones > 0 and v_largo < 10 then
    raise exception 'JUSTIFICACION_CORTA' using errcode = 'P0001', detail = (10 - v_largo)::text;
  end if;
  if v_e.observaciones = 0 then
    v_just := null;
  end if;

  -- Congelar (el mes sigue abierto, el trigger lo permite). v_tickets da el valor vivo, o el ya cargado.
  update public.tickets t
     set horas_cobrar_cierre = v.horas_cobrar, tarifa_cierre = v.tarifa, costo_hora_cierre = v.costo_hora
    from public.v_tickets v
   where v.id = t.id and t.mes = v_mes;
  get diagnostics v_tickets = row_count;

  update public.egresos e
     set naturaleza_cierre = cg.naturaleza, grupo_cierre = cg.grupo
    from public.categorias_gasto cg
   where cg.id = e.subcategoria_id and e.mes = v_mes and e.naturaleza_cierre is null;
  get diagnostics v_egresos = row_count;

  -- Marcar cerrado.
  insert into public.periodos (mes, estado, cerrado_en, cerrado_por, justificacion)
  values (v_mes, 'cerrado', now(), auth.uid(), v_just)
  on conflict (mes) do update
    set estado = 'cerrado', cerrado_en = excluded.cerrado_en, cerrado_por = excluded.cerrado_por,
        justificacion = excluded.justificacion;

  -- Ingresos y utilidad se leen después de congelar.
  select r.ingresos, r.utilidad_operativa into v_res from public.v_resultado_mes r where r.mes = v_mes;

  perform interno.registrar(
    'Cerrar mes', 'periodos', interno.nombre_mes(v_mes),
    case when v_just is null then 'Sin observaciones' else 'Justificación: ' || v_just end,
    jsonb_build_object(
      'mes', to_char(v_mes, 'YYYY-MM'),
      'observaciones', jsonb_build_object(
        'directos_sin_vinculo', jsonb_build_object('n', v_e.directos_sin_vinculo_n, 'monto', v_e.directos_sin_vinculo_monto),
        'horas_demanda', jsonb_build_object('n', v_e.horas_demanda_n, 'monto', v_e.horas_demanda_monto),
        'excedentes', jsonb_build_object('n', v_e.excedentes_n, 'monto', v_e.excedentes_monto)),
      'justificacion', v_just,
      'ingresos', v_res.ingresos,
      'utilidad_operativa', v_res.utilidad_operativa,
      'tickets_congelados', v_tickets,
      'egresos_congelados', v_egresos));
end;
$$;


create or replace function public.reabrir_mes(p_mes text, p_motivo text) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_mes       date;
  v_motivo    text := btrim(coalesce(p_motivo, ''));
  v_periodo   public.periodos;
  v_posterior date;
  v_tickets   integer;
  v_egresos   integer;
begin
  if not interno.tiene_rol('cierre') then
    raise exception 'SIN_PERMISO' using errcode = 'P0001';
  end if;

  v_mes := interno.leer_mes(p_mes);

  if char_length(v_motivo) < 10 then
    raise exception 'MOTIVO_REAPERTURA_CORTO' using errcode = 'P0001';
  end if;

  lock table public.periodos in share row exclusive mode;

  select * into v_periodo from public.periodos p where p.mes = v_mes;
  if not found or v_periodo.estado = 'abierto' then
    raise exception 'MES_NO_CERRADO' using errcode = 'P0001', detail = to_char(v_mes, 'YYYY-MM');
  end if;

  select max(p.mes) into v_posterior from public.periodos p where p.mes > v_mes and p.estado = 'cerrado';
  if v_posterior is not null then
    raise exception 'MES_POSTERIOR_CERRADO' using errcode = 'P0001', detail = to_char(v_posterior, 'YYYY-MM');
  end if;

  update public.periodos
     set estado = 'abierto', cerrado_en = null, cerrado_por = null, justificacion = v_motivo
   where mes = v_mes;

  update public.tickets
     set horas_cobrar_cierre = null, tarifa_cierre = null, costo_hora_cierre = null
   where mes = v_mes and horas_cobrar_cierre is not null;
  get diagnostics v_tickets = row_count;

  update public.egresos
     set naturaleza_cierre = null, grupo_cierre = null
   where mes = v_mes and naturaleza_cierre is not null;
  get diagnostics v_egresos = row_count;

  perform interno.registrar(
    'Reabrir mes', 'periodos', interno.nombre_mes(v_mes), v_motivo,
    jsonb_build_object(
      'mes', to_char(v_mes, 'YYYY-MM'),
      'motivo', v_motivo,
      'justificacion_anterior', v_periodo.justificacion,
      'cerrado_en_anterior', v_periodo.cerrado_en,
      'tickets_liberados', v_tickets,
      'egresos_liberados', v_egresos));
end;
$$;


create or replace function interno.cuadre_migracion()
returns table (
  orden int, grupo text, clave text, descripcion text, tipo text,
  valor_fuente numeric, valor_sistema numeric, diferencia numeric,
  estado text, bloqueante boolean, nota text
)
language sql stable
set search_path = ''
as $$
  with calculado as (
    select c.*,
      case
        when c.clave = 'facturas_n' then
          (select count(*) from public.facturas f where f.origen = 'historico')::numeric
        when c.clave = 'lineas_n' then
          (select count(*) from public.factura_lineas fl join public.facturas f on f.id = fl.factura_id
            where f.origen = 'historico')::numeric
        when c.clave = 'facturado_total' then
          (select coalesce(sum(fl.subtotal), 0) from public.factura_lineas fl join public.facturas f on f.id = fl.factura_id
            where f.origen = 'historico' and f.estado = 'emitida')
        when c.clave in ('facturado_2025', 'facturado_2026') then
          (select coalesce(sum(fl.subtotal), 0) from public.factura_lineas fl join public.facturas f on f.id = fl.factura_id
            where f.origen = 'historico' and f.estado = 'emitida'
              and extract(year from f.mes) = substring(c.clave from '[0-9]+$')::int)
        when c.clave in ('facturado_recurrente', 'facturado_proyecto', 'facturado_a_demanda') then
          (select coalesce(sum(fl.subtotal), 0) from public.factura_lineas fl join public.facturas f on f.id = fl.factura_id
            where f.origen = 'historico' and f.estado = 'emitida'
              and f.segmento = substring(c.clave from 'facturado_(.*)$'))
        when c.clave = 'egresos_n' then
          (select count(*) from public.egresos e where e.origen = 'historico')::numeric
        when c.clave = 'egresos_monto' then
          (select coalesce(sum(e.monto), 0) from public.egresos e where e.origen = 'historico')
        when c.clave = 'egresos_aprobado_monto' then
          (select coalesce(sum(e.monto), 0) from public.egresos e where e.origen = 'historico' and e.estado = 'aprobado')
        when c.clave = 'not_approved_n' then
          (select count(*) from public.egresos e
            where e.origen = 'historico' and interno.normalizar(e.qbo_aprobacion) = 'not approved')::numeric
        when c.clave = 'not_approved_rechazado_n' then
          (select count(*) from public.egresos e where e.origen = 'historico' and e.estado = 'rechazado')::numeric
        when c.clave = 'not_approved_rechazado_monto' then
          (select coalesce(sum(e.monto), 0) from public.egresos e where e.origen = 'historico' and e.estado = 'rechazado')
        when c.clave = 'egresos_pendientes_historicos' then
          (select count(*) from public.egresos e where e.origen = 'historico' and e.estado = 'pendiente')::numeric
        when c.clave = 'egresos_cierre_nulo' then
          (select count(*) from public.egresos e join public.periodos p on p.mes = e.mes
            where p.estado = 'cerrado' and e.naturaleza_cierre is null)::numeric
        when c.clave = 'meses_cerrados' then
          (select count(*) from public.periodos p, public.parametros pa
            where p.estado = 'cerrado' and p.mes >= date '2025-01-01' and p.mes <= pa.migrado_hasta)::numeric
        when c.clave = 'clientes_n'   then (select count(*) from public.clientes where migrado)::numeric
        when c.clave = 'contratos_n'  then (select count(*) from public.contratos where migrado)::numeric
        when c.clave = 'proyectos_n'  then (select count(*) from public.proyectos where migrado)::numeric
        when c.clave = 'servicios_n'  then (select count(*) from public.servicios where migrado)::numeric
        when c.clave = 'categorias_n' then (select count(*) from public.categorias_gasto where migrado)::numeric
        when c.clave = 'tecnicos_n'   then (select count(*) from public.tecnicos where migrado)::numeric
        when c.clave like 'aprobacion\_%\_n' then
          (select count(*) from public.egresos e
            where e.origen = 'historico'
              and coalesce(nullif(replace(interno.normalizar(e.qbo_aprobacion), ' ', '_'), ''), 'vacio')
                  = substring(c.clave from '^aprobacion_(.*)_n$'))::numeric
        when c.clave = 'resumen_ingresos_2026_01_10' then
          (select coalesce(sum(fl.subtotal), 0) from public.factura_lineas fl join public.facturas f on f.id = fl.factura_id
            where f.estado = 'emitida' and f.mes >= date '2026-01-01' and f.mes <= date '2026-10-01')
        else null
      end as sistema
    from public.migracion_controles c
  )
  select k.orden::int, k.grupo, k.clave, k.descripcion, k.tipo,
         k.valor_fuente,
         k.sistema,
         k.sistema - k.valor_fuente,
         case when not k.bloqueante then 'informativo'
              when k.sistema is null or k.sistema <> k.valor_fuente then 'diferencia'
              else 'cuadra' end,
         k.bloqueante,
         k.nota
  from calculado k
  order by k.orden, k.clave;
$$;


create or replace function interno.verificar_cuadre()
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_claves text;
begin
  select string_agg(c.clave, ',' order by c.orden, c.clave) into v_claves
  from interno.cuadre_migracion() c
  where c.bloqueante and c.estado = 'diferencia';

  if v_claves is not null then
    raise exception 'CUADRE_FALLIDO' using errcode = 'P0001', detail = v_claves;
  end if;
end;
$$;


create or replace function interno.claves_uso_maestro(p_tipo text) returns text[]
language sql immutable
set search_path = ''
as $$
  select case p_tipo
    when 'cliente'      then array['facturas', 'egresos', 'tickets', 'contratos', 'proyectos', 'clientes_unificados', 'unificado_en_otro']
    when 'contrato'     then array['facturas', 'egresos', 'tickets', 'excedentes']
    when 'proyecto'     then array['facturas', 'egresos', 'tickets']
    when 'servicio'     then array['contratos', 'lineas_factura', 'tickets']
    when 'subcategoria' then array['egresos']
    when 'proveedor'    then array['egresos']
    when 'tecnico'      then array['tickets']
  end;
$$;


create or replace function interno.uso_maestro(p_tipo text, p_clave text) returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_id     bigint;
  v_codigo text;
  v_nombre text;
  v_migrado boolean;
  v_ref    jsonb;
  v_total  integer;
  v_motivo text;
begin
  if interno.claves_uso_maestro(p_tipo) is null then
    raise exception 'MAESTRO_TIPO_INVALIDO' using errcode = 'P0001', detail = coalesce(p_tipo, '');
  end if;
  if p_tipo <> 'servicio' then
    if p_clave is null or p_clave !~ '^[0-9]{1,18}$' then
      return null;
    end if;
    v_id := p_clave::bigint;
  end if;

  if p_tipo = 'cliente' then
    select c.codigo, c.nombre, c.migrado,
           jsonb_build_object(
             'facturas',  (select count(*) from public.facturas x where x.cliente_id = c.id),
             'egresos',   (select count(*) from public.egresos x where x.cliente_id = c.id),
             'tickets',   (select count(*) from public.tickets x where x.cliente_id = c.id),
             'contratos', (select count(*) from public.contratos x where x.cliente_id = c.id),
             'proyectos', (select count(*) from public.proyectos x where x.cliente_id = c.id),
             'clientes_unificados', (select count(*) from public.clientes x where x.unificado_en = c.id),
             'unificado_en_otro', (c.unificado_en is not null)::integer)
      into v_codigo, v_nombre, v_migrado, v_ref
      from public.clientes c where c.id = v_id;
  elsif p_tipo = 'contrato' then
    select c.codigo, c.codigo, c.migrado,
           jsonb_build_object(
             'facturas',   (select count(*) from public.facturas x where x.contrato_id = c.id),
             'egresos',    (select count(*) from public.egresos x where x.contrato_id = c.id),
             'tickets',    (select count(*) from public.tickets x where x.contrato_id = c.id),
             'excedentes', (select count(*) from public.excedentes_facturados x where x.contrato_id = c.id))
      into v_codigo, v_nombre, v_migrado, v_ref
      from public.contratos c where c.id = v_id;
  elsif p_tipo = 'proyecto' then
    select c.codigo, c.nombre, c.migrado,
           jsonb_build_object(
             'facturas', (select count(*) from public.facturas x where x.proyecto_id = c.id),
             'egresos',  (select count(*) from public.egresos x where x.proyecto_id = c.id),
             'tickets',  (select count(*) from public.tickets x where x.proyecto_id = c.id))
      into v_codigo, v_nombre, v_migrado, v_ref
      from public.proyectos c where c.id = v_id;
  elsif p_tipo = 'servicio' then
    select c.codigo, c.nombre, c.migrado,
           jsonb_build_object(
             'contratos',      (select count(*) from public.contratos x where x.servicio_codigo = c.codigo),
             'lineas_factura', (select count(*) from public.factura_lineas x where x.servicio_codigo = c.codigo),
             'tickets',        (select count(*) from public.tickets x where x.servicio_codigo = c.codigo))
      into v_codigo, v_nombre, v_migrado, v_ref
      from public.servicios c where c.codigo = p_clave;
  elsif p_tipo = 'subcategoria' then
    select null, c.subcategoria, c.migrado,
           jsonb_build_object('egresos', (select count(*) from public.egresos x where x.subcategoria_id = c.id))
      into v_codigo, v_nombre, v_migrado, v_ref
      from public.categorias_gasto c where c.id = v_id;
  elsif p_tipo = 'tecnico' then
    select c.codigo, c.nombre, c.migrado,
           jsonb_build_object('tickets', (select count(*) from public.tickets x where x.tecnico_id = c.id))
      into v_codigo, v_nombre, v_migrado, v_ref
      from public.tecnicos c where c.id = v_id;
  else
    select c.codigo, c.nombre, c.migrado,
           jsonb_build_object('egresos', (select count(*) from public.egresos x where x.proveedor_id = c.id))
      into v_codigo, v_nombre, v_migrado, v_ref
      from public.proveedores c where c.id = v_id;
  end if;

  if v_ref is null then
    return null;
  end if;

  select coalesce(sum(value::integer), 0) into v_total from jsonb_each_text(v_ref);
  v_motivo := case when v_migrado then 'MAESTRO_MIGRADO' when v_total > 0 then 'MAESTRO_EN_USO' end;

  return jsonb_build_object(
    'tipo', p_tipo, 'clave', p_clave, 'codigo', v_codigo, 'nombre', v_nombre, 'migrado', v_migrado,
    'referencias', v_ref, 'total', v_total, 'eliminable', v_motivo is null, 'motivo', v_motivo);
end;
$$;


create or replace function public.eliminar_maestro(p_tipo text, p_clave text) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id    bigint;
  v_uso   jsonb;
begin
  if not interno.tiene_rol('maestros') then
    raise exception 'SIN_PERMISO' using errcode = 'P0001';
  end if;
  if interno.claves_uso_maestro(p_tipo) is null then
    raise exception 'MAESTRO_TIPO_INVALIDO' using errcode = 'P0001', detail = coalesce(p_tipo, '');
  end if;

  -- Bloquea la fila: un alta que la referencie espera (la FK toma un bloqueo compartido sobre ella).
  if p_tipo = 'servicio' then
    perform 1 from public.servicios s where s.codigo = p_clave for update;
  elsif p_clave is not null and p_clave ~ '^[0-9]{1,18}$' then
    v_id := p_clave::bigint;
    if p_tipo = 'cliente' then
      perform 1 from public.clientes s where s.id = v_id for update;
    elsif p_tipo = 'contrato' then
      perform 1 from public.contratos s where s.id = v_id for update;
    elsif p_tipo = 'proyecto' then
      perform 1 from public.proyectos s where s.id = v_id for update;
    elsif p_tipo = 'subcategoria' then
      perform 1 from public.categorias_gasto s where s.id = v_id for update;
    elsif p_tipo = 'tecnico' then
      perform 1 from public.tecnicos s where s.id = v_id for update;
    else
      perform 1 from public.proveedores s where s.id = v_id for update;
    end if;
  end if;

  v_uso := interno.uso_maestro(p_tipo, p_clave);
  if v_uso is null then
    raise exception 'MAESTRO_NO_EXISTE' using errcode = 'P0001';
  end if;
  if (v_uso ->> 'migrado')::boolean then
    raise exception 'MAESTRO_MIGRADO' using errcode = 'P0001';
  end if;
  if (v_uso ->> 'total')::integer > 0 then
    raise exception 'MAESTRO_EN_USO' using errcode = 'P0001',
      detail = interno.detalle_uso_maestro(p_tipo, v_uso -> 'referencias');
  end if;

  begin
    if p_tipo = 'cliente' then
      delete from public.clientes where id = v_id;
    elsif p_tipo = 'contrato' then
      delete from public.contratos where id = v_id;
    elsif p_tipo = 'proyecto' then
      delete from public.proyectos where id = v_id;
    elsif p_tipo = 'servicio' then
      delete from public.servicios where codigo = p_clave;
    elsif p_tipo = 'subcategoria' then
      delete from public.categorias_gasto where id = v_id;
    elsif p_tipo = 'tecnico' then
      delete from public.tecnicos where id = v_id;
    else
      delete from public.proveedores where id = v_id;
    end if;
  exception when foreign_key_violation then
    -- Alguien lo referenció entre la comprobación y el borrado.
    raise exception 'MAESTRO_EN_USO' using errcode = 'P0001', detail = 'referencia_nueva';
  end;
end;
$$;


create or replace function interno.bloqueo_reversion_lote(p_lote bigint)
returns table (bloqueo text, detalle text)
language plpgsql stable
set search_path = ''
as $$
declare
  v_l     public.lotes;
  v_texto text;
begin
  select * into v_l from public.lotes l where l.id = p_lote;
  if not found then
    return query select null::text, null::text;
    return;
  end if;
  if v_l.tipo <> 'facturas' then
    return query select 'tipo_no_soportado'::text, v_l.tipo;
    return;
  end if;
  if v_l.estado <> 'contabilizado' then
    return query select 'no_contabilizado'::text, v_l.estado;
    return;
  end if;

  -- Superado: otra carga lo actualizó después, o el documento ya no existe.
  select string_agg(x.etiqueta, ', ' order by x.etiqueta) into v_texto
  from (
    select (case ld.tipo when 'factura' then 'F:' else 'NC:' end) || ld.num
           || ' (' || coalesce(l2.codigo, case when coalesce(f.id, n.id) is null then 'no existe' else 'sin lote' end) || ')' as etiqueta
    from public.lote_documentos ld
    left join public.facturas f on ld.tipo = 'factura' and f.id = ld.documento_id
    left join public.notas_credito n on ld.tipo = 'nota_credito' and n.id = ld.documento_id
    left join public.lotes l2 on l2.id = coalesce(f.lote_id, n.lote_id)
    where ld.lote_id = p_lote
      and (coalesce(f.id, n.id) is null or coalesce(f.lote_id, n.lote_id) is distinct from p_lote)
  ) x;
  if v_texto is not null then
    return query select 'superado'::text, v_texto;
    return;
  end if;

  -- Mes cerrado: el mes actual de cada documento y, en las actualizaciones, el mes de la foto «antes».
  select string_agg(m.ym, ',' order by m.ym) into v_texto
  from (
    select distinct to_char(t.mes, 'YYYY-MM') as ym
    from (
      select coalesce(f.mes, n.mes) as mes
      from public.lote_documentos ld
      left join public.facturas f on ld.tipo = 'factura' and f.id = ld.documento_id
      left join public.notas_credito n on ld.tipo = 'nota_credito' and n.id = ld.documento_id
      where ld.lote_id = p_lote
      union
      select date_trunc('month', ((ld.antes -> 'cabecera' ->> 'fecha')::date)::timestamp)::date
      from public.lote_documentos ld
      where ld.lote_id = p_lote and ld.accion = 'actualizar'
    ) t
    where t.mes is not null
      and exists (select 1 from public.periodos p where p.mes = t.mes and p.estado = 'cerrado')
  ) m;
  if v_texto is not null then
    return query select 'mes_cerrado'::text, v_texto;
    return;
  end if;

  -- Egresos vinculados a líneas de sus facturas (cualquier estado: la FK no distingue).
  select string_agg(e.codigo, ',' order by e.codigo) into v_texto
  from public.egresos e
  join public.factura_lineas fl on fl.id = e.factura_linea_id
  join public.lote_documentos ld on ld.lote_id = p_lote and ld.tipo = 'factura' and ld.documento_id = fl.factura_id;
  if v_texto is not null then
    return query select 'egresos'::text, v_texto;
    return;
  end if;

  select string_agg(t.codigo, ',' order by t.codigo) into v_texto
  from public.tickets t
  join public.factura_lineas fl on fl.id = t.factura_linea_id
  join public.lote_documentos ld on ld.lote_id = p_lote and ld.tipo = 'factura' and ld.documento_id = fl.factura_id;
  if v_texto is not null then
    return query select 'tickets'::text, v_texto;
    return;
  end if;

  -- Notas de otro lote que apuntan a una factura creada por este lote.
  select string_agg('NC:' || n.num, ',' order by n.num) into v_texto
  from public.notas_credito n
  join public.lote_documentos ld on ld.lote_id = p_lote and ld.tipo = 'factura' and ld.accion = 'crear'
                                and ld.documento_id = n.factura_id
  where not exists (
    select 1 from public.lote_documentos x
    where x.lote_id = p_lote and x.tipo = 'nota_credito' and x.accion = 'crear' and x.documento_id = n.id
  );
  if v_texto is not null then
    return query select 'notas'::text, v_texto;
    return;
  end if;

  return query select null::text, null::text;
end;
$$;


create or replace function public.contabilizar_lote_facturas(p_lote jsonb, p_documentos jsonb, p_alias jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_usuario     uuid := auth.uid();
  v_hoy         date := interno.hoy();
  v_alias       jsonb := coalesce(nullif(p_alias, 'null'::jsonb), '{}'::jsonb);
  v_alias_cli   jsonb;
  v_alias_srv   jsonb;
  v_archivo     text;
  v_hash        text;
  v_filas       integer;
  v_rechazadas  integer;
  v_n_docs      integer;
  v_n_lineas    integer;
  v_elem        jsonb;
  v_linea       jsonb;
  v_ord         integer;
  v_nl          integer;
  v_etq         text;
  v_tipo        text;
  v_accion      text;
  v_num         integer;
  v_fecha       date;
  v_cliente     public.clientes;
  v_cliente_id  bigint;
  v_destino     text;
  v_contrato    public.contratos;
  v_proyecto    public.proyectos;
  v_contrato_id bigint;
  v_proyecto_id bigint;
  v_origen_num  integer;
  v_origen_id   bigint;
  v_origen_cli  bigint;
  v_origen_est  text;
  v_serv        public.servicios;
  v_codigo      text;
  v_desc        text;
  v_cant        numeric;
  v_precio      numeric;
  v_monto       numeric;
  v_total       numeric;
  v_total_antes numeric;
  v_existe      boolean;
  v_ex_id       bigint;
  v_ex_fecha    date;
  v_ex_cliente  bigint;
  v_ex_estado   text;
  v_egresos     integer;
  v_tickets     integer;
  v_excedentes  integer;
  v_identico    boolean;
  v_disp        text[];
  v_n_crear_f   integer := 0;
  v_n_act_f     integer := 0;
  v_n_crear_n   integer := 0;
  v_n_act_n     integer := 0;
  v_n_omitidas  integer := 0;
  v_monto_f     numeric := 0;
  v_monto_n     numeric := 0;
  v_nums_crear_f integer[] := '{}';
  v_nums_act_f   integer[] := '{}';
  v_nums_crear_n integer[] := '{}';
  v_nums_act_n   integer[] := '{}';
  v_alias_txt   text;
  v_alias_cli_id bigint;
  v_alias_srv_cod text;
  v_lote_id     bigint;
  v_codigo_lote text;
  v_f           public.facturas;
  v_nc          public.notas_credito;
  v_doc_id      bigint;
  v_antes       jsonb;
  v_lineas_antes jsonb;
  v_sin_lineas  boolean;
  v_ref_contrato bigint;
  v_ref_proyecto bigint;
  v_desde       date;
  v_hasta       date;
  v_cliente_antes text;
  v_cliente_ahora text;
begin
  -- 1. Rol y forma del lote
  if not interno.tiene_rol('analista') then
    raise exception 'SIN_PERMISO' using errcode = 'P0001';
  end if;
  if p_lote is null or jsonb_typeof(p_lote) <> 'object'
     or p_documentos is null or jsonb_typeof(p_documentos) <> 'array'
     or jsonb_typeof(v_alias) <> 'object' then
    raise exception 'CARGA_DATOS_INVALIDOS' using errcode = 'P0001';
  end if;
  v_alias_cli := coalesce(nullif(v_alias -> 'clientes', 'null'::jsonb), '[]'::jsonb);
  v_alias_srv := coalesce(nullif(v_alias -> 'servicios', 'null'::jsonb), '[]'::jsonb);
  if jsonb_typeof(v_alias_cli) <> 'array' or jsonb_typeof(v_alias_srv) <> 'array' then
    raise exception 'CARGA_DATOS_INVALIDOS' using errcode = 'P0001', detail = 'alias';
  end if;

  v_archivo := btrim(coalesce(p_lote ->> 'archivo', ''));
  v_hash := p_lote ->> 'hash';
  v_n_docs := jsonb_array_length(p_documentos);
  v_filas := case when not (p_lote ? 'filas') then v_n_docs
                  when interno.a_numero(p_lote ->> 'filas') between 0 and 100000000
                  then interno.a_numero(p_lote ->> 'filas')::integer end;
  v_rechazadas := case when not (p_lote ? 'rechazadas') then 0
                       when interno.a_numero(p_lote ->> 'rechazadas') between 0 and 100000000
                       then interno.a_numero(p_lote ->> 'rechazadas')::integer end;
  if v_archivo = '' or v_hash is null or v_hash !~ '^[0-9a-f]{64}$'
     or v_filas is null or v_rechazadas is null then
    raise exception 'CARGA_DATOS_INVALIDOS' using errcode = 'P0001';
  end if;
  if p_lote ->> 'base' is distinct from 'accrual' then
    raise exception 'CARGA_BASE_NO_ACCRUAL' using errcode = 'P0001';
  end if;
  if v_n_docs = 0 then
    raise exception 'CARGA_SIN_DOCUMENTOS' using errcode = 'P0001';
  end if;
  select coalesce(sum(case when jsonb_typeof(e.value -> 'lineas') = 'array' then jsonb_array_length(e.value -> 'lineas') else 0 end), 0)
    into v_n_lineas
    from jsonb_array_elements(p_documentos) e;
  if v_n_docs > 5000 or v_n_lineas > 10000 then
    raise exception 'CARGA_DEMASIADOS_DOCUMENTOS' using errcode = 'P0001', detail = v_n_docs || '|' || v_n_lineas;
  end if;

  -- 2. Mismo bloqueo que cerrar_mes (H-C2): no se cuela una nota en un mes que se está cerrando.
  lock table public.periodos in row exclusive mode;

  -- 3. Alias (antes que los documentos)
  for v_elem in select e.value from jsonb_array_elements(v_alias_cli) e loop
    v_alias_txt := btrim(coalesce(v_elem ->> 'alias', ''));
    v_cliente_id := case when interno.a_numero(v_elem ->> 'cliente_id') between 1 and 999999999999999
                      then interno.a_numero(v_elem ->> 'cliente_id')::bigint end;
    select * into v_cliente from public.clientes c where c.id = v_cliente_id;
    if v_alias_txt = '' or not found then
      raise exception 'CARGA_CLIENTE_INVALIDO' using errcode = 'P0001', detail = 'ALIAS:' || v_alias_txt || '|no_existe';
    end if;
    if v_cliente.unificado_en is not null then
      select c.nombre into v_destino from public.clientes c where c.id = v_cliente.unificado_en;
      raise exception 'CARGA_CLIENTE_INVALIDO' using errcode = 'P0001',
        detail = 'ALIAS:' || v_alias_txt || '|unificado:' || v_destino;
    end if;
    select ca.cliente_id into v_alias_cli_id from public.cliente_alias ca where ca.alias_norm = interno.normalizar(v_alias_txt);
    if found then
      if v_alias_cli_id <> v_cliente.id then
        raise exception 'CARGA_ALIAS_OTRO_CLIENTE' using errcode = 'P0001', detail = v_alias_txt;
      end if;
    else
      -- El trigger cliente_alias_validar lanza ALIAS_ES_OTRO_CLIENTE si el alias es el nombre de otro cliente.
      insert into public.cliente_alias (cliente_id, alias) values (v_cliente.id, v_alias_txt);
    end if;
  end loop;

  for v_elem in select e.value from jsonb_array_elements(v_alias_srv) e loop
    v_alias_txt := btrim(coalesce(v_elem ->> 'alias', ''));
    v_alias_srv_cod := nullif(btrim(coalesce(v_elem ->> 'servicio_codigo', '')), '');
    if v_alias_txt = ''
       or not exists (select 1 from public.servicios s where s.codigo = v_alias_srv_cod)
       or exists (select 1 from public.servicios s where interno.normalizar(s.codigo) = interno.normalizar(v_alias_txt)) then
      raise exception 'CARGA_ALIAS_SERVICIO_INVALIDO' using errcode = 'P0001', detail = v_alias_txt;
    end if;
    select sa.servicio_codigo into v_codigo from public.servicio_alias sa where sa.alias_norm = interno.normalizar(v_alias_txt);
    if found then
      if v_codigo <> v_alias_srv_cod then
        raise exception 'CARGA_ALIAS_SERVICIO_INVALIDO' using errcode = 'P0001', detail = v_alias_txt;
      end if;
    else
      insert into public.servicio_alias (alias, servicio_codigo) values (v_alias_txt, v_alias_srv_cod);
    end if;
  end loop;

  -- 4a. Forma de cada documento, repetidos y números en los dos tipos dentro del lote
  for v_elem, v_ord in select e.value, e.ordinality::integer from jsonb_array_elements(p_documentos) with ordinality as e(value, ordinality) loop
    v_num := case when jsonb_typeof(v_elem) = 'object'
                   and interno.a_numero(v_elem ->> 'num') = trunc(interno.a_numero(v_elem ->> 'num'))
                   and interno.a_numero(v_elem ->> 'num') between 1 and 999999999
                  then interno.a_numero(v_elem ->> 'num')::integer end;
    v_sin_lineas := case when jsonb_typeof(v_elem -> 'lineas') = 'array'
                         then jsonb_array_length(v_elem -> 'lineas') = 0 else true end;
    if jsonb_typeof(v_elem) <> 'object'
       or coalesce(v_elem ->> 'tipo', '') not in ('factura', 'nota_credito')
       or coalesce(v_elem ->> 'accion', '') not in ('crear', 'actualizar')
       or v_num is null
       or v_sin_lineas then
      raise exception 'CARGA_DOC_INVALIDO' using errcode = 'P0001',
        detail = case when v_num is not null and jsonb_typeof(v_elem) = 'object' and v_elem ->> 'tipo' in ('factura', 'nota_credito')
                      then (case v_elem ->> 'tipo' when 'factura' then 'F:' else 'NC:' end) || v_num
                      else '#' || v_ord end;
    end if;
  end loop;

  select (case x.tipo when 'factura' then 'F:' else 'NC:' end) || x.num into v_etq
  from (
    select d.ord, d.tipo, d.num, count(*) over (partition by d.tipo, d.num) as veces
    from (
      select e.ordinality as ord, e.value ->> 'tipo' as tipo, (e.value ->> 'num')::numeric::integer as num
      from jsonb_array_elements(p_documentos) with ordinality as e(value, ordinality)
    ) d
  ) x
  where x.veces > 1
  order by x.ord
  limit 1;
  if v_etq is not null then
    raise exception 'CARGA_DOC_REPETIDO' using errcode = 'P0001', detail = v_etq;
  end if;

  select (case x.tipo when 'factura' then 'F:' else 'NC:' end) || x.num into v_etq
  from (
    select d.ord, d.tipo, d.num,
           min(d.tipo) over (partition by d.num) as tipo_min, max(d.tipo) over (partition by d.num) as tipo_max
    from (
      select e.ordinality as ord, e.value ->> 'tipo' as tipo, (e.value ->> 'num')::numeric::integer as num
      from jsonb_array_elements(p_documentos) with ordinality as e(value, ordinality)
    ) d
  ) x
  where x.tipo_min <> x.tipo_max
  order by x.ord
  limit 1;
  if v_etq is not null then
    raise exception 'CARGA_NUM_EN_OTRO_TIPO' using errcode = 'P0001', detail = v_etq;
  end if;

  -- 4b. Validación por documento, en el orden recibido. Nada se escribe todavía (salvo los alias).
  v_disp := array_fill(''::text, array[v_n_docs]);
  for v_elem, v_ord in select e.value, e.ordinality::integer from jsonb_array_elements(p_documentos) with ordinality as e(value, ordinality) loop
    v_tipo := v_elem ->> 'tipo';
    v_accion := v_elem ->> 'accion';
    v_num := (v_elem ->> 'num')::numeric::integer;
    v_etq := (case v_tipo when 'factura' then 'F:' else 'NC:' end) || v_num;

    -- Lo que ya existe con ese número (se bloquea la fila hasta el final de la transacción)
    v_existe := false; v_ex_id := null; v_ex_fecha := null; v_ex_cliente := null; v_ex_estado := null;
    if v_tipo = 'factura' then
      select f.id, f.fecha, f.cliente_id, f.estado into v_ex_id, v_ex_fecha, v_ex_cliente, v_ex_estado
        from public.facturas f where f.num = v_num for update;
      v_existe := found;
      if exists (select 1 from public.notas_credito n where n.num = v_num) then
        raise exception 'CARGA_NUM_EN_OTRO_TIPO' using errcode = 'P0001', detail = v_etq;
      end if;
    else
      select n.id, n.fecha, n.cliente_id, 'emitida' into v_ex_id, v_ex_fecha, v_ex_cliente, v_ex_estado
        from public.notas_credito n where n.num = v_num for update;
      v_existe := found;
      if exists (select 1 from public.facturas f where f.num = v_num) then
        raise exception 'CARGA_NUM_EN_OTRO_TIPO' using errcode = 'P0001', detail = v_etq;
      end if;
    end if;

    -- Fecha y mes
    v_fecha := interno.a_fecha(v_elem ->> 'fecha');
    if v_fecha is null then
      raise exception 'CARGA_FECHA_INVALIDA' using errcode = 'P0001', detail = v_etq;
    end if;
    if v_fecha > v_hoy then
      raise exception 'CARGA_FECHA_FUTURA' using errcode = 'P0001', detail = v_etq;
    end if;
    if interno.mes_cerrado(v_fecha) then
      raise exception 'CARGA_MES_CERRADO' using errcode = 'P0001', detail = v_etq || '|' || to_char(v_fecha, 'YYYY-MM');
    end if;
    if v_accion = 'actualizar' and v_existe and interno.mes_cerrado(v_ex_fecha) then
      raise exception 'CARGA_MES_CERRADO' using errcode = 'P0001', detail = v_etq || '|' || to_char(v_ex_fecha, 'YYYY-MM');
    end if;

    -- Cliente
    v_cliente_id := case when interno.a_numero(v_elem ->> 'cliente_id') between 1 and 999999999999999
                      then interno.a_numero(v_elem ->> 'cliente_id')::bigint end;
    select * into v_cliente from public.clientes c where c.id = v_cliente_id;
    if not found then
      raise exception 'CARGA_CLIENTE_INVALIDO' using errcode = 'P0001', detail = v_etq || '|no_existe';
    end if;
    if v_cliente.unificado_en is not null then
      select c.nombre into v_destino from public.clientes c where c.id = v_cliente.unificado_en;
      raise exception 'CARGA_CLIENTE_INVALIDO' using errcode = 'P0001', detail = v_etq || '|unificado:' || v_destino;
    end if;
    if v_cliente.estado <> 'activo' then
      raise exception 'CARGA_CLIENTE_INVALIDO' using errcode = 'P0001', detail = v_etq || '|inactivo';
    end if;

    if v_tipo = 'factura' then
      -- Referencia opcional (mismas reglas de leer_factura_datos con p_emitir = true)
      v_contrato_id := case when interno.a_numero(v_elem ->> 'contrato_id') between 1 and 999999999999999
                         then interno.a_numero(v_elem ->> 'contrato_id')::bigint end;
      v_proyecto_id := case when interno.a_numero(v_elem ->> 'proyecto_id') between 1 and 999999999999999
                         then interno.a_numero(v_elem ->> 'proyecto_id')::bigint end;
      if v_contrato_id is not null and v_proyecto_id is not null then
        raise exception 'CARGA_REFERENCIA_INVALIDA' using errcode = 'P0001', detail = v_etq || '|doble';
      end if;
      if v_contrato_id is not null then
        select * into v_contrato from public.contratos k where k.id = v_contrato_id;
        if not found or v_contrato.cliente_id <> v_cliente.id then
          raise exception 'CARGA_REFERENCIA_INVALIDA' using errcode = 'P0001',
            detail = v_etq || '|otro_cliente:' || coalesce(v_contrato.codigo, 'CTR-' || lpad(v_contrato_id::text, 3, '0'));
        end if;
        if v_contrato.inicio > v_fecha or (v_contrato.fin is not null and v_contrato.fin < v_fecha) then
          raise exception 'CARGA_REFERENCIA_INVALIDA' using errcode = 'P0001',
            detail = v_etq || '|contrato_no_vigente:' || v_contrato.codigo;
        end if;
      end if;
      if v_proyecto_id is not null then
        select * into v_proyecto from public.proyectos p where p.id = v_proyecto_id;
        if not found or v_proyecto.cliente_id <> v_cliente.id then
          raise exception 'CARGA_REFERENCIA_INVALIDA' using errcode = 'P0001',
            detail = v_etq || '|otro_cliente:' || coalesce(v_proyecto.codigo, 'PRY-' || (1000 + v_proyecto_id)::text);
        end if;
        if v_proyecto.estado = 'cerrado' then
          raise exception 'CARGA_REFERENCIA_INVALIDA' using errcode = 'P0001',
            detail = v_etq || '|proyecto_cerrado:' || v_proyecto.codigo;
        end if;
      end if;
    else
      -- Factura de origen de la nota (opcional): del mismo cliente efectivo y emitida. Puede ser una factura que
      -- este mismo lote crea.
      v_origen_num := case when interno.a_numero(v_elem ->> 'factura_origen_num') between 1 and 999999999
                        then interno.a_numero(v_elem ->> 'factura_origen_num')::integer end;
      if v_origen_num is not null then
        select f.id, coalesce(c.unificado_en, c.id), f.estado into v_origen_id, v_origen_cli, v_origen_est
          from public.facturas f join public.clientes c on c.id = f.cliente_id
         where f.num = v_origen_num;
        if not found then
          select coalesce(c.unificado_en, c.id), 'emitida' into v_origen_cli, v_origen_est
            from jsonb_array_elements(p_documentos) e
            join public.clientes c on c.id = case when interno.a_numero(e.value ->> 'cliente_id') between 1 and 999999999999999
                                                  then interno.a_numero(e.value ->> 'cliente_id')::bigint end
           where e.value ->> 'tipo' = 'factura' and e.value ->> 'accion' = 'crear'
             and interno.a_numero(e.value ->> 'num') = v_origen_num
           limit 1;
          if not found then
            raise exception 'CARGA_FACTURA_ORIGEN_INVALIDA' using errcode = 'P0001', detail = v_etq || '|no_existe';
          end if;
        end if;
        if v_origen_cli <> v_cliente.id then
          raise exception 'CARGA_FACTURA_ORIGEN_INVALIDA' using errcode = 'P0001', detail = v_etq || '|otro_cliente';
        end if;
        if v_origen_est <> 'emitida' then
          raise exception 'CARGA_FACTURA_ORIGEN_INVALIDA' using errcode = 'P0001', detail = v_etq || '|no_emitida';
        end if;
      end if;
    end if;

    -- Líneas
    v_total := 0;
    for v_linea, v_nl in select e.value, e.ordinality::integer from jsonb_array_elements(v_elem -> 'lineas') with ordinality as e(value, ordinality) loop
      v_codigo := coalesce(btrim(v_linea ->> 'servicio_codigo'), '');
      select * into v_serv from public.servicios s where s.codigo = v_codigo;
      if not found then
        raise exception 'CARGA_SERVICIO_INVALIDO' using errcode = 'P0001', detail = v_etq || '|' || v_nl || '|' || v_codigo || '|no_existe';
      end if;
      if not v_serv.activo then
        raise exception 'CARGA_SERVICIO_INVALIDO' using errcode = 'P0001', detail = v_etq || '|' || v_nl || '|' || v_codigo || '|inactivo';
      end if;
      v_desc := btrim(coalesce(v_linea ->> 'descripcion', ''));
      v_cant := round(interno.a_numero(v_linea ->> 'cantidad'), 2);
      v_precio := round(interno.a_numero(v_linea ->> 'precio'), 2);
      v_monto := round(interno.a_numero(v_linea ->> 'monto'), 2);
      if v_desc = ''
         or v_cant is null or v_cant <= 0 or v_cant >= 100000000
         or v_precio is null or v_precio < 0 or v_precio >= 10000000000
         or v_monto is null
         or round(v_cant * v_precio, 2) >= 10000000000
         or round(v_cant * v_precio, 2) <> v_monto then
        raise exception 'CARGA_LINEA_INVALIDA' using errcode = 'P0001', detail = v_etq || '|' || v_nl;
      end if;
      v_total := v_total + round(v_cant * v_precio, 2);
    end loop;
    if v_total <= 0 then
      raise exception 'CARGA_TOTAL_CERO' using errcode = 'P0001', detail = v_etq;
    end if;

    -- Acción contra lo existente
    if v_accion = 'crear' then
      if v_existe then
        raise exception 'CARGA_DOC_YA_EXISTE' using errcode = 'P0001', detail = v_etq;
      end if;
      v_disp[v_ord] := 'crear';
      continue;
    end if;
    if not v_existe then
      raise exception 'CARGA_DOC_NO_EXISTE' using errcode = 'P0001', detail = v_etq;
    end if;
    if v_ex_estado = 'anulada' then
      raise exception 'CARGA_DOC_ANULADO' using errcode = 'P0001', detail = v_etq;
    end if;
    if v_tipo = 'factura' then
      select count(*) into v_egresos from public.egresos e
        join public.factura_lineas fl on fl.id = e.factura_linea_id where fl.factura_id = v_ex_id;
      select count(*) into v_tickets from public.tickets t
        join public.factura_lineas fl on fl.id = t.factura_linea_id where fl.factura_id = v_ex_id;
      select count(*) into v_excedentes from public.excedentes_facturados x where x.factura_id = v_ex_id;
      if v_egresos + v_tickets + v_excedentes > 0 then
        raise exception 'CARGA_DOC_CON_VINCULOS' using errcode = 'P0001',
          detail = format('%s|egresos=%s,tickets=%s,excedentes=%s', v_etq, v_egresos, v_tickets, v_excedentes);
      end if;
    end if;

    -- ¿Idéntico? Misma fecha, cliente y líneas (servicio, cantidad, precio y descripción con los espacios y saltos de
    -- línea colapsados a un espacio y sin espacios en los extremos: así CRLF y espacios finales no dan un falso «cambió»).
    v_identico := v_ex_fecha = v_fecha and v_ex_cliente = v_cliente_id
      and (case v_tipo
             when 'factura' then
               (select coalesce(jsonb_agg(jsonb_build_array(l.servicio_codigo, l.cantidad, l.precio,
                          btrim(regexp_replace(l.descripcion, '\s+', ' ', 'g'))) order by l.n), '[]'::jsonb)
                  from public.factura_lineas l where l.factura_id = v_ex_id)
             else
               (select coalesce(jsonb_agg(jsonb_build_array(l.servicio_codigo, l.cantidad, l.precio,
                          btrim(regexp_replace(l.descripcion, '\s+', ' ', 'g'))) order by l.n), '[]'::jsonb)
                  from public.nota_credito_lineas l where l.nota_credito_id = v_ex_id)
           end)
        = (select coalesce(jsonb_agg(jsonb_build_array(btrim(e.value ->> 'servicio_codigo'),
                      round((e.value ->> 'cantidad')::numeric, 2), round((e.value ->> 'precio')::numeric, 2),
                      btrim(regexp_replace(e.value ->> 'descripcion', '\s+', ' ', 'g'))) order by e.ordinality), '[]'::jsonb)
             from jsonb_array_elements(v_elem -> 'lineas') with ordinality as e(value, ordinality));
    v_disp[v_ord] := case when v_identico then 'omitir' else 'actualizar' end;
  end loop;

  -- Ajuste 1: nada que crear ni actualizar → no se crea el lote
  select count(*) filter (where d = 'crear'), count(*) filter (where d = 'actualizar'), count(*) filter (where d = 'omitir')
    into v_n_crear_f, v_n_act_f, v_n_omitidas
    from unnest(v_disp) as d;
  if v_n_crear_f + v_n_act_f = 0 then
    raise exception 'CARGA_SIN_CAMBIOS' using errcode = 'P0001', detail = v_n_omitidas::text;
  end if;
  v_n_crear_f := 0; v_n_act_f := 0;

  -- 5. Escritura. Primero las facturas y después las notas (una nota puede apuntar a una factura de este lote).
  insert into public.lotes (tipo, archivo, cargado_por, filas, rechazadas, estado, fuente, archivo_hash, periodo_reporte)
  values ('facturas', v_archivo, v_usuario, v_filas, v_rechazadas, 'en_proceso', 'quickbooks', v_hash,
          nullif(btrim(coalesce(p_lote ->> 'periodo_reporte', '')), ''))
  returning id, codigo into v_lote_id, v_codigo_lote;

  for v_elem, v_ord in
    select e.value, e.ordinality::integer from jsonb_array_elements(p_documentos) with ordinality as e(value, ordinality)
    order by (e.value ->> 'tipo' = 'nota_credito'), e.ordinality
  loop
    if v_disp[v_ord] = 'omitir' then
      continue;
    end if;
    v_tipo := v_elem ->> 'tipo';
    v_num := (v_elem ->> 'num')::numeric::integer;
    v_fecha := interno.a_fecha(v_elem ->> 'fecha');
    v_cliente_id := interno.a_numero(v_elem ->> 'cliente_id')::bigint;
    v_contrato_id := case when interno.a_numero(v_elem ->> 'contrato_id') between 1 and 999999999999999
                       then interno.a_numero(v_elem ->> 'contrato_id')::bigint end;
    v_proyecto_id := case when interno.a_numero(v_elem ->> 'proyecto_id') between 1 and 999999999999999
                       then interno.a_numero(v_elem ->> 'proyecto_id')::bigint end;
    select coalesce(sum(round(round(interno.a_numero(e.value ->> 'cantidad'), 2) * round(interno.a_numero(e.value ->> 'precio'), 2), 2)), 0)
      into v_total from jsonb_array_elements(v_elem -> 'lineas') e;
    select c.nombre into v_cliente_ahora from public.clientes c where c.id = v_cliente_id;

    if v_tipo = 'factura' then
      if v_disp[v_ord] = 'crear' then
        insert into public.facturas (num, fecha, cliente_id, contrato_id, proyecto_id, estado, origen, lote_id, registrado_por, emitida_en)
        values (v_num, v_fecha, v_cliente_id, v_contrato_id, v_proyecto_id, 'emitida', 'carga', v_lote_id, v_usuario, now())
        returning id into v_doc_id;
        perform interno.escribir_lineas_carga('factura', v_doc_id, v_elem -> 'lineas', true);
        v_antes := null;
        v_n_crear_f := v_n_crear_f + 1;
        v_nums_crear_f := array_append(v_nums_crear_f, v_num);
      else
        select * into v_f from public.facturas f where f.num = v_num;
        v_doc_id := v_f.id;
        select coalesce(jsonb_agg(jsonb_build_object('n', l.n, 'servicio_codigo', l.servicio_codigo, 'descripcion', l.descripcion,
                                                     'cantidad', l.cantidad, 'precio', l.precio) order by l.n), '[]'::jsonb),
               coalesce(sum(l.subtotal), 0)
          into v_lineas_antes, v_total_antes
          from public.factura_lineas l where l.factura_id = v_doc_id;
        v_antes := jsonb_build_object('cabecera', to_jsonb(v_f) - array['id', 'creado_en', 'mes', 'segmento'],
                                      'lineas', v_lineas_antes);
        select c.nombre into v_cliente_antes from public.clientes c where c.id = v_f.cliente_id;
        -- Referencia: la que llega; si no llega, se conserva solo si el cliente no cambia (la FK compuesta lo exige).
        if v_contrato_id is not null or v_proyecto_id is not null then
          v_ref_contrato := v_contrato_id; v_ref_proyecto := v_proyecto_id;
        elsif v_cliente_id = v_f.cliente_id then
          v_ref_contrato := v_f.contrato_id; v_ref_proyecto := v_f.proyecto_id;
        else
          v_ref_contrato := null; v_ref_proyecto := null;
        end if;
        v_desde := case when v_cliente_id = v_f.cliente_id then v_f.desde end;
        v_hasta := case when v_cliente_id = v_f.cliente_id then v_f.hasta end;
        update public.facturas
           set fecha = v_fecha, cliente_id = v_cliente_id, contrato_id = v_ref_contrato, proyecto_id = v_ref_proyecto,
               desde = v_desde, hasta = v_hasta, estado = 'emitida', origen = 'carga', lote_id = v_lote_id,
               emitida_en = coalesce(v_f.emitida_en, now())
         where id = v_doc_id;
        delete from public.factura_lineas where factura_id = v_doc_id;
        perform interno.escribir_lineas_carga('factura', v_doc_id, v_elem -> 'lineas', true);
        v_n_act_f := v_n_act_f + 1;
        v_nums_act_f := array_append(v_nums_act_f, v_num);
      end if;
      v_monto_f := v_monto_f + v_total;
    else
      v_origen_num := case when interno.a_numero(v_elem ->> 'factura_origen_num') between 1 and 999999999
                        then interno.a_numero(v_elem ->> 'factura_origen_num')::integer end;
      v_origen_id := null;
      if v_origen_num is not null then
        select f.id into v_origen_id from public.facturas f where f.num = v_origen_num;
      end if;
      if v_disp[v_ord] = 'crear' then
        insert into public.notas_credito (num, fecha, cliente_id, factura_id, origen, lote_id, registrado_por)
        values (v_num, v_fecha, v_cliente_id, v_origen_id, 'carga', v_lote_id, v_usuario)
        returning id into v_doc_id;
        perform interno.escribir_lineas_carga('nota_credito', v_doc_id, v_elem -> 'lineas', true);
        v_antes := null;
        v_n_crear_n := v_n_crear_n + 1;
        v_nums_crear_n := array_append(v_nums_crear_n, v_num);
      else
        select * into v_nc from public.notas_credito n where n.num = v_num;
        v_doc_id := v_nc.id;
        select coalesce(jsonb_agg(jsonb_build_object('n', l.n, 'servicio_codigo', l.servicio_codigo, 'descripcion', l.descripcion,
                                                     'cantidad', l.cantidad, 'precio', l.precio) order by l.n), '[]'::jsonb),
               coalesce(sum(l.subtotal), 0)
          into v_lineas_antes, v_total_antes
          from public.nota_credito_lineas l where l.nota_credito_id = v_doc_id;
        v_antes := jsonb_build_object('cabecera', to_jsonb(v_nc) - array['id', 'creado_en', 'mes'],
                                      'lineas', v_lineas_antes);
        select c.nombre into v_cliente_antes from public.clientes c where c.id = v_nc.cliente_id;
        update public.notas_credito
           set fecha = v_fecha, cliente_id = v_cliente_id, factura_id = v_origen_id, origen = 'carga', lote_id = v_lote_id
         where id = v_doc_id;
        delete from public.nota_credito_lineas where nota_credito_id = v_doc_id;
        perform interno.escribir_lineas_carga('nota_credito', v_doc_id, v_elem -> 'lineas', true);
        v_n_act_n := v_n_act_n + 1;
        v_nums_act_n := array_append(v_nums_act_n, v_num);
      end if;
      v_monto_n := v_monto_n + v_total;
    end if;

    insert into public.lote_documentos (lote_id, tipo, num, documento_id, accion, antes, total)
    values (v_lote_id, v_tipo, v_num, v_doc_id, v_disp[v_ord], v_antes, v_total);

    if v_disp[v_ord] = 'actualizar' then
      perform interno.registrar(
        case v_tipo when 'factura' then 'Actualizar factura desde QuickBooks' else 'Actualizar nota de crédito desde QuickBooks' end,
        case v_tipo when 'factura' then 'facturas' else 'notas_credito' end,
        case v_tipo when 'factura' then 'Factura ' else 'Nota de crédito ' end || v_num,
        '«' || v_archivo || '» · ' || v_codigo_lote,
        jsonb_build_object(
          'lote', v_codigo_lote,
          'antes', jsonb_build_object('fecha', v_antes -> 'cabecera' -> 'fecha', 'cliente', v_cliente_antes,
                                      'total', v_total_antes, 'lineas', v_antes -> 'lineas'),
          'despues', jsonb_build_object('fecha', v_fecha, 'cliente', v_cliente_ahora,
                                        'total', v_total, 'lineas', v_elem -> 'lineas')));
    end if;
  end loop;

  select count(*) filter (where d = 'omitir') into v_n_omitidas from unnest(v_disp) as d;

  update public.lotes
     set facturas_creadas = v_n_crear_f, facturas_actualizadas = v_n_act_f,
         notas_creadas = v_n_crear_n, notas_actualizadas = v_n_act_n, omitidas = v_n_omitidas,
         monto_facturas = v_monto_f, monto_notas = v_monto_n, monto = v_monto_f - v_monto_n,
         estado = 'contabilizado'
   where id = v_lote_id;

  -- 6. Bitácora (los alias nuevos la dejan por sus triggers)
  perform interno.registrar(
    'Contabilizar carga', 'lotes', v_codigo_lote,
    '«' || v_archivo || '» · ' || (v_n_crear_f + v_n_act_f + v_n_crear_n + v_n_act_n) || ' documentos · $' || to_char(v_monto_f - v_monto_n, 'FM999999999990.00'),
    jsonb_build_object('hash', v_hash, 'periodo_reporte', p_lote ->> 'periodo_reporte',
                       'facturas_creadas', v_n_crear_f, 'facturas_actualizadas', v_n_act_f,
                       'notas_creadas', v_n_crear_n, 'notas_actualizadas', v_n_act_n, 'omitidas', v_n_omitidas,
                       'monto_facturas', v_monto_f, 'monto_notas', v_monto_n,
                       'nums_facturas_creadas', to_jsonb(v_nums_crear_f), 'nums_facturas_actualizadas', to_jsonb(v_nums_act_f),
                       'nums_notas_creadas', to_jsonb(v_nums_crear_n), 'nums_notas_actualizadas', to_jsonb(v_nums_act_n)));

  return jsonb_build_object('lote_id', v_lote_id, 'codigo', v_codigo_lote,
                            'facturas_creadas', v_n_crear_f, 'facturas_actualizadas', v_n_act_f,
                            'notas_creadas', v_n_crear_n, 'notas_actualizadas', v_n_act_n,
                            'omitidas', v_n_omitidas, 'monto', v_monto_f - v_monto_n);
end;
$$;


create or replace function public.revertir_lote(p_id bigint, p_motivo text) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_l         public.lotes;
  v_motivo    text := btrim(coalesce(p_motivo, ''));
  v_bloqueo   text;
  v_detalle   text;
  v_ld        public.lote_documentos;
  v_f         public.facturas;
  v_nc        public.notas_credito;
  v_datos     jsonb;
begin
  if not interno.tiene_rol('analista') then
    raise exception 'SIN_PERMISO' using errcode = 'P0001';
  end if;
  if length(v_motivo) < 5 then
    raise exception 'MOTIVO_CORTO' using errcode = 'P0001';
  end if;
  select * into v_l from public.lotes l where l.id = p_id;
  if not found then
    raise exception 'LOTE_NO_EXISTE' using errcode = 'P0001';
  end if;
  if v_l.tipo <> 'facturas' then
    raise exception 'LOTE_TIPO_NO_SOPORTADO' using errcode = 'P0001', detail = v_l.tipo;
  end if;
  if v_l.estado <> 'contabilizado' then
    raise exception 'LOTE_NO_CONTABILIZADO' using errcode = 'P0001', detail = v_l.estado;
  end if;

  lock table public.periodos in row exclusive mode;
  select * into v_l from public.lotes l where l.id = p_id for update;
  if v_l.estado <> 'contabilizado' then
    raise exception 'LOTE_NO_CONTABILIZADO' using errcode = 'P0001', detail = v_l.estado;
  end if;

  select b.bloqueo, b.detalle into v_bloqueo, v_detalle from interno.bloqueo_reversion_lote(p_id) b;
  if v_bloqueo = 'superado' then
    raise exception 'LOTE_SUPERADO' using errcode = 'P0001', detail = v_detalle;
  elsif v_bloqueo = 'mes_cerrado' then
    raise exception 'LOTE_MES_CERRADO' using errcode = 'P0001', detail = v_detalle;
  elsif v_bloqueo = 'egresos' then
    raise exception 'LOTE_CON_EGRESOS' using errcode = 'P0001', detail = v_detalle;
  elsif v_bloqueo = 'tickets' then
    raise exception 'LOTE_CON_TICKETS' using errcode = 'P0001', detail = v_detalle;
  elsif v_bloqueo = 'notas' then
    raise exception 'LOTE_CON_NOTAS' using errcode = 'P0001', detail = v_detalle;
  end if;

  select jsonb_build_object(
           'archivo', v_l.archivo,
           'facturas_creadas', v_l.facturas_creadas, 'facturas_actualizadas', v_l.facturas_actualizadas,
           'notas_creadas', v_l.notas_creadas, 'notas_actualizadas', v_l.notas_actualizadas,
           'nums_facturas_creadas', coalesce(jsonb_agg(ld.num order by ld.num) filter (where ld.tipo = 'factura' and ld.accion = 'crear'), '[]'::jsonb),
           'nums_facturas_actualizadas', coalesce(jsonb_agg(ld.num order by ld.num) filter (where ld.tipo = 'factura' and ld.accion = 'actualizar'), '[]'::jsonb),
           'nums_notas_creadas', coalesce(jsonb_agg(ld.num order by ld.num) filter (where ld.tipo = 'nota_credito' and ld.accion = 'crear'), '[]'::jsonb),
           'nums_notas_actualizadas', coalesce(jsonb_agg(ld.num order by ld.num) filter (where ld.tipo = 'nota_credito' and ld.accion = 'actualizar'), '[]'::jsonb))
    into v_datos
    from public.lote_documentos ld where ld.lote_id = p_id;

  -- Lo creado se borra (las líneas y los excedentes caen en cascada). Primero las notas: pueden apuntar a las facturas.
  delete from public.notas_credito
   where id in (select ld.documento_id from public.lote_documentos ld
                 where ld.lote_id = p_id and ld.tipo = 'nota_credito' and ld.accion = 'crear');
  delete from public.facturas
   where id in (select ld.documento_id from public.lote_documentos ld
                 where ld.lote_id = p_id and ld.tipo = 'factura' and ld.accion = 'crear');

  -- Lo actualizado vuelve a su foto. La cabecera va primero: una histórica recupera su origen antes de reinsertar
  -- sus líneas, porque el trigger D30 admite precio negativo solo en las históricas.
  for v_ld in
    select * from public.lote_documentos ld where ld.lote_id = p_id and ld.accion = 'actualizar' order by ld.id
  loop
    if v_ld.tipo = 'factura' then
      select * into v_f from jsonb_populate_record(null::public.facturas, v_ld.antes -> 'cabecera');
      update public.facturas
         set fecha = v_f.fecha, cliente_id = v_f.cliente_id, contrato_id = v_f.contrato_id, proyecto_id = v_f.proyecto_id,
             desde = v_f.desde, hasta = v_f.hasta, estado = v_f.estado, origen = v_f.origen, lote_id = v_f.lote_id,
             motivo_anulacion = v_f.motivo_anulacion, registrado_por = v_f.registrado_por,
             emitida_en = v_f.emitida_en, anulada_en = v_f.anulada_en
       where id = v_ld.documento_id;
      delete from public.factura_lineas where factura_id = v_ld.documento_id;
      perform interno.escribir_lineas_carga('factura', v_ld.documento_id, v_ld.antes -> 'lineas', false);
    else
      select * into v_nc from jsonb_populate_record(null::public.notas_credito, v_ld.antes -> 'cabecera');
      update public.notas_credito
         set fecha = v_nc.fecha, cliente_id = v_nc.cliente_id, factura_id = v_nc.factura_id, origen = v_nc.origen,
             lote_id = v_nc.lote_id, registrado_por = v_nc.registrado_por
       where id = v_ld.documento_id;
      delete from public.nota_credito_lineas where nota_credito_id = v_ld.documento_id;
      perform interno.escribir_lineas_carga('nota_credito', v_ld.documento_id, v_ld.antes -> 'lineas', false);
    end if;
  end loop;

  update public.lotes
     set estado = 'revertido', revertido_en = now(), revertido_por = auth.uid(), motivo_reversion = v_motivo
   where id = p_id;

  perform interno.registrar('Revertir carga', 'lotes', v_l.codigo, v_motivo, v_datos);
end;
$$;


-- Permisos de las funciones repuestas (como en sus migraciones de origen)
revoke all on function interno.leer_factura_datos(jsonb, boolean, bigint),
                       interno.escribir_lineas(bigint, jsonb, boolean),
                       interno.texto_vinculo_egreso(bigint, bigint, bigint),
                       interno.leer_vinculo_egreso(jsonb, boolean),
                       interno.texto_horas(numeric),
                       interno.leer_ticket_datos(jsonb),
                       interno.verificar_cuadre()
  from public, anon, authenticated;
grant execute on function interno.cuadre_migracion() to authenticated;

revoke all on function public.guardar_borrador(bigint, jsonb, jsonb, text[]),
                       public.emitir_factura(bigint, jsonb, jsonb, text[]),
                       public.eliminar_borrador(bigint),
                       public.anular_factura(bigint, text),
                       public.unificar_clientes(bigint, bigint),
                       public.registrar_horas(jsonb, text[]) from public, anon;
grant execute on function public.guardar_borrador(bigint, jsonb, jsonb, text[]),
                          public.emitir_factura(bigint, jsonb, jsonb, text[]),
                          public.eliminar_borrador(bigint),
                          public.anular_factura(bigint, text),
                          public.unificar_clientes(bigint, bigint),
                          public.registrar_horas(jsonb, text[]) to authenticated;

create view public.v_cuadre_migracion with (security_invoker = true) as
select c.orden, c.grupo, c.clave, c.descripcion, c.tipo, c.valor_fuente, c.valor_sistema,
       c.diferencia, c.estado, c.bloqueante, c.nota
from interno.cuadre_migracion() c
where interno.usuario_activo();

revoke all on public.v_clientes,
              public.v_costo_hora,
              public.v_tickets,
              public.v_egresos,
              public.v_facturas,
              public.v_clientes_listado,
              public.v_contratos,
              public.v_proyectos,
              public.v_categorias,
              public.v_facturas_listado,
              public.v_factura_lineas,
              public.v_egresos_listado,
              public.v_tickets_listado,
              public.v_horas_a_demanda,
              public.v_bolsas_mes,
              public.v_resultado_mes,
              public.v_estado_cierre,
              public.v_pendientes_inicio,
              public.v_reporte_servicios_mes,
              public.v_reporte_segmentos_mes,
              public.v_reporte_categorias_mes,
              public.v_reporte_contratos_mes,
              public.v_reporte_tecnicos_mes,
              public.v_reporte_clientes_mes,
              public.v_cuadre_migracion,
              public.v_movimientos_origen,
              public.v_notas_credito,
              public.v_documentos_quickbooks
  from anon, authenticated;
grant select on public.v_clientes,
              public.v_costo_hora,
              public.v_tickets,
              public.v_egresos,
              public.v_facturas,
              public.v_clientes_listado,
              public.v_contratos,
              public.v_proyectos,
              public.v_categorias,
              public.v_facturas_listado,
              public.v_factura_lineas,
              public.v_egresos_listado,
              public.v_tickets_listado,
              public.v_horas_a_demanda,
              public.v_bolsas_mes,
              public.v_resultado_mes,
              public.v_estado_cierre,
              public.v_pendientes_inicio,
              public.v_reporte_servicios_mes,
              public.v_reporte_segmentos_mes,
              public.v_reporte_categorias_mes,
              public.v_reporte_contratos_mes,
              public.v_reporte_tecnicos_mes,
              public.v_reporte_clientes_mes,
              public.v_cuadre_migracion,
              public.v_movimientos_origen,
              public.v_notas_credito,
              public.v_documentos_quickbooks
  to authenticated;


-- -----------------------------------------------------------------------------
-- 5. Políticas de escritura (roles de la 012)
-- -----------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['lineas_servicio', 'servicios', 'clientes', 'cliente_alias', 'contratos',
                           'proyectos', 'categorias_gasto', 'tecnicos']
  loop
    execute format('drop policy %I on public.%I', t || '_crear', t);
    execute format('drop policy %I on public.%I', t || '_modificar', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (interno.tiene_rol(''maestros''))', t || '_crear', t);
    execute format('create policy %I on public.%I for update to authenticated using (interno.tiene_rol(''maestros'')) with check (interno.tiene_rol(''maestros''))', t || '_modificar', t);
  end loop;
end $$;

drop policy cliente_alias_eliminar on public.cliente_alias;
create policy cliente_alias_eliminar on public.cliente_alias for delete to authenticated
  using (interno.tiene_rol('maestros'));

drop policy parametros_modificar on public.parametros;
create policy parametros_modificar on public.parametros for update to authenticated
  using (interno.tiene_rol('maestros')) with check (interno.tiene_rol('maestros'));

drop policy proveedores_crear on public.proveedores;
drop policy proveedores_modificar on public.proveedores;
create policy proveedores_crear on public.proveedores for insert to authenticated
  with check (interno.tiene_rol('maestros'));
create policy proveedores_modificar on public.proveedores for update to authenticated
  using (interno.tiene_rol('maestros')) with check (interno.tiene_rol('maestros'));

drop policy servicio_alias_crear on public.servicio_alias;
drop policy servicio_alias_modificar on public.servicio_alias;
drop policy servicio_alias_eliminar on public.servicio_alias;
create policy servicio_alias_crear on public.servicio_alias for insert to authenticated
  with check (interno.tiene_rol('maestros'));
create policy servicio_alias_modificar on public.servicio_alias for update to authenticated
  using (interno.tiene_rol('maestros')) with check (interno.tiene_rol('maestros'));
create policy servicio_alias_eliminar on public.servicio_alias for delete to authenticated
  using (interno.tiene_rol('maestros'));

-- -----------------------------------------------------------------------------
-- 6. Se quitan el helper de roles y el respaldo
-- -----------------------------------------------------------------------------
drop function interno.tiene_algun_rol(text[]);
set local client_min_messages = warning;
drop schema respaldo_013 cascade;

commit;
