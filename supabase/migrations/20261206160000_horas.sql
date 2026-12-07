-- =============================================================================
-- ITUSA Sistema Financiero · Migración 005 · Horas y tickets (EP-03)
-- Diseño: documentacion/planes/EP-03-micro-plan.md y documentacion/03-modelo-datos.md
--
-- Contenido: trigger de mes cerrado ajustado para excedentes (D15), helpers internos
-- (texto_horas, leer_ticket_datos), RPC registrar_horas, emitir_factura ampliada con
-- tickets y excedente (misma firma de la 003) y las vistas de pantalla v_tickets_listado,
-- v_horas_a_demanda y v_bolsas_mes.
--
-- GATE 1 (Gianmarco): H-F1 con la opción A, registrada como D15. El trigger
-- interno.exigir_mes_abierto() mira, para excedentes_facturados, el mes de la FACTURA
-- (como ya hace con factura_lineas y como D10 hace con los tickets). El resto del trigger
-- queda idéntico al de la 001. El consumo de la bolsa suma las horas INVERTIDAS.
--
-- v_tickets no se toca (la usan v_facturas, v_factura_lineas y v_proyectos).
-- guardar_borrador no se reemplaza: un borrador no conserva tickets ni excedente.
--
-- Reversible: SÍ, con supabase/rollback/20261206160000_horas.down.sql.
-- Destructiva: NO (solo crea funciones y vistas y reemplaza dos funciones con la misma firma;
--              no cambia tablas ni datos).
-- Dependencias: 001, 002, 003 y 004 (usa v_tickets, v_costo_hora, interno.mes_cerrado,
--              interno.hoy, interno.registrar, interno.tiene_rol de la 001; interno.a_numero,
--              interno.a_fecha, interno.leer_factura_datos, interno.escribir_lineas de la 003;
--              interno.monto_texto de la 004).
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 0. Trigger de mes cerrado (D15, resuelve H-F1)
-- -----------------------------------------------------------------------------
-- Rechaza insertar, modificar o borrar movimientos de un mes cerrado.
-- Tres excepciones, solo para el vínculo (decisiones D10, D11 y D15):
--   · tickets: cambiar SOLO factura_linea_id (facturar horas de un mes cerrado en una
--     factura de un mes abierto; el ingreso cuenta en el mes de la factura).
--   · egresos: cambiar SOLO el vínculo (factura_linea_id, cliente_id, contrato_id,
--     proyecto_id). Monto, fecha, estado y clasificación siguen bloqueados.
--   · excedentes_facturados: la fila es un vínculo entre el consumo de un mes y una factura;
--     cuenta el mes de la FACTURA, no el del excedente (D15).
-- cerrar_mes no necesita excepción: congela los valores _cierre ANTES de marcar el mes.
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
  elsif tg_table_name = 'excedentes_facturados' then
    -- D15: el excedente es un vínculo; cuenta el mes de la factura (como D10 para tickets).
    if tg_op <> 'INSERT' then select f.mes into v_mes_old from public.facturas f where f.id = old.factura_id; end if;
    if tg_op <> 'DELETE' then select f.mes into v_mes_new from public.facturas f where f.id = new.factura_id; end if;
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

-- -----------------------------------------------------------------------------
-- 1. Helpers internos (nadie con sesión los ejecuta directamente)
-- -----------------------------------------------------------------------------

-- Formatea horas para la bitácora: 5.25 sale como '5.25' y 12 como '12.00'.
create function interno.texto_horas(n numeric) returns text
language sql stable
set search_path = ''
as $$
  select to_char(n, 'FM9990.00');
$$;

