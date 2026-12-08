-- =============================================================================
-- ITUSA Sistema Financiero · Migración 011 · Eliminar maestros sin uso y anular egresos
-- Diseño: documentacion/planes/HU-eliminar-anular-micro-plan.md y documentacion/03-modelo-datos.md
--
-- Contenido: estado 'anulado' en egresos (motivo, quién y cuándo, con sus checks); eliminar_egreso y
-- anular_egreso; uso_maestro y eliminar_maestro (borrado de maestros solo si no tienen referencias);
-- vincular_egreso rechaza un anulado; v_egresos_listado con las columnas de la anulación al final;
-- v_estado_cierre y v_pendientes_inicio no cuentan un directo anulado como «sin vínculo».
--
-- GATE 1 (aprobado): D38 (eliminar un maestro solo sin referencias; rol maestros), D39 (un maestro
-- migrado no se elimina: MAESTRO_MIGRADO), D40 (eliminar un egreso pendiente; anular uno aprobado con
-- motivo; el anulado pierde su vínculo), D41 (rechazados, históricos y de lote no se eliminan ni se anulan),
-- D42 (solo el aprobador anula, también los aprobados automáticamente), D43 (desactivar servicios,
-- subcategorías y técnicos con el campo activo que ya existe), D44 (los datos de prueba con movimientos
-- quedan fuera de alcance), y las desviaciones D-1 (estado anulado), D-2 (borrado de maestros por RPC)
-- y D-3 (reemplazo de vincular_egreso y de tres vistas).
--
-- Reversible: SÍ, con supabase/rollback/20261207130000_eliminar_anular.down.sql. Con egresos anulados el
-- rollback aborta (EGRESOS_ANULADOS_EXISTEN); lo eliminado con la función no vuelve.
-- Destructiva: NO. Agrega columnas y checks, crea funciones y reemplaza una función y tres vistas.
-- Dependencias: 001 a 010. Orden de despliegue: 010 → 011 → front → carga del histórico.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. egresos: estado «anulado»
-- -----------------------------------------------------------------------------
-- El check de columna original de estado se llama egresos_estado_check (verificado en pg_constraint);
-- se reemplaza por uno con nombre que admite 'anulado'.
alter table public.egresos drop constraint egresos_estado_check;
alter table public.egresos
  add column motivo_anulacion text,
  add column anulado_por      uuid references public.perfiles (id),
  add column anulado_en       timestamptz,
  add constraint egresos_estado_valido check (estado in ('pendiente', 'aprobado', 'rechazado', 'anulado')),
  add constraint egresos_anulado_motivo
    check ((estado = 'anulado') = (motivo_anulacion is not null and length(btrim(motivo_anulacion)) > 0)),
  add constraint egresos_anulado_en check (estado <> 'anulado' or anulado_en is not null);

-- -----------------------------------------------------------------------------
-- 2. Referencias de un maestro
-- -----------------------------------------------------------------------------
-- Orden fijo de las referencias de cada tipo (es el orden del detalle de MAESTRO_EN_USO).
create function interno.claves_uso_maestro(p_tipo text) returns text[]
language sql immutable
set search_path = ''
as $$
  select case p_tipo
    when 'cliente'      then array['facturas', 'egresos', 'tickets', 'contratos', 'proyectos', 'clientes_unificados', 'unificado_en_otro']
    when 'contrato'     then array['facturas', 'egresos', 'tickets', 'excedentes']
    when 'proyecto'     then array['facturas', 'egresos', 'tickets']
    when 'servicio'     then array['contratos', 'lineas_factura', 'tickets']
    when 'subcategoria' then array['egresos']
    when 'proveedor'    then array['egresos']
    when 'tecnico'      then array['tickets']
  end;
$$;

-- Qué usa un maestro. tipo: cliente, contrato, proyecto, servicio, subcategoria, tecnico o proveedor.
-- clave: el id en texto, salvo servicio (su código). Devuelve null si no existe.
-- No lleva permisos: la usan las RPC públicas, que validan antes. Cuenta TODA referencia, también la de
-- movimientos rechazados, anulados o borradores: la FK no distingue y borrar rompería su detalle.
create function interno.uso_maestro(p_tipo text, p_clave text) returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_id     bigint;
  v_codigo text;
  v_nombre text;
  v_migrado boolean;
  v_ref    jsonb;
  v_total  integer;
  v_motivo text;
