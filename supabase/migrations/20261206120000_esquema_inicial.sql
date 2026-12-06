-- =============================================================================
-- ITUSA Sistema Financiero · Migración 001 · Esquema inicial
-- Autor: Data/DBA · 2026-12-06 · Diseño: documentacion/03-modelo-datos.md
--
-- Contenido: tablas, restricciones, índices, funciones de apoyo, triggers
-- (mes cerrado, bitácora de maestros, último administrador), vistas base y RLS.
-- No incluye las RPC de negocio: cada épica agrega las suyas en su migración.
--
-- Reversible: SÍ, con 20261206120000_esquema_inicial.down.sql (borra todo).
-- Destructiva: NO (solo crea objetos). El rollback SÍ es destructivo.
-- =============================================================================

begin;

create extension if not exists unaccent with schema extensions;

-- Esquema para funciones internas: NO se expone por la API de Supabase.
create schema if not exists interno;
revoke all on schema interno from public, anon;
grant usage on schema interno to authenticated;

-- -----------------------------------------------------------------------------
-- 1. Funciones de apoyo (sin dependencia de tablas)
-- -----------------------------------------------------------------------------

-- Regla 2 del OnePage: sin distinguir mayúsculas, espacios ni tildes.
create function interno.normalizar(t text) returns text
language sql immutable parallel safe
set search_path = ''
as $$
  select btrim(regexp_replace(lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(t, ''))), '\s+', ' ', 'g'));
$$;

-- "Hoy" lo da el servidor, en la zona de la empresa (A7).
create function interno.hoy() returns date
language sql stable
set search_path = ''
as $$ select (now() at time zone 'America/New_York')::date; $$;

-- -----------------------------------------------------------------------------
-- 2. Usuarios y roles (EP-11)
-- -----------------------------------------------------------------------------

create table public.perfiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  nombre      text not null check (length(btrim(nombre)) > 0),
  activo      boolean not null default true,
  creado_en   timestamptz not null default now()
);

create table public.usuario_roles (
  usuario_id    uuid not null references public.perfiles (id) on delete cascade,
  rol           text not null check (rol in ('analista', 'aprobador', 'cierre', 'maestros', 'gerencia', 'admin')),
  asignado_en   timestamptz not null default now(),
  asignado_por  uuid references public.perfiles (id),
  primary key (usuario_id, rol)
);

create function interno.usuario_activo() returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.perfiles p where p.id = auth.uid() and p.activo);
$$;

create function interno.tiene_rol(r text) returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.usuario_roles ur
    join public.perfiles p on p.id = ur.usuario_id
    where ur.usuario_id = auth.uid() and p.activo and ur.rol = r
  );
$$;

-- -----------------------------------------------------------------------------
-- 3. Configuración y periodos
-- -----------------------------------------------------------------------------

create table public.parametros (
  id               smallint primary key default 1 check (id = 1),
  fraccion         numeric(4,2)  not null default 0.25 check (fraccion > 0 and fraccion <= 1),
  minimo           numeric(4,2)  not null default 0.50 check (minimo >= 0),
  tarifa           numeric(10,2) not null default 65.00 check (tarifa > 0),
  umbral           numeric(12,2) not null default 1000.00 check (umbral >= 0),
  alerta_dias      integer       not null default 30 check (alerta_dias between 1 and 365),
  migrado_hasta    date,
  actualizado_en   timestamptz   not null default now()
);
insert into public.parametros (id) values (1);

create table public.periodos (
  mes            date primary key check (extract(day from mes) = 1),
  estado         text not null default 'abierto' check (estado in ('abierto', 'cerrado')),
  cerrado_en     timestamptz,
  cerrado_por    uuid references public.perfiles (id),
  justificacion  text,
  check (estado = 'abierto' or cerrado_en is not null)
);

create function interno.mes_cerrado(m date) returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.periodos
    where mes = date_trunc('month', m::timestamp)::date and estado = 'cerrado'
  );
$$;

-- -----------------------------------------------------------------------------
-- 4. Maestros comerciales (EP-05)
-- -----------------------------------------------------------------------------

create table public.lineas_servicio (
  codigo        char(2) primary key check (codigo ~ '^[A-Z]{2}$'),
  nombre        text not null,
  nombre_corto  text not null
);

create table public.servicios (
  codigo      text primary key check (codigo ~ '^[A-Z]{2}:[A-Z]{2}:(LA|LI|HW)$'),
  linea       char(2) generated always as (left(codigo, 2)) stored references public.lineas_servicio (codigo),
  tipo        char(2) generated always as (right(codigo, 2)) stored,
  nombre      text not null check (length(btrim(nombre)) > 0),
  unidad      text not null,
  precio_ref  numeric(12,2) check (precio_ref >= 0),
  notas       text,
  activo      boolean not null default true
);

