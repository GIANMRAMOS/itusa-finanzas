-- =============================================================================
-- ITUSA Sistema Financiero · Migración 017 · Vínculo de líneas de factura a proyecto o contrato
-- Diseño: documentacion/planes/HU-vinculo-lineas-factura-micro-plan.md
--
-- Contenido:
--   · El destino de una factura (contrato o proyecto) pasa de la cabecera a cada línea: factura_lineas gana cliente_id
--     (denormalizado, con FK compuestas que garantizan el mismo cliente), contrato_id y proyecto_id. Regla 1: una línea va
--     completa a UN solo destino (check num_nonnulls <= 1).
--   · La cabecera facturas.contrato_id / proyecto_id queda DERIVADA por trigger: tiene destino solo si todas las líneas
--     comparten el mismo; si no (repartida o sin asignar) queda nula. Un trigger-guardia impide escribirla a mano.
--   · Copia inicial (regla 3): cada línea recibe el destino de su cabecera, también en meses cerrados (sin abrirlos). Ningún
--     total cambia: la migración lo verifica (VINCULO_TOTALES_DIFIEREN) contra una foto previa de v_proyectos,
--     v_reporte_contratos_mes y v_resultado_mes.
--   · Dos RPC (solo finanzas y admin, con bitácora): asignar_lineas_factura y quitar_lineas_factura. Masivas, todo o nada,
--     solo en meses abiertos (regla 2). Reasignar una línea exige quitarla antes (LINEA_YA_ASIGNADA).
--   · contabilizar_lote_facturas y revertir_lote trabajan con el vínculo por línea (R1, R2, R7); D2: una recarga con
--     referencia NO toca las facturas ya repartidas y el resultado informa cuántas conservó (repartos_conservados).
--   · v_proyectos y v_reporte_contratos_mes suman por línea. D1: la nota de crédito resta a cada contrato en proporción al
--     peso de sus líneas en la factura de origen (con destino único el peso es 1: no cambia nada).
--   · v_factura_lineas y v_facturas_listado ganan columnas nuevas al final. interno.uso_maestro cuenta facturas por línea.
--
-- GATE 1 (aprobado): modelo por línea con cabecera derivada, D1 prorrateo de notas, D2 repartos conservados, D3 permiso
-- factura.asignar (finanzas y admin), D4 destinos cerrados o no vigentes admitidos (solo se exige mes abierto), D5 número 017.
--
-- Reversible: SÍ, con supabase/rollback/20261215120000_vinculo_lineas_factura.down.sql, mientras ninguna factura esté
-- repartida (si lo está, aborta con VINCULO_EN_USO). Destructiva: la migración NO (solo añade; la cabecera no cambia de valor).
-- Dependencias: 001 a 016.
-- Despliegue: sale junto con el front. Un front viejo contra la 017 funciona: la cabecera sigue existiendo y es coherente.
-- =============================================================================

begin;

-- Bitácora sin sesión = origen «Migración» (H-P5). Es local a esta transacción.
set local sifi.migracion = 'on';

-- -----------------------------------------------------------------------------
-- 1. Precondición (no se escribe nada antes)
-- -----------------------------------------------------------------------------
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'factura_lineas' and column_name in ('cliente_id', 'contrato_id', 'proyecto_id')
  ) then
    raise exception 'VINCULO_LINEAS_YA_APLICADO' using errcode = 'P0001',
      detail = 'factura_lineas ya tiene columnas de vínculo. Aplica primero la bajada de la 017.';
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 2. Respaldo y fotos previas de totales
-- -----------------------------------------------------------------------------
create schema respaldo_017;
revoke all on schema respaldo_017 from public, anon, authenticated;
create table respaldo_017.facturas_destino as
  select f.id, f.cliente_id, f.contrato_id, f.proyecto_id from public.facturas f;
revoke all on all tables in schema respaldo_017 from public, anon, authenticated;

-- Las vistas filtran por interno.usuario_activo(): para leerlas desde la migración se usa un perfil activo (solo si hay
-- facturas que comparar). La foto y la comparación final usan fila completa (to_jsonb).
do $$
declare
  v_uid uuid;
begin
  if exists (select 1 from public.facturas) then
    select p.id into v_uid from public.perfiles p where p.activo order by p.id limit 1;
    if v_uid is null then
      raise exception 'VINCULO_SIN_USUARIO_ACTIVO' using errcode = 'P0001',
        detail = 'Hay facturas pero ningún perfil activo para verificar los totales de las vistas.';
    end if;
    perform set_config('request.jwt.claim.sub', v_uid::text, true);
  end if;
end $$;

create temp table _antes_proy on commit drop as select p.id as clave, to_jsonb(p) as fila from public.v_proyectos p;
create temp table _antes_ctr on commit drop as
  select r.mes::text || '|' || r.contrato_id as clave, to_jsonb(r) as fila from public.v_reporte_contratos_mes r;
create temp table _antes_res on commit drop as select r.mes::text as clave, to_jsonb(r) as fila from public.v_resultado_mes r;
do $$ begin perform set_config('request.jwt.claim.sub', '', true); end $$;

-- -----------------------------------------------------------------------------
-- 3. Columnas de vínculo en factura_lineas (R6: cliente_id denormalizado con FK compuestas)
-- -----------------------------------------------------------------------------
alter table public.facturas add constraint facturas_id_cliente_uk unique (id, cliente_id);

alter table public.factura_lineas
  add column cliente_id  bigint,
  add column contrato_id bigint,
  add column proyecto_id bigint;

-- Copia inicial (regla 3): cada línea toma el cliente y el destino de su cabecera, también en meses cerrados. Se
-- deshabilita solo el candado de mes (precedente: 007) y no se abre ningún mes.
alter table public.factura_lineas disable trigger factura_lineas_mes_abierto;
update public.factura_lineas fl
   set cliente_id = f.cliente_id, contrato_id = f.contrato_id, proyecto_id = f.proyecto_id
  from public.facturas f
 where f.id = fl.factura_id;
alter table public.factura_lineas enable trigger factura_lineas_mes_abierto;