begin
  if interno.claves_uso_maestro(p_tipo) is null then
    raise exception 'MAESTRO_TIPO_INVALIDO' using errcode = 'P0001', detail = coalesce(p_tipo, '');
  end if;
  if p_tipo <> 'servicio' then
    if p_clave is null or p_clave !~ '^[0-9]{1,18}$' then
      return null;
    end if;
    v_id := p_clave::bigint;
  end if;

  if p_tipo = 'cliente' then
    select c.codigo, c.nombre, c.migrado,
           jsonb_build_object(
             'facturas',  (select count(*) from public.facturas x where x.cliente_id = c.id),
             'egresos',   (select count(*) from public.egresos x where x.cliente_id = c.id),
             'tickets',   (select count(*) from public.tickets x where x.cliente_id = c.id),
             'contratos', (select count(*) from public.contratos x where x.cliente_id = c.id),
             'proyectos', (select count(*) from public.proyectos x where x.cliente_id = c.id),
             'clientes_unificados', (select count(*) from public.clientes x where x.unificado_en = c.id),
             'unificado_en_otro', (c.unificado_en is not null)::integer)
      into v_codigo, v_nombre, v_migrado, v_ref
      from public.clientes c where c.id = v_id;
  elsif p_tipo = 'contrato' then
    select c.codigo, c.codigo, c.migrado,
           jsonb_build_object(
             'facturas',   (select count(*) from public.facturas x where x.contrato_id = c.id),
             'egresos',    (select count(*) from public.egresos x where x.contrato_id = c.id),
             'tickets',    (select count(*) from public.tickets x where x.contrato_id = c.id),
             'excedentes', (select count(*) from public.excedentes_facturados x where x.contrato_id = c.id))
      into v_codigo, v_nombre, v_migrado, v_ref
      from public.contratos c where c.id = v_id;
  elsif p_tipo = 'proyecto' then
    select c.codigo, c.nombre, c.migrado,
           jsonb_build_object(
             'facturas', (select count(*) from public.facturas x where x.proyecto_id = c.id),
             'egresos',  (select count(*) from public.egresos x where x.proyecto_id = c.id),
             'tickets',  (select count(*) from public.tickets x where x.proyecto_id = c.id))
      into v_codigo, v_nombre, v_migrado, v_ref
      from public.proyectos c where c.id = v_id;
  elsif p_tipo = 'servicio' then
    select c.codigo, c.nombre, c.migrado,
           jsonb_build_object(
             'contratos',      (select count(*) from public.contratos x where x.servicio_codigo = c.codigo),
             'lineas_factura', (select count(*) from public.factura_lineas x where x.servicio_codigo = c.codigo),
             'tickets',        (select count(*) from public.tickets x where x.servicio_codigo = c.codigo))
      into v_codigo, v_nombre, v_migrado, v_ref
      from public.servicios c where c.codigo = p_clave;
  elsif p_tipo = 'subcategoria' then
    select null, c.subcategoria, c.migrado,
           jsonb_build_object('egresos', (select count(*) from public.egresos x where x.subcategoria_id = c.id))
      into v_codigo, v_nombre, v_migrado, v_ref
      from public.categorias_gasto c where c.id = v_id;
  elsif p_tipo = 'tecnico' then
    select c.codigo, c.nombre, c.migrado,
           jsonb_build_object('tickets', (select count(*) from public.tickets x where x.tecnico_id = c.id))
      into v_codigo, v_nombre, v_migrado, v_ref
      from public.tecnicos c where c.id = v_id;
  else
    select c.codigo, c.nombre, c.migrado,
           jsonb_build_object('egresos', (select count(*) from public.egresos x where x.proveedor_id = c.id))
      into v_codigo, v_nombre, v_migrado, v_ref
      from public.proveedores c where c.id = v_id;
  end if;

  if v_ref is null then
    return null;
  end if;

  select coalesce(sum(value::integer), 0) into v_total from jsonb_each_text(v_ref);
  v_motivo := case when v_migrado then 'MAESTRO_MIGRADO' when v_total > 0 then 'MAESTRO_EN_USO' end;

  return jsonb_build_object(
    'tipo', p_tipo, 'clave', p_clave, 'codigo', v_codigo, 'nombre', v_nombre, 'migrado', v_migrado,
    'referencias', v_ref, 'total', v_total, 'eliminable', v_motivo is null, 'motivo', v_motivo);