-- Valida los datos de un ticket y devuelve los valores ya convertidos.
-- Lanza el PRIMER error en el orden del prototipo (dr_horas). No valida la jornada de 16 h
-- (es una advertencia, A4) ni el vínculo a una línea de factura (lo hace registrar_horas,
-- porque la carga por archivo no lo trae).
create function interno.leer_ticket_datos(p_datos jsonb)
returns table (
  o_codigo      text,
  o_fecha       date,
  o_tecnico_id  bigint,
  o_cliente_id  bigint,
  o_contrato_id bigint,
  o_proyecto_id bigint,
  o_servicio    text,
  o_horas       numeric,
  o_ajuste      numeric,
  o_descripcion text,
  o_origen      text
)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_codigo     text := btrim(coalesce(p_datos ->> 'codigo', ''));
  v_fecha      date;
  v_tecnico_id bigint;
  v_tecnico    public.v_costo_hora;
  v_cliente_id bigint;
  v_cliente    public.clientes;
  v_destino    text;
  v_contrato_id bigint;
  v_proyecto_id bigint;
  v_contrato   public.contratos;
  v_proyecto   public.proyectos;
  v_servicio   text := nullif(btrim(coalesce(p_datos ->> 'servicio_codigo', '')), '');
  v_horas      numeric;
  v_ajuste_txt text := nullif(btrim(coalesce(p_datos ->> 'ajuste', '')), '');
  v_ajuste     numeric;
