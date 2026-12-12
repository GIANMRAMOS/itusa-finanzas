-- =============================================================================
-- ITUSA Sistema Financiero · Migración 015 · Cobro de facturas (F11)
-- Diseño: documentacion/planes/HU-F11-facturas-pagadas-micro-plan.md
--
-- Contenido:
--   · facturas gana tres columnas: cobrada_el (fecha de cobro; NULL = pendiente de pago), cobro_registrado_por y
--     cobro_registrado_en. En pantalla se dice «Pagada» / «Pendiente de pago»; en base de datos y documentos, «cobro».
--   · dos RPC (solo finanzas y admin, con bitácora por factura): marcar_facturas_cobradas y quitar_cobro_facturas.
--     Las dos son masivas y de todo o nada.
--   · interno.exigir_mes_abierto gana una segunda excepción por columnas (la primera es D11, egresos): un UPDATE de
--     facturas que solo cambia las columnas de cobro pasa aunque el mes esté cerrado. Montos, líneas, _cierre y reportes
--     del mes no cambian.
--   · v_facturas_listado expone el cobro con columnas nuevas al final.
--   · No se tocan contabilizar_lote_facturas ni revertir_lote: sus UPDATE usan lista explícita de columnas, así que una
--     recarga del CSV de QuickBooks o la reversión de una actualización no pisan la marca de cobro. Revertir un lote que
--     CREÓ una factura ya cobrada borra la factura y la marca se pierde (queda en la bitácora; decisión aprobada).
--
-- GATE 1 (aprobado): modelo de datos (3 columnas), excepción al candado de mes cerrado (A8) y fin de «facturas de solo
-- lectura»: el cobro es la única edición permitida sobre una factura importada.
--
-- Reversible: SÍ, con supabase/rollback/20261212180000_cobro_facturas.down.sql (la entrada de bitácora queda).
-- Destructiva: la migración NO; la BAJADA SÍ: borra las columnas y por tanto todas las marcas de cobro. Las entradas de
--              bitácora «Marcar factura como pagada» / «Quitar pagada de factura» (inmutables) permiten reconstruirlas.
-- Dependencias: 001 a 014.
-- Despliegue: sale junto con el front de la HU. Un front viejo contra la 015 funciona (ignora las columnas nuevas).
-- =============================================================================

begin;

-- Bitácora sin sesión = origen «Migración» (H-P5). Es local a esta transacción.
set local sifi.migracion = 'on';

-- -----------------------------------------------------------------------------
-- 1. Precondiciones (no se escribe nada antes)
-- -----------------------------------------------------------------------------
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'facturas'
      and column_name in ('cobrada_el', 'cobro_registrado_por', 'cobro_registrado_en')
  ) then
    raise exception 'COBRO_YA_APLICADO' using errcode = 'P0001',
      detail = 'facturas ya tiene columnas de cobro. Aplica primero la bajada de la 015.';
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 2. Columnas, checks e índice
-- -----------------------------------------------------------------------------
alter table public.facturas
  add column cobrada_el           date,
  add column cobro_registrado_por uuid references public.perfiles (id),
  add column cobro_registrado_en  timestamptz;

-- Fecha y momento del cobro van juntos (los dos nulos o los dos con valor).
alter table public.facturas add constraint facturas_cobro_completo
  check (num_nulls(cobrada_el, cobro_registrado_en) in (0, 2));
-- Igual que interno.fecha_inicio_sistema(): ningún cobro es anterior al inicio del sistema.
alter table public.facturas add constraint facturas_cobro_desde_sistema
  check (cobrada_el is null or cobrada_el >= date '2025-01-01');
-- La regla «cobro no anterior a la fecha de la factura» vive en la RPC (un error de constraint sería poco claro
-- cuando una recarga mueve la fecha de la factura).

create index facturas_por_cobrar_idx on public.facturas (mes) where cobrada_el is null;

-- -----------------------------------------------------------------------------
-- 3. Trigger de mes cerrado: segunda excepción por columnas (cobro)
-- -----------------------------------------------------------------------------
-- Texto de la 013 más una rama nueva para facturas. mes y segmento se excluyen porque son columnas generadas: en un
-- trigger BEFORE vienen nulas en new. segmento depende de contrato_id y proyecto_id, que sí se comparan.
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

  -- F11: marcar o quitar el cobro de una factura se permite aunque su mes esté cerrado.
  if tg_table_name = 'facturas' and tg_op = 'UPDATE'
     and (to_jsonb(new) - array['cobrada_el', 'cobro_registrado_por', 'cobro_registrado_en', 'mes', 'segmento'])
       = (to_jsonb(old) - array['cobrada_el', 'cobro_registrado_por', 'cobro_registrado_en', 'mes', 'segmento']) then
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

