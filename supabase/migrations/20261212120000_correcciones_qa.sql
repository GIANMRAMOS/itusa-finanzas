-- =============================================================================
-- ITUSA Sistema Financiero · Migración 014 · Correcciones QA de la 013 (QA-FUN-01, 02, 03 y 05)
-- Diseño: documentacion/planes/HU-correcciones-qa-013-micro-plan.md; hallazgos: documentacion/qa/reporte-qa-limpieza-alcance.md
--
-- Contenido:
--   QA-FUN-01  cota de fecha: interno.fecha_inicio_sistema() (2025-01-01). registrar_egreso y contabilizar_lote_facturas
--              rechazan fechas anteriores; v_periodos arranca en el primer egreso que no esté anulado ni rechazado
--   QA-FUN-02  alias y nombre de cliente en las dos direcciones: validar_alias compara contra el nombre normalizado del
--              alias nuevo; trigger nuevo clientes_validar_nombre (CLIENTE_ES_ALIAS_DE_OTRO)
--   QA-FUN-03  lectura por rol: bitacora, egresos, facturas (y líneas), notas de crédito (y líneas), lotes y
--              lote_documentos solo las leen admin, finanzas, operaciones y gerencia; consulta ya no las lee por API
--   QA-FUN-05  ids enteros: interno.a_id() rechaza decimales (1.5) en vez de redondearlos a otro registro
--
-- GATE 1 (aprobado, opción A1): v_periodos, v_resultado_mes, v_pendientes_inicio y v_reporte_clientes_mes pasan a
-- security_invoker = false (leen con los permisos del dueño) para que consulta siga viendo los agregados de Inicio y
-- Productividad sin leer el detalle. Siguen filtrando por interno.usuario_activo() (usa auth.uid(), no current_user) y
-- anon no tiene grant. Es la única excepción a «toda vista es security_invoker»; el linter de Supabase la marcará
-- como 0010 (security_definer_view) y se acepta. Grupo B (proveedores, categorias_gasto, servicio_alias) queda abierto.
-- Ajuste sobre el plan: una vista security_invoker anidada (v_egresos) aplica el RLS de quien consulta aunque la vista de arriba
-- lea como dueño, así que v_resultado_mes, v_pendientes_inicio y v_reporte_clientes_mes se recrean (mismas columnas) con
-- v_egresos expandida en línea. No se toca v_egresos, que sigue siendo invoker y vacía para consulta.
--
-- Los cuerpos PL/pgSQL no registran dependencias: cada función afectada se recrea completa con el texto de la 013.
-- Decisión de carga: un factura_origen_num decimal (3001.5) se lee como nulo (la referencia es opcional), no se redondea.
--
-- Reversible: SÍ, con supabase/rollback/20261212120000_correcciones_qa.down.sql (la entrada de bitácora queda).
-- Destructiva: NO. No borra datos: solo funciones, trigger, políticas y la definición de vistas.
-- Dependencias: 001 a 013.
-- Despliegue: sale junto con el front de la HU. Un front viejo contra la 014 funciona; solo consulta ve vacío
--             el bloque «Últimos movimientos» del Inicio.
-- =============================================================================

begin;

-- Bitácora sin sesión = origen «Migración» (H-P5). Es local a esta transacción.
set local sifi.migracion = 'on';

-- -----------------------------------------------------------------------------
-- 1. Precondiciones (no se escribe nada antes)
-- -----------------------------------------------------------------------------
do $$
declare
  v_tabla text;
  v_min   date;
  v_lista text;
begin
  -- Ninguna fila (incluidas anuladas y rechazadas) puede ser anterior a la cota.
  select x.tabla, x.minima into v_tabla, v_min
  from (
    select 'egresos' as tabla, min(e.fecha) as minima from public.egresos e
    union all select 'facturas', min(f.fecha) from public.facturas f
    union all select 'notas_credito', min(n.fecha) from public.notas_credito n
    union all select 'tickets', min(t.fecha) from public.tickets t
  ) x
  where x.minima < date '2025-01-01'
  order by x.minima
  limit 1;
  if found then
    raise exception 'CORRECCIONES_FECHAS_ANTERIORES' using errcode = 'P0001',
      detail = v_tabla || ' tiene filas desde ' || v_min || ', anteriores a 2025-01-01.';
  end if;

  -- Ningún alias puede coincidir con el nombre de otro cliente.
  select string_agg(ca.alias || ' (cliente ' || ca.cliente_id || ') = ' || c.nombre || ' (cliente ' || c.id || ')', '; ' order by ca.id)
    into v_lista
    from public.cliente_alias ca
    join public.clientes c on c.nombre_norm = ca.alias_norm and c.id <> ca.cliente_id;
  if v_lista is not null then
    raise exception 'CORRECCIONES_ALIAS_CRUZADOS' using errcode = 'P0001', detail = v_lista;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 2. Helpers nuevos