begin
  -- 1. Código del ticket (regla 2: sin distinguir mayúsculas ni espacios)
  if v_codigo = '' or length(v_codigo) > 30 then
    raise exception 'TICKET_CODIGO_INVALIDO' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.tickets t where lower(btrim(t.codigo)) = lower(v_codigo)) then
    raise exception 'TICKET_DUPLICADO' using errcode = 'P0001', detail = v_codigo;
  end if;

  -- 2. Fecha
  v_fecha := interno.a_fecha(p_datos ->> 'fecha');
  if v_fecha is null then
    raise exception 'FECHA_INVALIDA' using errcode = 'P0001';
  end if;
  if interno.mes_cerrado(v_fecha) then
    raise exception 'MES_CERRADO' using errcode = 'P0001',
      detail = format('tickets: el mes %s está cerrado.', to_char(v_fecha, 'YYYY-MM'));
  end if;
  if v_fecha > interno.hoy() then
    raise exception 'FECHA_FUTURA' using errcode = 'P0001';
  end if;

  -- 3. Técnico
  v_tecnico_id := case when interno.a_numero(p_datos ->> 'tecnico_id') between 1 and 999999999999999
                    then interno.a_numero(p_datos ->> 'tecnico_id')::bigint end;
  select * into v_tecnico from public.v_costo_hora t where t.id = v_tecnico_id;
  if not found then
    raise exception 'TECNICO_NO_EXISTE' using errcode = 'P0001';
  end if;
  if not v_tecnico.activo then
    raise exception 'TECNICO_INACTIVO' using errcode = 'P0001';
  end if;
  if v_tecnico.tipo = 'planilla' and v_tecnico.costo_hora is null then
    raise exception 'TECNICO_SIN_COSTO_HORA' using errcode = 'P0001', detail = v_tecnico.nombre;
  end if;

  -- 4. Cliente (mismos códigos que la 003)
  v_cliente_id := case when interno.a_numero(p_datos ->> 'cliente_id') between 1 and 999999999999999
                    then interno.a_numero(p_datos ->> 'cliente_id')::bigint end;
  select * into v_cliente from public.clientes c where c.id = v_cliente_id;
  if not found then
    raise exception 'CLIENTE_NO_EXISTE' using errcode = 'P0001';
  end if;
  if v_cliente.unificado_en is not null then
    select c.nombre into v_destino from public.clientes c where c.id = v_cliente.unificado_en;
    raise exception 'CLIENTE_UNIFICADO' using errcode = 'P0001', detail = v_destino;
  end if;
  if v_cliente.estado <> 'activo' then
    raise exception 'CLIENTE_INACTIVO' using errcode = 'P0001';
  end if;

  -- 5. Referencia (contrato o proyecto, del mismo cliente). Contrato y proyecto se evalúan
  --    con la fecha del ticket, no con "hoy".
  v_contrato_id := case when interno.a_numero(p_datos ->> 'contrato_id') between 1 and 999999999999999
                     then interno.a_numero(p_datos ->> 'contrato_id')::bigint end;
  v_proyecto_id := case when interno.a_numero(p_datos ->> 'proyecto_id') between 1 and 999999999999999
                     then interno.a_numero(p_datos ->> 'proyecto_id')::bigint end;
  if v_contrato_id is not null and v_proyecto_id is not null then
    raise exception 'REFERENCIA_DOBLE' using errcode = 'P0001';
  end if;
  if v_contrato_id is not null then
    select * into v_contrato from public.contratos k where k.id = v_contrato_id;
    if not found or v_contrato.cliente_id <> v_cliente.id then
      raise exception 'REFERENCIA_OTRO_CLIENTE' using errcode = 'P0001',
        detail = coalesce(v_contrato.codigo, 'CTR-' || lpad(v_contrato_id::text, 3, '0'));
    end if;
    if v_contrato.inicio > v_fecha then
      raise exception 'CONTRATO_NO_INICIA' using errcode = 'P0001', detail = v_contrato.inicio::text;
    end if;
    if v_contrato.fin is not null and v_contrato.fin < v_fecha then
      raise exception 'CONTRATO_VENCIDO' using errcode = 'P0001', detail = v_contrato.fin::text;
    end if;
  end if;
  if v_proyecto_id is not null then
    select * into v_proyecto from public.proyectos p where p.id = v_proyecto_id;
    if not found or v_proyecto.cliente_id <> v_cliente.id then
      raise exception 'REFERENCIA_OTRO_CLIENTE' using errcode = 'P0001',
        detail = coalesce(v_proyecto.codigo, 'PRY-' || (1000 + v_proyecto_id)::text);
    end if;
    if v_proyecto.estado <> 'en_curso' then
      raise exception 'PROYECTO_NO_EN_CURSO' using errcode = 'P0001', detail = v_proyecto.codigo;
    end if;
  end if;

  -- 6. Servicio
  if v_servicio is null or not exists (select 1 from public.servicios s where s.codigo = v_servicio) then
    raise exception 'SERVICIO_NO_EXISTE' using errcode = 'P0001', detail = coalesce(v_servicio, '(vacío)');
  end if;

  -- 7. Horas y ajuste
  v_horas := round(interno.a_numero(p_datos ->> 'horas'), 2);
  if v_horas is null or v_horas <= 0 then
    raise exception 'HORAS_INVALIDAS' using errcode = 'P0001';
  end if;
  if v_horas > 12 then
    raise exception 'HORAS_MAXIMO' using errcode = 'P0001';
  end if;
  if v_ajuste_txt is not null then
    v_ajuste := round(interno.a_numero(v_ajuste_txt), 2);
    if v_ajuste is null or v_ajuste < 0 or v_ajuste >= 1000 then
      raise exception 'AJUSTE_INVALIDO' using errcode = 'P0001';
    end if;
  end if;

  -- 8. Origen deducido de la referencia (no existe "Otro": el check de la tabla solo admite dos)
  return query select v_codigo, v_fecha, v_tecnico.id, v_cliente.id, v_contrato_id, v_proyecto_id,
                      v_servicio, v_horas, v_ajuste, nullif(btrim(coalesce(p_datos ->> 'descripcion', '')), ''),
                      case when v_proyecto_id is not null then 'proyecto' else 'ninjaone' end;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. RPC pública nueva
-- -----------------------------------------------------------------------------

-- Registra un ticket de horas. Vínculo opcional a una línea de factura emitida
-- (p_datos.linea_factura = '3886-1'); una línea de otra referencia no es error (el front advierte).
create function public.registrar_horas(
  p_datos jsonb,
  p_advertencias text[] default '{}'
) returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  v_d         record;
  v_linea_txt text := btrim(coalesce(p_datos ->> 'linea_factura', ''));
  v_linea_id  bigint;
  v_factura   public.facturas;
  v_cliente_factura bigint;
  v_id        bigint;
  v_v         public.v_tickets;
  v_cliente   text;
  v_tecnico   text;
  v_advert    text[];