-- -----------------------------------------------------------------------------
-- 4. RPC: marcar y quitar el cobro (masivas, todo o nada)
-- -----------------------------------------------------------------------------

-- Marca como cobradas las facturas dadas con una misma fecha de cobro. Devuelve cuántas marcó.
create function public.marcar_facturas_cobradas(p_ids bigint[], p_fecha text) returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  v_ids     bigint[];
  v_n       integer;
  v_fecha   date;
  v_lista   text;
  v_factura record;
begin
  if not interno.tiene_algun_rol(array['finanzas', 'admin']) then
    raise exception 'SIN_PERMISO' using errcode = 'P0001';
  end if;

  -- 1. Ids: sin nulos ni repetidos, entre 1 y 1000
  select coalesce(array_agg(distinct x order by x), array[]::bigint[]) into v_ids
  from unnest(p_ids) as x where x is not null;
  v_n := cardinality(v_ids);
  if v_n = 0 then
    raise exception 'COBRO_SIN_FACTURAS' using errcode = 'P0001';
  end if;
  if v_n > 1000 then
    raise exception 'COBRO_DEMASIADAS' using errcode = 'P0001', detail = v_n::text;
  end if;

  -- 2. Fecha de cobro
  v_fecha := interno.a_fecha(p_fecha);
  if v_fecha is null then
    raise exception 'FECHA_INVALIDA' using errcode = 'P0001';
  end if;
  if v_fecha < interno.fecha_inicio_sistema() then
    raise exception 'FECHA_ANTERIOR_A_SISTEMA' using errcode = 'P0001',
      detail = to_char(interno.fecha_inicio_sistema(), 'YYYY-MM');
  end if;
  if v_fecha > interno.hoy() then
    raise exception 'FECHA_FUTURA' using errcode = 'P0001';
  end if;

  -- 3. Bloqueo en orden fijo (evita interbloqueos) y validación de todo el conjunto
  perform 1 from public.facturas f where f.id = any (v_ids) order by f.id for update;

  select string_agg(x::text, ', ' order by x) into v_lista
  from unnest(v_ids) as x
  where not exists (select 1 from public.facturas f where f.id = x);
  if v_lista is not null then
    raise exception 'FACTURA_NO_EXISTE' using errcode = 'P0001', detail = v_lista;
  end if;

  select string_agg(f.num::text, ', ' order by f.num) into v_lista
  from public.facturas f where f.id = any (v_ids) and f.cobrada_el is not null;
  if v_lista is not null then
    raise exception 'FACTURA_YA_COBRADA' using errcode = 'P0001', detail = v_lista;
  end if;

  select string_agg(f.num::text, ', ' order by f.num) into v_lista
  from public.facturas f where f.id = any (v_ids) and f.fecha > v_fecha;
  if v_lista is not null then
    raise exception 'COBRO_ANTES_DE_FACTURA' using errcode = 'P0001', detail = v_lista;
  end if;

  -- 4. Escritura (el trigger de mes cerrado deja pasar este cambio)
  update public.facturas
  set cobrada_el = v_fecha, cobro_registrado_por = auth.uid(), cobro_registrado_en = now()
  where id = any (v_ids);

  -- 5. Bitácora: una entrada por factura, para que el historial de cada una la muestre
  for v_factura in select f.num from public.facturas f where f.id = any (v_ids) order by f.num loop
    perform interno.registrar('Marcar factura como pagada', 'facturas', 'Factura ' || v_factura.num,
      'Pagada el ' || to_char(v_fecha, 'YYYY-MM-DD')
        || case when v_n > 1 then ' · acción masiva (' || v_n || ' facturas)' else '' end,
      jsonb_build_object('num', v_factura.num,
                         'antes', jsonb_build_object('cobrada_el', null),
                         'despues', jsonb_build_object('cobrada_el', v_fecha),
                         'masiva', v_n));
  end loop;

  return v_n;
end;
$$;

-- Quita el cobro de las facturas dadas. El motivo queda solo en la bitácora. Devuelve cuántas quitó.
create function public.quitar_cobro_facturas(p_ids bigint[], p_motivo text) returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  v_ids     bigint[];
  v_n       integer;
  v_motivo  text := btrim(coalesce(p_motivo, ''));
  v_lista   text;
  v_factura record;