alter table public.factura_lineas alter column cliente_id set not null;
-- Si la carga cambia el cliente de la factura, la línea lo sigue (las que tengan destino lo impiden: ver la carga).
alter table public.factura_lineas
  add constraint factura_lineas_factura_cliente_fk
    foreign key (factura_id, cliente_id) references public.facturas (id, cliente_id) on update cascade,
  add constraint factura_lineas_contrato_fk
    foreign key (contrato_id, cliente_id) references public.contratos (id, cliente_id),
  add constraint factura_lineas_proyecto_fk
    foreign key (proyecto_id, cliente_id) references public.proyectos (id, cliente_id),
  -- Regla 1: una línea va completa a un solo destino.
  add constraint factura_lineas_un_destino check (num_nonnulls(contrato_id, proyecto_id) <= 1);
create index factura_lineas_proyecto_idx on public.factura_lineas (proyecto_id) where proyecto_id is not null;
create index factura_lineas_contrato_idx on public.factura_lineas (contrato_id) where contrato_id is not null;

-- El cliente de la línea se rellena solo desde su factura: quien inserta líneas no necesita conocerlo.
create function interno.factura_linea_cliente() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  select f.cliente_id into new.cliente_id from public.facturas f where f.id = new.factura_id;
  return new;
end;
$$;
create trigger factura_lineas_cliente before insert on public.factura_lineas
  for each row execute function interno.factura_linea_cliente();

-- -----------------------------------------------------------------------------
-- 4. Cabecera derivada (R4)
-- -----------------------------------------------------------------------------
-- Deja en la cabecera el destino común de las líneas: si todas van al mismo contrato (o proyecto), ese; si no (sin
-- líneas, sin asignar o repartidas), ninguno. Solo escribe si cambia.
create function interno.derivar_destino_factura(p_factura_id bigint) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_contrato bigint;
  v_proyecto bigint;
  v_previo   text := coalesce(current_setting('sifi.derivando', true), '');
begin
  select case when count(*) > 0 and count(l.contrato_id) = count(*) and count(distinct l.contrato_id) = 1 then min(l.contrato_id) end,
         case when count(*) > 0 and count(l.proyecto_id) = count(*) and count(distinct l.proyecto_id) = 1 then min(l.proyecto_id) end
    into v_contrato, v_proyecto
    from public.factura_lineas l where l.factura_id = p_factura_id;

  perform set_config('sifi.derivando', 'on', true);
  update public.facturas f set contrato_id = v_contrato, proyecto_id = v_proyecto
   where f.id = p_factura_id
     and (f.contrato_id is distinct from v_contrato or f.proyecto_id is distinct from v_proyecto);
  perform set_config('sifi.derivando', v_previo, true);
end;
$$;

create function interno.derivar_destino_tras_linea() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    perform interno.derivar_destino_factura(old.factura_id);
    return old;
  end if;
  perform interno.derivar_destino_factura(new.factura_id);
  if tg_op = 'UPDATE' and old.factura_id <> new.factura_id then
    perform interno.derivar_destino_factura(old.factura_id);
  end if;
  return new;
end;
$$;
create trigger factura_lineas_derivar_destino
  after insert or delete or update of contrato_id, proyecto_id, factura_id on public.factura_lineas
  for each row execute function interno.derivar_destino_tras_linea();

-- Guardia: la cabecera solo se escribe por la derivación (o por una migración).
create function interno.guardar_destino_derivado() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(current_setting('sifi.derivando', true), '') = 'on'
     or coalesce(current_setting('sifi.migracion', true), '') = 'on' then
    return new;
  end if;
  if (tg_op = 'INSERT' and (new.contrato_id is not null or new.proyecto_id is not null))
     or (tg_op = 'UPDATE' and (new.contrato_id is distinct from old.contrato_id or new.proyecto_id is distinct from old.proyecto_id)) then
    raise exception 'FACTURA_DESTINO_DERIVADO' using errcode = 'P0001',
      detail = 'El destino de una factura se asigna por línea (asignar_lineas_factura).';
  end if;
  return new;
end;
$$;
create trigger facturas_destino_derivado before insert or update of contrato_id, proyecto_id on public.facturas
  for each row execute function interno.guardar_destino_derivado();

revoke all on function interno.factura_linea_cliente(), interno.derivar_destino_factura(bigint),
                       interno.derivar_destino_tras_linea(), interno.guardar_destino_derivado()
  from public, anon, authenticated;

-- La copia dejó cada cabecera igual a lo que se deriva de sus líneas (la cabecera no cambió de valor).
do $$
declare
  v_lista text;
begin
  select string_agg(x.num::text, ', ' order by x.num) into v_lista
  from (
    select f.num
    from public.facturas f
    join (select l.factura_id,
                 case when count(l.contrato_id) = count(*) and count(distinct l.contrato_id) = 1 then min(l.contrato_id) end as c,
                 case when count(l.proyecto_id) = count(*) and count(distinct l.proyecto_id) = 1 then min(l.proyecto_id) end as p
            from public.factura_lineas l group by l.factura_id) d on d.factura_id = f.id
    where f.contrato_id is distinct from d.c or f.proyecto_id is distinct from d.p
    limit 20
  ) x;
  if v_lista is not null then
    raise exception 'VINCULO_DERIVADA_DIFIERE' using errcode = 'P0001', detail = 'Facturas: ' || v_lista;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 5. Ayudas y RPC de la carga de QuickBooks (R1, R2, R7, D2)