create table public.clientes (
  id            bigint generated always as identity primary key,
  codigo        text generated always as ('C' || lpad(id::text, 3, '0')) stored unique,
  nombre        text not null check (length(btrim(nombre)) > 0),
  nombre_norm   text generated always as (interno.normalizar(nombre)) stored,
  tipo          text check (tipo in ('recurrente', 'golondrino', 'nuevo')),
  estado        text not null default 'activo' check (estado in ('activo', 'inactivo')),
  industria     text,
  contacto      text,
  correo        text check (correo is null or correo ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  notas         text,
  unificado_en  bigint references public.clientes (id),
  migrado       boolean not null default false,
  creado_en     timestamptz not null default now(),
  constraint clientes_nombre_unico unique (nombre_norm),
  constraint clientes_no_unificado_consigo check (unificado_en is distinct from id),
  constraint clientes_unificado_inactivo check (unificado_en is null or estado = 'inactivo')
);

create table public.cliente_alias (
  id          bigint generated always as identity primary key,
  cliente_id  bigint not null references public.clientes (id) on delete cascade,
  alias       text not null check (length(btrim(alias)) > 0),
  alias_norm  text generated always as (interno.normalizar(alias)) stored,
  constraint cliente_alias_unico unique (alias_norm)
);
create index cliente_alias_cliente_idx on public.cliente_alias (cliente_id);

-- Un alias no puede ser el nombre de otro cliente vigente (sí el de uno unificado en él).
create function interno.validar_alias() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.clientes c
    where c.nombre_norm = new.alias_norm
      and c.id <> new.cliente_id
      and c.unificado_en is distinct from new.cliente_id
  ) then
    raise exception 'ALIAS_ES_OTRO_CLIENTE' using errcode = 'P0001',
      detail = 'El alias coincide con el nombre de otro cliente.';
  end if;
  return new;
end;
$$;
create trigger cliente_alias_validar before insert or update on public.cliente_alias
  for each row execute function interno.validar_alias();

-- Sin cadenas de unificación: el destino no puede estar unificado en otro.
create function interno.validar_unificacion() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.unificado_en is not null and exists (
    select 1 from public.clientes where id = new.unificado_en and unificado_en is not null
  ) then
    raise exception 'UNIFICACION_EN_CADENA' using errcode = 'P0001';
  end if;
  if new.unificado_en is not null and exists (
    select 1 from public.clientes where unificado_en = new.id
  ) then
    raise exception 'UNIFICACION_EN_CADENA' using errcode = 'P0001',
      detail = 'Otro cliente ya está unificado en este.';
  end if;
  return new;
end;
$$;
create trigger clientes_validar_unificacion before insert or update of unificado_en on public.clientes
  for each row execute function interno.validar_unificacion();

create table public.contratos (
  id               bigint generated always as identity primary key,
  codigo           text generated always as ('CTR-' || lpad(id::text, 3, '0')) stored unique,
  cliente_id       bigint not null references public.clientes (id),
  servicio_codigo  text not null references public.servicios (codigo),
  inicio           date not null,
  fin              date,
  fee              numeric(12,2) not null check (fee >= 0),
  horas_incluidas  numeric(6,2) check (horas_incluidas > 0),
  tarifa_extra     numeric(10,2) check (tarifa_extra > 0),
  notas            text,
  migrado          boolean not null default false,
  check (fin is null or fin >= inicio),
  -- Destino de las FK compuestas que garantizan "mismo cliente".
  unique (id, cliente_id)
);
create index contratos_cliente_idx on public.contratos (cliente_id);

create table public.proyectos (
  id            bigint generated always as identity primary key,
  codigo        text generated always as ('PRY-' || (1000 + id)::text) stored unique,
  cliente_id    bigint not null references public.clientes (id),
  nombre        text not null check (length(btrim(nombre)) > 0),
  inicio        date not null,
  fin           date,
  venta_presup  numeric(12,2) check (venta_presup >= 0),
  costo_presup  numeric(12,2) check (costo_presup >= 0),
  estado        text not null default 'en_curso' check (estado in ('en_curso', 'suspendido', 'cerrado')),
  migrado       boolean not null default false,
  check (fin is null or fin >= inicio),
  unique (id, cliente_id)
);
create index proyectos_cliente_idx on public.proyectos (cliente_id);