begin
  if not interno.tiene_algun_rol(array['finanzas', 'admin']) then
    raise exception 'SIN_PERMISO' using errcode = 'P0001';
  end if;

  if length(v_motivo) < 5 then
    raise exception 'MOTIVO_CORTO' using errcode = 'P0001';
  end if;

  select coalesce(array_agg(distinct x order by x), array[]::bigint[]) into v_ids
  from unnest(p_ids) as x where x is not null;
  v_n := cardinality(v_ids);
  if v_n = 0 then
    raise exception 'COBRO_SIN_FACTURAS' using errcode = 'P0001';
  end if;
  if v_n > 1000 then
    raise exception 'COBRO_DEMASIADAS' using errcode = 'P0001', detail = v_n::text;
  end if;

  perform 1 from public.facturas f where f.id = any (v_ids) order by f.id for update;

  select string_agg(x::text, ', ' order by x) into v_lista
  from unnest(v_ids) as x
  where not exists (select 1 from public.facturas f where f.id = x);
  if v_lista is not null then
    raise exception 'FACTURA_NO_EXISTE' using errcode = 'P0001', detail = v_lista;
  end if;

  select string_agg(f.num::text, ', ' order by f.num) into v_lista
  from public.facturas f where f.id = any (v_ids) and f.cobrada_el is null;
  if v_lista is not null then
    raise exception 'FACTURA_NO_COBRADA' using errcode = 'P0001', detail = v_lista;
  end if;

  -- La bitácora se arma antes del UPDATE para conservar el estado anterior de cada factura.
  for v_factura in
    select f.num, f.cobrada_el, f.cobro_registrado_por from public.facturas f where f.id = any (v_ids) order by f.num
  loop
    perform interno.registrar('Quitar pagada de factura', 'facturas', 'Factura ' || v_factura.num, v_motivo,
      jsonb_build_object('num', v_factura.num,
                         'antes', jsonb_build_object('cobrada_el', v_factura.cobrada_el,
                                                     'registrado_por', v_factura.cobro_registrado_por),
                         'despues', jsonb_build_object('cobrada_el', null),
                         'motivo', v_motivo,
                         'masiva', v_n));
  end loop;

  update public.facturas
  set cobrada_el = null, cobro_registrado_por = null, cobro_registrado_en = null
  where id = any (v_ids);

  return v_n;
end;
$$;

revoke all on function public.marcar_facturas_cobradas(bigint[], text),
                       public.quitar_cobro_facturas(bigint[], text) from public, anon;
grant execute on function public.marcar_facturas_cobradas(bigint[], text),
                          public.quitar_cobro_facturas(bigint[], text) to authenticated;

-- -----------------------------------------------------------------------------
-- 5. v_facturas_listado: el cobro, con columnas nuevas al final
-- -----------------------------------------------------------------------------
-- v_facturas se creó con f.* antes de estas columnas y no las ve; por eso se une facturas. Sigue siendo invoker: la RLS
-- del grupo A (014) aplica a quien consulta.
create or replace view public.v_facturas_listado with (security_invoker = true) as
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
       coalesce(pe.estado = 'cerrado', false) as mes_cerrado,
       fx.cobrada_el,
       (fx.cobrada_el is not null) as cobrada,
       fx.cobro_registrado_en,
       pr.nombre as cobro_registrado_por_nombre
from public.v_facturas f
join public.facturas fx on fx.id = f.id
join public.clientes c on c.id = f.cliente_id
left join public.contratos k on k.id = f.contrato_id
left join public.proyectos p on p.id = f.proyecto_id
left join public.lotes l on l.id = f.lote_id
left join public.periodos pe on pe.mes = f.mes
left join public.perfiles pr on pr.id = fx.cobro_registrado_por
left join lateral (
  select count(*) as n_lineas, string_agg(fl.descripcion, ' · ' order by fl.n) as descripciones
  from public.factura_lineas fl where fl.factura_id = f.id
) ln on true;

-- -----------------------------------------------------------------------------
-- 6. Bitácora de la migración
-- -----------------------------------------------------------------------------
do $$
begin
  perform interno.registrar('Cobro de facturas', 'esquema', '20261212180000',
    'F11: marcar y quitar pagada en Facturación',
    jsonb_build_object('items', jsonb_build_array('cobrada_el', 'marcar_facturas_cobradas', 'quitar_cobro_facturas')));
end $$;

commit;