-- -----------------------------------------------------------------------------

-- Primer mes del sistema: inicio del histórico migrado de QuickBooks (20261206200000_migracion.sql, p.mes >= date '2025-01-01').
-- El front lo repite en src/dominio/periodos.ts (FECHA_INICIO_SISTEMA); fechaInicioVsSql.spec.ts vigila que coincidan.
create or replace function interno.fecha_inicio_sistema() returns date
language sql immutable
set search_path = ''
as $$
  select date '2025-01-01';
$$;

-- Id entero positivo: '1', '1.0' y 1 dan 1; '1.5', '0', '-1', 'abc', '1e3' y nulo dan nulo (a_numero no admite exponentes).
create or replace function interno.a_id(t text) returns bigint
language sql immutable
set search_path = ''
as $$
  select case
    when interno.a_numero(t) = trunc(interno.a_numero(t))
     and interno.a_numero(t) between 1 and 999999999999999
    then interno.a_numero(t)::bigint
  end;
$$;

revoke all on function interno.fecha_inicio_sistema(), interno.a_id(text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. QA-FUN-02: alias y nombre de cliente
-- -----------------------------------------------------------------------------

-- Un alias no puede ser el nombre de otro cliente (se normaliza el alias nuevo: en un BEFORE, alias_norm aún es nulo).
create or replace function interno.validar_alias() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.clientes c
    where c.nombre_norm = interno.normalizar(new.alias)
      and c.id <> new.cliente_id
  ) then
    raise exception 'ALIAS_ES_OTRO_CLIENTE' using errcode = 'P0001',
      detail = 'El alias coincide con el nombre de otro cliente.';
  end if;
  return new;
end;
$$;

-- Caso inverso: un cliente no puede llamarse como el alias de otro cliente.
create or replace function interno.validar_nombre_cliente() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.cliente_alias ca
    where ca.alias_norm = interno.normalizar(new.nombre)
      and ca.cliente_id <> new.id
  ) then
    raise exception 'CLIENTE_ES_ALIAS_DE_OTRO' using errcode = 'P0001',
      detail = 'El nombre coincide con un alias de otro cliente.';
  end if;
  return new;
end;
$$;

revoke all on function interno.validar_nombre_cliente() from public, anon, authenticated;

create trigger clientes_validar_nombre
  before insert or update of nombre on public.clientes
  for each row execute function interno.validar_nombre_cliente();

-- -----------------------------------------------------------------------------
-- 4. QA-FUN-05 y QA-FUN-01: funciones recreadas con el texto de la 013
-- -----------------------------------------------------------------------------

-- Vínculo del egreso: los ids se leen con interno.a_id.
create or replace function interno.leer_vinculo_egreso(p_vinculo jsonb, p_directo boolean)
returns table (
  o_cliente_id       bigint,
  o_contrato_id      bigint,
  o_proyecto_id      bigint
)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_modo        text := coalesce(p_vinculo ->> 'modo', 'ninguno');
  v_cliente_id  bigint;
  v_contrato_id bigint;
  v_proyecto_id bigint;
  v_contrato    public.contratos;
  v_proyecto    public.proyectos;
begin
  if v_modo not in ('referencia', 'ninguno') then
    raise exception 'VINCULO_INVALIDO' using errcode = 'P0001';
  end if;
  if not p_directo and v_modo <> 'ninguno' then
    raise exception 'EGRESO_NO_DIRECTO' using errcode = 'P0001';
  end if;

  if v_modo = 'referencia' then
    v_cliente_id := interno.a_id(p_vinculo ->> 'cliente_id');
    if v_cliente_id is null then
      raise exception 'VINCULO_SIN_CLIENTE' using errcode = 'P0001';
    end if;
    if not exists (select 1 from public.clientes c where c.id = v_cliente_id) then
      raise exception 'CLIENTE_NO_EXISTE' using errcode = 'P0001';
    end if;
    v_contrato_id := interno.a_id(p_vinculo ->> 'contrato_id');
    v_proyecto_id := interno.a_id(p_vinculo ->> 'proyecto_id');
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
    return query select v_cliente_id, v_contrato_id, v_proyecto_id;

  else
    return query select null::bigint, null::bigint, null::bigint;
  end if;