-- -----------------------------------------------------------------------------
-- Inserta las líneas de una factura o de una nota. Cada elemento trae servicio_codigo, descripcion, cantidad y
-- precio; n sale del elemento (foto de reversión) o, si no lo trae, de su posición. p_recortar quita espacios
-- extremos de la descripción (datos del archivo); la foto se restaura tal cual para que quede idéntica.
-- 017: al restaurar una foto (p_recortar = false) las líneas de factura pueden traer contrato_id y proyecto_id; las líneas
-- de un archivo los ignoran (nacen sin destino).
create or replace function interno.escribir_lineas_carga(p_tipo text, p_documento_id bigint, p_lineas jsonb, p_recortar boolean)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_tipo = 'factura' then
    insert into public.factura_lineas (factura_id, n, servicio_codigo, descripcion, cantidad, precio, contrato_id, proyecto_id)
    select p_documento_id,
           coalesce((e.value ->> 'n')::smallint, e.ordinality::smallint),
           btrim(e.value ->> 'servicio_codigo'),
           case when p_recortar then btrim(e.value ->> 'descripcion') else e.value ->> 'descripcion' end,
           round((e.value ->> 'cantidad')::numeric, 2),
           round((e.value ->> 'precio')::numeric, 2),
           case when not p_recortar then (e.value ->> 'contrato_id')::bigint end,
           case when not p_recortar then (e.value ->> 'proyecto_id')::bigint end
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

-- Versión de la 014 con el vínculo por línea: la factura nueva nace sin destino, la referencia de la carga se aplica a
-- todas sus líneas (R2) y una recarga conserva el vínculo de las líneas que no cambian (R1), salvo D2.
create or replace function public.contabilizar_lote_facturas(p_lote jsonb, p_documentos jsonb, p_alias jsonb)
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
  v_desde       date;
  v_hasta       date;
  v_cliente_antes text;
  v_cliente_ahora text;
  v_dest_llega  boolean;
  v_repartida   boolean;
  v_conservar   boolean;
  v_perdidas    integer;
  v_lineas_sin_vinculo integer := 0;
  v_nums_perdidos integer[] := '{}';
  v_n_repartos  integer := 0;
  v_nums_repartos integer[] := '{}';
