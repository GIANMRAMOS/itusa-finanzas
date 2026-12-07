-- =============================================================================
-- ITUSA Sistema Financiero · Migración 008 · Reportes de rentabilidad (EP-08)
-- Diseño: documentacion/planes/EP-08-micro-plan.md y documentacion/03-modelo-datos.md
--
-- Contenido: 6 vistas mensuales de solo lectura (una fila por mes × dimensión, solo con movimientos):
--   v_reporte_servicios_mes, v_reporte_segmentos_mes, v_reporte_categorias_mes,
--   v_reporte_contratos_mes, v_reporte_tecnicos_mes y v_reporte_clientes_mes.
-- El navegador filtra el rango de meses (gte/lte sobre mes), suma meses y calcula los porcentajes.
--
-- Regla de congelado (D6, D7, D12): toda cifra sale de v_tickets, v_egresos, facturas/factura_lineas
-- y v_bolsas_mes, que ya resuelven coalesce(_cierre, vivo) fila por fila. Nunca se lee la naturaleza de
-- categorias_gasto, v_costo_hora, parametros ni contratos.tarifa_extra. Así un mes cerrado conserva
-- sus cifras y un mes abierto usa lo vigente, igual que v_resultado_mes.
--
-- GATE 1 sin desviación de arquitectura: no se tocan tablas, checks ni triggers. Solo vistas de lectura.
--   Decisión 1 (Gianmarco, opción B): en contratos de varios meses, las horas incluidas son las horas
--     del contrato × los meses del rango dentro de su vigencia y el consumo de la bolsa es la suma mensual
--     de mín(consumidas, incluidas). La vista de contratos entrega por mes horas_incluidas,
--     consumo_bolsa y en_vigencia para que el front sume.
--   Decisión 2 (Gianmarco, opción B): CSV para Excel en inglés de EE. UU. (solo afecta al front).
--
-- Reversible: SÍ, con supabase/rollback/20261206190000_reportes.down.sql.
-- Destructiva: NO (solo crea vistas; no toca filas).
-- Dependencias: 001 a 007 (usa facturas, factura_lineas, clientes, contratos, servicios,
--              interno.usuario_activo, v_tickets, v_egresos y v_bolsas_mes).
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Por mes y código de servicio (base de "Por código" y de "Por línea")
-- -----------------------------------------------------------------------------
-- servicio_codigo nulo = costo directo sin vínculo a una línea de factura (incluye los vinculados solo
-- a contrato, proyecto o cliente). Los tickets cuentan todos (facturados o no), por el mes del ticket.
create view public.v_reporte_servicios_mes with (security_invoker = true) as
with mov as (
  select f.mes, fl.servicio_codigo,
         fl.subtotal as ingresos, 0::numeric as mano_obra, 0::numeric as costo_directo,
         0::numeric as horas_invertidas, 0::numeric as horas_cobrar, 0 as tickets, 0::numeric as valor_tarifa
  from public.facturas f
  join public.factura_lineas fl on fl.factura_id = f.id
  where f.estado = 'emitida'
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

-- -----------------------------------------------------------------------------
-- 2. Por mes y segmento
-- -----------------------------------------------------------------------------
-- segmento nulo = costo directo sin vínculo, o vinculado solo a un cliente (mismo criterio que
-- v_egresos_listado.segmento). Los tickets usan el mismo case que v_tickets_listado.segmento.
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

-- -----------------------------------------------------------------------------
-- 3. Por mes, categoría, subcategoría y naturaleza efectiva
-- -----------------------------------------------------------------------------
-- naturaleza y grupo vienen de v_egresos (congelados en meses cerrados, D6). Egresos aprobados;
-- las devoluciones restan porque su monto ya es negativo.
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

-- -----------------------------------------------------------------------------
-- 4. Por mes y contrato
-- -----------------------------------------------------------------------------
-- horas_incluidas: horas del contrato (nulo sin bolsa), la misma en cada mes (D17: sigue en vivo).
-- consumo_bolsa: mín(consumidas, incluidas) del mes (nulo sin bolsa; 0 si no hubo tickets). Opción B:
--   el front suma consumo_bolsa de los meses del rango y compara con horas × meses en vigencia.
-- en_vigencia: el mes cae dentro de [inicio, fin] del contrato (el front cuenta con esto los meses).
-- Excedentes: los de v_bolsas_mes (mes a mes, D17); 0 sin bolsa o sin tickets en el mes.
-- licencias y otros_directos: directos aprobados cuyo contrato es el del egreso o el de la factura de
-- la línea vinculada.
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

-- -----------------------------------------------------------------------------
-- 5. Por mes y técnico
-- -----------------------------------------------------------------------------
-- Las horas disponibles y la capacidad se calculan en el front con v_costo_hora (vigente).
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

-- -----------------------------------------------------------------------------
-- 6. Por mes y cliente efectivo (H1: lo unificado se agrupa en el cliente destino)
-- -----------------------------------------------------------------------------
-- costo_directo: directos aprobados por el cliente del vínculo (v_egresos.cliente_vinculo_id); los
-- directos sin cliente no cuentan.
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

-- -----------------------------------------------------------------------------
-- 7. Permisos
-- -----------------------------------------------------------------------------
revoke all on public.v_reporte_servicios_mes, public.v_reporte_segmentos_mes,
              public.v_reporte_categorias_mes, public.v_reporte_contratos_mes,
              public.v_reporte_tecnicos_mes, public.v_reporte_clientes_mes
  from anon, authenticated;
grant select on public.v_reporte_servicios_mes, public.v_reporte_segmentos_mes,
                public.v_reporte_categorias_mes, public.v_reporte_contratos_mes,
                public.v_reporte_tecnicos_mes, public.v_reporte_clientes_mes
  to authenticated;

commit;