end;
$$;

-- Detalle de MAESTRO_EN_USO: «facturas=2,tickets=1» (solo las referencias mayores que cero, en orden fijo).
create function interno.detalle_uso_maestro(p_tipo text, p_referencias jsonb) returns text
language sql immutable
set search_path = ''
as $$
  select coalesce(string_agg(k || '=' || (p_referencias ->> k), ',' order by o), '')
    from unnest(interno.claves_uso_maestro(p_tipo)) with ordinality as t(k, o)
   where coalesce((p_referencias ->> k)::integer, 0) > 0;
$$;

-- -----------------------------------------------------------------------------
-- 3. RPC de maestros
-- -----------------------------------------------------------------------------

-- Consulta qué usa un maestro y si se puede eliminar. Cualquier usuario activo.
create function public.uso_maestro(p_tipo text, p_clave text) returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_uso jsonb;
begin
  if not interno.usuario_activo() then
    raise exception 'SIN_PERMISO' using errcode = 'P0001';
  end if;
  v_uso := interno.uso_maestro(p_tipo, p_clave);
  if v_uso is null then
    raise exception 'MAESTRO_NO_EXISTE' using errcode = 'P0001';
  end if;
  return v_uso;
end;
$$;

-- Elimina un maestro sin referencias y que no sea migrado (D38, D39). La bitácora la deja el trigger
-- bitacora_maestro de la tabla («Eliminar <entidad>»); aquí no se registra aparte.
create function public.eliminar_maestro(p_tipo text, p_clave text) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id    bigint;
  v_uso   jsonb;
begin
  if not interno.tiene_rol('maestros') then
    raise exception 'SIN_PERMISO' using errcode = 'P0001';
  end if;
  if interno.claves_uso_maestro(p_tipo) is null then
    raise exception 'MAESTRO_TIPO_INVALIDO' using errcode = 'P0001', detail = coalesce(p_tipo, '');
  end if;

  -- Bloquea la fila: un alta que la referencie espera (la FK toma un bloqueo compartido sobre ella).
  if p_tipo = 'servicio' then
    perform 1 from public.servicios s where s.codigo = p_clave for update;
  elsif p_clave is not null and p_clave ~ '^[0-9]{1,18}$' then
    v_id := p_clave::bigint;
    if p_tipo = 'cliente' then
      perform 1 from public.clientes s where s.id = v_id for update;
    elsif p_tipo = 'contrato' then
      perform 1 from public.contratos s where s.id = v_id for update;
    elsif p_tipo = 'proyecto' then
      perform 1 from public.proyectos s where s.id = v_id for update;
    elsif p_tipo = 'subcategoria' then
      perform 1 from public.categorias_gasto s where s.id = v_id for update;
    elsif p_tipo = 'tecnico' then
      perform 1 from public.tecnicos s where s.id = v_id for update;
    else
      perform 1 from public.proveedores s where s.id = v_id for update;
    end if;
  end if;

  v_uso := interno.uso_maestro(p_tipo, p_clave);
  if v_uso is null then
    raise exception 'MAESTRO_NO_EXISTE' using errcode = 'P0001';
  end if;
  if (v_uso ->> 'migrado')::boolean then
    raise exception 'MAESTRO_MIGRADO' using errcode = 'P0001';
  end if;
  if (v_uso ->> 'total')::integer > 0 then
    raise exception 'MAESTRO_EN_USO' using errcode = 'P0001',
      detail = interno.detalle_uso_maestro(p_tipo, v_uso -> 'referencias');
  end if;

  begin
    if p_tipo = 'cliente' then
      delete from public.clientes where id = v_id;
    elsif p_tipo = 'contrato' then
      delete from public.contratos where id = v_id;
    elsif p_tipo = 'proyecto' then
      delete from public.proyectos where id = v_id;
    elsif p_tipo = 'servicio' then
      delete from public.servicios where codigo = p_clave;
    elsif p_tipo = 'subcategoria' then
      delete from public.categorias_gasto where id = v_id;
    elsif p_tipo = 'tecnico' then
      delete from public.tecnicos where id = v_id;
    else
      delete from public.proveedores where id = v_id;
    end if;
  exception when foreign_key_violation then
    -- Alguien lo referenció entre la comprobación y el borrado.
    raise exception 'MAESTRO_EN_USO' using errcode = 'P0001', detail = 'referencia_nueva';
  end;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. RPC de egresos
