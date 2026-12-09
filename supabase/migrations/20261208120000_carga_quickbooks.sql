-- =============================================================================
-- ITUSA Sistema Financiero · Migración 012 · Carga de facturas y notas de crédito desde QuickBooks (HU-04.6)
-- Diseño: documentacion/planes/HU-carga-quickbooks-micro-plan.md y documentacion/03-modelo-datos.md
--
-- Contenido:
--   · lotes: columnas nuevas (fuente, hash del archivo, periodo del reporte, conteos y montos).
--   · Tablas nuevas: notas_credito, nota_credito_lineas, servicio_alias y lote_documentos.
--   · RPC contabilizar_lote_facturas y revertir_lote (más sus ayudas internas).
--   · Vistas nuevas: v_lotes, v_lote_documentos, v_notas_credito y v_documentos_quickbooks.
--   · Vistas reemplazadas con las MISMAS columnas: v_resultado_mes (006) y las vistas
--     v_reporte_servicios_mes, v_reporte_segmentos_mes, v_reporte_clientes_mes y
--     v_reporte_contratos_mes (008): las notas de crédito restan ingresos.
--
-- GATE 1 (Gianmarco, aprobado con las recomendaciones del plan):
--   D-QB1 · Lo importado usa origen = 'carga' (valor existente) y el lote se marca con lotes.fuente = 'quickbooks'.
--           Así las 4 RPC de facturación siguen rechazándolo con FACTURA_DE_LOTE sin tocarlas.
--   D-QB2 · La nota de crédito es un documento propio (notas_credito y nota_credito_lineas, montos en positivo).
--   D-QB3 · servicio_alias: correspondencias Product/Service de QuickBooks → código de servicio de SiFi.
--   D-QB4 · lote_documentos guarda qué hizo cada lote con cada documento, con la foto «antes» de lo actualizado,
--           para poder revertir exactamente.
--   D-QB5 · Reemplazo de 5 vistas con las mismas columnas (el front de Reportes y Cierre no cambia).
--   D-QB6 · Función nueva interno.exigir_mes_abierto_nota_linea(); notas_credito usa el trigger existente
--           interno.exigir_mes_abierto() sin modificarlo.
--   D-QB7 · El analista crea alias de cliente y de servicio a través de la RPC de carga (con bitácora).
--   D-QB8 · Actualizar una factura histórica la pasa a origen = 'carga'; v_cuadre_migracion mostrará diferencias.
--   Ajuste 1 · Sin lote vacío: si tras revalidar en el servidor no hay nada que crear ni actualizar,
--              contabilizar_lote_facturas falla con CARGA_SIN_CAMBIOS y no crea el lote.
--   Ajuste 2 · Facturas faltantes (solo lectura): v_documentos_quickbooks lista las facturas y notas importadas de
--              QuickBooks que siguen vigentes (lote de fuente quickbooks no revertido). El dominio las compara con el
--              archivo para advertir de las que ya no vienen. No anula nada.
--
-- Cambios sobre el plan, para que los revise quien integra los chunks:
--   · Error nuevo LOTE_CON_NOTAS (revertir): una nota de otro lote tiene como factura de origen una factura creada
--     por el lote que se revierte; borrarla violaría la FK.
--   · v_lotes.bloqueo_reversion agrega 'tipo_no_soportado' (lotes de egresos o tickets) y 'notas'.
--   · Errores de alias de cliente inexistente o unificado: CARGA_CLIENTE_INVALIDO con detail 'ALIAS:<alias>|no_existe'
--     o 'ALIAS:<alias>|unificado:<destino>'.
--   · interno.bloqueo_reversion_lote() es la única fuente del bloqueo: la usan v_lotes y revertir_lote (QB-27).
--
-- Reversible: SÍ, con supabase/rollback/20261208120000_carga_quickbooks.down.sql (aborta con
--             CARGAS_QUICKBOOKS_EXISTEN si hay notas de crédito o documentos de lote).
-- Destructiva: NO (crea objetos, agrega columnas con valor por defecto y reemplaza vistas sin cambiar columnas).
--              El rollback pierde servicio_alias y los conteos de lotes.
-- Dependencias: 001 a 011 (facturas, factura_lineas, clientes, cliente_alias, servicios, contratos, proyectos,
--               lotes, periodos, egresos, tickets, excedentes_facturados, interno.registrar, interno.tiene_rol,
--               interno.usuario_activo, interno.hoy, interno.mes_cerrado, interno.exigir_mes_abierto,
--               interno.bitacora_maestro, interno.a_numero, interno.a_fecha, v_periodos).
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. lotes: columnas nuevas (todas con valor por defecto o nulas: no rompen filas ni código existente)
-- -----------------------------------------------------------------------------
alter table public.lotes
  add column fuente                text,
  add column archivo_hash          text,
  add column periodo_reporte       text,
  add column facturas_creadas      integer not null default 0 check (facturas_creadas >= 0),
  add column facturas_actualizadas integer not null default 0 check (facturas_actualizadas >= 0),
  add column notas_creadas         integer not null default 0 check (notas_creadas >= 0),
  add column notas_actualizadas    integer not null default 0 check (notas_actualizadas >= 0),
  add column omitidas              integer not null default 0 check (omitidas >= 0),
  add column monto_facturas        numeric(14,2) not null default 0,
  add column monto_notas           numeric(14,2) not null default 0;

alter table public.lotes
  add constraint lotes_fuente_valida check (fuente in ('quickbooks')),
  add constraint lotes_fuente_tipo check (fuente is null or tipo = 'facturas'),
  add constraint lotes_hash_formato check (archivo_hash ~ '^[0-9a-f]{64}$');

-- -----------------------------------------------------------------------------
-- 2. notas_credito (cabecera) y nota_credito_lineas
-- -----------------------------------------------------------------------------
create table public.notas_credito (
  id              bigint generated always as identity primary key,
  num             integer not null check (num > 0),
  fecha           date not null,
  mes             date generated always as (date_trunc('month', fecha::timestamp)::date) stored,
  cliente_id      bigint not null references public.clientes (id),
  -- Factura de origen, opcional. La RPC valida que sea del mismo cliente efectivo y esté emitida.
  factura_id      bigint references public.facturas (id),
  origen          text not null default 'carga' check (origen in ('sistema', 'carga')),
  lote_id         bigint references public.lotes (id),
  registrado_por  uuid references public.perfiles (id),
  creado_en       timestamptz not null default now(),
  constraint notas_credito_num_unico unique (num),
  check ((origen = 'carga') = (lote_id is not null))
);
create index notas_credito_mes_idx     on public.notas_credito (mes);
create index notas_credito_cliente_idx on public.notas_credito (cliente_id, fecha);
create index notas_credito_factura_idx on public.notas_credito (factura_id) where factura_id is not null;
create index notas_credito_lote_idx    on public.notas_credito (lote_id) where lote_id is not null;

create table public.nota_credito_lineas (
  id               bigint generated always as identity primary key,
  nota_credito_id  bigint not null references public.notas_credito (id) on delete cascade,
  n                smallint not null check (n > 0),
  servicio_codigo  text not null references public.servicios (codigo),
  descripcion      text not null,
  -- Valores absolutos: la nota se guarda en positivo y las vistas la restan.
  cantidad         numeric(10,2) not null check (cantidad > 0),
  precio           numeric(12,2) not null check (precio >= 0),
  subtotal         numeric(12,2) generated always as (round(cantidad * precio, 2)) stored,
  unique (nota_credito_id, n)
);
create index nota_credito_lineas_servicio_idx on public.nota_credito_lineas (servicio_codigo);

-- Mes cerrado en las líneas de una nota: toma el mes de su cabecera (como la rama factura_lineas del trigger
-- genérico, que no se toca: D-QB6). Mismo mensaje y errcode que interno.exigir_mes_abierto.
create function interno.exigir_mes_abierto_nota_linea() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_mes_old date;
  v_mes_new date;
begin
  if tg_op <> 'INSERT' then
    select n.mes into v_mes_old from public.notas_credito n where n.id = old.nota_credito_id;
  end if;
  if tg_op <> 'DELETE' then
    select n.mes into v_mes_new from public.notas_credito n where n.id = new.nota_credito_id;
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
revoke all on function interno.exigir_mes_abierto_nota_linea() from public, anon, authenticated;

-- La cabecera usa el trigger genérico: cae en su rama por fecha.
create trigger notas_credito_mes_abierto before insert or update or delete on public.notas_credito
  for each row execute function interno.exigir_mes_abierto();
create trigger nota_credito_lineas_mes_abierto before insert or update or delete on public.nota_credito_lineas
  for each row execute function interno.exigir_mes_abierto_nota_linea();

-- -----------------------------------------------------------------------------
-- 3. servicio_alias (mismo patrón que cliente_alias)
-- -----------------------------------------------------------------------------
create table public.servicio_alias (
  id               bigint generated always as identity primary key,
  alias            text not null check (length(btrim(alias)) > 0),
  alias_norm       text generated always as (interno.normalizar(alias)) stored,
  servicio_codigo  text not null references public.servicios (codigo) on delete cascade,
  creado_en        timestamptz not null default now(),
  constraint servicio_alias_unico unique (alias_norm)
);
create index servicio_alias_servicio_idx on public.servicio_alias (servicio_codigo);

create trigger servicio_alias_bitacora after insert or update or delete on public.servicio_alias
  for each row execute function interno.bitacora_maestro('alias de servicio', 'alias');