begin
  if not interno.tiene_rol('analista') then
    raise exception 'SIN_PERMISO' using errcode = 'P0001';
  end if;

  select * into v_d from interno.leer_ticket_datos(p_datos);

  -- Vínculo opcional a una línea de factura
  if v_linea_txt <> '' then
    if v_linea_txt !~ '^[0-9]{1,9}-[0-9]{1,4}$' then
      raise exception 'LINEA_FACTURA_INVALIDA' using errcode = 'P0001';
    end if;
    select * into v_factura from public.facturas f where f.num = split_part(v_linea_txt, '-', 1)::integer;
    if found then
      select fl.id into v_linea_id from public.factura_lineas fl
       where fl.factura_id = v_factura.id and fl.n = split_part(v_linea_txt, '-', 2)::integer;
    end if;
    if v_linea_id is null then
      raise exception 'LINEA_FACTURA_NO_EXISTE' using errcode = 'P0001', detail = v_linea_txt;
    end if;
    if v_factura.estado <> 'emitida' then
      raise exception 'LINEA_FACTURA_NO_EMITIDA' using errcode = 'P0001', detail = v_linea_txt;
    end if;
    select coalesce(c.unificado_en, c.id) into v_cliente_factura
      from public.clientes c where c.id = v_factura.cliente_id;
    if v_cliente_factura <> v_d.o_cliente_id then
      raise exception 'LINEA_OTRO_CLIENTE' using errcode = 'P0001', detail = v_linea_txt;
    end if;
  end if;

  begin
    insert into public.tickets (codigo, fecha, origen, tecnico_id, cliente_id, contrato_id, proyecto_id,
                                servicio_codigo, horas, ajuste, descripcion, factura_linea_id, registrado_por)
    values (v_d.o_codigo, v_d.o_fecha, v_d.o_origen, v_d.o_tecnico_id, v_d.o_cliente_id, v_d.o_contrato_id,
            v_d.o_proyecto_id, v_d.o_servicio, v_d.o_horas, v_d.o_ajuste, v_d.o_descripcion, v_linea_id,
            auth.uid())
    returning id into v_id;
  exception when unique_violation then
    raise exception 'TICKET_DUPLICADO' using errcode = 'P0001', detail = v_d.o_codigo;
  end;

  select * into v_v from public.v_tickets t where t.id = v_id;
  select c.nombre into v_cliente from public.clientes c where c.id = v_d.o_cliente_id;
  select t.codigo into v_tecnico from public.tecnicos t where t.id = v_d.o_tecnico_id;
  select coalesce(array_agg(btrim(x)), '{}') into v_advert
    from unnest(coalesce(p_advertencias, '{}')) x where btrim(x) <> '';

  perform interno.registrar(
    'Registrar horas', 'tickets', v_d.o_codigo,
    v_cliente || ' · ' || interno.texto_horas(v_v.horas_cobrar) || ' h'
      || case when cardinality(v_advert) > 0 then ' · advertencias revisadas' else '' end,
    jsonb_build_object('id', v_id, 'codigo', v_d.o_codigo, 'horas', v_d.o_horas, 'ajuste', v_d.o_ajuste,
                       'horas_cobrar', v_v.horas_cobrar, 'tarifa', v_v.tarifa, 'valor', v_v.valor,
                       'costo', v_v.costo, 'tecnico', v_tecnico,
                       'linea_factura', nullif(v_linea_txt, ''), 'advertencias', to_jsonb(v_advert)));

  return v_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Vistas de pantalla (security_invoker: aplican el RLS de quien consulta)
-- -----------------------------------------------------------------------------