begin
  -- 1. Rol y forma del lote
  if not interno.tiene_algun_rol(array['finanzas', 'admin']) then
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
                  when interno.a_numero(p_lote ->> 'filas') = trunc(interno.a_numero(p_lote ->> 'filas'))
                   and interno.a_numero(p_lote ->> 'filas') between 0 and 100000000
                  then interno.a_numero(p_lote ->> 'filas')::integer end;
  v_rechazadas := case when not (p_lote ? 'rechazadas') then 0
                       when interno.a_numero(p_lote ->> 'rechazadas') = trunc(interno.a_numero(p_lote ->> 'rechazadas'))
                        and interno.a_numero(p_lote ->> 'rechazadas') between 0 and 100000000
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
    v_cliente_id := interno.a_id(v_elem ->> 'cliente_id');
    select * into v_cliente from public.clientes c where c.id = v_cliente_id;
    if v_alias_txt = '' or not found then
      raise exception 'CARGA_CLIENTE_INVALIDO' using errcode = 'P0001', detail = 'ALIAS:' || v_alias_txt || '|no_existe';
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
    v_existe := false; v_ex_id := null; v_ex_fecha := null; v_ex_cliente := null;
    if v_tipo = 'factura' then
      select f.id, f.fecha, f.cliente_id into v_ex_id, v_ex_fecha, v_ex_cliente
        from public.facturas f where f.num = v_num for update;
      v_existe := found;
      if exists (select 1 from public.notas_credito n where n.num = v_num) then
        raise exception 'CARGA_NUM_EN_OTRO_TIPO' using errcode = 'P0001', detail = v_etq;
      end if;
    else
      select n.id, n.fecha, n.cliente_id into v_ex_id, v_ex_fecha, v_ex_cliente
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
    if v_fecha < interno.fecha_inicio_sistema() then
      raise exception 'CARGA_FECHA_ANTERIOR_A_SISTEMA' using errcode = 'P0001',
        detail = v_etq || '|' || to_char(interno.fecha_inicio_sistema(), 'YYYY-MM');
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
    v_cliente_id := interno.a_id(v_elem ->> 'cliente_id');
    select * into v_cliente from public.clientes c where c.id = v_cliente_id;
    if not found then
      raise exception 'CARGA_CLIENTE_INVALIDO' using errcode = 'P0001', detail = v_etq || '|no_existe';
    end if;
    if v_cliente.estado <> 'activo' then
      raise exception 'CARGA_CLIENTE_INVALIDO' using errcode = 'P0001', detail = v_etq || '|inactivo';
    end if;

    if v_tipo = 'factura' then
      -- Referencia opcional (mismas reglas de leer_factura_datos con p_emitir = true)
      v_contrato_id := interno.a_id(v_elem ->> 'contrato_id');
      v_proyecto_id := interno.a_id(v_elem ->> 'proyecto_id');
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
      v_origen_num := case when interno.a_numero(v_elem ->> 'factura_origen_num') = trunc(interno.a_numero(v_elem ->> 'factura_origen_num'))
                        and interno.a_numero(v_elem ->> 'factura_origen_num') between 1 and 999999999
                        then interno.a_numero(v_elem ->> 'factura_origen_num')::integer end;
      if v_origen_num is not null then
        select f.id, f.cliente_id, f.estado into v_origen_id, v_origen_cli, v_origen_est
          from public.facturas f
         where f.num = v_origen_num;
        if not found then
          select c.id, 'emitida' into v_origen_cli, v_origen_est
            from jsonb_array_elements(p_documentos) e
            join public.clientes c on c.id = interno.a_id(e.value ->> 'cliente_id')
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
    v_cliente_id := interno.a_id(v_elem ->> 'cliente_id');
    v_contrato_id := interno.a_id(v_elem ->> 'contrato_id');
    v_proyecto_id := interno.a_id(v_elem ->> 'proyecto_id');
    select coalesce(sum(round(round(interno.a_numero(e.value ->> 'cantidad'), 2) * round(interno.a_numero(e.value ->> 'precio'), 2), 2)), 0)
      into v_total from jsonb_array_elements(v_elem -> 'lineas') e;
    select c.nombre into v_cliente_ahora from public.clientes c where c.id = v_cliente_id;

    if v_tipo = 'factura' then
      if v_disp[v_ord] = 'crear' then
        -- 017: la factura nace sin destino; la referencia de la carga (R2) se aplica a todas sus líneas y la cabecera
        -- se deriva sola.
        insert into public.facturas (num, fecha, cliente_id, estado, origen, lote_id, registrado_por, emitida_en)
        values (v_num, v_fecha, v_cliente_id, 'emitida', 'carga', v_lote_id, v_usuario, now())
        returning id into v_doc_id;
        perform interno.escribir_lineas_carga('factura', v_doc_id, v_elem -> 'lineas', true);
        if v_contrato_id is not null or v_proyecto_id is not null then
          update public.factura_lineas set contrato_id = v_contrato_id, proyecto_id = v_proyecto_id
           where factura_id = v_doc_id;
        end if;
        v_antes := null;
        v_n_crear_f := v_n_crear_f + 1;
        v_nums_crear_f := array_append(v_nums_crear_f, v_num);
      else
        select * into v_f from public.facturas f where f.num = v_num;
        v_doc_id := v_f.id;
        select coalesce(jsonb_agg(jsonb_build_object('n', l.n, 'servicio_codigo', l.servicio_codigo, 'descripcion', l.descripcion,
                                                     'cantidad', l.cantidad, 'precio', l.precio,
                                                     'contrato_id', l.contrato_id, 'proyecto_id', l.proyecto_id) order by l.n), '[]'::jsonb),
               coalesce(sum(l.subtotal), 0)
          into v_lineas_antes, v_total_antes
          from public.factura_lineas l where l.factura_id = v_doc_id;
        v_antes := jsonb_build_object('cabecera', to_jsonb(v_f) - array['id', 'creado_en', 'mes', 'segmento'],
                                      'lineas', v_lineas_antes);
        select c.nombre into v_cliente_antes from public.clientes c where c.id = v_f.cliente_id;
        -- 017: el destino vive en las líneas. Si llega una referencia (R2) va a todas las líneas, salvo que la factura
        -- ya esté repartida o parcialmente asignada (D2): ese reparto se conserva y se informa. Si no llega, se
        -- restaura el vínculo de las líneas que siguen igual (mismo n y mismo servicio) y se cuentan las que lo pierden.
        v_dest_llega := v_contrato_id is not null or v_proyecto_id is not null;
        select count(*) > 0 and not (
                 count(*) filter (where l.contrato_id is null and l.proyecto_id is null) = count(*)
                 or (count(*) filter (where l.proyecto_id is not null) = count(*) and count(distinct l.proyecto_id) = 1)
                 or (count(*) filter (where l.contrato_id is not null) = count(*) and count(distinct l.contrato_id) = 1))
          into v_repartida
          from public.factura_lineas l where l.factura_id = v_doc_id;
        v_conservar := v_cliente_id = v_f.cliente_id and (not v_dest_llega or v_repartida);
        v_desde := case when v_cliente_id = v_f.cliente_id then v_f.desde end;
        v_hasta := case when v_cliente_id = v_f.cliente_id then v_f.hasta end;
        -- Las líneas se borran antes de tocar la cabecera: la cabecera queda sin destino (derivada) y, si el cliente
        -- cambia, ninguna línea apunta a un contrato o proyecto del cliente anterior.
        delete from public.factura_lineas where factura_id = v_doc_id;
        update public.facturas
           set fecha = v_fecha, cliente_id = v_cliente_id,
               desde = v_desde, hasta = v_hasta, estado = 'emitida', origen = 'carga', lote_id = v_lote_id,
               emitida_en = coalesce(v_f.emitida_en, now())
         where id = v_doc_id;
        perform interno.escribir_lineas_carga('factura', v_doc_id, v_elem -> 'lineas', true);
        if v_conservar then
          update public.factura_lineas l
             set contrato_id = a.contrato_id, proyecto_id = a.proyecto_id
            from jsonb_to_recordset(v_lineas_antes) as a(n smallint, servicio_codigo text, contrato_id bigint, proyecto_id bigint)
           where l.factura_id = v_doc_id and l.n = a.n and l.servicio_codigo = a.servicio_codigo
             and (a.contrato_id is not null or a.proyecto_id is not null);
          if v_dest_llega then
            v_n_repartos := v_n_repartos + 1;
            v_nums_repartos := array_append(v_nums_repartos, v_num);
          end if;
        elsif v_dest_llega then
          update public.factura_lineas set contrato_id = v_contrato_id, proyecto_id = v_proyecto_id
           where factura_id = v_doc_id;
        end if;
        if not (v_dest_llega and not v_conservar) then
          select count(*) into v_perdidas
            from jsonb_to_recordset(v_lineas_antes) as a(n smallint, servicio_codigo text, contrato_id bigint, proyecto_id bigint)
           where (a.contrato_id is not null or a.proyecto_id is not null)
             and not exists (select 1 from public.factura_lineas l
                              where l.factura_id = v_doc_id and l.n = a.n and l.servicio_codigo = a.servicio_codigo
                                and l.contrato_id is not distinct from a.contrato_id
                                and l.proyecto_id is not distinct from a.proyecto_id);
          if v_perdidas > 0 then
            v_lineas_sin_vinculo := v_lineas_sin_vinculo + v_perdidas;
            v_nums_perdidos := array_append(v_nums_perdidos, v_num);
          end if;
        end if;
        v_n_act_f := v_n_act_f + 1;
        v_nums_act_f := array_append(v_nums_act_f, v_num);
      end if;
      v_monto_f := v_monto_f + v_total;
    else
      v_origen_num := case when interno.a_numero(v_elem ->> 'factura_origen_num') = trunc(interno.a_numero(v_elem ->> 'factura_origen_num'))
                        and interno.a_numero(v_elem ->> 'factura_origen_num') between 1 and 999999999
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
                       'nums_notas_creadas', to_jsonb(v_nums_crear_n), 'nums_notas_actualizadas', to_jsonb(v_nums_act_n),
                       'lineas_sin_vinculo', v_lineas_sin_vinculo, 'facturas_con_vinculo_perdido', to_jsonb(v_nums_perdidos),
                       'repartos_conservados', v_n_repartos, 'nums_repartos_conservados', to_jsonb(v_nums_repartos)));

  return jsonb_build_object('lote_id', v_lote_id, 'codigo', v_codigo_lote,
                            'facturas_creadas', v_n_crear_f, 'facturas_actualizadas', v_n_act_f,
                            'notas_creadas', v_n_crear_n, 'notas_actualizadas', v_n_act_n,
                            'omitidas', v_n_omitidas, 'monto', v_monto_f - v_monto_n,
                            'lineas_sin_vinculo', v_lineas_sin_vinculo, 'facturas_con_vinculo_perdido', to_jsonb(v_nums_perdidos),
                            'repartos_conservados', v_n_repartos);
