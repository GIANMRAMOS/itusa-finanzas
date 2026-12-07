-- =============================================================================
-- ITUSA Sistema Financiero · Migración 007 · Inicio y bitácora (EP-09)
-- Diseño: documentacion/planes/EP-09-micro-plan.md y documentacion/03-modelo-datos.md
--
-- Contenido: vistas v_pendientes_inicio (una fila con los conteos de las tarjetas del Inicio y
-- las insignias del menú) y v_bitacora (bitácora con fecha legible, usuario y registro resuelto),
-- y el endurecimiento de la bitácora (trigger interno.bitacora_inmutable).
--
-- GATE 1 (Gianmarco): sin cambios de tablas ni checks.
--   D18 · Opción A: la bitácora es inmutable también para el dueño de la tabla y la service role.
--         Un trigger before update/delete/truncate lanza BITACORA_INMUTABLE. Solo se permite insertar
--         (interno.registrar y el script de migración). No hay excepción: para corregir algo hay que
--         deshabilitar el trigger con un alter table explícito, que queda en el historial.
--   D19 · Opción B: la tarjeta "Clientes posiblemente duplicados" cuenta clientes (no pares), igual
--         que el chip del listado. Se calcula en el front; esta migración no lo toca.
--
-- Reversible: SÍ, con supabase/rollback/20261206180000_inicio.down.sql.
-- Destructiva: NO (solo crea vistas, una función y dos triggers; no toca filas).
-- Dependencias: 001 a 006 (usa bitacora, perfiles, clientes, tecnicos, proyectos, egresos, facturas,
--              periodos, parametros, interno.usuario_activo, public.fecha_hoy de la 002, v_egresos,
--              v_tickets, v_contratos y v_periodos).
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Bitácora inmutable (D18)
-- -----------------------------------------------------------------------------
create function interno.bitacora_inmutable() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'BITACORA_INMUTABLE' using errcode = 'P0001', detail = tg_op;
end;
$$;
revoke all on function interno.bitacora_inmutable() from public, anon, authenticated;

create trigger bitacora_inmutable before update or delete on public.bitacora
  for each row execute function interno.bitacora_inmutable();
create trigger bitacora_sin_truncate before truncate on public.bitacora
  for each statement execute function interno.bitacora_inmutable();

-- -----------------------------------------------------------------------------
-- 2. Conteos del Inicio (una sola fila)
-- -----------------------------------------------------------------------------
-- Cada criterio es el del listado destino de su tarjeta (CP-09.1.1). Las tablas con RLS devuelven
-- ceros (no cero filas) a un usuario inactivo, por eso la fila final se filtra con usuario_activo().
create view public.v_pendientes_inicio with (security_invoker = true) as
select public.fecha_hoy() as hoy,
       (select pa.umbral from public.parametros pa where pa.id = 1) as umbral,
       (select count(*) from public.egresos e where e.estado = 'pendiente')::integer as egresos_por_aprobar_n,
       (select count(*) from public.facturas f where f.estado = 'borrador')::integer as borradores_n,
       (select count(*) from public.v_egresos e
         where e.directo_sin_vinculo and e.estado <> 'rechazado'
           and not exists (select 1 from public.periodos p where p.mes = e.mes and p.estado = 'cerrado'))::integer as directos_sin_vinculo_n,
       (select coalesce(sum(e.monto), 0) from public.v_egresos e
         where e.directo_sin_vinculo and e.estado <> 'rechazado'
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

-- -----------------------------------------------------------------------------
-- 3. Bitácora legible
-- -----------------------------------------------------------------------------
-- Sin orden (lo pide el servicio) y sin filtro extra: la RLS de bitacora ya da 0 filas a un usuario
-- inactivo. registro_texto cambia el código por el nombre actual (cliente, técnico, perfil).
create view public.v_bitacora with (security_invoker = true) as
select b.id, b.ts, b.usuario_id, b.origen, b.accion, b.entidad, b.registro, b.detalle, b.datos,
       to_char(b.ts at time zone 'America/New_York', 'YYYY-MM-DD HH24:MI') as fecha_hora,
       pf.nombre as usuario_nombre,
       case b.entidad
         when 'parametros' then 'Parámetros'
         when 'clientes' then coalesce(c.nombre, b.registro)
         when 'tecnicos' then coalesce(t.nombre, b.registro)
         when 'usuario_roles' then coalesce(pu.nombre, b.registro)
         else b.registro
       end as registro_texto
from public.bitacora b
left join public.perfiles pf on pf.id = b.usuario_id
left join public.clientes c on b.entidad = 'clientes' and c.codigo = b.registro
left join public.tecnicos t on b.entidad = 'tecnicos' and t.codigo = b.registro
left join public.perfiles pu on b.entidad = 'usuario_roles' and pu.id::text = b.registro;

-- -----------------------------------------------------------------------------
-- 4. Permisos
-- -----------------------------------------------------------------------------
revoke all on public.v_pendientes_inicio, public.v_bitacora from anon, authenticated;
grant select on public.v_pendientes_inicio, public.v_bitacora to authenticated;

commit;