-- Una fila por ticket para el registro de horas (HU-03.1 y HU-03.2). Parte de v_tickets,
-- que ya resuelve los valores congelados o en vivo (D7); v_tickets no se toca.
create view public.v_tickets_listado with (security_invoker = true) as
select t.id, t.codigo, t.fecha, t.mes, t.origen, t.tecnico_id, t.cliente_id, t.contrato_id, t.proyecto_id,
       t.servicio_codigo, t.horas, t.ajuste, t.descripcion, t.factura_linea_id, t.lote_id,
       t.en_bolsa, t.tipo_tecnico, t.horas_cobrar, t.tarifa, t.costo_hora, t.valor, t.costo,
       t.estado_facturacion,
       t.valor - t.costo as margen,
       (t.tipo_tecnico = 'subcontratado') as subcontratado,
       case when t.contrato_id is not null then 'recurrente'
            when t.proyecto_id is not null then 'proyecto'
            else 'a_demanda' end as segmento,
       left(t.servicio_codigo, 2) as linea_servicio,
       ls.nombre_corto as linea_nombre_corto,
       tec.codigo as tecnico_codigo, tec.nombre as tecnico_nombre, tec.puesto as tecnico_puesto,
       c.nombre as cliente_nombre,
       ce.id as cliente_efectivo_id,
       ce.nombre as cliente_efectivo_nombre,
       k.codigo as contrato_codigo,
       p.codigo as proyecto_codigo,
       coalesce(k.codigo, p.codigo) as referencia,
       f.id as factura_id, f.num as factura_num, fl.n as linea_n,
       case when fl.id is not null then f.num::text || '-' || fl.n::text end as linea_factura,
       f.estado as factura_estado,
       l.codigo as lote_codigo,
       pr.nombre as registrado_por_nombre,
       tk.creado_en,
       coalesce(pe.estado = 'cerrado', false) as mes_cerrado
from public.v_tickets t
join public.tickets tk on tk.id = t.id
join public.tecnicos tec on tec.id = t.tecnico_id
join public.clientes c on c.id = t.cliente_id
join public.clientes ce on ce.id = coalesce(c.unificado_en, c.id)
left join public.lineas_servicio ls on ls.codigo = left(t.servicio_codigo, 2)
left join public.contratos k on k.id = t.contrato_id
left join public.proyectos p on p.id = t.proyecto_id
left join public.factura_lineas fl on fl.id = t.factura_linea_id
left join public.facturas f on f.id = fl.factura_id
left join public.lotes l on l.id = t.lote_id
left join public.perfiles pr on pr.id = tk.registrado_por
left join public.periodos pe on pe.mes = t.mes;

-- Horas a demanda sin facturar por cliente efectivo (HU-03.3, Esc. 1). Incluye tickets de meses
-- cerrados: se pueden facturar en un mes abierto (D10).
create view public.v_horas_a_demanda with (security_invoker = true) as
select l.cliente_efectivo_id,
       l.cliente_efectivo_nombre,
       count(*)::integer as tickets,
       sum(l.horas_cobrar) as horas_cobrar,
       sum(l.valor) as monto,
       array_agg(l.id order by l.fecha, l.codigo) as ticket_ids
from public.v_tickets_listado l
where l.contrato_id is null and l.proyecto_id is null and l.estado_facturacion = 'sin_facturar'
group by l.cliente_efectivo_id, l.cliente_efectivo_nombre;

-- Bolsa de horas por contrato y mes (HU-03.4). Consumo = horas INVERTIDAS (como el prototipo).
-- El excedente se calcula mes a mes: un mes no compensa a otro. horas_incluidas y tarifa_extra
-- se leen en vivo del contrato (hallazgo H-H1 para EP-07).
create view public.v_bolsas_mes with (security_invoker = true) as
select k.id as contrato_id,
       k.codigo as contrato_codigo,
       k.cliente_id,
       ce.id as cliente_efectivo_id,
       ce.nombre as cliente_efectivo_nombre,
       k.servicio_codigo,
       b.mes,
       k.horas_incluidas as incluidas,
       b.consumidas,
       b.tickets,
       b.mano_obra,
       greatest(0, b.consumidas - k.horas_incluidas) as excedente,
       coalesce(k.tarifa_extra, pa.tarifa) as tarifa,
       round(greatest(0, b.consumidas - k.horas_incluidas) * coalesce(k.tarifa_extra, pa.tarifa), 2) as monto,
       (ex.contrato_id is not null) as facturado,
       ex.factura_id,
       f.num as factura_num,
       coalesce(pe.estado = 'cerrado', false) as mes_cerrado
