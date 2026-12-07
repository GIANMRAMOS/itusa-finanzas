-- Rollback de 20261206170000_cierre.sql
-- No destructivo: quita las vistas y funciones que creó la migración 006 y restaura v_bolsas_mes
-- tal como la dejó la 005. NO borra periodos, los valores _cierre de tickets y egresos ni la bitácora.
-- ADVERTENCIA: tras el rollback, los meses cerrados por la app siguen cerrados (el trigger de mes
-- cerrado sigue activo) y solo se pueden reabrir por SQL con la service role. v_bolsas_mes vuelve a
-- leer la tarifa del contrato y de los parámetros en vivo (H-H1 reaparece).
begin;

drop view if exists public.v_estado_cierre, public.v_resultado_mes, public.v_periodos;

drop function if exists public.cerrar_mes(text, text);
drop function if exists public.reabrir_mes(text, text);
drop function if exists interno.leer_mes(text);
drop function if exists interno.nombre_mes(date);

-- v_bolsas_mes de la 005 (tarifa en vivo del contrato y de los parámetros)
create or replace view public.v_bolsas_mes with (security_invoker = true) as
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
       coalesce(k.tarifa_extra, pa.tarifa) as tarifa,
       round(greatest(0, b.consumidas - k.horas_incluidas) * coalesce(k.tarifa_extra, pa.tarifa), 2) as monto,
       (ex.contrato_id is not null) as facturado,
       ex.factura_id,
       f.num as factura_num,
       coalesce(pe.estado = 'cerrado', false) as mes_cerrado
from (
  select t.contrato_id, t.mes,
         sum(t.horas) as consumidas,
         count(*)::integer as tickets,
         sum(t.costo) as mano_obra
  from public.v_tickets t
  where t.contrato_id is not null
  group by t.contrato_id, t.mes
) b
join public.contratos k on k.id = b.contrato_id and k.horas_incluidas is not null
join public.clientes c on c.id = k.cliente_id
join public.clientes ce on ce.id = coalesce(c.unificado_en, c.id)
join public.parametros pa on pa.id = 1
left join public.excedentes_facturados ex on ex.contrato_id = b.contrato_id and ex.mes = b.mes
left join public.facturas f on f.id = ex.factura_id
left join public.periodos pe on pe.mes = b.mes;

revoke all on public.v_bolsas_mes from anon, authenticated;
grant select on public.v_bolsas_mes to authenticated;

commit;