-- -----------------------------------------------------------------------------
-- 5. Maestros de costos (EP-06)
-- -----------------------------------------------------------------------------

create table public.categorias_gasto (
  id            bigint generated always as identity primary key,
  categoria     text not null,
  subcategoria  text not null unique,
  naturaleza    text not null check (naturaleza in ('directo', 'general', 'no_operativo')),
  grupo         text check (grupo in ('licencias', 'hardware_materiales', 'tecnicos_subcontratistas', 'otros_directos')),
  activo        boolean not null default true,
  -- Un costo directo exige grupo; los demás no lo llevan.
  check ((naturaleza = 'directo') = (grupo is not null))
);

create table public.tecnicos (
  id                 bigint generated always as identity primary key,
  codigo             text generated always as ('T' || lpad(id::text, 2, '0')) stored unique,
  nombre             text not null check (length(btrim(nombre)) > 0),
  puesto             text,
  tipo               text not null check (tipo in ('planilla', 'subcontratado')),
  pago               numeric(12,2) not null default 0 check (pago >= 0),
  cargas_pct         numeric(5,2)  not null default 0 check (cargas_pct between 0 and 100),
  otros              numeric(12,2) not null default 0 check (otros >= 0),
  horas_productivas  numeric(6,2) check (horas_productivas > 0),
  notas              text,
  activo             boolean not null default true,
  migrado            boolean not null default false
);

-- -----------------------------------------------------------------------------
-- 6. Lotes de carga masiva (EP-04)
-- -----------------------------------------------------------------------------

create table public.lotes (
  id                 bigint generated always as identity primary key,
  codigo             text generated always as ('L-' || lpad(id::text, 3, '0')) stored unique,
  tipo               text not null check (tipo in ('facturas', 'egresos', 'tickets')),
  archivo            text not null,
  cargado_en         timestamptz not null default now(),
  cargado_por        uuid references public.perfiles (id),
  filas              integer not null default 0 check (filas >= 0),
  rechazadas         integer not null default 0 check (rechazadas >= 0),
  monto              numeric(14,2) not null default 0,
  estado             text not null default 'en_proceso' check (estado in ('en_proceso', 'contabilizado', 'revertido')),
  revertido_en       timestamptz,
  revertido_por      uuid references public.perfiles (id),
  motivo_reversion   text,
  check ((estado = 'revertido') = (revertido_en is not null))
);

-- -----------------------------------------------------------------------------
-- 7. Movimientos (EP-01, EP-02, EP-03)
-- -----------------------------------------------------------------------------

create table public.facturas (
  id                bigint generated always as identity primary key,
  num               integer not null unique check (num > 0),
  fecha             date not null,
  mes               date generated always as (date_trunc('month', fecha::timestamp)::date) stored,
  cliente_id        bigint not null references public.clientes (id),
  contrato_id       bigint,
  proyecto_id       bigint,
  -- Regla 4: el segmento se deduce de la referencia y nunca lo elige el usuario.
  segmento          text generated always as (
                      case when contrato_id is not null then 'recurrente'
                           when proyecto_id is not null then 'proyecto'
                           else 'a_demanda' end) stored,
  desde             date,
  hasta             date,
  estado            text not null default 'borrador' check (estado in ('borrador', 'emitida', 'anulada')),
  origen            text not null default 'sistema' check (origen in ('sistema', 'carga', 'historico')),
  lote_id           bigint references public.lotes (id),
  motivo_anulacion  text,
  registrado_por    uuid references public.perfiles (id),
  creado_en         timestamptz not null default now(),
  emitida_en        timestamptz,
  anulada_en        timestamptz,
  -- Referencia del mismo cliente (FK compuestas, MATCH SIMPLE: no aplican si la referencia es nula).
  foreign key (contrato_id, cliente_id) references public.contratos (id, cliente_id),
  foreign key (proyecto_id, cliente_id) references public.proyectos (id, cliente_id),
  check (num_nonnulls(contrato_id, proyecto_id) <= 1),
  check (hasta is null or desde is null or hasta >= desde),
  check ((estado = 'anulada') = (motivo_anulacion is not null and length(btrim(motivo_anulacion)) > 0)),
  check ((origen = 'carga') = (lote_id is not null))
);
create index facturas_mes_idx       on public.facturas (mes);
create index facturas_cliente_idx   on public.facturas (cliente_id, fecha);
create index facturas_contrato_idx  on public.facturas (contrato_id) where contrato_id is not null;
create index facturas_proyecto_idx  on public.facturas (proyecto_id) where proyecto_id is not null;
create index facturas_lote_idx      on public.facturas (lote_id) where lote_id is not null;
create index facturas_borrador_idx  on public.facturas (mes) where estado = 'borrador';

