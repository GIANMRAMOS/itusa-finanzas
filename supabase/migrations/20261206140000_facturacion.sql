-- =============================================================================
-- ITUSA Sistema Financiero · Migración 003 · Facturación (EP-01)
-- Diseño: documentacion/planes/EP-01-micro-plan.md y documentacion/03-modelo-datos.md
--
-- Contenido: helpers internos de conversión y validación, RPC guardar_borrador,
-- emitir_factura, eliminar_borrador y anular_factura, y las vistas de pantalla
-- v_facturas_listado y v_factura_lineas.
--
-- D13 (GATE 1, opción C): NO se modifica factura_lineas. Un borrador solo guarda
-- líneas completas y válidas (código existente, descripción, cantidad > 0, precio >= 0).
-- Los datos pendientes de un borrador son los de la cabecera (referencia, periodo).
--
-- Reversible: SÍ, con supabase/rollback/20261206140000_facturacion.down.sql.
-- Destructiva: NO (solo crea funciones y vistas; no cambia tablas ni datos).
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Helpers internos (nadie con sesión los ejecuta directamente)
-- -----------------------------------------------------------------------------

-- Convierte texto a número; NULL si está vacío, no es un número o es desmesurado.
create function interno.a_numero(t text) returns numeric
language sql immutable
set search_path = ''
as $$
  select case
    when length(btrim(t)) <= 30 and btrim(t) ~ '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)$'
    then btrim(t)::numeric
  end;
$$;

-- Convierte 'YYYY-MM-DD' a fecha; NULL si está vacío o no es una fecha real.
create function interno.a_fecha(t text) returns date
language plpgsql immutable
set search_path = ''
as $$
begin
  if btrim(t) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    return btrim(t)::date;
  end if;
  return null;
exception when others then
  return null;
end;
$$;

-- Valida los datos de cabecera de una factura y devuelve los valores ya convertidos.
-- Lanza el PRIMER error en el orden del prototipo. Con p_emitir = false (borrador)
-- se omiten las validaciones que solo aplican al emitir.
create function interno.leer_factura_datos(p_datos jsonb, p_emitir boolean, p_id bigint)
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

-- Reemplaza las líneas de la factura por las recibidas (n = posición 1..N) y devuelve el total.
-- D13: toda línea debe ser válida también en el borrador. Solo al emitir se exige
-- al menos una línea y un total mayor que cero.
create function interno.escribir_lineas(p_factura_id bigint, p_lineas jsonb, p_emitir boolean)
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

-- -----------------------------------------------------------------------------
-- 2. RPC públicas
-- -----------------------------------------------------------------------------

-- Guarda (crea o actualiza) un borrador. Valida solo los datos base y las líneas.
create function public.guardar_borrador(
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

-- Emite una factura nueva o convierte un borrador existente (misma fila, mismo id).
-- Reservado para EP-03: p_lineas[i].tickets y p_datos.excedente (no se leen aquí).
create function public.emitir_factura(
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

-- Elimina un borrador del sistema. La cascada borra sus líneas y excedentes;
-- los tickets vinculados quedan libres (on delete set null).
create function public.eliminar_borrador(p_id bigint) returns void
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

-- Anula una factura emitida del sistema y libera sus tickets y excedentes.
create function public.anular_factura(p_id bigint, p_motivo text) returns void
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

-- -----------------------------------------------------------------------------
-- 3. Vistas de pantalla (security_invoker: aplican el RLS de quien consulta)
-- -----------------------------------------------------------------------------

-- Una fila por factura para el listado (HU-01.5). v_facturas no se toca.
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

-- Líneas de cada factura con su costo directo, mano de obra y margen (HU-01.4).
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

-- -----------------------------------------------------------------------------
-- 4. Permisos
-- -----------------------------------------------------------------------------
revoke all on function interno.a_numero(text), interno.a_fecha(text),
                       interno.leer_factura_datos(jsonb, boolean, bigint),
                       interno.escribir_lineas(bigint, jsonb, boolean)
  from public, anon, authenticated;

revoke all on function public.guardar_borrador(bigint, jsonb, jsonb, text[]),
                       public.emitir_factura(bigint, jsonb, jsonb, text[]),
                       public.eliminar_borrador(bigint),
                       public.anular_factura(bigint, text) from public, anon;
grant execute on function public.guardar_borrador(bigint, jsonb, jsonb, text[]),
                          public.emitir_factura(bigint, jsonb, jsonb, text[]),
                          public.eliminar_borrador(bigint),
                          public.anular_factura(bigint, text) to authenticated;

revoke all on public.v_facturas_listado, public.v_factura_lineas from anon, authenticated;
grant select on public.v_facturas_listado, public.v_factura_lineas to authenticated;

commit;
