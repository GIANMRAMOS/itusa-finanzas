-- =============================================================================
-- ITUSA Sistema Financiero · Migración 009 · Migración del histórico (EP-10)
-- Diseño: documentacion/planes/EP-10-micro-plan.md y documentacion/03-modelo-datos.md
--
-- Contenido:
--   - Columna migrado en servicios y categorias_gasto (como ya existe en clientes, contratos, proyectos y tecnicos).
--   - Tabla migracion_controles: valores de control calculados desde las filas crudas del Excel v3.
--     La escribe solo el script de carga (rol postgres, dentro de su transacción); la API solo la lee.
--   - interno.cuadre_migracion(): une los controles con el valor que calcula el sistema (HU-10.2 Esc. 1).
--   - interno.verificar_cuadre(): lanza CUADRE_FALLIDO si algún control bloqueante no cuadra. El SQL
--     generado la llama antes del commit: si no cuadra, no queda nada cargado.
--   - Vistas v_cuadre_migracion y v_movimientos_origen (HU-10.2 Esc. 1 y 2).
--   - Reglas de datos D30 y D34 (precio negativo histórico y fechas invertidas de proyectos migrados).
--
-- La carga de datos y el cierre de los meses migrados NO van aquí: son datos y los aplica el script con psql
-- (decisión D22: una sola transacción con verificación de cuadre antes del commit).
-- No cambia ninguna RPC ni vista existente. Sí relaja dos checks de columna/tabla (sección 5):
--   - D30: precio negativo en factura_lineas solo para facturas origen = 'historico' (descuentos de QuickBooks).
--     El check factura_lineas_precio_check se reemplaza por el trigger interno.validar_precio_linea().
--   - D34: proyectos con fin anterior a inicio solo si migrado = true. proyectos_check se reemplaza por
--     proyectos_fin_check.
--
-- Convención de claves dinámicas: aprobacion_<valor>_n, con <valor> = interno.normalizar(texto original de
-- «Aprobación (origen)») con los espacios cambiados por «_» y «vacio» si el texto está vacío. El sistema las
-- calcula sobre egresos.qbo_aprobacion con la misma regla (agrupa «José» y «josé», «Approved» y «approved»).
--
-- GATE 1 · D-1 aprobado por Gianmarco (tabla, columnas, funciones y vistas).
-- Reversible: SÍ, con supabase/rollback/20261206200000_migracion.down.sql. Si ya hay datos migrados que
--             violan los checks originales (líneas con precio negativo o proyectos con fin < inicio), el
--             rollback falla: hay que correr antes scripts/migracion/revertir.sql.
-- Destructiva: NO para movimientos; el rollback pierde los valores de control y las marcas migrado de
--              servicios y categorias_gasto.
-- Dependencias: 001 a 008 (usa facturas, factura_lineas, egresos, lotes, periodos, parametros, maestros,
--              interno.normalizar e interno.usuario_activo).
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Marca de migrado en los maestros que faltaban
-- -----------------------------------------------------------------------------
alter table public.servicios        add column migrado boolean not null default false;
alter table public.categorias_gasto add column migrado boolean not null default false;

-- -----------------------------------------------------------------------------
-- 2. Valores de control de la fuente
-- -----------------------------------------------------------------------------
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

-- Nadie escribe por la API: solo el script de carga, como dueño. Lectura para usuarios activos.
alter table public.migracion_controles enable row level security;
create policy migracion_controles_leer on public.migracion_controles for select to authenticated
  using (interno.usuario_activo());
revoke all on public.migracion_controles from anon, authenticated;
grant select on public.migracion_controles to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Cuadre: valor del Excel contra valor del sistema
-- -----------------------------------------------------------------------------
-- No filtra por usuario: así la usa también verificar_cuadre desde psql. La vista pública sí filtra.
-- Una clave bloqueante que el sistema no sabe calcular (valor_sistema nulo) cuenta como diferencia.
create function interno.cuadre_migracion()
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

-- Lectura de totales agregados, igual que las demás funciones de consulta (H-F2).
grant execute on function interno.cuadre_migracion() to authenticated;

-- Falla con CUADRE_FALLIDO si algún control bloqueante no cuadra. Solo la usa el script de carga.
create function interno.verificar_cuadre()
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
revoke all on function interno.verificar_cuadre() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. Vistas de lectura
-- -----------------------------------------------------------------------------
create view public.v_cuadre_migracion with (security_invoker = true) as
select c.orden, c.grupo, c.clave, c.descripcion, c.tipo, c.valor_fuente, c.valor_sistema,
       c.diferencia, c.estado, c.bloqueante, c.nota
from interno.cuadre_migracion() c
where interno.usuario_activo();

-- Una fila por origen: historico, sistema y cada lote de carga.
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

-- -----------------------------------------------------------------------------
-- 5. Reglas de datos del histórico (D30 y D34)
-- -----------------------------------------------------------------------------
-- D30: QuickBooks trae líneas con precio negativo (descuentos). Se aceptan solo en facturas
-- origen = 'historico'; la app sigue exigiendo precio >= 0 (la RPC ya lo valida y este trigger lo respalda).
alter table public.factura_lineas drop constraint factura_lineas_precio_check;

create function interno.validar_precio_linea() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.precio < 0 and not exists (
    select 1 from public.facturas f where f.id = new.factura_id and f.origen = 'historico'
  ) then
    raise exception 'PRECIO_NEGATIVO' using errcode = 'P0001',
      detail = 'Solo las facturas históricas admiten líneas con precio negativo.';
  end if;
  return new;
end;
$$;
revoke all on function interno.validar_precio_linea() from public, anon, authenticated;

create trigger factura_lineas_validar_precio
  before insert or update of precio, factura_id on public.factura_lineas
  for each row execute function interno.validar_precio_linea();

-- D34: 30 proyectos de QuickBooks tienen fin anterior al inicio. Se migran con las fechas tal cual; la base
-- lo permite solo para proyectos migrado = true. Los proyectos creados en la app siguen exigiendo fin >= inicio.
alter table public.proyectos drop constraint proyectos_check;
alter table public.proyectos
  add constraint proyectos_fin_check check (fin is null or fin >= inicio or migrado);

-- -----------------------------------------------------------------------------
-- 6. Permisos
-- -----------------------------------------------------------------------------
revoke all on public.v_cuadre_migracion, public.v_movimientos_origen from anon, authenticated;
grant select on public.v_cuadre_migracion, public.v_movimientos_origen to authenticated;

commit;