create table public.factura_lineas (
  id               bigint generated always as identity primary key,
  factura_id       bigint not null references public.facturas (id) on delete cascade,
  n                smallint not null check (n > 0),
  servicio_codigo  text not null references public.servicios (codigo),
  descripcion      text not null,
  cantidad         numeric(10,2) not null check (cantidad > 0),
  precio           numeric(12,2) not null check (precio >= 0),
  subtotal         numeric(12,2) generated always as (round(cantidad * precio, 2)) stored,
  unique (factura_id, n)
);
create index factura_lineas_servicio_idx on public.factura_lineas (servicio_codigo);

create table public.egresos (
  id                bigint generated always as identity primary key,
  codigo            text generated always as ('E-' || lpad(id::text, 5, '0')) stored unique,
  fecha             date not null,
  mes               date generated always as (date_trunc('month', fecha::timestamp)::date) stored,
  proveedor         text not null check (length(btrim(proveedor)) > 0),
  descripcion       text,
  monto             numeric(12,2) not null check (monto <> 0),
  devolucion        boolean not null default false,
  subcategoria_id   bigint not null references public.categorias_gasto (id),
  -- Vínculo: a una línea de factura, o a un cliente con contrato o proyecto opcional.
  factura_linea_id  bigint references public.factura_lineas (id),
  cliente_id        bigint references public.clientes (id),
  contrato_id       bigint,
  proyecto_id       bigint,
  estado            text not null check (estado in ('pendiente', 'aprobado', 'rechazado')),
  motivo_rechazo    text,
  origen            text not null default 'sistema' check (origen in ('sistema', 'carga', 'historico')),
  lote_id           bigint references public.lotes (id),
  registrado_por    uuid references public.perfiles (id),
  aprobado_por      uuid references public.perfiles (id),
  aprobado_en       timestamptz,
  -- Datos de origen de QuickBooks y del banco (solo informativos).
  metodo_pago       text,
  qbo_ref           text,
  qbo_clase         text,
  qbo_aprobacion    text,
  cliente_origen    text,
  observacion       text,
  -- Congelados por cerrar_mes (D6). Nulos mientras el mes está abierto.
  naturaleza_cierre text check (naturaleza_cierre in ('directo', 'general', 'no_operativo')),
  grupo_cierre      text check (grupo_cierre in ('licencias', 'hardware_materiales', 'tecnicos_subcontratistas', 'otros_directos')),
  creado_en         timestamptz not null default now(),
  foreign key (contrato_id, cliente_id) references public.contratos (id, cliente_id),
  foreign key (proyecto_id, cliente_id) references public.proyectos (id, cliente_id),
  check (monto > 0 or devolucion),
  check (num_nonnulls(contrato_id, proyecto_id) <= 1),
  check (factura_linea_id is null or (cliente_id is null and contrato_id is null and proyecto_id is null)),
  check ((estado = 'rechazado') = (motivo_rechazo is not null and length(btrim(motivo_rechazo)) > 0)),
  check ((origen = 'carga') = (lote_id is not null)),
  check (estado <> 'aprobado' or origen = 'historico' or aprobado_en is not null)
);
create index egresos_mes_idx        on public.egresos (mes);
create index egresos_linea_idx      on public.egresos (factura_linea_id) where factura_linea_id is not null;
create index egresos_cliente_idx    on public.egresos (cliente_id) where cliente_id is not null;
create index egresos_contrato_idx   on public.egresos (contrato_id) where contrato_id is not null;
create index egresos_proyecto_idx   on public.egresos (proyecto_id) where proyecto_id is not null;
create index egresos_subcat_idx     on public.egresos (subcategoria_id);
create index egresos_lote_idx       on public.egresos (lote_id) where lote_id is not null;
create index egresos_pendiente_idx  on public.egresos (mes) where estado = 'pendiente';
create index egresos_dup_idx        on public.egresos (interno.normalizar(proveedor), monto, fecha);