end;
$$;

-- Reversión (R7): las líneas se restauran con el vínculo de la foto; una foto anterior a la 017 aplica el destino de la
-- cabecera a todas sus líneas.
create or replace function public.revertir_lote(p_id bigint, p_motivo text) returns void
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
  v_foto_nueva boolean;
  v_descartados integer := 0;
  v_perdidas_vinculo integer;
begin
  if not interno.tiene_algun_rol(array['finanzas', 'admin']) then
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

  -- Lo creado se borra (sus líneas caen en cascada). Primero las notas: pueden apuntar a las facturas.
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
      -- 017: la foto de una carga posterior a la 017 trae el vínculo de cada línea; la anterior solo el destino de la
      -- cabecera, que se aplica a todas sus líneas (el estado que tenía entonces).
      v_foto_nueva := coalesce((v_ld.antes -> 'lineas' -> 0) ? 'proyecto_id', false);
      select count(*) into v_perdidas_vinculo
        from public.factura_lineas l
       where l.factura_id = v_ld.documento_id and (l.contrato_id is not null or l.proyecto_id is not null)
         and not exists (
           select 1 from jsonb_to_recordset(v_ld.antes -> 'lineas') as a(n smallint, servicio_codigo text, contrato_id bigint, proyecto_id bigint)
            where a.n = l.n and a.servicio_codigo = l.servicio_codigo
              and (case when v_foto_nueva then a.contrato_id else v_f.contrato_id end) is not distinct from l.contrato_id
              and (case when v_foto_nueva then a.proyecto_id else v_f.proyecto_id end) is not distinct from l.proyecto_id);
      v_descartados := v_descartados + v_perdidas_vinculo;
      -- Las líneas se borran antes que la cabecera: la cabecera queda sin destino (derivada) y el cambio de cliente
      -- no choca con vínculos del cliente actual.
      delete from public.factura_lineas where factura_id = v_ld.documento_id;
      update public.facturas
         set fecha = v_f.fecha, cliente_id = v_f.cliente_id,
             desde = v_f.desde, hasta = v_f.hasta, estado = v_f.estado, origen = v_f.origen, lote_id = v_f.lote_id,
             registrado_por = v_f.registrado_por, emitida_en = v_f.emitida_en
       where id = v_ld.documento_id;
      perform interno.escribir_lineas_carga('factura', v_ld.documento_id, v_ld.antes -> 'lineas', false);
      if not v_foto_nueva and (v_f.contrato_id is not null or v_f.proyecto_id is not null) then
        update public.factura_lineas set contrato_id = v_f.contrato_id, proyecto_id = v_f.proyecto_id
         where factura_id = v_ld.documento_id;
      end if;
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

  v_datos := v_datos || jsonb_build_object('vinculos_descartados', v_descartados);
  perform interno.registrar('Revertir carga', 'lotes', v_l.codigo, v_motivo, v_datos);
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. RPC: asignar y quitar líneas de factura (masivas, todo o nada)
-- -----------------------------------------------------------------------------

-- Asigna las líneas dadas a un proyecto o a un contrato (exactamente uno). Devuelve cuántas líneas cambió: las que ya
-- estaban en ese destino se ignoran. Solo líneas de facturas del mismo cliente del destino y de meses abiertos; una línea
-- con otro destino hay que quitarla antes.
create function public.asignar_lineas_factura(p_ids bigint[], p_proyecto_id bigint, p_contrato_id bigint) returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  v_ids     bigint[];
  v_n       integer;
  v_codigo  text;
  v_cliente bigint;
  v_lista   text;
  v_cambio  integer;
  v_detalle jsonb;
