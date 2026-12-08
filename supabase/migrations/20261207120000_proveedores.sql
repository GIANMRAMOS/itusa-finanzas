-- =============================================================================
-- ITUSA Sistema Financiero · Migración 010 · Maestro de proveedores (HU-06.4)
-- Diseño: documentacion/planes/HU-06.4-micro-plan.md y documentacion/03-modelo-datos.md
--
-- Contenido: tabla public.proveedores; columna egresos.proveedor_id (not null, con relleno de los
-- egresos existentes); registrar_egreso recibe proveedor_id; v_egresos_listado con el proveedor del
-- maestro; v_proveedores; índice egresos_proveedor_idx en lugar de egresos_dup_idx.
--
-- GATE 1 (aprobado 2026-12-07): D35 (código PRV-0001 generado por el sistema), D36 (el histórico crea un
-- proveedor por nombre normalizado distinto), D37 (solo el administrador de maestros crea proveedores),
-- y las desviaciones D-1 (esta migración), D-2 (egresos.proveedor queda como texto original congelado) y
-- D-3 (el generador de EP-10 crea los proveedores del histórico).
--
-- Reversible: SÍ, con supabase/rollback/20261207120000_proveedores.down.sql (pierde el maestro y el enlace).
-- Destructiva: NO. Crea una tabla, agrega una columna con relleno y reemplaza un índice que ninguna consulta usa.
-- Dependencias: 001 a 009. Orden de despliegue: 009 → 010 → front → carga del histórico.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Maestro de proveedores
-- -----------------------------------------------------------------------------
-- D35: el código lo genera el sistema desde el id. Con 5 dígitos o más sigue completo (lpad truncaría, H-P2).
create table public.proveedores (
  id          bigint generated always as identity primary key,
  codigo      text generated always as (
                'PRV-' || case when id < 10000 then lpad(id::text, 4, '0') else id::text end
              ) stored,
  nombre      text not null,
  nombre_norm text generated always as (interno.normalizar(nombre)) stored,
  activo      boolean not null default true,
  migrado     boolean not null default false,
  creado_en   timestamptz not null default now(),
  constraint proveedores_codigo_unico unique (codigo),
  constraint proveedores_nombre_unico unique (nombre_norm),
  -- La excepción "or migrado" sigue el precedente de D34: «Proveedor / concepto» de QuickBooks puede pasar de 100.
  constraint proveedores_nombre_largo check (char_length(btrim(nombre)) between 2 and 100 or migrado)
);

alter table public.proveedores enable row level security;
create policy proveedores_leer on public.proveedores for select to authenticated
  using (interno.usuario_activo());
create policy proveedores_crear on public.proveedores for insert to authenticated
  with check (interno.tiene_rol('maestros'));
create policy proveedores_modificar on public.proveedores for update to authenticated
  using (interno.tiene_rol('maestros')) with check (interno.tiene_rol('maestros'));

-- Sin delete (se desactivan). El código, migrado y creado_en quedan fuera de la API.
revoke all on public.proveedores from anon, authenticated;
grant select on public.proveedores to authenticated;
grant insert (nombre), update (nombre, activo) on public.proveedores to authenticated;

-- Bitácora automática: «Crear proveedor» y «Modificar proveedor» (desactivar es un Modificar).
create trigger proveedores_bitacora after insert or update or delete on public.proveedores
  for each row execute function interno.bitacora_maestro('proveedor', 'codigo');

-- -----------------------------------------------------------------------------
-- 2. egresos.proveedor_id y relleno de los egresos existentes
-- -----------------------------------------------------------------------------
alter table public.egresos add column proveedor_id bigint references public.proveedores (id);

-- H-P5: el relleno crea proveedores sin sesión; la bitácora los deja con origen «Migración».
set local sifi.migracion = 'on';

do $$
declare
  v_malos text;
begin
  select string_agg(distinct '«' || e.proveedor || '»', ', ') into v_malos
    from public.egresos e
   where char_length(btrim(e.proveedor)) not between 2 and 100;
  if v_malos is not null then
    raise exception 'PROVEEDOR_TEXTO_INVALIDO' using errcode = 'P0001',
      detail = 'Corrija a mano el proveedor de estos egresos antes de aplicar: ' || v_malos;
  end if;
end;
$$;

-- Gana la grafía del egreso más antiguo de cada nombre normalizado. Son datos de la app: migrado = false.
insert into public.proveedores (nombre)
select distinct on (interno.normalizar(e.proveedor)) btrim(e.proveedor)
  from public.egresos e
 order by interno.normalizar(e.proveedor), e.id;

