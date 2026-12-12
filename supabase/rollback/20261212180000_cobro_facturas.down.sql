-- =============================================================================
-- Bajada de la migración 015 (20261212180000_cobro_facturas.sql)
-- Deja la base como la dejó la 014.
-- DESTRUCTIVA: borra las columnas de cobro de facturas, es decir, TODAS las marcas de «pagada». Las entradas de
-- bitácora «Marcar factura como pagada» y «Quitar pagada de factura» (inmutables) permiten reconstruirlas; la entrada
-- «Cobro de facturas» de esquema también queda.
-- Orden: funciones, vista (se recrea con las columnas de la 013), trigger y, al final, las columnas.
-- =============================================================================

begin;

set local sifi.migracion = 'on';

-- 1. RPC
drop function public.marcar_facturas_cobradas(bigint[], text);
drop function public.quitar_cobro_facturas(bigint[], text);

-- 2. Vista: create or replace no puede quitar columnas, así que se recrea con el texto de la 013
drop view public.v_facturas_listado;
create view public.v_facturas_listado with (security_invoker = true) as
select f.id, f.num, f.fecha, f.mes, f.cliente_id, f.contrato_id, f.proyecto_id, f.segmento,
       f.desde, f.hasta, f.estado, f.origen, f.lote_id, f.registrado_por,
       f.creado_en, f.emitida_en,
       c.nombre as cliente_nombre,
       f.cliente_efectivo_id,
       c.nombre as cliente_efectivo_nombre,
       k.codigo as contrato_codigo,
       p.codigo as proyecto_codigo,
       coalesce(k.codigo, p.codigo) as referencia,
       l.codigo as lote_codigo,
       f.total,
       coalesce(ln.n_lineas, 0)::integer as n_lineas,
       ln.descripciones,
       coalesce(pe.estado = 'cerrado', false) as mes_cerrado
from public.v_facturas f
join public.clientes c on c.id = f.cliente_id
left join public.contratos k on k.id = f.contrato_id
left join public.proyectos p on p.id = f.proyecto_id
left join public.lotes l on l.id = f.lote_id
left join public.periodos pe on pe.mes = f.mes
left join lateral (
  select count(*) as n_lineas, string_agg(fl.descripcion, ' · ' order by fl.n) as descripciones
  from public.factura_lineas fl where fl.factura_id = f.id
) ln on true;

revoke all on public.v_facturas_listado from anon, authenticated;
grant select on public.v_facturas_listado to authenticated;

-- 3. Trigger de mes cerrado: texto de la 013, sin la rama de facturas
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
  else
    -- Se calcula desde fecha: en un trigger BEFORE las columnas generadas (mes) aún no están calculadas.
    if tg_op <> 'INSERT' then v_mes_old := date_trunc('month', old.fecha::timestamp)::date; end if;
    if tg_op <> 'DELETE' then v_mes_new := date_trunc('month', new.fecha::timestamp)::date; end if;
  end if;

  if tg_table_name = 'egresos' and tg_op = 'UPDATE'
     and (to_jsonb(new) - array['cliente_id', 'contrato_id', 'proyecto_id', 'mes', 'codigo'])
       = (to_jsonb(old) - array['cliente_id', 'contrato_id', 'proyecto_id', 'mes', 'codigo']) then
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

-- 4. Columnas (se pierden las marcas de cobro)
drop index public.facturas_por_cobrar_idx;
alter table public.facturas drop constraint facturas_cobro_completo;
alter table public.facturas drop constraint facturas_cobro_desde_sistema;
alter table public.facturas drop column cobrada_el, drop column cobro_registrado_por, drop column cobro_registrado_en;

commit;