create table public.tickets (
  id                 bigint generated always as identity primary key,
  codigo             text not null unique check (length(btrim(codigo)) > 0),
  fecha              date not null,
  mes                date generated always as (date_trunc('month', fecha::timestamp)::date) stored,
  origen             text not null check (origen in ('ninjaone', 'proyecto')),
  tecnico_id         bigint not null references public.tecnicos (id),
  cliente_id         bigint not null references public.clientes (id),
  contrato_id        bigint,
  proyecto_id        bigint,
  servicio_codigo    text not null references public.servicios (codigo),
  horas              numeric(5,2) not null check (horas > 0 and horas <= 12),
  ajuste             numeric(5,2) check (ajuste >= 0),
  descripcion        text,
  factura_linea_id   bigint references public.factura_lineas (id) on delete set null,
  lote_id            bigint references public.lotes (id),
  registrado_por     uuid references public.perfiles (id),
  creado_en          timestamptz not null default now(),
  -- Congelados por cerrar_mes (D7). Nulos mientras el mes está abierto.
  horas_cobrar_cierre  numeric(6,2),
  tarifa_cierre        numeric(10,2),
  costo_hora_cierre    numeric(10,2),
  foreign key (contrato_id, cliente_id) references public.contratos (id, cliente_id),
  foreign key (proyecto_id, cliente_id) references public.proyectos (id, cliente_id),
  check (num_nonnulls(contrato_id, proyecto_id) <= 1),
  check ((origen = 'proyecto') = (proyecto_id is not null)),
  check (num_nulls(horas_cobrar_cierre, tarifa_cierre, costo_hora_cierre) in (0, 3))
);
create index tickets_mes_idx       on public.tickets (mes);
create index tickets_tecnico_idx   on public.tickets (tecnico_id, fecha);
create index tickets_cliente_idx   on public.tickets (cliente_id);
create index tickets_contrato_idx  on public.tickets (contrato_id, mes) where contrato_id is not null;
create index tickets_proyecto_idx  on public.tickets (proyecto_id) where proyecto_id is not null;
create index tickets_linea_idx     on public.tickets (factura_linea_id) where factura_linea_id is not null;
create index tickets_lote_idx      on public.tickets (lote_id) where lote_id is not null;
create index tickets_sin_facturar_idx on public.tickets (cliente_id) where factura_linea_id is null and contrato_id is null;

create table public.excedentes_facturados (
  contrato_id  bigint not null references public.contratos (id),
  mes          date not null check (extract(day from mes) = 1),
  factura_id   bigint not null references public.facturas (id) on delete cascade,
  primary key (contrato_id, mes)
);
create index excedentes_factura_idx on public.excedentes_facturados (factura_id);

-- -----------------------------------------------------------------------------
-- 8. Bitácora (EP-09, D8): solo inserción
-- -----------------------------------------------------------------------------

create table public.bitacora (
  id          bigint generated always as identity primary key,
  ts          timestamptz not null default now(),
  usuario_id  uuid references public.perfiles (id),
  origen      text not null default 'app' check (origen in ('app', 'migracion')),
  accion      text not null,
  entidad     text not null,
  registro    text not null,
  detalle     text,
  datos       jsonb,
  -- Toda entrada de la app lleva un usuario real (HU-11.1, esc. 5).
  check (origen = 'migracion' or usuario_id is not null)
);
create index bitacora_ts_idx       on public.bitacora (ts desc);
create index bitacora_registro_idx on public.bitacora (entidad, registro);

-- Escribe en la bitácora. La usan las RPC y los triggers.
-- Sin sesión solo se permite si el script de migración declaró sifi.migracion = on.
create function interno.registrar(p_accion text, p_entidad text, p_registro text, p_detalle text default null, p_datos jsonb default null)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_usuario uuid := auth.uid();
  v_origen  text := 'app';
begin
  if v_usuario is null then
    if coalesce(current_setting('sifi.migracion', true), '') <> 'on' then
      raise exception 'SIN_USUARIO' using errcode = 'P0001',
        detail = 'Escritura sin sesión fuera del script de migración.';
    end if;
    v_origen := 'migracion';
  end if;
  insert into public.bitacora (usuario_id, origen, accion, entidad, registro, detalle, datos)
  values (v_usuario, v_origen, p_accion, p_entidad, p_registro, p_detalle, p_datos);
end;
$$;
revoke all on function interno.registrar(text, text, text, text, jsonb) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 9. Trigger de mes cerrado (A8, EP-07)
-- -----------------------------------------------------------------------------
-- Rechaza insertar, modificar o borrar movimientos de un mes cerrado.
-- Dos excepciones, solo para el vínculo (decisiones D10 y D11):
--   · tickets: cambiar SOLO factura_linea_id (facturar horas de un mes cerrado en una
--     factura de un mes abierto; el ingreso cuenta en el mes de la factura).
--   · egresos: cambiar SOLO el vínculo (factura_linea_id, cliente_id, contrato_id,
--     proyecto_id). Monto, fecha, estado y clasificación siguen bloqueados.
-- cerrar_mes no necesita excepción: congela los valores _cierre ANTES de marcar el mes.

