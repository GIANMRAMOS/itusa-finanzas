-- =============================================================================
-- Bajada de la migración 016 (20261212190000_catalogos_tres_niveles.sql)
-- Deja la base como la dejó la 015.
-- DESTRUCTIVA para egresos.concepto_codigo (se pierde el concepto elegido en cada egreso). Aborta con ROLLBACK_016_CON_USO
-- si algún egreso usa una combinación dada de alta por la 016 o si un servicio dado de alta por la 016 tiene referencias:
-- en ese caso hay que limpiarlos a mano. La bitácora queda.
-- Usa interno.catalogo_016_cambios para revertir exactamente lo que hizo la migración.
-- =============================================================================

begin;

set local sifi.migracion = 'on';

-- 1. Precondiciones
do $$
declare
  v_fk    record;
  v_cod   text;
  v_n     bigint;
  v_lista text;
begin
  if to_regclass('interno.catalogo_016_cambios') is null then
    raise exception 'ROLLBACK_016_SIN_REGISTRO' using errcode = 'P0001',
      detail = 'No existe interno.catalogo_016_cambios: la 016 no está aplicada.';
  end if;

  select string_agg(cg.id::text, ', ') into v_lista
    from interno.catalogo_016_cambios c
    join public.categorias_gasto cg on cg.id = c.clave::bigint
   where c.tabla = 'categorias_gasto' and c.accion = 'alta'
     and exists (select 1 from public.egresos e where e.subcategoria_id = cg.id);
  if v_lista is not null then
    raise exception 'ROLLBACK_016_CON_USO' using errcode = 'P0001',
      detail = 'Hay egresos en combinaciones nuevas de la 016 (categorias_gasto.id): ' || v_lista;
  end if;

  for v_cod in select c.clave from interno.catalogo_016_cambios c
                where c.tabla = 'servicios' and c.accion = 'alta' and exists (select 1 from public.servicios s where s.codigo = c.clave)
  loop
    for v_fk in
      select k.conrelid::regclass::text as tabla, a.attname::text as columna
        from pg_constraint k
        join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
       where k.contype = 'f' and k.confrelid = 'public.servicios'::regclass
         and k.conrelid <> 'public.servicio_alias'::regclass
    loop
      execute format('select count(*) from %s where %I = $1', v_fk.tabla, v_fk.columna) into v_n using v_cod;
      if v_n > 0 then
        raise exception 'ROLLBACK_016_CON_USO' using errcode = 'P0001',
          detail = format('El servicio %s (alta de la 016) tiene %s referencias en %s.', v_cod, v_n, v_fk.tabla);
      end if;
    end loop;
  end loop;
end;
$$;

