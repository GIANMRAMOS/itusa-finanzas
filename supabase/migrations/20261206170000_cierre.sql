-- =============================================================================
-- ITUSA Sistema Financiero · Migración 006 · Cierre de periodo (EP-07)
-- Diseño: documentacion/planes/EP-07-micro-plan.md y documentacion/03-modelo-datos.md
--
-- Contenido: helpers internos (nombre_mes, leer_mes), RPC cerrar_mes y reabrir_mes,
-- vistas v_periodos, v_resultado_mes y v_estado_cierre, y v_bolsas_mes reemplazada para
-- que los meses cerrados lean la tarifa congelada de sus tickets.
--
-- GATE 1 (Gianmarco), sin desviación de arquitectura: no se tocan tablas, checks ni triggers.
--   D16 · Cerrar el mes en curso queda BLOQUEADO (error MES_EN_CURSO): se cierra desde el día 1
--         del mes siguiente.
--   D17 · Bolsas de meses cerrados (H-H1), opción B: v_bolsas_mes toma la tarifa del excedente de
--         los valores congelados (_cierre) de los tickets del mes. Mismas columnas, create or replace.
--         Las horas incluidas siguen leyéndose en vivo del contrato.
--
-- Reversible: SÍ, con supabase/rollback/20261206170000_cierre.down.sql (restaura v_bolsas_mes de la 005).
-- Destructiva: NO (solo crea funciones y vistas y reemplaza una vista con las mismas columnas).
--              Las RPC escriben periodos, los valores _cierre y la bitácora, como estaba previsto en la 001.
-- Dependencias: 001 a 005 (usa periodos, interno.registrar, interno.tiene_rol, interno.usuario_activo,
--              interno.hoy, public.fecha_hoy de la 002, v_tickets, v_egresos y v_bolsas_mes).
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Helpers internos
-- -----------------------------------------------------------------------------

-- 'Oct 2026' con las abreviaturas del prototipo. Es el "registro" de la bitácora del cierre.
create function interno.nombre_mes(m date) returns text
language sql immutable
set search_path = ''
as $$
  select (array['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'])[extract(month from m)::int]
         || ' ' || extract(year from m)::int::text;
$$;

-- Convierte 'YYYY-MM' en el primer día del mes. Cualquier otro texto es MES_INVALIDO.
create function interno.leer_mes(p_mes text) returns date
language plpgsql stable
set search_path = ''
as $$
declare
  v_texto text := btrim(coalesce(p_mes, ''));
begin
  if v_texto !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'MES_INVALIDO' using errcode = 'P0001',
      detail = coalesce(nullif(v_texto, ''), '(vacío)');
  end if;
  return (v_texto || '-01')::date;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Bolsas de meses cerrados (D17, resuelve H-H1)
-- -----------------------------------------------------------------------------
-- Mismas columnas y orden que la 005. Cambia solo el origen de la tarifa: pasa de leer el contrato
-- y los parámetros en vivo a la tarifa de los tickets del contrato en el mes (v_tickets ya usa
-- tarifa_cierre cuando el mes está cerrado). En meses abiertos el valor es el mismo de antes:
-- coalesce(tarifa_extra, parametros.tarifa). horas_incluidas sigue en vivo.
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

-- -----------------------------------------------------------------------------
-- 3. Vistas del cierre
-- -----------------------------------------------------------------------------

-- Una fila por mes, desde el primer mes con datos hasta el mes en curso. Los meses abiertos no tienen
-- fila en periodos (un mes sin fila está abierto), por eso la serie se genera y se cruza con periodos (H-C1).
-- El filtro usuario_activo() evita que un usuario desactivado vea todos los meses como abiertos.
create view public.v_periodos with (security_invoker = true) as
with actual as (
  select date_trunc('month', public.fecha_hoy()::timestamp)::date as mes
),
limites as (
  select a.mes as actual,
         least(a.mes,
               (select min(p.mes) from public.periodos p),
               (select min(f.mes) from public.facturas f),
               (select min(e.mes) from public.egresos e),
               (select min(t.mes) from public.tickets t)) as desde,
         greatest(a.mes, (select max(p.mes) from public.periodos p)) as hasta
  from actual a
),
serie as (
  select s.mes::date as mes, l.actual
  from limites l
  cross join lateral generate_series(l.desde::timestamp, l.hasta::timestamp, interval '1 month') as s(mes)
)
select s.mes,
       coalesce(p.estado, 'abierto') as estado,
       p.cerrado_en,
       (p.cerrado_en at time zone 'America/New_York')::date as cerrado_el,
       pf.nombre as cerrado_por_nombre,
       p.justificacion,
       case when p.estado = 'cerrado' then coalesce(nullif(btrim(p.justificacion), ''), 'Sin observaciones')
            when nullif(btrim(p.justificacion), '') is not null then 'Reabierto: ' || btrim(p.justificacion)
       end as nota,
       (s.mes = s.actual) as en_curso,
       (s.mes > s.actual) as futuro
from serie s
left join public.periodos p on p.mes = s.mes
left join public.perfiles pf on pf.id = p.cerrado_por
where interno.usuario_activo();

-- Estado de resultados por mes (fórmulas del OnePage). Con los _cierre congelados, el resultado de un
-- mes cerrado ya no cambia; los ingresos cuentan en el mes de la factura (D10, D11, D15).
create view public.v_resultado_mes with (security_invoker = true) as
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

-- Lista de cierre de cada mes (mstat del prototipo) en columnas: una sola consulta para la pantalla
-- y para cerrar_mes. bloqueos y observaciones son nulos si el mes ya está cerrado.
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
  where e.estado <> 'rechazado' and e.directo_sin_vinculo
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

-- -----------------------------------------------------------------------------
-- 4. RPC públicas
-- -----------------------------------------------------------------------------

-- Cierra un mes. Orden de validación: permiso, formato, rango, mes en curso, ya cerrado,
-- mes anterior abierto, bloqueos y justificación. Congela los _cierre ANTES de marcar el mes cerrado,
-- así el trigger de mes cerrado no necesita excepción.
create function public.cerrar_mes(p_mes text, p_justificacion text default null) returns void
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

-- Reabre un mes cerrado. Marca el mes abierto ANTES de vaciar los _cierre (D12); el motivo queda en
-- periodos.justificacion y la justificación del cierre anterior en la bitácora.
create function public.reabrir_mes(p_mes text, p_motivo text) returns void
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

-- -----------------------------------------------------------------------------
-- 5. Permisos
-- -----------------------------------------------------------------------------
revoke all on function interno.nombre_mes(date), interno.leer_mes(text) from public, anon, authenticated;

revoke all on function public.cerrar_mes(text, text), public.reabrir_mes(text, text) from public, anon;
grant execute on function public.cerrar_mes(text, text), public.reabrir_mes(text, text) to authenticated;

revoke all on public.v_periodos, public.v_resultado_mes, public.v_estado_cierre from anon, authenticated;
grant select on public.v_periodos, public.v_resultado_mes, public.v_estado_cierre to authenticated;

commit;