create function interno.exigir_mes_abierto() returns trigger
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

create trigger facturas_mes_abierto       before insert or update or delete on public.facturas       for each row execute function interno.exigir_mes_abierto();
create trigger factura_lineas_mes_abierto before insert or update or delete on public.factura_lineas for each row execute function interno.exigir_mes_abierto();
create trigger egresos_mes_abierto        before insert or update or delete on public.egresos        for each row execute function interno.exigir_mes_abierto();
create trigger tickets_mes_abierto        before insert or update or delete on public.tickets        for each row execute function interno.exigir_mes_abierto();
create trigger excedentes_mes_abierto     before insert or update or delete on public.excedentes_facturados for each row execute function interno.exigir_mes_abierto();

-- No se puede cerrar un mes si el anterior sigue abierto, ni reabrir uno con un mes posterior cerrado.
create function interno.validar_periodo() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.estado = 'cerrado' and (tg_op = 'INSERT' or old.estado = 'abierto') and exists (
    select 1 from public.periodos where mes < new.mes and estado = 'abierto'
  ) then
    raise exception 'MES_ANTERIOR_ABIERTO' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' and old.estado = 'cerrado' and new.estado = 'abierto' and exists (
    select 1 from public.periodos where mes > new.mes and estado = 'cerrado'
  ) then
    raise exception 'MES_POSTERIOR_CERRADO' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger periodos_validar before insert or update on public.periodos
  for each row execute function interno.validar_periodo();

-- -----------------------------------------------------------------------------
-- 10. Bitácora automática de maestros (D8)
-- -----------------------------------------------------------------------------
-- TG_ARGV[0] = nombre de la entidad para la bitácora; TG_ARGV[1] = columna que identifica el registro.

create function interno.bitacora_maestro() returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_antes   jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_despues jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_cambios jsonb;
  v_accion  text  := case tg_op when 'INSERT' then 'Crear' when 'UPDATE' then 'Modificar' else 'Eliminar' end;
begin
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(k, jsonb_build_object('antes', v_antes -> k, 'despues', v_despues -> k))
      into v_cambios
      from jsonb_object_keys(v_despues) k
     where v_antes -> k is distinct from v_despues -> k;
    if v_cambios is null then return new; end if;
  else
    v_cambios := coalesce(v_despues, v_antes);
  end if;
  perform interno.registrar(
    v_accion || ' ' || tg_argv[0],
    tg_table_name,
    coalesce(v_despues, v_antes) ->> tg_argv[1],
    null,
    v_cambios);
  return coalesce(new, old);
end;
$$;

create trigger clientes_bitacora         after insert or update or delete on public.clientes         for each row execute function interno.bitacora_maestro('cliente', 'codigo');
create trigger cliente_alias_bitacora    after insert or update or delete on public.cliente_alias    for each row execute function interno.bitacora_maestro('alias', 'alias');
create trigger servicios_bitacora        after insert or update or delete on public.servicios        for each row execute function interno.bitacora_maestro('servicio', 'codigo');
create trigger contratos_bitacora        after insert or update or delete on public.contratos        for each row execute function interno.bitacora_maestro('contrato', 'codigo');
create trigger proyectos_bitacora        after insert or update or delete on public.proyectos        for each row execute function interno.bitacora_maestro('proyecto', 'codigo');
create trigger categorias_bitacora       after insert or update or delete on public.categorias_gasto for each row execute function interno.bitacora_maestro('subcategoría', 'subcategoria');
create trigger tecnicos_bitacora         after insert or update or delete on public.tecnicos         for each row execute function interno.bitacora_maestro('técnico', 'codigo');
create trigger parametros_bitacora       after update on public.parametros                           for each row execute function interno.bitacora_maestro('parámetros', 'id');
create trigger usuario_roles_bitacora    after insert or update or delete on public.usuario_roles    for each row execute function interno.bitacora_maestro('rol de usuario', 'usuario_id');
create trigger perfiles_bitacora         after insert or update on public.perfiles                   for each row execute function interno.bitacora_maestro('usuario', 'nombre');

-- -----------------------------------------------------------------------------
-- 11. No dejar el sistema sin administrador (HU-11.2, esc. 5)
-- -----------------------------------------------------------------------------

create function interno.exigir_un_admin() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.usuario_roles ur
    join public.perfiles p on p.id = ur.usuario_id
    where ur.rol = 'admin' and p.activo
  ) then
    raise exception 'ULTIMO_ADMIN' using errcode = 'P0001',
      detail = 'Debe quedar al menos un administrador activo.';
  end if;
  return null;
