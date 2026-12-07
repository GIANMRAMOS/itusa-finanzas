-- =============================================================================
-- ITUSA Sistema Financiero · Migración 004 · Egresos y aprobación (EP-02)
-- Diseño: documentacion/planes/EP-02-micro-plan.md y documentacion/03-modelo-datos.md
--
-- Contenido: helpers internos (monto_texto, texto_vinculo_egreso, leer_vinculo_egreso),
-- RPC registrar_egreso, aprobar_egreso, rechazar_egreso y vincular_egreso, y la vista de
-- pantalla v_egresos_listado.
--
-- GATE 1 sin desviación: NO se tocan tablas, checks ni triggers. v_egresos no se modifica.
-- D1: no se compara registrado_por con auth.uid(); quien registra puede aprobar si tiene el rol.
-- D11: vincular_egreso se permite en un mes cerrado y toca SOLO las cuatro columnas del vínculo.
--
-- Reversible: SÍ, con supabase/rollback/20261206150000_egresos.down.sql.
-- Destructiva: NO (solo crea funciones y una vista; no cambia tablas ni datos).
-- Dependencias: 001, 002 y 003 (usa interno.a_numero e interno.a_fecha de la 003).
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Helpers internos (nadie con sesión los ejecuta directamente)
-- -----------------------------------------------------------------------------

-- Formatea un monto para la bitácora: una devolución sale como -$50.00 y no como $-50.00.
create function interno.monto_texto(n numeric) returns text
language sql stable
set search_path = ''
as $$
  select case when n < 0 then '-' else '' end || to_char(abs(n), 'FM$999,999,990.00');
$$;

-- Texto del vínculo de un egreso para la bitácora: '3884-2', 'CTR-001', 'PRY-1001' o 'sin vínculo'.
create function interno.texto_vinculo_egreso(p_linea bigint, p_contrato bigint, p_proyecto bigint)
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

-- Valida el vínculo recibido y devuelve las cuatro columnas del vínculo ya resueltas.
-- Una factura solo se lee: no importa si es histórica o de un mes cerrado (no se modifica).
create function interno.leer_vinculo_egreso(p_vinculo jsonb, p_directo boolean)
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

-- -----------------------------------------------------------------------------
-- 2. RPC públicas
-- -----------------------------------------------------------------------------

-- Registra un egreso. Queda aprobado si su monto absoluto es menor al umbral; si no, pendiente.
-- p_datos: fecha, proveedor, descripcion, monto (texto), devolucion, subcategoria_id, categoria.
-- p_vinculo: { modo: 'factura' | 'referencia' | 'ninguno', ... }.
create function public.registrar_egreso(
  p_datos jsonb,
  p_vinculo jsonb,
  p_advertencias text[] default '{}'
) returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  v_fecha       date;
  v_proveedor   text := btrim(coalesce(p_datos ->> 'proveedor', ''));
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
  if length(v_proveedor) < 2 then
    raise exception 'PROVEEDOR_INVALIDO' using errcode = 'P0001';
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

  insert into public.egresos (fecha, proveedor, descripcion, monto, devolucion, subcategoria_id,
                              factura_linea_id, cliente_id, contrato_id, proyecto_id,
                              estado, origen, registrado_por, aprobado_en)
  values (v_fecha, v_proveedor, nullif(btrim(coalesce(p_datos ->> 'descripcion', '')), ''), v_monto,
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
    v_proveedor || ' ' || interno.monto_texto(v_monto)
      || case when v_estado = 'aprobado' then ' · aprobado' else ' · pendiente de aprobación' end
      || case when cardinality(v_advert) > 0 then ' · advertencias revisadas' else '' end,
    jsonb_build_object('id', v_id, 'codigo', v_codigo, 'monto', v_monto, 'estado', v_estado,
                       'vinculo', v_vinculo_txt, 'advertencias', to_jsonb(v_advert)));

  return v_id;
end;
$$;

-- Aprueba un egreso pendiente. D1: no se compara registrado_por con el usuario.
create function public.aprobar_egreso(p_id bigint) returns void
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

-- Rechaza un egreso pendiente con motivo. El vínculo se conserva (un rechazado no cuenta en ningún costo).
create function public.rechazar_egreso(p_id bigint, p_motivo text) returns void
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

-- Vincula, cambia o quita (modo 'ninguno') el vínculo de un egreso directo.
-- D11: se permite aunque el mes esté cerrado; solo cambian las cuatro columnas del vínculo.
create function public.vincular_egreso(p_id bigint, p_vinculo jsonb) returns void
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

-- -----------------------------------------------------------------------------
-- 3. Vista de pantalla (security_invoker: aplica el RLS de quien consulta)
-- -----------------------------------------------------------------------------

-- Una fila por egreso para el listado y el detalle (HU-02.5). Se apoya en v_egresos, que no se toca,
-- para heredar la naturaleza y el grupo efectivos (congelados o en vivo).
create view public.v_egresos_listado with (security_invoker = true) as
select v.id, v.codigo, v.fecha, v.mes, v.proveedor, v.descripcion, v.monto, v.devolucion,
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
       coalesce(pe.estado = 'cerrado', false) as mes_cerrado
from public.v_egresos v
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
left join public.periodos pe on pe.mes = v.mes;

-- -----------------------------------------------------------------------------
-- 4. Permisos
-- -----------------------------------------------------------------------------
revoke all on function interno.monto_texto(numeric),
                       interno.texto_vinculo_egreso(bigint, bigint, bigint),
                       interno.leer_vinculo_egreso(jsonb, boolean)
  from public, anon, authenticated;

revoke all on function public.registrar_egreso(jsonb, jsonb, text[]),
                       public.aprobar_egreso(bigint),
                       public.rechazar_egreso(bigint, text),
                       public.vincular_egreso(bigint, jsonb) from public, anon;
grant execute on function public.registrar_egreso(jsonb, jsonb, text[]),
                          public.aprobar_egreso(bigint),
                          public.rechazar_egreso(bigint, text),
                          public.vincular_egreso(bigint, jsonb) to authenticated;

revoke all on public.v_egresos_listado from anon, authenticated;
grant select on public.v_egresos_listado to authenticated;

commit;