begin
  if not interno.tiene_algun_rol(array['finanzas', 'admin']) then
    raise exception 'SIN_PERMISO' using errcode = 'P0001';
  end if;

  -- 1. Ids: sin nulos ni repetidos, entre 1 y 1000
  select coalesce(array_agg(distinct x order by x), array[]::bigint[]) into v_ids
  from unnest(p_ids) as x where x is not null;
  v_n := cardinality(v_ids);
  if v_n = 0 then
    raise exception 'SELECCION_VACIA' using errcode = 'P0001';
  end if;
  if v_n > 1000 then
    raise exception 'SELECCION_EXCEDE_TOPE' using errcode = 'P0001', detail = v_n::text;
  end if;

  -- 2. Destino: exactamente uno, que exista
  if num_nonnulls(p_proyecto_id, p_contrato_id) <> 1 then
    raise exception 'DESTINO_INVALIDO' using errcode = 'P0001';
  end if;
  if p_proyecto_id is not null then
    select p.codigo, p.cliente_id into v_codigo, v_cliente from public.proyectos p where p.id = p_proyecto_id;
  else
    select k.codigo, k.cliente_id into v_codigo, v_cliente from public.contratos k where k.id = p_contrato_id;
  end if;
  if v_codigo is null then
    raise exception 'DESTINO_NO_EXISTE' using errcode = 'P0001';
  end if;

  -- 3. Mismo bloqueo que cerrar_mes y la carga; después las facturas y las líneas, en orden fijo
  lock table public.periodos in row exclusive mode;
  perform 1 from public.facturas f
   where f.id in (select l.factura_id from public.factura_lineas l where l.id = any (v_ids)) order by f.id for update;
  perform 1 from public.factura_lineas l where l.id = any (v_ids) order by l.id for update;

  -- 4. Validación de todo el conjunto, en el orden de los códigos
  select string_agg(x::text, ', ' order by x) into v_lista
  from unnest(v_ids) as x
  where not exists (select 1 from public.factura_lineas l where l.id = x);
  if v_lista is not null then
    raise exception 'LINEA_NO_EXISTE' using errcode = 'P0001', detail = v_lista;
  end if;

  select string_agg(distinct f.num::text, ', ') into v_lista
  from public.factura_lineas l join public.facturas f on f.id = l.factura_id
  where l.id = any (v_ids) and f.cliente_id <> v_cliente;
  if v_lista is not null then
    raise exception 'CLIENTE_DISTINTO' using errcode = 'P0001', detail = v_lista;
  end if;

  select string_agg(distinct f.num::text || '/' || to_char(f.mes, 'YYYY-MM'), ', ') into v_lista
  from public.factura_lineas l join public.facturas f on f.id = l.factura_id
  where l.id = any (v_ids) and interno.mes_cerrado(f.mes);
  if v_lista is not null then
    raise exception 'MES_CERRADO' using errcode = 'P0001', detail = v_lista;
  end if;

  select string_agg(f.num::text || '-' || l.n || ' → ' || coalesce(k.codigo, p.codigo), ', ' order by f.num, l.n) into v_lista
  from public.factura_lineas l
  join public.facturas f on f.id = l.factura_id
  left join public.contratos k on k.id = l.contrato_id
  left join public.proyectos p on p.id = l.proyecto_id
  where l.id = any (v_ids)
    and (l.contrato_id is not null or l.proyecto_id is not null)
    and (l.contrato_id is distinct from p_contrato_id or l.proyecto_id is distinct from p_proyecto_id);
  if v_lista is not null then
    raise exception 'LINEA_YA_ASIGNADA' using errcode = 'P0001', detail = v_lista;
  end if;

  -- 5. Escritura (los triggers derivan la cabecera y el candado de mes vuelve a comprobar cada línea)
  select coalesce(jsonb_agg(jsonb_build_object('num', f.num, 'n', l.n, 'subtotal', l.subtotal) order by f.num, l.n), '[]'::jsonb)
    into v_detalle
  from public.factura_lineas l join public.facturas f on f.id = l.factura_id
  where l.id = any (v_ids)
    and (l.contrato_id is distinct from p_contrato_id or l.proyecto_id is distinct from p_proyecto_id);

  update public.factura_lineas l set contrato_id = p_contrato_id, proyecto_id = p_proyecto_id
   where l.id = any (v_ids)
     and (l.contrato_id is distinct from p_contrato_id or l.proyecto_id is distinct from p_proyecto_id);
  get diagnostics v_cambio = row_count;

  if v_cambio > 0 then
    perform interno.registrar('Asignar líneas de factura', 'factura_lineas', v_codigo,
      v_cambio || ' líneas asignadas a ' || v_codigo,
      jsonb_build_object('destino', v_codigo, 'lineas', v_detalle));
  end if;
  return v_cambio;
end;
$$;

-- Quita el destino de las líneas dadas (quedan sin asignar). El motivo queda en la bitácora. Devuelve cuántas quitó.
create function public.quitar_lineas_factura(p_ids bigint[], p_motivo text) returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  v_ids     bigint[];
  v_n       integer;
  v_motivo  text := btrim(coalesce(p_motivo, ''));
  v_lista   text;
  v_detalle jsonb;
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
    raise exception 'SELECCION_VACIA' using errcode = 'P0001';
  end if;
  if v_n > 1000 then
    raise exception 'SELECCION_EXCEDE_TOPE' using errcode = 'P0001', detail = v_n::text;
  end if;

  lock table public.periodos in row exclusive mode;
  perform 1 from public.facturas f
   where f.id in (select l.factura_id from public.factura_lineas l where l.id = any (v_ids)) order by f.id for update;
  perform 1 from public.factura_lineas l where l.id = any (v_ids) order by l.id for update;

  select string_agg(x::text, ', ' order by x) into v_lista
  from unnest(v_ids) as x
  where not exists (select 1 from public.factura_lineas l where l.id = x);
  if v_lista is not null then
    raise exception 'LINEA_NO_EXISTE' using errcode = 'P0001', detail = v_lista;
  end if;

  select string_agg(f.num::text || '-' || l.n, ', ' order by f.num, l.n) into v_lista
  from public.factura_lineas l join public.facturas f on f.id = l.factura_id
  where l.id = any (v_ids) and l.contrato_id is null and l.proyecto_id is null;
  if v_lista is not null then
    raise exception 'LINEA_SIN_ASIGNAR' using errcode = 'P0001', detail = v_lista;
  end if;

  select string_agg(distinct f.num::text || '/' || to_char(f.mes, 'YYYY-MM'), ', ') into v_lista
  from public.factura_lineas l join public.facturas f on f.id = l.factura_id
  where l.id = any (v_ids) and interno.mes_cerrado(f.mes);
  if v_lista is not null then
    raise exception 'MES_CERRADO' using errcode = 'P0001', detail = v_lista;
  end if;

  -- La bitácora lleva el destino anterior de cada línea.
  select coalesce(jsonb_agg(jsonb_build_object('num', f.num, 'n', l.n, 'subtotal', l.subtotal,
                                               'destino_anterior', coalesce(k.codigo, p.codigo)) order by f.num, l.n), '[]'::jsonb)
    into v_detalle
  from public.factura_lineas l
  join public.facturas f on f.id = l.factura_id
  left join public.contratos k on k.id = l.contrato_id
  left join public.proyectos p on p.id = l.proyecto_id
  where l.id = any (v_ids);

  update public.factura_lineas set contrato_id = null, proyecto_id = null where id = any (v_ids);

  perform interno.registrar('Quitar líneas de factura', 'factura_lineas', 'Líneas de factura', v_motivo,
    jsonb_build_object('motivo', v_motivo, 'lineas', v_detalle));
  return v_n;
end;
$$;