end;
$$;
-- Diferidos al final de la transacción: permiten traspasar el rol en una sola operación.
create constraint trigger usuario_roles_un_admin after delete or update on public.usuario_roles
  deferrable initially deferred for each row execute function interno.exigir_un_admin();
create constraint trigger perfiles_un_admin after update of activo on public.perfiles
  deferrable initially deferred for each row execute function interno.exigir_un_admin();

-- -----------------------------------------------------------------------------
-- 12. Vistas base (security_invoker: aplican el RLS de quien consulta)
-- -----------------------------------------------------------------------------

-- Cliente efectivo: resuelve la unificación sin tocar el histórico (HU-05.2).
create view public.v_clientes with (security_invoker = true) as
select c.*,
       coalesce(c.unificado_en, c.id) as cliente_efectivo_id
from public.clientes c;

create view public.v_costo_hora with (security_invoker = true) as
select t.*,
       case when t.tipo = 'planilla' and t.horas_productivas > 0
            then round((t.pago * (1 + t.cargas_pct / 100) + t.otros) / t.horas_productivas, 2)
       end as costo_hora
from public.tecnicos t;

-- Valores de cada ticket: congelados si el mes se cerró, calculados en vivo si está abierto (D7).
create view public.v_tickets with (security_invoker = true) as
with p as (select * from public.parametros where id = 1),
calc as (
  select tk.*,
         coalesce(tk.ajuste, greatest(p.minimo, ceil(tk.horas / p.fraccion) * p.fraccion)) as horas_cobrar_vivo,
         coalesce(k.tarifa_extra, p.tarifa) as tarifa_vivo,
         coalesce(ch.costo_hora, 0) as costo_hora_vivo,
         (k.horas_incluidas is not null) as en_bolsa,
         ch.tipo as tipo_tecnico
  from public.tickets tk
  cross join p
  left join public.contratos k on k.id = tk.contrato_id
  join public.v_costo_hora ch on ch.id = tk.tecnico_id
)
select c.id, c.codigo, c.fecha, c.mes, c.origen, c.tecnico_id, c.cliente_id, c.contrato_id, c.proyecto_id,
       c.servicio_codigo, c.horas, c.ajuste, c.descripcion, c.factura_linea_id, c.lote_id, c.en_bolsa, c.tipo_tecnico,
       coalesce(c.horas_cobrar_cierre, c.horas_cobrar_vivo) as horas_cobrar,
       coalesce(c.tarifa_cierre, c.tarifa_vivo)             as tarifa,
       coalesce(c.costo_hora_cierre, c.costo_hora_vivo)     as costo_hora,
       round(coalesce(c.horas_cobrar_cierre, c.horas_cobrar_vivo) * coalesce(c.tarifa_cierre, c.tarifa_vivo), 2) as valor,
       round(c.horas * coalesce(c.costo_hora_cierre, c.costo_hora_vivo), 2) as costo,
       case when f.estado = 'emitida' then 'facturado'
            when c.en_bolsa then 'bolsa'
            else 'sin_facturar' end as estado_facturacion
from calc c
left join public.factura_lineas fl on fl.id = c.factura_linea_id
left join public.facturas f on f.id = fl.factura_id;

-- Naturaleza efectiva de cada egreso: la congelada si el mes se cerró (D6).
create view public.v_egresos with (security_invoker = true) as
select e.*,
       coalesce(e.naturaleza_cierre, cg.naturaleza) as naturaleza,
       case when e.naturaleza_cierre is not null then e.grupo_cierre else cg.grupo end as grupo,
       cg.categoria, cg.subcategoria,
       coalesce(e.cliente_id, f.cliente_id) as cliente_vinculo_id,
       (coalesce(e.naturaleza_cierre, cg.naturaleza) = 'directo'
         and e.factura_linea_id is null and e.contrato_id is null and e.proyecto_id is null) as directo_sin_vinculo
from public.egresos e
join public.categorias_gasto cg on cg.id = e.subcategoria_id
left join public.factura_lineas fl on fl.id = e.factura_linea_id
left join public.facturas f on f.id = fl.factura_id;

create view public.v_facturas with (security_invoker = true) as
select f.*,
       coalesce(c.unificado_en, c.id) as cliente_efectivo_id,
       coalesce(tot.total, 0) as total,
       coalesce(cd.costo_directo, 0) as costo_directo,
       coalesce(mo.mano_obra, 0) as mano_obra,
       coalesce(tot.total, 0) - coalesce(cd.costo_directo, 0) - coalesce(mo.mano_obra, 0) as margen