from (
  select t.contrato_id, t.mes,
         sum(t.horas) as consumidas,
         count(*)::integer as tickets,
         sum(t.costo) as mano_obra
  from public.v_tickets t
  where t.contrato_id is not null
  group by t.contrato_id, t.mes
) b
join public.contratos k on k.id = b.contrato_id and k.horas_incluidas is not null
join public.clientes c on c.id = k.cliente_id
join public.clientes ce on ce.id = coalesce(c.unificado_en, c.id)
join public.parametros pa on pa.id = 1
left join public.excedentes_facturados ex on ex.contrato_id = b.contrato_id and ex.mes = b.mes
left join public.facturas f on f.id = ex.factura_id
left join public.periodos pe on pe.mes = b.mes;

-- -----------------------------------------------------------------------------
-- 4. emitir_factura ampliada (misma firma de la 003)
-- -----------------------------------------------------------------------------
-- Cuerpo de la 003 sin cambios hasta escribir_lineas. Se agregan dos bloques antes de la
-- bitácora: vincular tickets (p_lineas[i].tickets) y registrar el excedente (p_datos.excedente).
-- Sin esas claves se comporta exactamente como en la 003.
create or replace function public.emitir_factura(
  p_id bigint,
  p_datos jsonb,
  p_lineas jsonb,
  p_advertencias text[] default '{}'
) returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  v_f       public.facturas;
  v_d       record;
  v_id      bigint;
  v_total   numeric;
  v_cliente text;
  v_segmento text;
  v_advert  text[];
  v_restriccion text;
  -- Tickets
  v_elem        jsonb;
  v_n           integer;
  v_ticket_json jsonb;
  v_ticket_val  jsonb;
  v_ticket_id   bigint;
  v_ids         bigint[] := '{}';
  v_ns          integer[] := '{}';
  v_vistos      bigint[] := '{}';
  v_i           integer;
  v_tk          record;
  v_vinculados  integer := 0;
  -- Excedente
  v_exc         jsonb := p_datos -> 'excedente';
  v_exc_contrato bigint;
  v_exc_mes_txt text;
  v_exc_mes     date;
  v_exc_k       public.contratos;
  v_exc_horas   numeric;
  v_exc_datos   jsonb;