-- -----------------------------------------------------------------------------
-- 4. lote_documentos: qué hizo cada lote con cada documento
-- -----------------------------------------------------------------------------
-- documento_id es polimórfico (facturas o notas_credito): no se declara FK, la integridad la garantiza la RPC (R7).
-- Lo omitido no se guarda: solo cuenta en lotes.omitidas.
create table public.lote_documentos (
  id            bigint generated always as identity primary key,
  lote_id       bigint not null references public.lotes (id),
  tipo          text not null check (tipo in ('factura', 'nota_credito')),
  num           integer not null,
  documento_id  bigint not null,
  accion        text not null check (accion in ('crear', 'actualizar')),
  -- Foto del documento antes de actualizarlo: {cabecera: {...}, lineas: [{n, servicio_codigo, descripcion, cantidad, precio}]}
  antes         jsonb,
  total         numeric(12,2) not null,
  constraint lote_documentos_unico unique (lote_id, tipo, num),
  check ((accion = 'actualizar') = (antes is not null))
);
create index lote_documentos_lote_idx on public.lote_documentos (lote_id);
create index lote_documentos_doc_idx  on public.lote_documentos (tipo, documento_id);

-- -----------------------------------------------------------------------------
-- 5. Permisos y RLS de las tablas nuevas
-- -----------------------------------------------------------------------------
revoke all on public.notas_credito, public.nota_credito_lineas, public.servicio_alias, public.lote_documentos
  from anon, authenticated;
revoke all on sequence public.notas_credito_id_seq, public.nota_credito_lineas_id_seq,
                       public.servicio_alias_id_seq, public.lote_documentos_id_seq
  from anon, authenticated;

grant select on public.notas_credito, public.nota_credito_lineas, public.lote_documentos to authenticated;
-- servicio_alias: lo escribe el rol maestros (corregir un alias mal elegido); la RPC de carga lo escribe como definer.
grant select, delete on public.servicio_alias to authenticated;
grant insert (alias, servicio_codigo), update (servicio_codigo) on public.servicio_alias to authenticated;

alter table public.notas_credito       enable row level security;
alter table public.nota_credito_lineas enable row level security;
alter table public.servicio_alias      enable row level security;
alter table public.lote_documentos     enable row level security;

create policy notas_credito_leer       on public.notas_credito       for select to authenticated using (interno.usuario_activo());
create policy nota_credito_lineas_leer on public.nota_credito_lineas for select to authenticated using (interno.usuario_activo());
create policy servicio_alias_leer      on public.servicio_alias      for select to authenticated using (interno.usuario_activo());
create policy lote_documentos_leer     on public.lote_documentos     for select to authenticated using (interno.usuario_activo());
create policy servicio_alias_crear     on public.servicio_alias for insert to authenticated
  with check (interno.tiene_rol('maestros'));
create policy servicio_alias_modificar on public.servicio_alias for update to authenticated
  using (interno.tiene_rol('maestros')) with check (interno.tiene_rol('maestros'));
create policy servicio_alias_eliminar  on public.servicio_alias for delete to authenticated
  using (interno.tiene_rol('maestros'));

-- -----------------------------------------------------------------------------
-- 6. Ayudas internas
-- -----------------------------------------------------------------------------

-- Inserta las líneas de una factura o de una nota. Cada elemento trae servicio_codigo, descripcion, cantidad y
-- precio; n sale del elemento (foto de reversión) o, si no lo trae, de su posición. p_recortar quita espacios
-- extremos de la descripción (datos del archivo); la foto se restaura tal cual para que quede idéntica.
create function interno.escribir_lineas_carga(p_tipo text, p_documento_id bigint, p_lineas jsonb, p_recortar boolean)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_tipo = 'factura' then
    insert into public.factura_lineas (factura_id, n, servicio_codigo, descripcion, cantidad, precio)
    select p_documento_id,
           coalesce((e.value ->> 'n')::smallint, e.ordinality::smallint),
           btrim(e.value ->> 'servicio_codigo'),
           case when p_recortar then btrim(e.value ->> 'descripcion') else e.value ->> 'descripcion' end,
           round((e.value ->> 'cantidad')::numeric, 2),
           round((e.value ->> 'precio')::numeric, 2)
    from jsonb_array_elements(p_lineas) with ordinality as e(value, ordinality);
  else
    insert into public.nota_credito_lineas (nota_credito_id, n, servicio_codigo, descripcion, cantidad, precio)
    select p_documento_id,
           coalesce((e.value ->> 'n')::smallint, e.ordinality::smallint),
           btrim(e.value ->> 'servicio_codigo'),
           case when p_recortar then btrim(e.value ->> 'descripcion') else e.value ->> 'descripcion' end,
           round((e.value ->> 'cantidad')::numeric, 2),
           round((e.value ->> 'precio')::numeric, 2)
    from jsonb_array_elements(p_lineas) with ordinality as e(value, ordinality);
  end if;
end;
$$;
revoke all on function interno.escribir_lineas_carga(text, bigint, jsonb, boolean) from public, anon, authenticated;

-- Por qué no se puede revertir un lote. Devuelve SIEMPRE una fila: (null, null) si se puede. Un solo lugar para
-- v_lotes (lo que ve el usuario) y revertir_lote (el error que da la RPC), en el mismo orden:
--   tipo_no_soportado, no_contabilizado, superado, mes_cerrado, egresos, tickets, notas.
-- Es de quien la llama (security invoker): v_lotes la ejecuta con el RLS del usuario.
create function interno.bloqueo_reversion_lote(p_lote bigint)
returns table (bloqueo text, detalle text)
language plpgsql stable
set search_path = ''
as $$
declare
  v_l     public.lotes;
  v_texto text;
begin
  select * into v_l from public.lotes l where l.id = p_lote;
  if not found then
    return query select null::text, null::text;
    return;
  end if;
  if v_l.tipo <> 'facturas' then
    return query select 'tipo_no_soportado'::text, v_l.tipo;
    return;
  end if;
  if v_l.estado <> 'contabilizado' then
    return query select 'no_contabilizado'::text, v_l.estado;
    return;
  end if;

  -- Superado: otra carga lo actualizó después, o el documento ya no existe.
  select string_agg(x.etiqueta, ', ' order by x.etiqueta) into v_texto
  from (
    select (case ld.tipo when 'factura' then 'F:' else 'NC:' end) || ld.num
           || ' (' || coalesce(l2.codigo, case when coalesce(f.id, n.id) is null then 'no existe' else 'sin lote' end) || ')' as etiqueta
    from public.lote_documentos ld
    left join public.facturas f on ld.tipo = 'factura' and f.id = ld.documento_id
    left join public.notas_credito n on ld.tipo = 'nota_credito' and n.id = ld.documento_id
    left join public.lotes l2 on l2.id = coalesce(f.lote_id, n.lote_id)
    where ld.lote_id = p_lote
      and (coalesce(f.id, n.id) is null or coalesce(f.lote_id, n.lote_id) is distinct from p_lote)
  ) x;
  if v_texto is not null then
    return query select 'superado'::text, v_texto;
    return;
  end if;

  -- Mes cerrado: el mes actual de cada documento y, en las actualizaciones, el mes de la foto «antes».
  select string_agg(m.ym, ',' order by m.ym) into v_texto
  from (
    select distinct to_char(t.mes, 'YYYY-MM') as ym
    from (
      select coalesce(f.mes, n.mes) as mes
      from public.lote_documentos ld
      left join public.facturas f on ld.tipo = 'factura' and f.id = ld.documento_id
      left join public.notas_credito n on ld.tipo = 'nota_credito' and n.id = ld.documento_id
      where ld.lote_id = p_lote
      union
      select date_trunc('month', ((ld.antes -> 'cabecera' ->> 'fecha')::date)::timestamp)::date
      from public.lote_documentos ld
      where ld.lote_id = p_lote and ld.accion = 'actualizar'
    ) t
    where t.mes is not null
      and exists (select 1 from public.periodos p where p.mes = t.mes and p.estado = 'cerrado')
  ) m;
  if v_texto is not null then
    return query select 'mes_cerrado'::text, v_texto;
    return;
  end if;

  -- Egresos vinculados a líneas de sus facturas (cualquier estado: la FK no distingue).
  select string_agg(e.codigo, ',' order by e.codigo) into v_texto
  from public.egresos e
  join public.factura_lineas fl on fl.id = e.factura_linea_id
  join public.lote_documentos ld on ld.lote_id = p_lote and ld.tipo = 'factura' and ld.documento_id = fl.factura_id;
  if v_texto is not null then
    return query select 'egresos'::text, v_texto;
    return;
  end if;

  select string_agg(t.codigo, ',' order by t.codigo) into v_texto
  from public.tickets t
  join public.factura_lineas fl on fl.id = t.factura_linea_id
  join public.lote_documentos ld on ld.lote_id = p_lote and ld.tipo = 'factura' and ld.documento_id = fl.factura_id;
  if v_texto is not null then
    return query select 'tickets'::text, v_texto;
    return;
  end if;

  -- Notas de otro lote que apuntan a una factura creada por este lote.
  select string_agg('NC:' || n.num, ',' order by n.num) into v_texto
  from public.notas_credito n
  join public.lote_documentos ld on ld.lote_id = p_lote and ld.tipo = 'factura' and ld.accion = 'crear'
                                and ld.documento_id = n.factura_id
  where not exists (
    select 1 from public.lote_documentos x
    where x.lote_id = p_lote and x.tipo = 'nota_credito' and x.accion = 'crear' and x.documento_id = n.id
  );
  if v_texto is not null then
    return query select 'notas'::text, v_texto;
    return;
  end if;

  return query select null::text, null::text;
end;
$$;
revoke all on function interno.bloqueo_reversion_lote(bigint) from public, anon;
grant execute on function interno.bloqueo_reversion_lote(bigint) to authenticated;

