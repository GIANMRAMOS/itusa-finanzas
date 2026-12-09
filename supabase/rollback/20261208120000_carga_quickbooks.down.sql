-- Rollback de 20261208120000_carga_quickbooks.sql (migración 012: carga de QuickBooks)
-- ABORTA con CARGAS_QUICKBOOKS_EXISTEN si hay filas en notas_credito o en lote_documentos: se perderían documentos
-- o las fotos necesarias para revertir lotes. Primero hay que revertir los lotes desde la app (o decidir a mano).
-- Restaura IDÉNTICAS (pg_get_viewdef) las 5 vistas reemplazadas: v_resultado_mes (006) y v_reporte_servicios_mes,
-- v_reporte_segmentos_mes, v_reporte_contratos_mes y v_reporte_clientes_mes (008). Quita las 4 vistas nuevas, las 2 RPC
-- y sus ayudas, las 4 tablas y las columnas y checks nuevos de lotes.
-- Las facturas con origen = 'carga' quedan (son válidas sin la 012), pero ya no se pueden revertir desde la app.
-- PIERDE: servicio_alias (las correspondencias de servicios de QuickBooks) y los conteos y montos de lotes
-- (fuente, archivo_hash, periodo_reporte, facturas_creadas, ...). La bitácora no se toca.
begin;

do $$
declare
  v_notas bigint;
  v_docs  bigint;
begin
  select count(*) into v_notas from public.notas_credito;
  select count(*) into v_docs from public.lote_documentos;
  if v_notas + v_docs > 0 then
    raise exception 'CARGAS_QUICKBOOKS_EXISTEN' using errcode = 'P0001',
      detail = format('notas_credito=%s,lote_documentos=%s', v_notas, v_docs);
  end if;
end;
$$;

-- Vistas reemplazadas: definición de origen (006 y 008)
create or replace view public.v_resultado_mes with (security_invoker = true) as
with ing as (
  select f.mes, sum(l.subtotal) as monto
  from public.facturas f
  join public.factura_lineas l on l.factura_id = f.id
  where f.estado = 'emitida'
  group by f.mes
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
         round(coalesce(ing.monto, 0), 2) as ingresos,
         round(coalesce(egr.costo_directo, 0), 2) as costo_directo,
         round(coalesce(mo.monto, 0), 2) as mano_obra,
         round(coalesce(egr.generales, 0), 2) as generales,
         round(coalesce(egr.no_operativo, 0), 2) as no_operativo
  from public.v_periodos p
  left join ing on ing.mes = p.mes
  left join egr on egr.mes = p.mes
  left join mo on mo.mes = p.mes
)
select b.mes, b.ingresos, b.costo_directo, b.mano_obra, b.generales, b.no_operativo,
       b.ingresos - b.costo_directo - b.mano_obra as utilidad_bruta,
       b.generales - b.mano_obra as generales_netos,
       (b.ingresos - b.costo_directo - b.mano_obra) - (b.generales - b.mano_obra) as utilidad_operativa,
       (b.ingresos - b.costo_directo - b.mano_obra) - (b.generales - b.mano_obra) - b.no_operativo as resultado
from base b;

create or replace view public.v_reporte_servicios_mes with (security_invoker = true) as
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

create or replace view public.v_reporte_segmentos_mes with (security_invoker = true) as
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

create or replace view public.v_reporte_contratos_mes with (security_invoker = true) as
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

create or replace view public.v_reporte_clientes_mes with (security_invoker = true) as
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

-- Vistas, RPC y ayudas nuevas
drop view public.v_documentos_quickbooks, public.v_notas_credito, public.v_lote_documentos, public.v_lotes;
drop function public.contabilizar_lote_facturas(jsonb, jsonb, jsonb);
drop function public.revertir_lote(bigint, text);
drop function interno.bloqueo_reversion_lote(bigint);
drop function interno.escribir_lineas_carga(text, bigint, jsonb, boolean);

-- Tablas (los triggers caen con ellas)
drop table public.nota_credito_lineas;
drop table public.notas_credito;
drop table public.lote_documentos;
drop table public.servicio_alias;
drop function interno.exigir_mes_abierto_nota_linea();

-- lotes: checks y columnas nuevas
alter table public.lotes
  drop constraint lotes_fuente_valida,
  drop constraint lotes_fuente_tipo,
  drop constraint lotes_hash_formato;
alter table public.lotes
  drop column fuente,
  drop column archivo_hash,
  drop column periodo_reporte,
  drop column facturas_creadas,
  drop column facturas_actualizadas,
  drop column notas_creadas,
  drop column notas_actualizadas,
  drop column omitidas,
  drop column monto_facturas,
  drop column monto_notas;

commit;