-- 2. registrar_egreso (texto de la 014)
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
  v_prov_id     bigint;
  v_proveedor   public.proveedores;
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
  if not interno.tiene_algun_rol(array['finanzas', 'admin']) then
    raise exception 'SIN_PERMISO' using errcode = 'P0001';
  end if;

  -- 1. Fecha
  v_fecha := interno.a_fecha(p_datos ->> 'fecha');
  if v_fecha is null then
    raise exception 'FECHA_INVALIDA' using errcode = 'P0001';
  end if;
  if v_fecha < interno.fecha_inicio_sistema() then
    raise exception 'FECHA_ANTERIOR_A_SISTEMA' using errcode = 'P0001',
      detail = to_char(interno.fecha_inicio_sistema(), 'YYYY-MM');
  end if;
  if interno.mes_cerrado(v_fecha) then
    raise exception 'MES_CERRADO' using errcode = 'P0001',
      detail = format('egresos: el mes %s está cerrado.', to_char(v_fecha, 'YYYY-MM'));
  end if;
  if v_fecha > interno.hoy() then
    raise exception 'FECHA_FUTURA' using errcode = 'P0001';
  end if;

  -- 2. Proveedor
  v_prov_id := interno.a_id(p_datos ->> 'proveedor_id');
  if v_prov_id is null then
    raise exception 'PROVEEDOR_REQUERIDO' using errcode = 'P0001';
  end if;
  select * into v_proveedor from public.proveedores pv where pv.id = v_prov_id;
  if not found then
    raise exception 'PROVEEDOR_NO_EXISTE' using errcode = 'P0001';
  end if;
  if not v_proveedor.activo then
    raise exception 'PROVEEDOR_INACTIVO' using errcode = 'P0001';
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
  v_sub_id := interno.a_id(p_datos ->> 'subcategoria_id');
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

  -- D-2: egresos.proveedor guarda el nombre del maestro al momento de registrar (texto original congelado).
  insert into public.egresos (fecha, proveedor, proveedor_id, descripcion, monto, devolucion, subcategoria_id,
                              cliente_id, contrato_id, proyecto_id,
                              estado, origen, registrado_por, aprobado_en)
  values (v_fecha, v_proveedor.nombre, v_proveedor.id, nullif(btrim(coalesce(p_datos ->> 'descripcion', '')), ''), v_monto,
          v_devolucion, v_cat.id,
          v_vinculo.o_cliente_id, v_vinculo.o_contrato_id, v_vinculo.o_proyecto_id,
          v_estado, 'sistema', auth.uid(),
          case when v_estado = 'aprobado' then now() end)
  returning id, codigo into v_id, v_codigo;

  v_vinculo_txt := interno.texto_vinculo_egreso(v_vinculo.o_contrato_id, v_vinculo.o_proyecto_id);
  select coalesce(array_agg(btrim(x)), '{}') into v_advert
    from unnest(coalesce(p_advertencias, '{}')) x where btrim(x) <> '';
  perform interno.registrar(
    'Registrar egreso', 'egresos', v_codigo,
    v_proveedor.nombre || ' ' || interno.monto_texto(v_monto)
      || case when v_estado = 'aprobado' then ' · aprobado' else ' · pendiente de aprobación' end
      || case when cardinality(v_advert) > 0 then ' · advertencias revisadas' else '' end,
    jsonb_build_object('id', v_id, 'codigo', v_codigo, 'monto', v_monto, 'estado', v_estado,
                       'vinculo', v_vinculo_txt, 'advertencias', to_jsonb(v_advert),
                       'proveedor_codigo', v_proveedor.codigo));

  return v_id;
end;
$$;

-- 3. Vistas: create or replace no puede quitar columnas, así que se recrean con el texto de la 013
drop view public.v_egresos_listado;
drop view public.v_categorias;
create view public.v_egresos_listado with (security_invoker = true) as
select v.id, v.codigo, v.fecha, v.mes, pv.nombre as proveedor, v.descripcion, v.monto, v.devolucion,
       v.subcategoria_id, v.categoria, v.subcategoria, v.naturaleza, v.grupo,
       v.estado, v.motivo_rechazo, v.origen, v.lote_id, v.registrado_por, v.aprobado_por, v.aprobado_en,
       v.creado_en, v.metodo_pago, v.qbo_ref, v.qbo_clase, v.qbo_aprobacion, v.cliente_origen,
       v.observacion, v.directo_sin_vinculo,
       -- Vínculo a una referencia
       v.cliente_id, v.contrato_id, v.proyecto_id,
       k.codigo as contrato_codigo, p.codigo as proyecto_codigo,
       -- Derivados
       coalesce(k.codigo, p.codigo) as vinculo,
       coalesce(k.codigo, p.codigo) as referencia,
       case when v.contrato_id is not null then 'recurrente'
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
       -- Anulación (011)
       eg.motivo_anulacion,
       eg.anulado_en,
       eg.anulado_por,
       pan.nombre as anulado_por_nombre
from public.v_egresos v
join public.egresos eg on eg.id = v.id
join public.proveedores pv on pv.id = eg.proveedor_id
left join public.contratos k on k.id = v.contrato_id
left join public.proyectos p on p.id = v.proyecto_id
left join public.clientes ce on ce.id = v.cliente_id
left join public.lotes l on l.id = v.lote_id
left join public.perfiles pr on pr.id = v.registrado_por
left join public.perfiles pa on pa.id = v.aprobado_por
left join public.perfiles pan on pan.id = eg.anulado_por
left join public.periodos pe on pe.mes = v.mes;

create view public.v_categorias with (security_invoker = true) as
select cg.id, cg.categoria, cg.subcategoria, cg.naturaleza, cg.grupo, cg.activo,
       count(e.id)::integer as registros,
       coalesce(sum(e.monto) filter (where e.estado = 'aprobado'), 0) as monto_aprobado,
       (count(e.id) filter (where e.estado = 'aprobado' and e.naturaleza_cierre is null))::integer as abiertos_n,
       coalesce(sum(e.monto) filter (where e.estado = 'aprobado' and e.naturaleza_cierre is null), 0) as abiertos_monto,
       (count(e.id) filter (where e.estado = 'aprobado' and e.naturaleza_cierre is null
                              and (e.contrato_id is not null or e.proyecto_id is not null)))::integer as abiertos_vinculados
