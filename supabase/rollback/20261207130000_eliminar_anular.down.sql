-- Rollback de 20261207130000_eliminar_anular.sql
-- ABORTA con EGRESOS_ANULADOS_EXISTEN si hay egresos anulados: hay que decidir a mano qué hacer con ellos
-- antes de revertir (volverlos a un estado válido perdería la anulación y su motivo).
-- NO borra filas, pero lo eliminado con la función no vuelve: los maestros y los egresos pendientes que se
-- eliminaron solo quedan en la bitácora (datos). Restaura vincular_egreso (004), v_estado_cierre (006),
-- v_pendientes_inicio (007) y v_egresos_listado (010) tal como estaban, quita las funciones nuevas, las
-- columnas y checks de la anulación, y devuelve a egresos.estado su check original.
begin;

do $$
declare
  v_n bigint;
begin
  select count(*) into v_n from public.egresos where estado = 'anulado';
  if v_n > 0 then
    raise exception 'EGRESOS_ANULADOS_EXISTEN' using errcode = 'P0001', detail = v_n::text;
  end if;
end;
$$;

-- Vistas
drop view public.v_egresos_listado;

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

-- v_estado_cierre como en la 006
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
  where e.estado <> 'rechazado' and e.directo_sin_vinculo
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

-- v_pendientes_inicio como en la 007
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
         where e.directo_sin_vinculo and e.estado <> 'rechazado'
           and not exists (select 1 from public.periodos p where p.mes = e.mes and p.estado = 'cerrado'))::integer as directos_sin_vinculo_n,
       (select coalesce(sum(e.monto), 0) from public.v_egresos e
         where e.directo_sin_vinculo and e.estado <> 'rechazado'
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


revoke all on public.v_egresos_listado, public.v_estado_cierre, public.v_pendientes_inicio from anon, authenticated;
grant select on public.v_egresos_listado, public.v_estado_cierre, public.v_pendientes_inicio to authenticated;

-- vincular_egreso como en la 004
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

-- Funciones nuevas
drop function public.eliminar_egreso(bigint);
drop function public.anular_egreso(bigint, text);
drop function public.eliminar_maestro(text, text);
drop function public.uso_maestro(text, text);
drop function interno.uso_maestro(text, text);
drop function interno.detalle_uso_maestro(text, jsonb);
drop function interno.claves_uso_maestro(text);

-- egresos: sin anulación y con su check de estado original
alter table public.egresos
  drop constraint egresos_anulado_en,
  drop constraint egresos_anulado_motivo,
  drop constraint egresos_estado_valido,
  drop column anulado_en,
  drop column anulado_por,
  drop column motivo_anulacion,
  add constraint egresos_estado_check check (estado in ('pendiente', 'aprobado', 'rechazado'));

commit;