-- -----------------------------------------------------------------------------

-- Elimina un egreso pendiente del sistema en un mes abierto (D40). Cualquier analista.
create function public.eliminar_egreso(p_id bigint) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_e         public.egresos;
  v_proveedor text;
  v_prov_cod  text;
  v_subcat    text;
  v_vinculo   text;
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
  elsif v_e.origen = 'carga' then
    raise exception 'EGRESO_DE_LOTE' using errcode = 'P0001';
  end if;
  if v_e.estado <> 'pendiente' then
    raise exception 'EGRESO_NO_PENDIENTE' using errcode = 'P0001';
  end if;
  if interno.mes_cerrado(v_e.fecha) then
    raise exception 'MES_CERRADO' using errcode = 'P0001',
      detail = format('egresos: el mes %s está cerrado.', to_char(v_e.fecha, 'YYYY-MM'));
  end if;

  select coalesce(pv.nombre, v_e.proveedor), pv.codigo into v_proveedor, v_prov_cod
    from (select 1) x left join public.proveedores pv on pv.id = v_e.proveedor_id;
  select cg.subcategoria into v_subcat from public.categorias_gasto cg where cg.id = v_e.subcategoria_id;
  v_vinculo := interno.texto_vinculo_egreso(v_e.factura_linea_id, v_e.contrato_id, v_e.proyecto_id);

  delete from public.egresos where id = p_id;

  perform interno.registrar(
    'Eliminar egreso', 'egresos', v_e.codigo,
    v_proveedor || ' ' || interno.monto_texto(v_e.monto) || ' · pendiente sin efecto en el resultado',
    jsonb_build_object('id', p_id, 'codigo', v_e.codigo, 'fecha', v_e.fecha, 'monto', v_e.monto,
                       'proveedor_codigo', v_prov_cod, 'subcategoria', v_subcat, 'vinculo', v_vinculo,
                       'registrado_por', v_e.registrado_por));
end;
$$;

-- Anula con motivo un egreso aprobado del sistema en un mes abierto (D40, D42). Solo el aprobador.
-- El anulado pierde su vínculo (así no bloquea la anulación de la factura); el anterior queda en la bitácora.
create function public.anular_egreso(p_id bigint, p_motivo text) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_e         public.egresos;
  v_motivo    text := btrim(coalesce(p_motivo, ''));
  v_proveedor text;
  v_vinculo   text;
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
  elsif v_e.origen = 'carga' then
    raise exception 'EGRESO_DE_LOTE' using errcode = 'P0001';
  end if;
  if v_e.estado <> 'aprobado' then
    raise exception 'EGRESO_NO_APROBADO' using errcode = 'P0001';
  end if;
  if interno.mes_cerrado(v_e.fecha) then
    raise exception 'MES_CERRADO' using errcode = 'P0001',
      detail = format('egresos: el mes %s está cerrado.', to_char(v_e.fecha, 'YYYY-MM'));
  end if;

  select coalesce(pv.nombre, v_e.proveedor) into v_proveedor
    from (select 1) x left join public.proveedores pv on pv.id = v_e.proveedor_id;
  v_vinculo := interno.texto_vinculo_egreso(v_e.factura_linea_id, v_e.contrato_id, v_e.proyecto_id);

  update public.egresos
     set estado = 'anulado', motivo_anulacion = v_motivo, anulado_por = auth.uid(), anulado_en = now(),
         factura_linea_id = null, cliente_id = null, contrato_id = null, proyecto_id = null
   where id = p_id;

  perform interno.registrar(
    'Anular egreso', 'egresos', v_e.codigo, v_motivo,
    jsonb_build_object('id', p_id, 'codigo', v_e.codigo, 'monto', v_e.monto, 'proveedor', v_proveedor,
                       'motivo', v_motivo, 'vinculo_anterior', v_vinculo,
                       'vinculo_anterior_ids', jsonb_build_object(
                         'linea', v_e.factura_linea_id, 'cliente', v_e.cliente_id,
                         'contrato', v_e.contrato_id, 'proyecto', v_e.proyecto_id),
                       'aprobado_por', v_e.aprobado_por,
                       'autoaprobado', v_e.aprobado_por is not null and v_e.aprobado_por is not distinct from v_e.registrado_por,
                       'bajo_umbral', v_e.aprobado_por is null));
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. vincular_egreso: un anulado no se vincula (misma firma que la 004; solo suma EGRESO_ANULADO)
-- -----------------------------------------------------------------------------
-- Vincula, cambia o quita (modo 'ninguno') el vínculo de un egreso directo.
-- D11: se permite aunque el mes esté cerrado; solo cambian las cuatro columnas del vínculo.
create or replace function public.vincular_egreso(p_id bigint, p_vinculo jsonb) returns void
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
  if v_e.estado = 'anulado' then
    raise exception 'EGRESO_ANULADO' using errcode = 'P0001';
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
-- 6. Vistas
-- -----------------------------------------------------------------------------
-- v_egresos_listado: la de la 010 con las columnas de la anulación AL FINAL.
create or replace view public.v_egresos_listado with (security_invoker = true) as
select v.id, v.codigo, v.fecha, v.mes, pv.nombre as proveedor, v.descripcion, v.monto, v.devolucion,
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
       coalesce(pe.estado = 'cerrado', false) as mes_cerrado,
       -- HU-06.4: el proveedor del maestro
       eg.proveedor_id,
       pv.codigo as proveedor_codigo,
       pv.activo as proveedor_activo,
       v.proveedor as proveedor_original,
       -- Anulación (011): columnas nuevas, siempre al final
       eg.motivo_anulacion,
       eg.anulado_en,
       eg.anulado_por,
       pan.nombre as anulado_por_nombre