begin
  if not interno.tiene_rol('analista') then
    raise exception 'SIN_PERMISO' using errcode = 'P0001';
  end if;

  if p_id is not null then
    select * into v_f from public.facturas f where f.id = p_id for update;
    if not found then
      raise exception 'FACTURA_NO_EXISTE' using errcode = 'P0001';
    end if;
    if v_f.estado <> 'borrador' then
      raise exception 'FACTURA_NO_BORRADOR' using errcode = 'P0001';
    end if;
    if v_f.origen = 'historico' then
      raise exception 'FACTURA_HISTORICA' using errcode = 'P0001';
    elsif v_f.origen = 'carga' then
      raise exception 'FACTURA_DE_LOTE' using errcode = 'P0001';
    end if;
    if interno.mes_cerrado(v_f.fecha) then
      raise exception 'MES_CERRADO' using errcode = 'P0001',
        detail = format('facturas: el mes %s está cerrado.', to_char(v_f.fecha, 'YYYY-MM'));
    end if;
  end if;

  select * into v_d from interno.leer_factura_datos(p_datos, true, p_id);

  begin
    if p_id is null then
      insert into public.facturas (num, fecha, cliente_id, contrato_id, proyecto_id, desde, hasta,
                                   estado, origen, registrado_por, emitida_en)
      values (v_d.o_num, v_d.o_fecha, v_d.o_cliente_id, v_d.o_contrato_id, v_d.o_proyecto_id,
              v_d.o_desde, v_d.o_hasta, 'emitida', 'sistema', auth.uid(), now())
      returning id, segmento into v_id, v_segmento;
    else
      update public.facturas
         set num = v_d.o_num, fecha = v_d.o_fecha, cliente_id = v_d.o_cliente_id,
             contrato_id = v_d.o_contrato_id, proyecto_id = v_d.o_proyecto_id,
             desde = v_d.o_desde, hasta = v_d.o_hasta,
             estado = 'emitida', emitida_en = now()
       where id = p_id
      returning id, segmento into v_id, v_segmento;
    end if;
  exception when unique_violation then
    get stacked diagnostics v_restriccion = constraint_name;
    if v_restriccion = 'facturas_num_key' then
      raise exception 'FACTURA_DUPLICADA' using errcode = 'P0001', detail = v_d.o_num::text;
    end if;
    raise;
  end;

  v_total := interno.escribir_lineas(v_id, p_lineas, true);

  -- a) Tickets de cada línea. escribir_lineas ya comprobó que p_lineas es un arreglo de líneas válidas.
  for v_elem, v_n in
    select e.value, e.ordinality::integer from jsonb_array_elements(p_lineas) with ordinality as e
  loop
    v_ticket_json := v_elem -> 'tickets';
    if v_ticket_json is null or jsonb_typeof(v_ticket_json) = 'null' then
      continue;
    end if;
    if jsonb_typeof(v_ticket_json) <> 'array' then
      raise exception 'LINEA_INVALIDA' using errcode = 'P0001', detail = v_n::text;
    end if;
    for v_ticket_val in select e2.value from jsonb_array_elements(v_ticket_json) as e2 loop
      if jsonb_typeof(v_ticket_val) <> 'number' or (v_ticket_val #>> '{}') !~ '^[0-9]{1,15}$'
         or (v_ticket_val #>> '{}')::bigint <= 0 then
        raise exception 'LINEA_INVALIDA' using errcode = 'P0001', detail = v_n::text;
      end if;
      v_ids := v_ids || (v_ticket_val #>> '{}')::bigint;
      v_ns := v_ns || v_n;
    end loop;
  end loop;

  if cardinality(v_ids) > 0 then
    -- Se bloquean antes de revisarlos: dos facturas simultáneas no pueden facturar el mismo ticket.
    perform 1 from public.tickets t where t.id = any (v_ids) order by t.id for update;

    for v_i in 1 .. cardinality(v_ids) loop
      v_ticket_id := v_ids[v_i];
      select tk.id, tk.codigo, tk.contrato_id, tk.proyecto_id, tk.factura_linea_id,
             coalesce(c.unificado_en, c.id) as cliente_efectivo_id,
             (k.horas_incluidas is not null) as en_bolsa
        into v_tk
        from public.tickets tk
        join public.clientes c on c.id = tk.cliente_id
        left join public.contratos k on k.id = tk.contrato_id
       where tk.id = v_ticket_id;
      if not found then
        raise exception 'TICKET_NO_EXISTE' using errcode = 'P0001', detail = v_ticket_id::text;
      end if;
      if v_ticket_id = any (v_vistos) then
        raise exception 'TICKET_REPETIDO' using errcode = 'P0001', detail = v_tk.codigo;
      end if;
      v_vistos := v_vistos || v_ticket_id;
      if v_tk.cliente_efectivo_id <> v_d.o_cliente_id then
        raise exception 'TICKET_OTRO_CLIENTE' using errcode = 'P0001', detail = v_tk.codigo;
      end if;
      if v_tk.factura_linea_id is not null then
        raise exception 'TICKET_YA_FACTURADO' using errcode = 'P0001', detail = v_tk.codigo;
      end if;
      if v_tk.en_bolsa then
        raise exception 'TICKET_EN_BOLSA' using errcode = 'P0001', detail = v_tk.codigo;
      end if;
      if v_tk.contrato_id is distinct from v_d.o_contrato_id
         or v_tk.proyecto_id is distinct from v_d.o_proyecto_id then
        raise exception 'TICKET_OTRA_REFERENCIA' using errcode = 'P0001', detail = v_tk.codigo;
      end if;

      -- D10: el trigger de mes cerrado permite cambiar solo factura_linea_id en un ticket.
      update public.tickets
         set factura_linea_id = (select fl.id from public.factura_lineas fl
                                  where fl.factura_id = v_id and fl.n = v_ns[v_i])
       where id = v_ticket_id;
      v_vinculados := v_vinculados + 1;
    end loop;
  end if;

  -- b) Excedente de la bolsa de un contrato en un mes (HU-03.4)
  if v_exc is not null and jsonb_typeof(v_exc) <> 'null' then
    if jsonb_typeof(v_exc) <> 'object' then
      raise exception 'EXCEDENTE_INVALIDO' using errcode = 'P0001';
    end if;
    v_exc_contrato := case when interno.a_numero(v_exc ->> 'contrato_id') between 1 and 999999999999999
                        then interno.a_numero(v_exc ->> 'contrato_id')::bigint end;
    v_exc_mes_txt := btrim(coalesce(v_exc ->> 'mes', ''));
    if v_exc_contrato is null or v_exc_mes_txt !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then
      raise exception 'EXCEDENTE_INVALIDO' using errcode = 'P0001';
    end if;
    v_exc_mes := (v_exc_mes_txt || '-01')::date;

    select * into v_exc_k from public.contratos k where k.id = v_exc_contrato;
    if not found or v_exc_k.horas_incluidas is null then
      raise exception 'EXCEDENTE_SIN_BOLSA' using errcode = 'P0001';
    end if;
    if v_d.o_contrato_id is distinct from v_exc_contrato then
      raise exception 'EXCEDENTE_OTRO_CONTRATO' using errcode = 'P0001', detail = v_exc_k.codigo;
    end if;
    select b.excedente into v_exc_horas
      from public.v_bolsas_mes b where b.contrato_id = v_exc_contrato and b.mes = v_exc_mes;
    if v_exc_horas is null or v_exc_horas <= 0 then
      raise exception 'EXCEDENTE_SIN_HORAS' using errcode = 'P0001',
        detail = v_exc_k.codigo || '|' || v_exc_mes_txt;
    end if;

    begin
      insert into public.excedentes_facturados (contrato_id, mes, factura_id)
      values (v_exc_contrato, v_exc_mes, v_id);
    exception when unique_violation then
      raise exception 'EXCEDENTE_YA_FACTURADO' using errcode = 'P0001',
        detail = v_exc_k.codigo || '|' || v_exc_mes_txt;
    end;
    v_exc_datos := jsonb_build_object('contrato', v_exc_k.codigo, 'mes', v_exc_mes_txt);
  end if;

  -- c) Bitácora: mismo accion, registro y detalle que la 003; datos agrega tickets y excedente.
  select c.nombre into v_cliente from public.clientes c where c.id = v_d.o_cliente_id;
  select coalesce(array_agg(btrim(x)), '{}') into v_advert
    from unnest(coalesce(p_advertencias, '{}')) x where btrim(x) <> '';
  perform interno.registrar(
    'Emitir factura', 'facturas', 'Factura ' || v_d.o_num,
    v_cliente || ' · ' || to_char(v_total, 'FM$999,999,990.00')
      || case when cardinality(v_advert) > 0 then ' · advertencias revisadas' else '' end,
    jsonb_build_object('id', v_id, 'num', v_d.o_num, 'total', v_total, 'segmento', v_segmento,
                       'advertencias', to_jsonb(v_advert),
                       'tickets', v_vinculados, 'excedente', v_exc_datos));

  return v_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Permisos
-- -----------------------------------------------------------------------------
revoke all on function interno.texto_horas(numeric),
                       interno.leer_ticket_datos(jsonb)
  from public, anon, authenticated;

revoke all on function public.registrar_horas(jsonb, text[]),
                       public.emitir_factura(bigint, jsonb, jsonb, text[]) from public, anon;
grant execute on function public.registrar_horas(jsonb, text[]),
                          public.emitir_factura(bigint, jsonb, jsonb, text[]) to authenticated;

revoke all on public.v_tickets_listado, public.v_horas_a_demanda, public.v_bolsas_mes from anon, authenticated;
grant select on public.v_tickets_listado, public.v_horas_a_demanda, public.v_bolsas_mes to authenticated;

commit;