from public.facturas f
join public.clientes c on c.id = f.cliente_id
left join lateral (select sum(subtotal) as total from public.factura_lineas where factura_id = f.id) tot on true
left join lateral (
  select sum(e.monto) as costo_directo
  from public.egresos e join public.factura_lineas fl on fl.id = e.factura_linea_id
  where fl.factura_id = f.id and e.estado = 'aprobado'
) cd on true
left join lateral (
  select sum(t.costo) as mano_obra
  from public.v_tickets t join public.factura_lineas fl on fl.id = t.factura_linea_id
  where fl.factura_id = f.id
) mo on true;

-- -----------------------------------------------------------------------------
-- 13. Permisos y RLS
-- -----------------------------------------------------------------------------

-- Supabase da por defecto TODOS los permisos de tabla a anon y authenticated.
-- Se quitan todos y se dan solo los necesarios (un permiso por columna no anula uno de tabla).
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from anon;

-- Lectura para usuarios con sesión; la RLS decide qué filas.
-- Movimientos, periodos, lotes, bitácora y usuarios: sin escritura directa, SOLO por RPC (security definer).
grant select on all tables in schema public to authenticated;

-- Maestros: escritura directa bajo RLS (sin borrar: se desactivan).
grant insert, update on
  public.cliente_alias, public.servicios, public.contratos,
  public.proyectos, public.categorias_gasto, public.tecnicos, public.lineas_servicio
to authenticated;
-- Clientes: unificado_en queda fuera; solo lo cambia la RPC unificar_clientes.
grant insert (nombre, tipo, estado, industria, contacto, correo, notas),
      update (nombre, tipo, estado, industria, contacto, correo, notas)
  on public.clientes to authenticated;
grant update (fraccion, minimo, tarifa, umbral, alerta_dias, actualizado_en) on public.parametros to authenticated;
grant delete on public.cliente_alias to authenticated;

grant execute on function interno.usuario_activo(), interno.tiene_rol(text) to authenticated;

alter table public.perfiles              enable row level security;
alter table public.usuario_roles         enable row level security;
alter table public.parametros            enable row level security;
alter table public.periodos              enable row level security;
alter table public.lineas_servicio       enable row level security;
alter table public.servicios             enable row level security;
alter table public.clientes              enable row level security;
alter table public.cliente_alias         enable row level security;
alter table public.contratos             enable row level security;
alter table public.proyectos             enable row level security;
alter table public.categorias_gasto      enable row level security;
alter table public.tecnicos              enable row level security;
alter table public.lotes                 enable row level security;
alter table public.facturas              enable row level security;
alter table public.factura_lineas        enable row level security;
alter table public.egresos               enable row level security;
alter table public.tickets               enable row level security;
alter table public.excedentes_facturados enable row level security;
alter table public.bitacora              enable row level security;

-- Lectura: cualquier usuario activo ve todo (matriz HU-11.3: todos los roles consultan).
do $$
declare t text;
begin
  foreach t in array array['parametros', 'periodos', 'lineas_servicio', 'servicios', 'clientes', 'cliente_alias',
                           'contratos', 'proyectos', 'categorias_gasto', 'tecnicos', 'lotes', 'facturas',
                           'factura_lineas', 'egresos', 'tickets', 'excedentes_facturados', 'bitacora', 'perfiles']
  loop
    execute format('create policy %I on public.%I for select to authenticated using (interno.usuario_activo())',
                   t || '_leer', t);
  end loop;
end;
$$;

-- Roles: cada usuario ve los suyos; el admin ve todos.
create policy usuario_roles_leer on public.usuario_roles for select to authenticated
  using (usuario_id = auth.uid() or interno.tiene_rol('admin'));

-- Escritura de maestros: solo el rol "maestros".
do $$
declare t text;
begin
  foreach t in array array['lineas_servicio', 'servicios', 'clientes', 'cliente_alias', 'contratos',
                           'proyectos', 'categorias_gasto', 'tecnicos']
  loop
    execute format('create policy %I on public.%I for insert to authenticated with check (interno.tiene_rol(''maestros''))', t || '_crear', t);
    execute format('create policy %I on public.%I for update to authenticated using (interno.tiene_rol(''maestros'')) with check (interno.tiene_rol(''maestros''))', t || '_modificar', t);
  end loop;
end;
$$;
create policy cliente_alias_eliminar on public.cliente_alias for delete to authenticated
  using (interno.tiene_rol('maestros'));
create policy parametros_modificar on public.parametros for update to authenticated
  using (interno.tiene_rol('maestros')) with check (interno.tiene_rol('maestros'));


commit;