end;
$$;

revoke all on function interno.texto_vinculo_egreso(bigint, bigint),
                       interno.leer_vinculo_egreso(jsonb, boolean)
  from public, anon, authenticated;

-- Egresos: cota de fecha (antes de MES_CERRADO) y ids enteros.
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


-- Carga de QuickBooks: cota de fecha por documento y ids enteros.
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
  v_ref_contrato bigint;
  v_ref_proyecto bigint;
  v_desde       date;
  v_hasta       date;
  v_cliente_antes text;
  v_cliente_ahora text;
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
                       'nums_notas_creadas', to_jsonb(v_nums_crear_n), 'nums_notas_actualizadas', to_jsonb(v_nums_act_n)));

  return jsonb_build_object('lote_id', v_lote_id, 'codigo', v_codigo_lote,
                            'facturas_creadas', v_n_crear_f, 'facturas_actualizadas', v_n_act_f,
                            'notas_creadas', v_n_crear_n, 'notas_actualizadas', v_n_act_n,
                            'omitidas', v_n_omitidas, 'monto', v_monto_f - v_monto_n);
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. QA-FUN-01: v_periodos arranca en el primer egreso que no esté anulado ni rechazado
--    (mismas columnas, orden y tipos: create or replace conserva dependientes y permisos).
--    QA-FUN-03 (A1): lee con los permisos del dueño; el filtro usuario_activo() se conserva.
-- -----------------------------------------------------------------------------
create or replace view public.v_periodos with (security_invoker = false) as
with actual as (
  select date_trunc('month', public.fecha_hoy()::timestamp)::date as mes
),
limites as (
  select a.mes as actual,
         least(a.mes,
               (select min(p.mes) from public.periodos p),
               (select min(f.mes) from public.facturas f),
               (select min(e.mes) from public.egresos e where e.estado not in ('anulado', 'rechazado')),
               (select min(t.mes) from public.tickets t)) as desde,
         greatest(a.mes, (select max(p.mes) from public.periodos p)) as hasta
  from actual a
),
serie as (
  select s.mes::date as mes, l.actual
  from limites l
  cross join lateral generate_series(l.desde::timestamp, l.hasta::timestamp, interval '1 month') as s(mes)
)
select s.mes,
       coalesce(p.estado, 'abierto') as estado,
       p.cerrado_en,
       (p.cerrado_en at time zone 'America/New_York')::date as cerrado_el,
       pf.nombre as cerrado_por_nombre,
       p.justificacion,
       case when p.estado = 'cerrado' then coalesce(nullif(btrim(p.justificacion), ''), 'Sin observaciones')
            when nullif(btrim(p.justificacion), '') is not null then 'Reabierto: ' || btrim(p.justificacion)
       end as nota,
       (s.mes = s.actual) as en_curso,
       (s.mes > s.actual) as futuro
from serie s
left join public.periodos p on p.mes = s.mes
left join public.perfiles pf on pf.id = p.cerrado_por
where interno.usuario_activo();


-- -----------------------------------------------------------------------------
-- 6. QA-FUN-03: lectura restringida para consulta
-- -----------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['bitacora', 'egresos', 'facturas', 'factura_lineas', 'notas_credito',
                           'nota_credito_lineas', 'lotes', 'lote_documentos']
  loop
    execute format('drop policy %I on public.%I', t || '_leer', t);
    -- (select …): Postgres evalúa la función una sola vez por consulta y no una vez por fila.
    execute format('create policy %I on public.%I for select to authenticated using ((select interno.tiene_algun_rol(array[''admin'', ''finanzas'', ''operaciones'', ''gerencia''])))',
                   t || '_leer', t);
  end loop;
end $$;

-- Vistas agregadas que consulta sí ve (Inicio y Productividad): leen con los permisos del dueño (Gate 1, A1).
-- Se recrean con las mismas columnas, orden y tipos. Una vista security_invoker anidada (v_egresos) aplicaría el RLS de
-- quien consulta aunque la vista de arriba lea como dueño; por eso v_egresos se expande aquí en línea (egresos + categoría).
create or replace view public.v_resultado_mes with (security_invoker = false) as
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
  from (select ee.mes, ee.monto, ee.estado, ee.cliente_id,
                 coalesce(ee.naturaleza_cierre, cg.naturaleza) as naturaleza,
                 (coalesce(ee.naturaleza_cierre, cg.naturaleza) = 'directo'
                   and ee.contrato_id is null and ee.proyecto_id is null) as directo_sin_vinculo
          from public.egresos ee
          join public.categorias_gasto cg on cg.id = ee.subcategoria_id) e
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

