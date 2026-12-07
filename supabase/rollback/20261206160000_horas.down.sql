-- Rollback de 20261206160000_horas.sql
-- No destructivo: quita las vistas y funciones que creó la migración 005 y restaura las dos funciones
-- que reemplazó (emitir_factura de la 003 e interno.exigir_mes_abierto de la 001). NO borra tickets,
-- excedentes_facturados ni la bitácora.
-- ADVERTENCIA: al restaurar el trigger de la 001, un excedente de un mes cerrado facturado en un mes abierto
-- vuelve a bloquear la anulación de esa factura (H-F1 reaparece). Los tickets y excedentes ya vinculados
-- se conservan; la anulación de facturas (003) los sigue liberando.
begin;

drop view if exists public.v_bolsas_mes, public.v_horas_a_demanda, public.v_tickets_listado;

drop function if exists public.registrar_horas(jsonb, text[]);
drop function if exists interno.leer_ticket_datos(jsonb);
drop function if exists interno.texto_horas(numeric);

-- emitir_factura de la 003 (vuelve a ignorar tickets y excedente)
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

  select c.nombre into v_cliente from public.clientes c where c.id = v_d.o_cliente_id;
  select coalesce(array_agg(btrim(x)), '{}') into v_advert
    from unnest(coalesce(p_advertencias, '{}')) x where btrim(x) <> '';
  perform interno.registrar(
    'Emitir factura', 'facturas', 'Factura ' || v_d.o_num,
    v_cliente || ' · ' || to_char(v_total, 'FM$999,999,990.00')
      || case when cardinality(v_advert) > 0 then ' · advertencias revisadas' else '' end,
    jsonb_build_object('id', v_id, 'num', v_d.o_num, 'total', v_total, 'segmento', v_segmento,
                       'advertencias', to_jsonb(v_advert)));

  return v_id;
end;
$$;

-- interno.exigir_mes_abierto de la 001 (el excedente vuelve a mirar el mes del excedente)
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
    if tg_op <> 'INSERT' then v_mes_old := old.mes; end if;
    if tg_op <> 'DELETE' then v_mes_new := new.mes; end if;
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

revoke all on function public.emitir_factura(bigint, jsonb, jsonb, text[]) from public, anon;
grant execute on function public.emitir_factura(bigint, jsonb, jsonb, text[]) to authenticated;

commit;