revoke all on function public.asignar_lineas_factura(bigint[], bigint, bigint),
                       public.quitar_lineas_factura(bigint[], text) from public, anon;
grant execute on function public.asignar_lineas_factura(bigint[], bigint, bigint),
                          public.quitar_lineas_factura(bigint[], text) to authenticated;

-- -----------------------------------------------------------------------------
-- 7. Vistas y uso de maestros
-- -----------------------------------------------------------------------------
-- uso_maestro cuenta las facturas de un contrato o proyecto por sus líneas (una factura repartida cuenta en cada destino).
-- v_proyectos y v_reporte_contratos_mes suman por línea (mismas columnas; create or replace conserva los permisos).
create or replace function interno.uso_maestro(p_tipo text, p_clave text) returns jsonb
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
             'proyectos', (select count(*) from public.proyectos x where x.cliente_id = c.id))
      into v_codigo, v_nombre, v_migrado, v_ref
      from public.clientes c where c.id = v_id;
  elsif p_tipo = 'contrato' then
    select c.codigo, c.codigo, c.migrado,
           jsonb_build_object(
             'facturas',   (select count(distinct x.factura_id) from public.factura_lineas x where x.contrato_id = c.id),
             'egresos',    (select count(*) from public.egresos x where x.contrato_id = c.id),
             'tickets',    (select count(*) from public.tickets x where x.contrato_id = c.id))
      into v_codigo, v_nombre, v_migrado, v_ref
      from public.contratos c where c.id = v_id;
  elsif p_tipo = 'proyecto' then
    select c.codigo, c.nombre, c.migrado,
           jsonb_build_object(
             'facturas', (select count(distinct x.factura_id) from public.factura_lineas x where x.proyecto_id = c.id),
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

create or replace view public.v_proyectos with (security_invoker = true) as
with fact as (
  -- 017: el destino vive en la línea. Una factura repartida cuenta una vez en cada proyecto que recibe una de sus líneas.
  select fl.proyecto_id,
         count(distinct f.id) as n_facturas,
         coalesce(sum(fl.subtotal), 0) as facturado
  from public.factura_lineas fl
  join public.facturas f on f.id = fl.factura_id
  where f.estado = 'emitida' and fl.proyecto_id is not null
  group by fl.proyecto_id
),
tk as (
  select t.proyecto_id, sum(t.horas) as horas, sum(t.costo) as mano_obra
  from public.v_tickets t
  where t.proyecto_id is not null
  group by t.proyecto_id
),
eg as (
  select e.proyecto_id,
         sum(e.monto) filter (where e.estado = 'aprobado' and e.naturaleza = 'directo' and e.grupo = 'licencias') as licencias,
         sum(e.monto) filter (where e.estado = 'aprobado' and e.naturaleza = 'directo' and e.grupo = 'hardware_materiales') as hardware_materiales,
         sum(e.monto) filter (where e.estado = 'aprobado' and e.naturaleza = 'directo' and e.grupo = 'tecnicos_subcontratistas') as tecnicos_subcontratistas,
         sum(e.monto) filter (where e.estado = 'aprobado' and e.naturaleza = 'directo'
                                and (e.grupo = 'otros_directos' or e.grupo is null)) as otros_directos,
         sum(e.monto) filter (where e.estado = 'pendiente') as pendientes
  from public.v_egresos e
  where e.proyecto_id is not null
  group by e.proyecto_id
),
base as (
  select p.*,
         ce.id as cliente_efectivo_id,
         ce.nombre as cliente_nombre,
         coalesce(fact.facturado, 0) as facturado,
         coalesce(fact.n_facturas, 0)::integer as n_facturas,
         coalesce(tk.horas, 0) as horas,
         coalesce(tk.mano_obra, 0) as mano_obra,
         coalesce(eg.licencias, 0) as licencias,
         coalesce(eg.hardware_materiales, 0) as hardware_materiales,
         coalesce(eg.tecnicos_subcontratistas, 0) as tecnicos_subcontratistas,
         coalesce(eg.otros_directos, 0) as otros_directos,
         coalesce(eg.pendientes, 0) as pendientes
  from public.proyectos p
  join public.clientes ce on ce.id = p.cliente_id
  left join fact on fact.proyecto_id = p.id
  left join tk on tk.proyecto_id = p.id
  left join eg on eg.proyecto_id = p.id
),
total as (
  select b.*,
         b.mano_obra + b.licencias + b.hardware_materiales + b.tecnicos_subcontratistas + b.otros_directos as costo_total
  from base b
)
select t.*,
       t.facturado - t.costo_total as utilidad,
       case when t.facturado <> 0 then (t.facturado - t.costo_total) / t.facturado end as margen,
       case when t.costo_presup is not null then t.costo_total - t.costo_presup end as desvio_costo,
       case when t.venta_presup > 0 then t.facturado / t.venta_presup end as avance_venta,
       (t.costo_presup is not null and t.costo_total > t.costo_presup) as sobrecosto
from total t;

create or replace view public.v_reporte_contratos_mes with (security_invoker = true) as
with mov as (
  select f.mes, fl.contrato_id,
         sum(fl.subtotal) as facturado, 0::numeric as horas_invertidas, 0 as tickets, 0::numeric as mano_obra,
         0::numeric as licencias, 0::numeric as otros_directos
  from public.facturas f
  join public.factura_lineas fl on fl.factura_id = f.id
  where f.estado = 'emitida' and fl.contrato_id is not null
  group by f.mes, fl.contrato_id
  union all
  -- D1: la nota resta a cada contrato en proporción al peso de sus líneas en la factura de origen (peso 1 si todas las
  -- líneas van al mismo contrato).
  select n.mes, w.contrato_id,
         -(nt.total * w.peso), 0, 0, 0, 0, 0
  from public.notas_credito n
  join lateral (select sum(nl.subtotal) as total from public.nota_credito_lineas nl where nl.nota_credito_id = n.id) nt
    on nt.total is not null
  join lateral (
    select g.contrato_id, g.sub / nullif(sum(g.sub) over (), 0) as peso
    from (select fl.contrato_id, sum(fl.subtotal) as sub
            from public.factura_lineas fl where fl.factura_id = n.factura_id group by fl.contrato_id) g
  ) w on w.contrato_id is not null
  union all
  select t.mes, t.contrato_id,
         0, t.horas, 1, t.costo, 0, 0
  from public.v_tickets t
  where t.contrato_id is not null
  union all
  select e.mes, e.contrato_id,
         0, 0, 0, 0,
         case when e.grupo = 'licencias' then e.monto else 0 end,
         case when e.grupo is distinct from 'licencias' then e.monto else 0 end
  from public.v_egresos e
  where e.estado = 'aprobado' and e.naturaleza = 'directo'
    and e.contrato_id is not null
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
       k.horas_referenciales,
       (a.mes >= date_trunc('month', k.inicio::timestamp)::date
        and (k.fin is null or a.mes <= k.fin)) as en_vigencia
from agr a
join public.contratos k on k.id = a.contrato_id
where interno.usuario_activo();


-- Líneas de cada factura (solo lectura), con su cliente, destino y estado del mes. Columnas nuevas al final.
create or replace view public.v_factura_lineas with (security_invoker = true) as
select fl.id, fl.factura_id, fl.n, fl.servicio_codigo,
       left(fl.servicio_codigo, 2) as linea,
       right(fl.servicio_codigo, 2) as tipo,
       ls.nombre_corto as linea_nombre_corto,
       fl.descripcion, fl.cantidad, fl.precio, fl.subtotal,
       fl.cliente_id,
       f.num,
       f.fecha,
       f.mes,
       f.estado,
       coalesce(pe.estado = 'cerrado', false) as mes_cerrado,
       fl.contrato_id,
       fl.proyecto_id,
       coalesce(k.codigo, p.codigo) as destino_codigo
from public.factura_lineas fl
join public.facturas f on f.id = fl.factura_id
left join public.lineas_servicio ls on ls.codigo = left(fl.servicio_codigo, 2)
left join public.periodos pe on pe.mes = f.mes
left join public.contratos k on k.id = fl.contrato_id
left join public.proyectos p on p.id = fl.proyecto_id;

-- v_facturas_listado: la cabecera derivada de siempre y, al final, destino = código del destino común, 'repartida' si
-- las líneas tienen destinos distintos o solo algunas están asignadas, o nulo si ninguna lo está.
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
       pr.nombre as cobro_registrado_por_nombre,
       case when coalesce(k.codigo, p.codigo) is not null then coalesce(k.codigo, p.codigo)
            when ln.con_destino then 'repartida' end as destino
from public.v_facturas f
join public.facturas fx on fx.id = f.id
join public.clientes c on c.id = f.cliente_id
left join public.contratos k on k.id = f.contrato_id
left join public.proyectos p on p.id = f.proyecto_id
left join public.lotes l on l.id = f.lote_id
left join public.periodos pe on pe.mes = f.mes
left join public.perfiles pr on pr.id = fx.cobro_registrado_por
left join lateral (
  select count(*) as n_lineas, string_agg(fl.descripcion, ' · ' order by fl.n) as descripciones,
         bool_or(fl.contrato_id is not null or fl.proyecto_id is not null) as con_destino
  from public.factura_lineas fl where fl.factura_id = f.id
) ln on true;

-- -----------------------------------------------------------------------------
-- 8. Verificación: ningún total cambió (R3)
-- -----------------------------------------------------------------------------
do $$
declare
  v_uid   uuid;
  v_clave text;
begin
  if not exists (select 1 from public.facturas) then
    return;
  end if;
  select p.id into v_uid from public.perfiles p where p.activo order by p.id limit 1;
  perform set_config('request.jwt.claim.sub', v_uid::text, true);

  select coalesce(a.clave::text, d.clave::text) into v_clave
  from _antes_proy a
  full join (select p.id as clave, to_jsonb(p) as fila from public.v_proyectos p) d on d.clave = a.clave
  where a.fila is distinct from d.fila
  limit 1;
  if v_clave is not null then
    raise exception 'VINCULO_TOTALES_DIFIEREN' using errcode = 'P0001', detail = 'v_proyectos, proyecto id ' || v_clave;
  end if;

  select coalesce(a.clave, d.clave) into v_clave
  from _antes_ctr a
  full join (select r.mes::text || '|' || r.contrato_id as clave, to_jsonb(r) as fila from public.v_reporte_contratos_mes r) d
    on d.clave = a.clave
  where a.fila is distinct from d.fila
  limit 1;
  if v_clave is not null then
    raise exception 'VINCULO_TOTALES_DIFIEREN' using errcode = 'P0001', detail = 'v_reporte_contratos_mes, mes|contrato ' || v_clave;
  end if;

  select coalesce(a.clave, d.clave) into v_clave
  from _antes_res a
  full join (select r.mes::text as clave, to_jsonb(r) as fila from public.v_resultado_mes r) d on d.clave = a.clave
  where a.fila is distinct from d.fila
  limit 1;
  if v_clave is not null then
    raise exception 'VINCULO_TOTALES_DIFIEREN' using errcode = 'P0001', detail = 'v_resultado_mes, mes ' || v_clave;
  end if;

  perform set_config('request.jwt.claim.sub', '', true);
end $$;

-- -----------------------------------------------------------------------------
-- 9. Bitácora de la migración
-- -----------------------------------------------------------------------------
do $$
declare
  v_datos jsonb;
begin
  select jsonb_build_object(
           'lineas_a_proyecto', count(*) filter (where l.proyecto_id is not null),
           'lineas_a_contrato', count(*) filter (where l.contrato_id is not null),
           'lineas_sin_destino', count(*) filter (where l.proyecto_id is null and l.contrato_id is null),
           'facturas', (select count(*) from public.facturas))
    into v_datos
    from public.factura_lineas l;
  perform interno.registrar('Vínculo de líneas de factura', 'esquema', '20261215120000',
    'Destino por línea de factura (proyecto o contrato); cabecera derivada', v_datos);
end $$;

commit;