create or replace view public.v_pendientes_inicio with (security_invoker = false) as
select public.fecha_hoy() as hoy,
       (select pa.umbral from public.parametros pa where pa.id = 1) as umbral,
       (select count(*) from public.egresos e where e.estado = 'pendiente')::integer as egresos_por_aprobar_n,
       (select count(*) from (select ee.mes, ee.monto, ee.estado, ee.cliente_id,
                 coalesce(ee.naturaleza_cierre, cg.naturaleza) as naturaleza,
                 (coalesce(ee.naturaleza_cierre, cg.naturaleza) = 'directo'
                   and ee.contrato_id is null and ee.proyecto_id is null) as directo_sin_vinculo
          from public.egresos ee
          join public.categorias_gasto cg on cg.id = ee.subcategoria_id) e
         where e.directo_sin_vinculo and e.estado not in ('rechazado', 'anulado')
           and not exists (select 1 from public.periodos p where p.mes = e.mes and p.estado = 'cerrado'))::integer as directos_sin_vinculo_n,
       (select coalesce(sum(e.monto), 0) from (select ee.mes, ee.monto, ee.estado, ee.cliente_id,
                 coalesce(ee.naturaleza_cierre, cg.naturaleza) as naturaleza,
                 (coalesce(ee.naturaleza_cierre, cg.naturaleza) = 'directo'
                   and ee.contrato_id is null and ee.proyecto_id is null) as directo_sin_vinculo
          from public.egresos ee
          join public.categorias_gasto cg on cg.id = ee.subcategoria_id) e
         where e.directo_sin_vinculo and e.estado not in ('rechazado', 'anulado')
           and not exists (select 1 from public.periodos p where p.mes = e.mes and p.estado = 'cerrado')) as directos_sin_vinculo_monto,
       (select count(*) from public.v_contratos k where k.estado <> 'vigente')::integer as contratos_atencion_n,
       (select count(*) from public.proyectos py
         where py.estado = 'en_curso' and coalesce(py.venta_presup, 0) = 0)::integer as proyectos_sin_presupuesto_n,
       (select count(*) from public.tecnicos tk
         where tk.tipo = 'planilla' and tk.costo_hora is null)::integer as tecnicos_sin_costo_n,
       coalesce((select array_agg(pe.mes order by pe.mes) from public.v_periodos pe where pe.estado = 'abierto'),
                '{}'::date[]) as meses_abiertos
where interno.usuario_activo();

create or replace view public.v_reporte_clientes_mes with (security_invoker = false) as
with mov as (
  select f.mes, f.cliente_id as cliente_efectivo_id,
         sum(fl.subtotal) as ingresos, 0::numeric as costo_directo, 0::numeric as mano_obra,
         0::numeric as horas, 0 as tickets
  from public.facturas f
  join public.factura_lineas fl on fl.factura_id = f.id
  where f.estado = 'emitida'
  group by f.mes, f.cliente_id
  union all
  select n.mes, n.cliente_id,
         -sum(nl.subtotal), 0, 0, 0, 0
  from public.notas_credito n
  join public.nota_credito_lineas nl on nl.nota_credito_id = n.id
  group by n.mes, n.cliente_id
  union all
  select t.mes, t.cliente_id,
         0, 0, t.costo, t.horas, 1
  from public.v_tickets t
  union all
  select e.mes, e.cliente_id,
         0, e.monto, 0, 0, 0
  from (select ee.mes, ee.monto, ee.estado, ee.cliente_id,
                 coalesce(ee.naturaleza_cierre, cg.naturaleza) as naturaleza,
                 (coalesce(ee.naturaleza_cierre, cg.naturaleza) = 'directo'
                   and ee.contrato_id is null and ee.proyecto_id is null) as directo_sin_vinculo
          from public.egresos ee
          join public.categorias_gasto cg on cg.id = ee.subcategoria_id) e
  where e.cliente_id is not null
    and e.estado = 'aprobado' and e.naturaleza = 'directo'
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
-- 7. Bitácora de las correcciones
-- -----------------------------------------------------------------------------
do $$
begin
  perform interno.registrar('Correcciones QA', 'esquema', '20261212120000',
    'QA-FUN-01, QA-FUN-02, QA-FUN-03 y QA-FUN-05: cota de fecha, alias y nombre de cliente, lectura por rol e ids enteros',
    jsonb_build_object('items', jsonb_build_array('QA-FUN-01', 'QA-FUN-02', 'QA-FUN-03', 'QA-FUN-05')));
end $$;

commit;