from public.categorias_gasto cg
left join public.egresos e on e.subcategoria_id = cg.id
group by cg.id;

grant select on public.v_egresos_listado, public.v_categorias to authenticated;

-- 4. egresos.concepto_codigo
alter table public.egresos drop constraint egresos_concepto_fk;
drop index public.egresos_concepto_idx;
alter table public.egresos drop column concepto_codigo;

-- 5. Gastos: fuera los triggers y las tablas nuevas; categorias_gasto vuelve a como estaba
drop trigger categorias_gasto_sincronizar on public.categorias_gasto;
drop trigger gasto_categorias_propagar on public.gasto_categorias;
drop trigger gasto_subcategorias_propagar on public.gasto_subcategorias;
drop function interno.sincronizar_categoria_gasto();
drop function interno.propagar_nombre_nivel_gasto();

delete from public.categorias_gasto cg
 using interno.catalogo_016_cambios c
 where c.tabla = 'categorias_gasto' and c.accion = 'alta' and c.clave::bigint = cg.id;

update public.categorias_gasto cg set activo = coalesce((c.antes ->> 'activo')::boolean, cg.activo)
  from interno.catalogo_016_cambios c
 where c.tabla = 'categorias_gasto' and c.accion = 'inactivado' and c.clave::bigint = cg.id;

update public.categorias_gasto cg
   set categoria = c.antes ->> 'categoria', subcategoria = c.antes ->> 'subcategoria'
  from interno.catalogo_016_cambios c
 where c.tabla = 'categorias_gasto' and c.accion = 'actualizado' and c.clave::bigint = cg.id;

alter table public.categorias_gasto drop constraint categorias_gasto_combinacion_unica;
alter table public.categorias_gasto add constraint categorias_gasto_subcategoria_key unique (subcategoria);
alter table public.categorias_gasto drop column categoria_codigo, drop column subcategoria_codigo;

drop table public.categoria_gasto_conceptos;
drop table public.gasto_conceptos;
drop table public.gasto_subcategorias;
drop table public.gasto_categorias;

-- 6. Servicios: se quitan las altas, se vuelve al check viejo y se restauran los inactivados y los borrados
delete from public.servicios s
 using interno.catalogo_016_cambios c
 where c.tabla = 'servicios' and c.accion = 'alta' and c.clave = s.codigo;

update public.servicios s
   set activo = coalesce((c.antes ->> 'activo')::boolean, s.activo),
       notas = case when c.antes ? 'notas' then c.antes ->> 'notas' else s.notas end
  from interno.catalogo_016_cambios c
 where c.tabla = 'servicios' and c.accion = 'inactivado' and c.clave = s.codigo;

alter table public.servicios drop constraint servicios_subservicio_fk;
drop index public.servicios_codigo_ci;
alter table public.servicios drop column subservicio;
alter table public.servicios drop constraint servicios_codigo_formato;
alter table public.servicios add constraint servicios_codigo_check check (codigo ~ '^[A-Z]{2}:[A-Z]{2}:(LA|LI|HW)$');

insert into public.servicios (codigo, nombre, unidad, precio_ref, notas, activo, migrado)
select c.antes ->> 'codigo', c.antes ->> 'nombre', c.antes ->> 'unidad', (c.antes ->> 'precio_ref')::numeric,
       c.antes ->> 'notas', (c.antes ->> 'activo')::boolean, (c.antes ->> 'migrado')::boolean
  from interno.catalogo_016_cambios c
 where c.tabla = 'servicios' and c.accion = 'borrado';
insert into public.servicio_alias (alias, servicio_codigo)
select a.alias, c.antes ->> 'codigo'
  from interno.catalogo_016_cambios c, jsonb_array_elements_text(c.antes -> 'alias') a(alias)
 where c.tabla = 'servicios' and c.accion = 'borrado';

drop table public.subservicios;
drop table interno.catalogo_016_cambios;

do $$
begin
  perform interno.registrar('Bajar catálogos de tres niveles', 'migracion', '016',
    'Bajada de la 016: vuelven los catálogos de servicios y de gastos a dos niveles', null);
end;
$$;

commit;