from public.v_egresos v
join public.egresos eg on eg.id = v.id
join public.proveedores pv on pv.id = eg.proveedor_id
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
left join public.perfiles pan on pan.id = eg.anulado_por
left join public.periodos pe on pe.mes = v.mes;

-- v_estado_cierre (006): un directo anulado ya no cuenta como «sin vínculo».
-- Lista de cierre de cada mes (mstat del prototipo) en columnas: una sola consulta para la pantalla
-- y para cerrar_mes. bloqueos y observaciones son nulos si el mes ya está cerrado.
create or replace view public.v_estado_cierre with (security_invoker = true) as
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
  where e.estado not in ('rechazado', 'anulado') and e.directo_sin_vinculo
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

-- v_pendientes_inicio (007): lo mismo en las dos subconsultas de directos sin vínculo.
-- -----------------------------------------------------------------------------
-- 2. Conteos del Inicio (una sola fila)
-- -----------------------------------------------------------------------------
-- Cada criterio es el del listado destino de su tarjeta (CP-09.1.1). Las tablas con RLS devuelven
-- ceros (no cero filas) a un usuario inactivo, por eso la fila final se filtra con usuario_activo().
create or replace view public.v_pendientes_inicio with (security_invoker = true) as
select public.fecha_hoy() as hoy,
       (select pa.umbral from public.parametros pa where pa.id = 1) as umbral,
       (select count(*) from public.egresos e where e.estado = 'pendiente')::integer as egresos_por_aprobar_n,
       (select count(*) from public.facturas f where f.estado = 'borrador')::integer as borradores_n,
       (select count(*) from public.v_egresos e
         where e.directo_sin_vinculo and e.estado not in ('rechazado', 'anulado')
           and not exists (select 1 from public.periodos p where p.mes = e.mes and p.estado = 'cerrado'))::integer as directos_sin_vinculo_n,
       (select coalesce(sum(e.monto), 0) from public.v_egresos e
         where e.directo_sin_vinculo and e.estado not in ('rechazado', 'anulado')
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
-- 7. Permisos
-- -----------------------------------------------------------------------------
revoke all on function interno.claves_uso_maestro(text), interno.uso_maestro(text, text),
                       interno.detalle_uso_maestro(text, jsonb)
  from public, anon, authenticated;

revoke all on function public.uso_maestro(text, text), public.eliminar_maestro(text, text),
                       public.eliminar_egreso(bigint), public.anular_egreso(bigint, text),
                       public.vincular_egreso(bigint, jsonb)
  from public, anon;
grant execute on function public.uso_maestro(text, text), public.eliminar_maestro(text, text),
                          public.eliminar_egreso(bigint), public.anular_egreso(bigint, text),
                          public.vincular_egreso(bigint, jsonb)
  to authenticated;

revoke all on public.v_egresos_listado, public.v_estado_cierre, public.v_pendientes_inicio from anon, authenticated;
grant select on public.v_egresos_listado, public.v_estado_cierre, public.v_pendientes_inicio to authenticated;

commit;