-- -----------------------------------------------------------------------------
-- 7. RPC contabilizar_lote_facturas
-- -----------------------------------------------------------------------------
-- p_lote:       {archivo, hash, periodo_reporte, base, filas, rechazadas}
-- p_documentos: [{tipo 'factura'|'nota_credito', num, accion 'crear'|'actualizar', fecha, cliente_id, contrato_id,
--                 proyecto_id, factura_origen_num, lineas: [{servicio_codigo, descripcion, cantidad, precio, monto}]}]
--               En las notas, cantidad, precio y monto llegan en positivo.
-- p_alias:      {clientes: [{alias, cliente_id}], servicios: [{alias, servicio_codigo}]}
-- Todo en una transacción. El detail de los errores de documento es 'F:<num>' o 'NC:<num>' (más '|extra').
create function public.contabilizar_lote_facturas(p_lote jsonb, p_documentos jsonb, p_alias jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_usuario     uuid := auth.uid();
  v_hoy         date := interno.hoy();
  v_alias       jsonb := coalesce(nullif(p_alias, 'null'::jsonb), '{}'::jsonb);
  v_alias_cli   jsonb;
  v_alias_srv   jsonb;
  v_archivo     text;
  v_hash        text;
  v_filas       integer;
  v_rechazadas  integer;
  v_n_docs      integer;
  v_n_lineas    integer;
  v_elem        jsonb;
  v_linea       jsonb;
  v_ord         integer;
  v_nl          integer;
  v_etq         text;
  v_tipo        text;
  v_accion      text;
  v_num         integer;
  v_fecha       date;
  v_cliente     public.clientes;
  v_cliente_id  bigint;
  v_destino     text;
  v_contrato    public.contratos;
  v_proyecto    public.proyectos;
  v_contrato_id bigint;
  v_proyecto_id bigint;
  v_origen_num  integer;
  v_origen_id   bigint;
  v_origen_cli  bigint;
  v_origen_est  text;
  v_serv        public.servicios;
  v_codigo      text;
  v_desc        text;
  v_cant        numeric;
  v_precio      numeric;
  v_monto       numeric;
  v_total       numeric;
  v_total_antes numeric;
  v_existe      boolean;
  v_ex_id       bigint;
  v_ex_fecha    date;
  v_ex_cliente  bigint;
  v_ex_estado   text;
  v_egresos     integer;
  v_tickets     integer;
  v_excedentes  integer;
  v_identico    boolean;
  v_disp        text[];
  v_n_crear_f   integer := 0;
  v_n_act_f     integer := 0;
  v_n_crear_n   integer := 0;
  v_n_act_n     integer := 0;
  v_n_omitidas  integer := 0;
  v_monto_f     numeric := 0;
  v_monto_n     numeric := 0;
  v_nums_crear_f integer[] := '{}';
  v_nums_act_f   integer[] := '{}';
  v_nums_crear_n integer[] := '{}';
  v_nums_act_n   integer[] := '{}';
  v_alias_txt   text;
  v_alias_cli_id bigint;
  v_alias_srv_cod text;
  v_lote_id     bigint;
  v_codigo_lote text;
  v_f           public.facturas;
  v_nc          public.notas_credito;
  v_doc_id      bigint;
  v_antes       jsonb;
  v_lineas_antes jsonb;
  v_sin_lineas  boolean;
  v_ref_contrato bigint;
  v_ref_proyecto bigint;
  v_desde       date;
  v_hasta       date;
  v_cliente_antes text;
  v_cliente_ahora text;
begin
  -- 1. Rol y forma del lote
  if not interno.tiene_rol('analista') then
    raise exception 'SIN_PERMISO' using errcode = 'P0001';
  end if;
  if p_lote is null or jsonb_typeof(p_lote) <> 'object'
     or p_documentos is null or jsonb_typeof(p_documentos) <> 'array'
     or jsonb_typeof(v_alias) <> 'object' then
    raise exception 'CARGA_DATOS_INVALIDOS' using errcode = 'P0001';
  end if;
  v_alias_cli := coalesce(nullif(v_alias -> 'clientes', 'null'::jsonb), '[]'::jsonb);
  v_alias_srv := coalesce(nullif(v_alias -> 'servicios', 'null'::jsonb), '[]'::jsonb);
  if jsonb_typeof(v_alias_cli) <> 'array' or jsonb_typeof(v_alias_srv) <> 'array' then
    raise exception 'CARGA_DATOS_INVALIDOS' using errcode = 'P0001', detail = 'alias';
  end if;

  v_archivo := btrim(coalesce(p_lote ->> 'archivo', ''));
  v_hash := p_lote ->> 'hash';
  v_n_docs := jsonb_array_length(p_documentos);
  v_filas := case when not (p_lote ? 'filas') then v_n_docs
                  when interno.a_numero(p_lote ->> 'filas') between 0 and 100000000
                  then interno.a_numero(p_lote ->> 'filas')::integer end;
  v_rechazadas := case when not (p_lote ? 'rechazadas') then 0
                       when interno.a_numero(p_lote ->> 'rechazadas') between 0 and 100000000
                       then interno.a_numero(p_lote ->> 'rechazadas')::integer end;
  if v_archivo = '' or v_hash is null or v_hash !~ '^[0-9a-f]{64}$'
     or v_filas is null or v_rechazadas is null then
    raise exception 'CARGA_DATOS_INVALIDOS' using errcode = 'P0001';
  end if;
  if p_lote ->> 'base' is distinct from 'accrual' then
    raise exception 'CARGA_BASE_NO_ACCRUAL' using errcode = 'P0001';
  end if;
  if v_n_docs = 0 then
    raise exception 'CARGA_SIN_DOCUMENTOS' using errcode = 'P0001';
  end if;
  select coalesce(sum(case when jsonb_typeof(e.value -> 'lineas') = 'array' then jsonb_array_length(e.value -> 'lineas') else 0 end), 0)
    into v_n_lineas
    from jsonb_array_elements(p_documentos) e;
  if v_n_docs > 5000 or v_n_lineas > 10000 then
    raise exception 'CARGA_DEMASIADOS_DOCUMENTOS' using errcode = 'P0001', detail = v_n_docs || '|' || v_n_lineas;
  end if;

  -- 2. Mismo bloqueo que cerrar_mes (H-C2): no se cuela una nota en un mes que se está cerrando.
  lock table public.periodos in row exclusive mode;

  -- 3. Alias (antes que los documentos)
  for v_elem in select e.value from jsonb_array_elements(v_alias_cli) e loop
    v_alias_txt := btrim(coalesce(v_elem ->> 'alias', ''));
    v_cliente_id := case when interno.a_numero(v_elem ->> 'cliente_id') between 1 and 999999999999999
                      then interno.a_numero(v_elem ->> 'cliente_id')::bigint end;
    select * into v_cliente from public.clientes c where c.id = v_cliente_id;
    if v_alias_txt = '' or not found then
      raise exception 'CARGA_CLIENTE_INVALIDO' using errcode = 'P0001', detail = 'ALIAS:' || v_alias_txt || '|no_existe';
    end if;
    if v_cliente.unificado_en is not null then
      select c.nombre into v_destino from public.clientes c where c.id = v_cliente.unificado_en;
      raise exception 'CARGA_CLIENTE_INVALIDO' using errcode = 'P0001',
        detail = 'ALIAS:' || v_alias_txt || '|unificado:' || v_destino;
    end if;
    select ca.cliente_id into v_alias_cli_id from public.cliente_alias ca where ca.alias_norm = interno.normalizar(v_alias_txt);
    if found then
      if v_alias_cli_id <> v_cliente.id then
        raise exception 'CARGA_ALIAS_OTRO_CLIENTE' using errcode = 'P0001', detail = v_alias_txt;
      end if;
    else
      -- El trigger cliente_alias_validar lanza ALIAS_ES_OTRO_CLIENTE si el alias es el nombre de otro cliente.
      insert into public.cliente_alias (cliente_id, alias) values (v_cliente.id, v_alias_txt);
    end if;
  end loop;

  for v_elem in select e.value from jsonb_array_elements(v_alias_srv) e loop
    v_alias_txt := btrim(coalesce(v_elem ->> 'alias', ''));
    v_alias_srv_cod := nullif(btrim(coalesce(v_elem ->> 'servicio_codigo', '')), '');
    if v_alias_txt = ''
       or not exists (select 1 from public.servicios s where s.codigo = v_alias_srv_cod)
       or exists (select 1 from public.servicios s where interno.normalizar(s.codigo) = interno.normalizar(v_alias_txt)) then
      raise exception 'CARGA_ALIAS_SERVICIO_INVALIDO' using errcode = 'P0001', detail = v_alias_txt;
    end if;
    select sa.servicio_codigo into v_codigo from public.servicio_alias sa where sa.alias_norm = interno.normalizar(v_alias_txt);
    if found then
      if v_codigo <> v_alias_srv_cod then
        raise exception 'CARGA_ALIAS_SERVICIO_INVALIDO' using errcode = 'P0001', detail = v_alias_txt;
      end if;
    else
      insert into public.servicio_alias (alias, servicio_codigo) values (v_alias_txt, v_alias_srv_cod);
    end if;
  end loop;

  -- 4a. Forma de cada documento, repetidos y números en los dos tipos dentro del lote
  for v_elem, v_ord in select e.value, e.ordinality::integer from jsonb_array_elements(p_documentos) with ordinality as e(value, ordinality) loop
    v_num := case when jsonb_typeof(v_elem) = 'object'
                   and interno.a_numero(v_elem ->> 'num') = trunc(interno.a_numero(v_elem ->> 'num'))
                   and interno.a_numero(v_elem ->> 'num') between 1 and 999999999
                  then interno.a_numero(v_elem ->> 'num')::integer end;
    v_sin_lineas := case when jsonb_typeof(v_elem -> 'lineas') = 'array'
                         then jsonb_array_length(v_elem -> 'lineas') = 0 else true end;
    if jsonb_typeof(v_elem) <> 'object'
       or coalesce(v_elem ->> 'tipo', '') not in ('factura', 'nota_credito')
       or coalesce(v_elem ->> 'accion', '') not in ('crear', 'actualizar')
       or v_num is null
       or v_sin_lineas then
      raise exception 'CARGA_DOC_INVALIDO' using errcode = 'P0001',
        detail = case when v_num is not null and jsonb_typeof(v_elem) = 'object' and v_elem ->> 'tipo' in ('factura', 'nota_credito')
                      then (case v_elem ->> 'tipo' when 'factura' then 'F:' else 'NC:' end) || v_num
                      else '#' || v_ord end;
    end if;
  end loop;

  select (case x.tipo when 'factura' then 'F:' else 'NC:' end) || x.num into v_etq
  from (
    select d.ord, d.tipo, d.num, count(*) over (partition by d.tipo, d.num) as veces
    from (
      select e.ordinality as ord, e.value ->> 'tipo' as tipo, (e.value ->> 'num')::numeric::integer as num
      from jsonb_array_elements(p_documentos) with ordinality as e(value, ordinality)
    ) d
  ) x
  where x.veces > 1
  order by x.ord
  limit 1;
  if v_etq is not null then
    raise exception 'CARGA_DOC_REPETIDO' using errcode = 'P0001', detail = v_etq;
  end if;

  select (case x.tipo when 'factura' then 'F:' else 'NC:' end) || x.num into v_etq
  from (
    select d.ord, d.tipo, d.num,
           min(d.tipo) over (partition by d.num) as tipo_min, max(d.tipo) over (partition by d.num) as tipo_max
    from (
      select e.ordinality as ord, e.value ->> 'tipo' as tipo, (e.value ->> 'num')::numeric::integer as num
      from jsonb_array_elements(p_documentos) with ordinality as e(value, ordinality)
    ) d
  ) x
  where x.tipo_min <> x.tipo_max
  order by x.ord
  limit 1;
  if v_etq is not null then
    raise exception 'CARGA_NUM_EN_OTRO_TIPO' using errcode = 'P0001', detail = v_etq;
  end if;

  -- 4b. Validación por documento, en el orden recibido. Nada se escribe todavía (salvo los alias).
  v_disp := array_fill(''::text, array[v_n_docs]);
  for v_elem, v_ord in select e.value, e.ordinality::integer from jsonb_array_elements(p_documentos) with ordinality as e(value, ordinality) loop
    v_tipo := v_elem ->> 'tipo';
    v_accion := v_elem ->> 'accion';
    v_num := (v_elem ->> 'num')::numeric::integer;
    v_etq := (case v_tipo when 'factura' then 'F:' else 'NC:' end) || v_num;

    -- Lo que ya existe con ese número (se bloquea la fila hasta el final de la transacción)
    v_existe := false; v_ex_id := null; v_ex_fecha := null; v_ex_cliente := null; v_ex_estado := null;
    if v_tipo = 'factura' then
      select f.id, f.fecha, f.cliente_id, f.estado into v_ex_id, v_ex_fecha, v_ex_cliente, v_ex_estado
        from public.facturas f where f.num = v_num for update;
      v_existe := found;
      if exists (select 1 from public.notas_credito n where n.num = v_num) then
        raise exception 'CARGA_NUM_EN_OTRO_TIPO' using errcode = 'P0001', detail = v_etq;
      end if;
    else
      select n.id, n.fecha, n.cliente_id, 'emitida' into v_ex_id, v_ex_fecha, v_ex_cliente, v_ex_estado
        from public.notas_credito n where n.num = v_num for update;
      v_existe := found;
      if exists (select 1 from public.facturas f where f.num = v_num) then
        raise exception 'CARGA_NUM_EN_OTRO_TIPO' using errcode = 'P0001', detail = v_etq;
      end if;
    end if;

    -- Fecha y mes
    v_fecha := interno.a_fecha(v_elem ->> 'fecha');
    if v_fecha is null then
      raise exception 'CARGA_FECHA_INVALIDA' using errcode = 'P0001', detail = v_etq;
    end if;
    if v_fecha > v_hoy then
      raise exception 'CARGA_FECHA_FUTURA' using errcode = 'P0001', detail = v_etq;
    end if;
    if interno.mes_cerrado(v_fecha) then
      raise exception 'CARGA_MES_CERRADO' using errcode = 'P0001', detail = v_etq || '|' || to_char(v_fecha, 'YYYY-MM');
    end if;
    if v_accion = 'actualizar' and v_existe and interno.mes_cerrado(v_ex_fecha) then
      raise exception 'CARGA_MES_CERRADO' using errcode = 'P0001', detail = v_etq || '|' || to_char(v_ex_fecha, 'YYYY-MM');
    end if;

    -- Cliente
    v_cliente_id := case when interno.a_numero(v_elem ->> 'cliente_id') between 1 and 999999999999999
                      then interno.a_numero(v_elem ->> 'cliente_id')::bigint end;
    select * into v_cliente from public.clientes c where c.id = v_cliente_id;
    if not found then
      raise exception 'CARGA_CLIENTE_INVALIDO' using errcode = 'P0001', detail = v_etq || '|no_existe';
    end if;
    if v_cliente.unificado_en is not null then
      select c.nombre into v_destino from public.clientes c where c.id = v_cliente.unificado_en;
      raise exception 'CARGA_CLIENTE_INVALIDO' using errcode = 'P0001', detail = v_etq || '|unificado:' || v_destino;
    end if;
    if v_cliente.estado <> 'activo' then
      raise exception 'CARGA_CLIENTE_INVALIDO' using errcode = 'P0001', detail = v_etq || '|inactivo';
    end if;

    if v_tipo = 'factura' then
      -- Referencia opcional (mismas reglas de leer_factura_datos con p_emitir = true)
      v_contrato_id := case when interno.a_numero(v_elem ->> 'contrato_id') between 1 and 999999999999999
                         then interno.a_numero(v_elem ->> 'contrato_id')::bigint end;
      v_proyecto_id := case when interno.a_numero(v_elem ->> 'proyecto_id') between 1 and 999999999999999
                         then interno.a_numero(v_elem ->> 'proyecto_id')::bigint end;
      if v_contrato_id is not null and v_proyecto_id is not null then
        raise exception 'CARGA_REFERENCIA_INVALIDA' using errcode = 'P0001', detail = v_etq || '|doble';
      end if;
      if v_contrato_id is not null then
        select * into v_contrato from public.contratos k where k.id = v_contrato_id;
        if not found or v_contrato.cliente_id <> v_cliente.id then
          raise exception 'CARGA_REFERENCIA_INVALIDA' using errcode = 'P0001',
            detail = v_etq || '|otro_cliente:' || coalesce(v_contrato.codigo, 'CTR-' || lpad(v_contrato_id::text, 3, '0'));
        end if;
        if v_contrato.inicio > v_fecha or (v_contrato.fin is not null and v_contrato.fin < v_fecha) then
          raise exception 'CARGA_REFERENCIA_INVALIDA' using errcode = 'P0001',
            detail = v_etq || '|contrato_no_vigente:' || v_contrato.codigo;
        end if;
      end if;
      if v_proyecto_id is not null then
        select * into v_proyecto from public.proyectos p where p.id = v_proyecto_id;
        if not found or v_proyecto.cliente_id <> v_cliente.id then
          raise exception 'CARGA_REFERENCIA_INVALIDA' using errcode = 'P0001',
            detail = v_etq || '|otro_cliente:' || coalesce(v_proyecto.codigo, 'PRY-' || (1000 + v_proyecto_id)::text);
        end if;
        if v_proyecto.estado = 'cerrado' then
          raise exception 'CARGA_REFERENCIA_INVALIDA' using errcode = 'P0001',
            detail = v_etq || '|proyecto_cerrado:' || v_proyecto.codigo;
        end if;
      end if;
    else
      -- Factura de origen de la nota (opcional): del mismo cliente efectivo y emitida. Puede ser una factura que
      -- este mismo lote crea.
      v_origen_num := case when interno.a_numero(v_elem ->> 'factura_origen_num') between 1 and 999999999
                        then interno.a_numero(v_elem ->> 'factura_origen_num')::integer end;
      if v_origen_num is not null then
        select f.id, coalesce(c.unificado_en, c.id), f.estado into v_origen_id, v_origen_cli, v_origen_est
          from public.facturas f join public.clientes c on c.id = f.cliente_id
         where f.num = v_origen_num;
        if not found then
          select coalesce(c.unificado_en, c.id), 'emitida' into v_origen_cli, v_origen_est
            from jsonb_array_elements(p_documentos) e
            join public.clientes c on c.id = case when interno.a_numero(e.value ->> 'cliente_id') between 1 and 999999999999999
                                                  then interno.a_numero(e.value ->> 'cliente_id')::bigint end
           where e.value ->> 'tipo' = 'factura' and e.value ->> 'accion' = 'crear'
             and interno.a_numero(e.value ->> 'num') = v_origen_num
           limit 1;
          if not found then
            raise exception 'CARGA_FACTURA_ORIGEN_INVALIDA' using errcode = 'P0001', detail = v_etq || '|no_existe';
          end if;
        end if;
        if v_origen_cli <> v_cliente.id then
          raise exception 'CARGA_FACTURA_ORIGEN_INVALIDA' using errcode = 'P0001', detail = v_etq || '|otro_cliente';
        end if;
        if v_origen_est <> 'emitida' then
          raise exception 'CARGA_FACTURA_ORIGEN_INVALIDA' using errcode = 'P0001', detail = v_etq || '|no_emitida';
        end if;
      end if;
    end if;

    -- Líneas
    v_total := 0;
    for v_linea, v_nl in select e.value, e.ordinality::integer from jsonb_array_elements(v_elem -> 'lineas') with ordinality as e(value, ordinality) loop
      v_codigo := coalesce(btrim(v_linea ->> 'servicio_codigo'), '');
      select * into v_serv from public.servicios s where s.codigo = v_codigo;
      if not found then
        raise exception 'CARGA_SERVICIO_INVALIDO' using errcode = 'P0001', detail = v_etq || '|' || v_nl || '|' || v_codigo || '|no_existe';
      end if;
      if not v_serv.activo then
        raise exception 'CARGA_SERVICIO_INVALIDO' using errcode = 'P0001', detail = v_etq || '|' || v_nl || '|' || v_codigo || '|inactivo';
      end if;
      v_desc := btrim(coalesce(v_linea ->> 'descripcion', ''));
      v_cant := round(interno.a_numero(v_linea ->> 'cantidad'), 2);
      v_precio := round(interno.a_numero(v_linea ->> 'precio'), 2);
      v_monto := round(interno.a_numero(v_linea ->> 'monto'), 2);
      if v_desc = ''
         or v_cant is null or v_cant <= 0 or v_cant >= 100000000
         or v_precio is null or v_precio < 0 or v_precio >= 10000000000
         or v_monto is null
         or round(v_cant * v_precio, 2) >= 10000000000
         or round(v_cant * v_precio, 2) <> v_monto then
        raise exception 'CARGA_LINEA_INVALIDA' using errcode = 'P0001', detail = v_etq || '|' || v_nl;
      end if;
      v_total := v_total + round(v_cant * v_precio, 2);
    end loop;
    if v_total <= 0 then
      raise exception 'CARGA_TOTAL_CERO' using errcode = 'P0001', detail = v_etq;
    end if;

    -- Acción contra lo existente
    if v_accion = 'crear' then
      if v_existe then
        raise exception 'CARGA_DOC_YA_EXISTE' using errcode = 'P0001', detail = v_etq;
      end if;
      v_disp[v_ord] := 'crear';
      continue;
    end if;
    if not v_existe then
      raise exception 'CARGA_DOC_NO_EXISTE' using errcode = 'P0001', detail = v_etq;
    end if;
    if v_ex_estado = 'anulada' then
      raise exception 'CARGA_DOC_ANULADO' using errcode = 'P0001', detail = v_etq;
    end if;
    if v_tipo = 'factura' then
      select count(*) into v_egresos from public.egresos e
        join public.factura_lineas fl on fl.id = e.factura_linea_id where fl.factura_id = v_ex_id;
      select count(*) into v_tickets from public.tickets t
        join public.factura_lineas fl on fl.id = t.factura_linea_id where fl.factura_id = v_ex_id;
      select count(*) into v_excedentes from public.excedentes_facturados x where x.factura_id = v_ex_id;
      if v_egresos + v_tickets + v_excedentes > 0 then
        raise exception 'CARGA_DOC_CON_VINCULOS' using errcode = 'P0001',
          detail = format('%s|egresos=%s,tickets=%s,excedentes=%s', v_etq, v_egresos, v_tickets, v_excedentes);
      end if;
    end if;

    -- ¿Idéntico? Misma fecha, cliente y líneas (servicio, cantidad, precio y descripción con los espacios y saltos de
    -- línea colapsados a un espacio y sin espacios en los extremos: así CRLF y espacios finales no dan un falso «cambió»).
    v_identico := v_ex_fecha = v_fecha and v_ex_cliente = v_cliente_id
      and (case v_tipo
             when 'factura' then
               (select coalesce(jsonb_agg(jsonb_build_array(l.servicio_codigo, l.cantidad, l.precio,
                          btrim(regexp_replace(l.descripcion, '\s+', ' ', 'g'))) order by l.n), '[]'::jsonb)
                  from public.factura_lineas l where l.factura_id = v_ex_id)
             else
               (select coalesce(jsonb_agg(jsonb_build_array(l.servicio_codigo, l.cantidad, l.precio,
                          btrim(regexp_replace(l.descripcion, '\s+', ' ', 'g'))) order by l.n), '[]'::jsonb)
                  from public.nota_credito_lineas l where l.nota_credito_id = v_ex_id)
           end)
        = (select coalesce(jsonb_agg(jsonb_build_array(btrim(e.value ->> 'servicio_codigo'),
                      round((e.value ->> 'cantidad')::numeric, 2), round((e.value ->> 'precio')::numeric, 2),
                      btrim(regexp_replace(e.value ->> 'descripcion', '\s+', ' ', 'g'))) order by e.ordinality), '[]'::jsonb)
             from jsonb_array_elements(v_elem -> 'lineas') with ordinality as e(value, ordinality));
    v_disp[v_ord] := case when v_identico then 'omitir' else 'actualizar' end;
  end loop;

  -- Ajuste 1: nada que crear ni actualizar → no se crea el lote
  select count(*) filter (where d = 'crear'), count(*) filter (where d = 'actualizar'), count(*) filter (where d = 'omitir')
    into v_n_crear_f, v_n_act_f, v_n_omitidas
    from unnest(v_disp) as d;
  if v_n_crear_f + v_n_act_f = 0 then
    raise exception 'CARGA_SIN_CAMBIOS' using errcode = 'P0001', detail = v_n_omitidas::text;
  end if;
  v_n_crear_f := 0; v_n_act_f := 0;

  -- 5. Escritura. Primero las facturas y después las notas (una nota puede apuntar a una factura de este lote).
  insert into public.lotes (tipo, archivo, cargado_por, filas, rechazadas, estado, fuente, archivo_hash, periodo_reporte)
  values ('facturas', v_archivo, v_usuario, v_filas, v_rechazadas, 'en_proceso', 'quickbooks', v_hash,
          nullif(btrim(coalesce(p_lote ->> 'periodo_reporte', '')), ''))
  returning id, codigo into v_lote_id, v_codigo_lote;

  for v_elem, v_ord in
    select e.value, e.ordinality::integer from jsonb_array_elements(p_documentos) with ordinality as e(value, ordinality)
    order by (e.value ->> 'tipo' = 'nota_credito'), e.ordinality
  loop
    if v_disp[v_ord] = 'omitir' then
      continue;
    end if;
    v_tipo := v_elem ->> 'tipo';
    v_num := (v_elem ->> 'num')::numeric::integer;
    v_fecha := interno.a_fecha(v_elem ->> 'fecha');
    v_cliente_id := interno.a_numero(v_elem ->> 'cliente_id')::bigint;
    v_contrato_id := case when interno.a_numero(v_elem ->> 'contrato_id') between 1 and 999999999999999
                       then interno.a_numero(v_elem ->> 'contrato_id')::bigint end;
    v_proyecto_id := case when interno.a_numero(v_elem ->> 'proyecto_id') between 1 and 999999999999999
                       then interno.a_numero(v_elem ->> 'proyecto_id')::bigint end;
    select coalesce(sum(round(round(interno.a_numero(e.value ->> 'cantidad'), 2) * round(interno.a_numero(e.value ->> 'precio'), 2), 2)), 0)
      into v_total from jsonb_array_elements(v_elem -> 'lineas') e;
    select c.nombre into v_cliente_ahora from public.clientes c where c.id = v_cliente_id;

    if v_tipo = 'factura' then
      if v_disp[v_ord] = 'crear' then
        insert into public.facturas (num, fecha, cliente_id, contrato_id, proyecto_id, estado, origen, lote_id, registrado_por, emitida_en)
        values (v_num, v_fecha, v_cliente_id, v_contrato_id, v_proyecto_id, 'emitida', 'carga', v_lote_id, v_usuario, now())
        returning id into v_doc_id;
        perform interno.escribir_lineas_carga('factura', v_doc_id, v_elem -> 'lineas', true);
        v_antes := null;
        v_n_crear_f := v_n_crear_f + 1;
        v_nums_crear_f := array_append(v_nums_crear_f, v_num);
      else
        select * into v_f from public.facturas f where f.num = v_num;
        v_doc_id := v_f.id;
        select coalesce(jsonb_agg(jsonb_build_object('n', l.n, 'servicio_codigo', l.servicio_codigo, 'descripcion', l.descripcion,
                                                     'cantidad', l.cantidad, 'precio', l.precio) order by l.n), '[]'::jsonb),
               coalesce(sum(l.subtotal), 0)
          into v_lineas_antes, v_total_antes
          from public.factura_lineas l where l.factura_id = v_doc_id;
        v_antes := jsonb_build_object('cabecera', to_jsonb(v_f) - array['id', 'creado_en', 'mes', 'segmento'],
                                      'lineas', v_lineas_antes);
        select c.nombre into v_cliente_antes from public.clientes c where c.id = v_f.cliente_id;
        -- Referencia: la que llega; si no llega, se conserva solo si el cliente no cambia (la FK compuesta lo exige).
        if v_contrato_id is not null or v_proyecto_id is not null then
          v_ref_contrato := v_contrato_id; v_ref_proyecto := v_proyecto_id;
        elsif v_cliente_id = v_f.cliente_id then
          v_ref_contrato := v_f.contrato_id; v_ref_proyecto := v_f.proyecto_id;
        else
          v_ref_contrato := null; v_ref_proyecto := null;
        end if;
        v_desde := case when v_cliente_id = v_f.cliente_id then v_f.desde end;
        v_hasta := case when v_cliente_id = v_f.cliente_id then v_f.hasta end;
        update public.facturas
           set fecha = v_fecha, cliente_id = v_cliente_id, contrato_id = v_ref_contrato, proyecto_id = v_ref_proyecto,
               desde = v_desde, hasta = v_hasta, estado = 'emitida', origen = 'carga', lote_id = v_lote_id,
               emitida_en = coalesce(v_f.emitida_en, now())
         where id = v_doc_id;
        delete from public.factura_lineas where factura_id = v_doc_id;
        perform interno.escribir_lineas_carga('factura', v_doc_id, v_elem -> 'lineas', true);
        v_n_act_f := v_n_act_f + 1;
        v_nums_act_f := array_append(v_nums_act_f, v_num);
      end if;
      v_monto_f := v_monto_f + v_total;
    else
      v_origen_num := case when interno.a_numero(v_elem ->> 'factura_origen_num') between 1 and 999999999
                        then interno.a_numero(v_elem ->> 'factura_origen_num')::integer end;
      v_origen_id := null;
      if v_origen_num is not null then
        select f.id into v_origen_id from public.facturas f where f.num = v_origen_num;
      end if;
      if v_disp[v_ord] = 'crear' then
        insert into public.notas_credito (num, fecha, cliente_id, factura_id, origen, lote_id, registrado_por)
        values (v_num, v_fecha, v_cliente_id, v_origen_id, 'carga', v_lote_id, v_usuario)
        returning id into v_doc_id;
        perform interno.escribir_lineas_carga('nota_credito', v_doc_id, v_elem -> 'lineas', true);
        v_antes := null;
        v_n_crear_n := v_n_crear_n + 1;
        v_nums_crear_n := array_append(v_nums_crear_n, v_num);
      else
        select * into v_nc from public.notas_credito n where n.num = v_num;
        v_doc_id := v_nc.id;
        select coalesce(jsonb_agg(jsonb_build_object('n', l.n, 'servicio_codigo', l.servicio_codigo, 'descripcion', l.descripcion,
                                                     'cantidad', l.cantidad, 'precio', l.precio) order by l.n), '[]'::jsonb),
               coalesce(sum(l.subtotal), 0)
          into v_lineas_antes, v_total_antes
          from public.nota_credito_lineas l where l.nota_credito_id = v_doc_id;
        v_antes := jsonb_build_object('cabecera', to_jsonb(v_nc) - array['id', 'creado_en', 'mes'],
                                      'lineas', v_lineas_antes);
        select c.nombre into v_cliente_antes from public.clientes c where c.id = v_nc.cliente_id;
        update public.notas_credito
           set fecha = v_fecha, cliente_id = v_cliente_id, factura_id = v_origen_id, origen = 'carga', lote_id = v_lote_id
         where id = v_doc_id;
        delete from public.nota_credito_lineas where nota_credito_id = v_doc_id;
        perform interno.escribir_lineas_carga('nota_credito', v_doc_id, v_elem -> 'lineas', true);
        v_n_act_n := v_n_act_n + 1;
        v_nums_act_n := array_append(v_nums_act_n, v_num);
      end if;
      v_monto_n := v_monto_n + v_total;
    end if;

    insert into public.lote_documentos (lote_id, tipo, num, documento_id, accion, antes, total)
    values (v_lote_id, v_tipo, v_num, v_doc_id, v_disp[v_ord], v_antes, v_total);

    if v_disp[v_ord] = 'actualizar' then
      perform interno.registrar(
        case v_tipo when 'factura' then 'Actualizar factura desde QuickBooks' else 'Actualizar nota de crédito desde QuickBooks' end,
        case v_tipo when 'factura' then 'facturas' else 'notas_credito' end,
        case v_tipo when 'factura' then 'Factura ' else 'Nota de crédito ' end || v_num,
        '«' || v_archivo || '» · ' || v_codigo_lote,
        jsonb_build_object(
          'lote', v_codigo_lote,
          'antes', jsonb_build_object('fecha', v_antes -> 'cabecera' -> 'fecha', 'cliente', v_cliente_antes,
                                      'total', v_total_antes, 'lineas', v_antes -> 'lineas'),
          'despues', jsonb_build_object('fecha', v_fecha, 'cliente', v_cliente_ahora,
                                        'total', v_total, 'lineas', v_elem -> 'lineas')));
    end if;
  end loop;

  select count(*) filter (where d = 'omitir') into v_n_omitidas from unnest(v_disp) as d;

  update public.lotes
     set facturas_creadas = v_n_crear_f, facturas_actualizadas = v_n_act_f,
         notas_creadas = v_n_crear_n, notas_actualizadas = v_n_act_n, omitidas = v_n_omitidas,
         monto_facturas = v_monto_f, monto_notas = v_monto_n, monto = v_monto_f - v_monto_n,
         estado = 'contabilizado'
   where id = v_lote_id;

  -- 6. Bitácora (los alias nuevos la dejan por sus triggers)
  perform interno.registrar(
    'Contabilizar carga', 'lotes', v_codigo_lote,
    '«' || v_archivo || '» · ' || (v_n_crear_f + v_n_act_f + v_n_crear_n + v_n_act_n) || ' documentos · $' || to_char(v_monto_f - v_monto_n, 'FM999999999990.00'),
    jsonb_build_object('hash', v_hash, 'periodo_reporte', p_lote ->> 'periodo_reporte',
                       'facturas_creadas', v_n_crear_f, 'facturas_actualizadas', v_n_act_f,
                       'notas_creadas', v_n_crear_n, 'notas_actualizadas', v_n_act_n, 'omitidas', v_n_omitidas,
                       'monto_facturas', v_monto_f, 'monto_notas', v_monto_n,
                       'nums_facturas_creadas', to_jsonb(v_nums_crear_f), 'nums_facturas_actualizadas', to_jsonb(v_nums_act_f),
                       'nums_notas_creadas', to_jsonb(v_nums_crear_n), 'nums_notas_actualizadas', to_jsonb(v_nums_act_n)));

  return jsonb_build_object('lote_id', v_lote_id, 'codigo', v_codigo_lote,
                            'facturas_creadas', v_n_crear_f, 'facturas_actualizadas', v_n_act_f,
                            'notas_creadas', v_n_crear_n, 'notas_actualizadas', v_n_act_n,
                            'omitidas', v_n_omitidas, 'monto', v_monto_f - v_monto_n);
end;
$$;

-- -----------------------------------------------------------------------------
-- 8. RPC revertir_lote
-- -----------------------------------------------------------------------------
create function public.revertir_lote(p_id bigint, p_motivo text) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_l         public.lotes;
  v_motivo    text := btrim(coalesce(p_motivo, ''));
  v_bloqueo   text;
  v_detalle   text;
  v_ld        public.lote_documentos;
  v_f         public.facturas;
  v_nc        public.notas_credito;
  v_datos     jsonb;
begin
  if not interno.tiene_rol('analista') then
    raise exception 'SIN_PERMISO' using errcode = 'P0001';
  end if;
  if length(v_motivo) < 5 then
    raise exception 'MOTIVO_CORTO' using errcode = 'P0001';
  end if;
  select * into v_l from public.lotes l where l.id = p_id;
  if not found then
    raise exception 'LOTE_NO_EXISTE' using errcode = 'P0001';
  end if;
  if v_l.tipo <> 'facturas' then
    raise exception 'LOTE_TIPO_NO_SOPORTADO' using errcode = 'P0001', detail = v_l.tipo;
  end if;
  if v_l.estado <> 'contabilizado' then
    raise exception 'LOTE_NO_CONTABILIZADO' using errcode = 'P0001', detail = v_l.estado;
  end if;

  lock table public.periodos in row exclusive mode;
  select * into v_l from public.lotes l where l.id = p_id for update;
  if v_l.estado <> 'contabilizado' then
    raise exception 'LOTE_NO_CONTABILIZADO' using errcode = 'P0001', detail = v_l.estado;
  end if;

  select b.bloqueo, b.detalle into v_bloqueo, v_detalle from interno.bloqueo_reversion_lote(p_id) b;
  if v_bloqueo = 'superado' then
    raise exception 'LOTE_SUPERADO' using errcode = 'P0001', detail = v_detalle;
  elsif v_bloqueo = 'mes_cerrado' then
    raise exception 'LOTE_MES_CERRADO' using errcode = 'P0001', detail = v_detalle;
  elsif v_bloqueo = 'egresos' then
    raise exception 'LOTE_CON_EGRESOS' using errcode = 'P0001', detail = v_detalle;
  elsif v_bloqueo = 'tickets' then
    raise exception 'LOTE_CON_TICKETS' using errcode = 'P0001', detail = v_detalle;
  elsif v_bloqueo = 'notas' then
    raise exception 'LOTE_CON_NOTAS' using errcode = 'P0001', detail = v_detalle;
  end if;

  select jsonb_build_object(
           'archivo', v_l.archivo,
           'facturas_creadas', v_l.facturas_creadas, 'facturas_actualizadas', v_l.facturas_actualizadas,
           'notas_creadas', v_l.notas_creadas, 'notas_actualizadas', v_l.notas_actualizadas,
           'nums_facturas_creadas', coalesce(jsonb_agg(ld.num order by ld.num) filter (where ld.tipo = 'factura' and ld.accion = 'crear'), '[]'::jsonb),
           'nums_facturas_actualizadas', coalesce(jsonb_agg(ld.num order by ld.num) filter (where ld.tipo = 'factura' and ld.accion = 'actualizar'), '[]'::jsonb),
           'nums_notas_creadas', coalesce(jsonb_agg(ld.num order by ld.num) filter (where ld.tipo = 'nota_credito' and ld.accion = 'crear'), '[]'::jsonb),
           'nums_notas_actualizadas', coalesce(jsonb_agg(ld.num order by ld.num) filter (where ld.tipo = 'nota_credito' and ld.accion = 'actualizar'), '[]'::jsonb))
    into v_datos
    from public.lote_documentos ld where ld.lote_id = p_id;

  -- Lo creado se borra (las líneas y los excedentes caen en cascada). Primero las notas: pueden apuntar a las facturas.
  delete from public.notas_credito
   where id in (select ld.documento_id from public.lote_documentos ld
                 where ld.lote_id = p_id and ld.tipo = 'nota_credito' and ld.accion = 'crear');
  delete from public.facturas
   where id in (select ld.documento_id from public.lote_documentos ld
                 where ld.lote_id = p_id and ld.tipo = 'factura' and ld.accion = 'crear');

  -- Lo actualizado vuelve a su foto. La cabecera va primero: una histórica recupera su origen antes de reinsertar
  -- sus líneas, porque el trigger D30 admite precio negativo solo en las históricas.
  for v_ld in
    select * from public.lote_documentos ld where ld.lote_id = p_id and ld.accion = 'actualizar' order by ld.id
  loop
    if v_ld.tipo = 'factura' then
      select * into v_f from jsonb_populate_record(null::public.facturas, v_ld.antes -> 'cabecera');
      update public.facturas
         set fecha = v_f.fecha, cliente_id = v_f.cliente_id, contrato_id = v_f.contrato_id, proyecto_id = v_f.proyecto_id,
             desde = v_f.desde, hasta = v_f.hasta, estado = v_f.estado, origen = v_f.origen, lote_id = v_f.lote_id,
             motivo_anulacion = v_f.motivo_anulacion, registrado_por = v_f.registrado_por,
             emitida_en = v_f.emitida_en, anulada_en = v_f.anulada_en
       where id = v_ld.documento_id;
      delete from public.factura_lineas where factura_id = v_ld.documento_id;
      perform interno.escribir_lineas_carga('factura', v_ld.documento_id, v_ld.antes -> 'lineas', false);
    else
      select * into v_nc from jsonb_populate_record(null::public.notas_credito, v_ld.antes -> 'cabecera');
      update public.notas_credito
         set fecha = v_nc.fecha, cliente_id = v_nc.cliente_id, factura_id = v_nc.factura_id, origen = v_nc.origen,
             lote_id = v_nc.lote_id, registrado_por = v_nc.registrado_por
       where id = v_ld.documento_id;
      delete from public.nota_credito_lineas where nota_credito_id = v_ld.documento_id;
      perform interno.escribir_lineas_carga('nota_credito', v_ld.documento_id, v_ld.antes -> 'lineas', false);
    end if;
  end loop;

  update public.lotes
     set estado = 'revertido', revertido_en = now(), revertido_por = auth.uid(), motivo_reversion = v_motivo
   where id = p_id;

  perform interno.registrar('Revertir carga', 'lotes', v_l.codigo, v_motivo, v_datos);
end;
$$;

-- -----------------------------------------------------------------------------
-- 9. Vistas nuevas
-- -----------------------------------------------------------------------------
create view public.v_lotes with (security_invoker = true) as
select l.id, l.codigo, l.tipo, l.archivo, l.cargado_en, l.cargado_por, l.filas, l.rechazadas, l.monto, l.estado,
       l.revertido_en, l.revertido_por, l.motivo_reversion,
       l.fuente, l.archivo_hash, l.periodo_reporte,
       l.facturas_creadas, l.facturas_actualizadas, l.notas_creadas, l.notas_actualizadas, l.omitidas,
       l.monto_facturas, l.monto_notas,
       pc.nombre as cargado_por_nombre,
       pr.nombre as revertido_por_nombre,
       (select count(*) from public.lote_documentos ld where ld.lote_id = l.id)::integer as documentos_n,
       b.bloqueo as bloqueo_reversion,
       b.detalle as bloqueo_detalle
from public.lotes l
left join public.perfiles pc on pc.id = l.cargado_por
left join public.perfiles pr on pr.id = l.revertido_por
cross join lateral interno.bloqueo_reversion_lote(l.id) b
where interno.usuario_activo();

create view public.v_lote_documentos with (security_invoker = true) as
select ld.lote_id, ld.tipo, ld.num, ld.accion, ld.documento_id, ld.total,
       coalesce(f.fecha, n.fecha) as fecha,
       cl.nombre as cliente_nombre,
       (ld.antes -> 'cabecera' ->> 'fecha')::date as fecha_antes,
       ca.nombre as cliente_antes_nombre,
       (select round(sum(round((x.value ->> 'cantidad')::numeric * (x.value ->> 'precio')::numeric, 2)), 2)
          from jsonb_array_elements(ld.antes -> 'lineas') x) as total_antes,
       coalesce(coalesce(f.lote_id, n.lote_id) = ld.lote_id, false) as vigente
from public.lote_documentos ld
left join public.facturas f on ld.tipo = 'factura' and f.id = ld.documento_id
left join public.notas_credito n on ld.tipo = 'nota_credito' and n.id = ld.documento_id
left join public.clientes cl on cl.id = coalesce(f.cliente_id, n.cliente_id)
left join public.clientes ca on ca.id = (ld.antes -> 'cabecera' ->> 'cliente_id')::bigint
where interno.usuario_activo();

create view public.v_notas_credito with (security_invoker = true) as
select n.id, n.num, n.fecha, n.mes, n.cliente_id, n.factura_id, n.origen, n.lote_id, n.registrado_por, n.creado_en,
       coalesce((select sum(l.subtotal) from public.nota_credito_lineas l where l.nota_credito_id = n.id), 0) as total,
       c.nombre as cliente_nombre,
       ce.id as cliente_efectivo_id,
       ce.nombre as cliente_efectivo_nombre,
       f.num as factura_num,
       lo.codigo as lote_codigo
from public.notas_credito n
join public.clientes c on c.id = n.cliente_id
join public.clientes ce on ce.id = coalesce(c.unificado_en, c.id)
left join public.facturas f on f.id = n.factura_id
left join public.lotes lo on lo.id = n.lote_id
where interno.usuario_activo();

-- Ajuste 2 (solo lectura): facturas y notas importadas de QuickBooks que siguen vigentes (su lote es de fuente
-- quickbooks y no está revertido). El dominio las compara con el archivo cargado para avisar de las que ya no
-- vienen dentro del rango del reporte. El front filtra por rango con gte/lte sobre fecha.
create view public.v_documentos_quickbooks with (security_invoker = true) as
select 'factura'::text as tipo, f.id as documento_id, f.num, f.fecha, f.mes,
       f.cliente_id, c.nombre as cliente_nombre, ce.id as cliente_efectivo_id, ce.nombre as cliente_efectivo_nombre,
       coalesce((select sum(l.subtotal) from public.factura_lineas l where l.factura_id = f.id), 0) as total,
       f.lote_id, lo.codigo as lote_codigo
from public.facturas f
join public.lotes lo on lo.id = f.lote_id and lo.fuente = 'quickbooks' and lo.estado = 'contabilizado'
join public.clientes c on c.id = f.cliente_id
join public.clientes ce on ce.id = coalesce(c.unificado_en, c.id)
where f.origen = 'carga' and f.estado = 'emitida' and interno.usuario_activo()
union all
select 'nota_credito'::text, n.id, n.num, n.fecha, n.mes,
       n.cliente_id, c.nombre, ce.id, ce.nombre,
       coalesce((select sum(l.subtotal) from public.nota_credito_lineas l where l.nota_credito_id = n.id), 0),
       n.lote_id, lo.codigo
from public.notas_credito n
join public.lotes lo on lo.id = n.lote_id and lo.fuente = 'quickbooks' and lo.estado = 'contabilizado'
join public.clientes c on c.id = n.cliente_id
join public.clientes ce on ce.id = coalesce(c.unificado_en, c.id)
where n.origen = 'carga' and interno.usuario_activo();

-- -----------------------------------------------------------------------------
-- 10. Vistas reemplazadas: mismas columnas, mismo orden y tipos (D-QB5)
-- -----------------------------------------------------------------------------

-- v_resultado_mes (006): ingresos = facturas emitidas − notas de crédito del mes. Un mes con solo notas da ingresos
-- negativos, y es correcto.
create or replace view public.v_resultado_mes with (security_invoker = true) as
with ing as (
  select f.mes, sum(l.subtotal) as monto
  from public.facturas f
  join public.factura_lineas l on l.factura_id = f.id
  where f.estado = 'emitida'
  group by f.mes
),
notas as (
  select n.mes, sum(l.subtotal) as monto
  from public.notas_credito n
  join public.nota_credito_lineas l on l.nota_credito_id = n.id
  group by n.mes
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
         round(coalesce(ing.monto, 0) - coalesce(notas.monto, 0), 2) as ingresos,
         round(coalesce(egr.costo_directo, 0), 2) as costo_directo,
         round(coalesce(mo.monto, 0), 2) as mano_obra,
         round(coalesce(egr.generales, 0), 2) as generales,
         round(coalesce(egr.no_operativo, 0), 2) as no_operativo
  from public.v_periodos p
  left join ing on ing.mes = p.mes
  left join notas on notas.mes = p.mes
  left join egr on egr.mes = p.mes
  left join mo on mo.mes = p.mes
)
select b.mes, b.ingresos, b.costo_directo, b.mano_obra, b.generales, b.no_operativo,
       b.ingresos - b.costo_directo - b.mano_obra as utilidad_bruta,
       b.generales - b.mano_obra as generales_netos,
       (b.ingresos - b.costo_directo - b.mano_obra) - (b.generales - b.mano_obra) as utilidad_operativa,
       (b.ingresos - b.costo_directo - b.mano_obra) - (b.generales - b.mano_obra) - b.no_operativo as resultado
from base b;

-- Por servicio: las líneas de las notas restan.
create or replace view public.v_reporte_servicios_mes with (security_invoker = true) as
with mov as (
  select f.mes, fl.servicio_codigo,
         fl.subtotal as ingresos, 0::numeric as mano_obra, 0::numeric as costo_directo,
         0::numeric as horas_invertidas, 0::numeric as horas_cobrar, 0 as tickets, 0::numeric as valor_tarifa
  from public.facturas f
  join public.factura_lineas fl on fl.factura_id = f.id
  where f.estado = 'emitida'
  union all
  select n.mes, nl.servicio_codigo,
         -nl.subtotal, 0, 0, 0, 0, 0, 0
  from public.notas_credito n
  join public.nota_credito_lineas nl on nl.nota_credito_id = n.id
  union all
  select t.mes, t.servicio_codigo,
         0, t.costo, 0, t.horas, t.horas_cobrar, 1, t.valor
  from public.v_tickets t
  union all
  select e.mes, fl.servicio_codigo,
         0, 0, e.monto, 0, 0, 0, 0
  from public.v_egresos e
  left join public.factura_lineas fl on fl.id = e.factura_linea_id
  where e.estado = 'aprobado' and e.naturaleza = 'directo'
)
select m.mes,
       m.servicio_codigo,
       s.nombre as servicio_nombre,
       left(m.servicio_codigo, 2) as linea,
       round(coalesce(sum(m.ingresos), 0), 2) as ingresos,
       round(coalesce(sum(m.mano_obra), 0), 2) as mano_obra,
       round(coalesce(sum(m.costo_directo), 0), 2) as costo_directo,
       round(coalesce(sum(m.horas_invertidas), 0), 2) as horas_invertidas,
       round(coalesce(sum(m.horas_cobrar), 0), 2) as horas_cobrar,
       sum(m.tickets)::integer as tickets,
       round(coalesce(sum(m.valor_tarifa), 0), 2) as valor_tarifa
from mov m
left join public.servicios s on s.codigo = m.servicio_codigo
where interno.usuario_activo()
group by m.mes, m.servicio_codigo, s.nombre;

-- Por segmento: la nota usa el segmento de su factura de origen, o a_demanda si no tiene (O6).
create or replace view public.v_reporte_segmentos_mes with (security_invoker = true) as
with mov as (
  select f.mes, f.segmento,
         sum(fl.subtotal) as ingresos, 0::numeric as mano_obra, 0::numeric as costo_directo,
         0::numeric as horas_invertidas, 0::numeric as horas_cobrar, 0 as tickets
  from public.facturas f
  join public.factura_lineas fl on fl.factura_id = f.id
  where f.estado = 'emitida'
  group by f.mes, f.segmento
  union all
  select n.mes, coalesce(fo.segmento, 'a_demanda'),
         -sum(nl.subtotal), 0, 0, 0, 0, 0
  from public.notas_credito n
  join public.nota_credito_lineas nl on nl.nota_credito_id = n.id
  left join public.facturas fo on fo.id = n.factura_id
  group by n.mes, coalesce(fo.segmento, 'a_demanda')
  union all
  select t.mes,
         case when t.contrato_id is not null then 'recurrente'
              when t.proyecto_id is not null then 'proyecto'
              else 'a_demanda' end,
         0, t.costo, 0, t.horas, t.horas_cobrar, 1
  from public.v_tickets t
  union all
  select e.mes,
         case when e.factura_linea_id is not null then f.segmento
              when e.contrato_id is not null then 'recurrente'
              when e.proyecto_id is not null then 'proyecto' end,
         0, 0, e.monto, 0, 0, 0
  from public.v_egresos e
  left join public.factura_lineas fl on fl.id = e.factura_linea_id
  left join public.facturas f on f.id = fl.factura_id
  where e.estado = 'aprobado' and e.naturaleza = 'directo'
)
select m.mes,
       m.segmento,
       round(coalesce(sum(m.ingresos), 0), 2) as ingresos,
       round(coalesce(sum(m.mano_obra), 0), 2) as mano_obra,
       round(coalesce(sum(m.costo_directo), 0), 2) as costo_directo,
       round(coalesce(sum(m.horas_invertidas), 0), 2) as horas_invertidas,
       round(coalesce(sum(m.horas_cobrar), 0), 2) as horas_cobrar,
       sum(m.tickets)::integer as tickets
from mov m
where interno.usuario_activo()
group by m.mes, m.segmento;

-- Por contrato: la nota resta solo si su factura de origen tiene contrato; sin factura de origen no se atribuye.
create or replace view public.v_reporte_contratos_mes with (security_invoker = true) as
with mov as (
  select f.mes, f.contrato_id,
         sum(fl.subtotal) as facturado, 0::numeric as horas_invertidas, 0 as tickets, 0::numeric as mano_obra,
         0::numeric as licencias, 0::numeric as otros_directos
  from public.facturas f
  join public.factura_lineas fl on fl.factura_id = f.id
  where f.estado = 'emitida' and f.contrato_id is not null
  group by f.mes, f.contrato_id
  union all
  select n.mes, fo.contrato_id,
         -sum(nl.subtotal), 0, 0, 0, 0, 0
  from public.notas_credito n
  join public.nota_credito_lineas nl on nl.nota_credito_id = n.id
  join public.facturas fo on fo.id = n.factura_id
  where fo.contrato_id is not null
  group by n.mes, fo.contrato_id
  union all
  select t.mes, t.contrato_id,
         0, t.horas, 1, t.costo, 0, 0
  from public.v_tickets t
  where t.contrato_id is not null
  union all
  select e.mes, coalesce(e.contrato_id, f.contrato_id),
         0, 0, 0, 0,
         case when e.grupo = 'licencias' then e.monto else 0 end,
         case when e.grupo is distinct from 'licencias' then e.monto else 0 end
  from public.v_egresos e
  left join public.factura_lineas fl on fl.id = e.factura_linea_id
  left join public.facturas f on f.id = fl.factura_id
  where e.estado = 'aprobado' and e.naturaleza = 'directo'
    and coalesce(e.contrato_id, f.contrato_id) is not null
),
agr as (
  select m.mes, m.contrato_id,
         round(coalesce(sum(m.facturado), 0), 2) as facturado,
         round(coalesce(sum(m.horas_invertidas), 0), 2) as horas_invertidas,
         sum(m.tickets)::integer as tickets,
         round(coalesce(sum(m.mano_obra), 0), 2) as mano_obra,
         round(coalesce(sum(m.licencias), 0), 2) as licencias,
         round(coalesce(sum(m.otros_directos), 0), 2) as otros_directos
  from mov m
  group by m.mes, m.contrato_id
)
select a.mes,
       a.contrato_id,
       k.codigo as contrato_codigo,
       a.facturado,
       a.horas_invertidas,
       a.tickets,
       a.mano_obra,
       a.licencias,
       a.otros_directos,
       k.horas_incluidas,
       case when k.horas_incluidas is null then null
            else least(coalesce(b.consumidas, 0), k.horas_incluidas) end as consumo_bolsa,
       coalesce(b.excedente, 0) as excedente_horas,
       coalesce(b.monto, 0) as excedente_monto,
       case when b.facturado is false then b.monto else 0 end as excedente_por_facturar,
       (a.mes >= date_trunc('month', k.inicio::timestamp)::date
        and (k.fin is null or a.mes <= k.fin)) as en_vigencia
from agr a
join public.contratos k on k.id = a.contrato_id
left join public.v_bolsas_mes b on b.contrato_id = a.contrato_id and b.mes = a.mes
where interno.usuario_activo();

-- Por cliente efectivo (H1): la nota resta al cliente efectivo de la nota.
create or replace view public.v_reporte_clientes_mes with (security_invoker = true) as
with mov as (
  select f.mes, coalesce(c.unificado_en, c.id) as cliente_efectivo_id,
         sum(fl.subtotal) as ingresos, 0::numeric as costo_directo, 0::numeric as mano_obra,
         0::numeric as horas, 0 as tickets
  from public.facturas f
  join public.factura_lineas fl on fl.factura_id = f.id
  join public.clientes c on c.id = f.cliente_id
  where f.estado = 'emitida'
  group by f.mes, coalesce(c.unificado_en, c.id)
  union all
  select n.mes, coalesce(c.unificado_en, c.id),
         -sum(nl.subtotal), 0, 0, 0, 0
  from public.notas_credito n
  join public.nota_credito_lineas nl on nl.nota_credito_id = n.id
  join public.clientes c on c.id = n.cliente_id
  group by n.mes, coalesce(c.unificado_en, c.id)
  union all
  select t.mes, coalesce(c.unificado_en, c.id),
         0, 0, t.costo, t.horas, 1
  from public.v_tickets t
  join public.clientes c on c.id = t.cliente_id
  union all
  select e.mes, coalesce(c.unificado_en, c.id),
         0, e.monto, 0, 0, 0
  from public.v_egresos e
  join public.clientes c on c.id = e.cliente_vinculo_id
  where e.estado = 'aprobado' and e.naturaleza = 'directo'
)
select m.mes,
       m.cliente_efectivo_id,
       ce.nombre as cliente_efectivo_nombre,
       ce.tipo as cliente_tipo,
       round(coalesce(sum(m.ingresos), 0), 2) as ingresos,
       round(coalesce(sum(m.costo_directo), 0), 2) as costo_directo,
       round(coalesce(sum(m.mano_obra), 0), 2) as mano_obra,
       round(coalesce(sum(m.horas), 0), 2) as horas,
       sum(m.tickets)::integer as tickets
from mov m
join public.clientes ce on ce.id = m.cliente_efectivo_id
where interno.usuario_activo()
group by m.mes, m.cliente_efectivo_id, ce.nombre, ce.tipo;

-- -----------------------------------------------------------------------------
-- 11. Permisos de RPC y vistas
-- -----------------------------------------------------------------------------
revoke all on function public.contabilizar_lote_facturas(jsonb, jsonb, jsonb), public.revertir_lote(bigint, text)
  from public, anon;
grant execute on function public.contabilizar_lote_facturas(jsonb, jsonb, jsonb), public.revertir_lote(bigint, text)
  to authenticated;

revoke all on public.v_lotes, public.v_lote_documentos, public.v_notas_credito, public.v_documentos_quickbooks
  from anon, authenticated;
grant select on public.v_lotes, public.v_lote_documentos, public.v_notas_credito, public.v_documentos_quickbooks
  to authenticated;

commit;
