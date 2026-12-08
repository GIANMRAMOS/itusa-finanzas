-- Rollback de 20261207120000_proveedores.sql
-- DESTRUCTIVO para el maestro: se pierden los proveedores, su estado, los renombres hechos en el maestro y
-- el enlace egresos.proveedor_id. NO se pierden egresos ni su texto egresos.proveedor (congelado, D-2), así que
-- sigue sabiéndose qué proveedor tenía cada uno. La bitácora conserva los «Crear/Modificar proveedor».
-- Si la carga del histórico ya se aplicó, correr antes scripts/migracion/revertir.sql (borra los proveedores
-- migrados) o aceptar lo anterior. Restaura registrar_egreso y v_egresos_listado a como los dejó la 004.
begin;

drop view if exists public.v_proveedores;
drop view if exists public.v_egresos_listado;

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

revoke all on public.v_egresos_listado from anon, authenticated;
grant select on public.v_egresos_listado to authenticated;

-- registrar_egreso como en la 004 (texto libre de proveedor)
-- Registra un egreso. Queda aprobado si su monto absoluto es menor al umbral; si no, pendiente.
-- p_datos: fecha, proveedor, descripcion, monto (texto), devolucion, subcategoria_id, categoria.
-- p_vinculo: { modo: 'factura' | 'referencia' | 'ninguno', ... }.
create or replace function public.registrar_egreso(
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

revoke all on function public.registrar_egreso(jsonb, jsonb, text[]) from public, anon;
grant execute on function public.registrar_egreso(jsonb, jsonb, text[]) to authenticated;

drop index if exists public.egresos_proveedor_idx;
alter table public.egresos drop column if exists proveedor_id;
drop table if exists public.proveedores;

create index egresos_dup_idx on public.egresos (interno.normalizar(proveedor), monto, fecha);

commit;