-- H-P4: el trigger de mes cerrado rechazaría el update en los meses cerrados; solo se deshabilita aquí,
-- dentro de esta transacción (si algo falla, el rollback lo deja habilitado).
alter table public.egresos disable trigger egresos_mes_abierto;
update public.egresos e
   set proveedor_id = p.id
  from public.proveedores p
 where p.nombre_norm = interno.normalizar(e.proveedor);
alter table public.egresos enable trigger egresos_mes_abierto;

alter table public.egresos alter column proveedor_id set not null;

-- El índice de duplicados por texto no lo usa ninguna consulta; el nuevo sirve a la FK y al conteo de v_proveedores.
drop index public.egresos_dup_idx;
create index egresos_proveedor_idx on public.egresos (proveedor_id, fecha);

-- -----------------------------------------------------------------------------
-- 3. registrar_egreso: el proveedor se elige del maestro (mismos grants que en la 004)
-- -----------------------------------------------------------------------------
-- Registra un egreso. Queda aprobado si su monto absoluto es menor al umbral; si no, pendiente.
-- p_datos: fecha, proveedor_id (un proveedor activo del maestro), descripcion, monto (texto), devolucion,
-- subcategoria_id, categoria. HU-06.4: ya no se lee 'proveedor' como texto libre.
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
  v_prov_id := case when interno.a_numero(p_datos ->> 'proveedor_id') between 1 and 999999999999999
                 then interno.a_numero(p_datos ->> 'proveedor_id')::bigint end;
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

  -- D-2: egresos.proveedor guarda el nombre del maestro al momento de registrar (texto original congelado).
  insert into public.egresos (fecha, proveedor, proveedor_id, descripcion, monto, devolucion, subcategoria_id,
                              factura_linea_id, cliente_id, contrato_id, proyecto_id,
                              estado, origen, registrado_por, aprobado_en)
  values (v_fecha, v_proveedor.nombre, v_proveedor.id, nullif(btrim(coalesce(p_datos ->> 'descripcion', '')), ''), v_monto,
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
    v_proveedor.nombre || ' ' || interno.monto_texto(v_monto)
      || case when v_estado = 'aprobado' then ' · aprobado' else ' · pendiente de aprobación' end
      || case when cardinality(v_advert) > 0 then ' · advertencias revisadas' else '' end,
    jsonb_build_object('id', v_id, 'codigo', v_codigo, 'monto', v_monto, 'estado', v_estado,
                       'vinculo', v_vinculo_txt, 'advertencias', to_jsonb(v_advert),
                       'proveedor_codigo', v_proveedor.codigo));

  return v_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Vistas de pantalla (security_invoker: aplican el RLS de quien consulta)
-- -----------------------------------------------------------------------------

-- Una fila por egreso para el listado y el detalle (HU-02.5). Se apoya en v_egresos, que no se toca (H-P3),
-- para heredar la naturaleza y el grupo efectivos. El proveedor se une por PK a egresos y a proveedores:
-- 'proveedor' es el nombre VIGENTE del maestro (D-2) y 'proveedor_original' el texto congelado del egreso.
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
       -- HU-06.4: el proveedor del maestro (columnas nuevas, siempre al final)
       eg.proveedor_id,
       pv.codigo as proveedor_codigo,
       pv.activo as proveedor_activo,
       v.proveedor as proveedor_original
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
left join public.periodos pe on pe.mes = v.mes;

-- Maestro de proveedores con su actividad, para el listado y el selector del egreso.
create view public.v_proveedores with (security_invoker = true) as
select p.id, p.codigo, p.nombre, p.nombre_norm, p.activo, p.migrado, p.creado_en,
       coalesce(x.egresos_n, 0)::integer as egresos_n,
       x.ultimo_egreso
from public.proveedores p
left join (select e.proveedor_id, count(*) as egresos_n, max(e.fecha) as ultimo_egreso
             from public.egresos e group by e.proveedor_id) x on x.proveedor_id = p.id
where interno.usuario_activo();

-- -----------------------------------------------------------------------------
-- 5. Permisos
-- -----------------------------------------------------------------------------
revoke all on function public.registrar_egreso(jsonb, jsonb, text[]) from public, anon;
grant execute on function public.registrar_egreso(jsonb, jsonb, text[]) to authenticated;

revoke all on public.v_egresos_listado, public.v_proveedores from anon, authenticated;
grant select on public.v_egresos_listado, public.v_proveedores to authenticated;

commit;
