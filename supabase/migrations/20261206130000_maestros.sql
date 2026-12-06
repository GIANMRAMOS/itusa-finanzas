-- =============================================================================
-- ITUSA Sistema Financiero · Migración 002 · Maestros (EP-05 y EP-06)
-- Diseño: documentacion/03-modelo-datos.md
--
-- Contenido: catálogo de líneas de servicio, fecha_hoy(), bitácora "Cambiar
-- parámetros", RPC guardar_cliente y unificar_clientes, validación de cierre de
-- proyecto y las vistas v_clientes_listado, v_contratos, v_proyectos y v_categorias.
--
-- Reversible: SÍ, con supabase/rollback/20261206130000_maestros.down.sql.
-- Destructiva: NO (crea vistas y funciones, inserta el catálogo y reemplaza
-- una función de forma compatible).
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Catálogo fijo de líneas de servicio (idempotente)
-- -----------------------------------------------------------------------------
insert into public.lineas_servicio (codigo, nombre, nombre_corto) values
  ('MI', 'Managed IT Services for Business', 'Managed IT'),
  ('BI', 'Business IT Support Services', 'Business IT Support'),
  ('NC', 'Network Cabling Services for Business', 'Network Cabling'),
  ('IN', 'IT Networking Services', 'IT Networking'),
  ('CI', 'Cloud IT Services for Business', 'Cloud IT'),
  ('AD', 'Apps Development', 'Apps Development')
on conflict (codigo) do update set nombre = excluded.nombre, nombre_corto = excluded.nombre_corto;

-- -----------------------------------------------------------------------------
-- 2. "Hoy" del servidor para la UI (A7)
-- -----------------------------------------------------------------------------
create function public.fecha_hoy() returns date
language sql stable
set search_path = ''
as $$ select interno.hoy(); $$;

-- -----------------------------------------------------------------------------
-- 3. Bitácora de maestros con nombre de acción fijo opcional (TG_ARGV[2])
-- -----------------------------------------------------------------------------
-- Mismo cuerpo que la 001; solo cambia v_accion. En PL/pgSQL un índice de
-- TG_ARGV fuera de rango devuelve NULL, así los triggers actuales no cambian.
create or replace function interno.bitacora_maestro() returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_antes   jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_despues jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_cambios jsonb;
  v_accion  text  := coalesce(
    tg_argv[2],
    case tg_op when 'INSERT' then 'Crear' when 'UPDATE' then 'Modificar' else 'Eliminar' end || ' ' || tg_argv[0]);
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
    v_accion,
    tg_table_name,
    coalesce(v_despues, v_antes) ->> tg_argv[1],
    null,
    v_cambios);
  return coalesce(new, old);
end;
$$;

drop trigger parametros_bitacora on public.parametros;
create trigger parametros_bitacora after update on public.parametros
  for each row execute function interno.bitacora_maestro('parámetros', 'id', 'Cambiar parámetros');

-- -----------------------------------------------------------------------------
-- 4. Guardar cliente + alias + nota "Parecido revisado" (HU-05.1), atómico
-- -----------------------------------------------------------------------------
-- p_id null = crear. p_datos: {nombre, tipo, estado, industria, contacto, correo, notas}.
-- p_parecidos: nombres de la advertencia "Se parece a…" que el usuario confirmó como distintos.
create function public.guardar_cliente(
  p_id bigint,
  p_datos jsonb,
  p_alias text[] default '{}',
  p_parecidos text[] default '{}'
) returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id          bigint;
  v_codigo      text;
  v_unificado   bigint;
  v_nombre      text := nullif(btrim(p_datos ->> 'nombre'), '');
  v_tipo        text := lower(nullif(btrim(p_datos ->> 'tipo'), ''));
  v_estado      text := coalesce(lower(nullif(btrim(p_datos ->> 'estado'), '')), 'activo');
  v_industria   text := nullif(btrim(p_datos ->> 'industria'), '');
  v_contacto    text := nullif(btrim(p_datos ->> 'contacto'), '');
  v_correo      text := nullif(btrim(p_datos ->> 'correo'), '');
  v_notas       text := nullif(btrim(p_datos ->> 'notas'), '');
  v_alias       text;
  v_alias_norm  text[];
  v_parecidos   text[];
  v_restriccion text;
begin
  if not interno.tiene_rol('maestros') then
    raise exception 'SIN_PERMISO' using errcode = 'P0001';
  end if;
  -- Regla del formulario: al menos 3 letras.
  if v_nombre is null or length(regexp_replace(v_nombre, '[^A-Za-zÁÉÍÓÚÑáéíóúñ]', '', 'g')) < 3 then
    raise exception 'NOMBRE_INVALIDO' using errcode = 'P0001';
  end if;

  begin
    if p_id is null then
      insert into public.clientes (nombre, tipo, estado, industria, contacto, correo, notas)
      values (v_nombre, v_tipo, v_estado, v_industria, v_contacto, v_correo, v_notas)
      returning id, codigo into v_id, v_codigo;
    else
      select c.unificado_en, c.codigo into v_unificado, v_codigo
        from public.clientes c where c.id = p_id for update;
      if not found then
        raise exception 'CLIENTE_NO_EXISTE' using errcode = 'P0001';
      end if;
      if v_unificado is not null then
        raise exception 'CLIENTE_YA_UNIFICADO' using errcode = 'P0001';
      end if;
      update public.clientes
         set nombre = v_nombre, tipo = v_tipo, estado = v_estado, industria = v_industria,
             contacto = v_contacto, correo = v_correo, notas = v_notas
       where id = p_id;
      v_id := p_id;
    end if;

    -- Alias: se quitan los que ya no están y se agregan los nuevos.
    select coalesce(array_agg(distinct interno.normalizar(a)), '{}')
      into v_alias_norm
      from unnest(coalesce(p_alias, '{}')) a
     where btrim(a) <> '';
    delete from public.cliente_alias
     where cliente_id = v_id and not (alias_norm = any (v_alias_norm));
    foreach v_alias in array coalesce(p_alias, '{}')
    loop
      if btrim(v_alias) <> '' then
        insert into public.cliente_alias (cliente_id, alias)
        select v_id, btrim(v_alias)
         where not exists (
           select 1 from public.cliente_alias ca
            where ca.cliente_id = v_id and ca.alias_norm = interno.normalizar(v_alias));
      end if;
    end loop;
  exception when unique_violation then
    get stacked diagnostics v_restriccion = constraint_name;
    if v_restriccion = 'clientes_nombre_unico' then
      raise exception 'CLIENTE_DUPLICADO' using errcode = 'P0001';
    elsif v_restriccion = 'cliente_alias_unico' then
      raise exception 'ALIAS_DUPLICADO' using errcode = 'P0001';
    end if;
    raise;
  end;

  select coalesce(array_agg(btrim(x)), '{}') into v_parecidos
    from unnest(coalesce(p_parecidos, '{}')) x where btrim(x) <> '';
  if cardinality(v_parecidos) > 0 then
    perform interno.registrar(
      'Parecido revisado', 'clientes', v_codigo,
      'Se parece a ' || (select string_agg('«' || x || '»', ', ') from unnest(v_parecidos) x)
        || '. Confirmado como cliente distinto.',
      jsonb_build_object('parecidos', to_jsonb(v_parecidos)));
  end if;

  return v_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Unificar clientes (HU-05.2 + H1: NO mueve facturas)
-- -----------------------------------------------------------------------------
create function public.unificar_clientes(p_origen bigint, p_destino bigint)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_origen  public.clientes;
  v_destino public.clientes;
  v_n       integer;
  v_monto   numeric(14,2);
begin
  if not interno.tiene_rol('maestros') then
    raise exception 'SIN_PERMISO' using errcode = 'P0001';
  end if;
  if p_origen is not distinct from p_destino then
    raise exception 'UNIFICAR_MISMO_CLIENTE' using errcode = 'P0001';
  end if;

  -- Bloqueo en orden de id para evitar interbloqueos.
  perform 1 from public.clientes where id in (p_origen, p_destino) order by id for update;
  select * into v_origen from public.clientes where id = p_origen;
  if not found then raise exception 'CLIENTE_NO_EXISTE' using errcode = 'P0001'; end if;
  select * into v_destino from public.clientes where id = p_destino;
  if not found then raise exception 'CLIENTE_NO_EXISTE' using errcode = 'P0001'; end if;

  if v_origen.unificado_en is not null then
    raise exception 'CLIENTE_YA_UNIFICADO' using errcode = 'P0001';
  end if;
  if v_destino.unificado_en is not null then
    raise exception 'UNIFICACION_EN_CADENA' using errcode = 'P0001';
  end if;

  -- Historial que pasa al destino: facturas del origen (y de los ya unificados en él).
  select count(*) filter (where f.estado <> 'anulada'),
         coalesce(sum(t.total) filter (where f.estado = 'emitida'), 0)
    into v_n, v_monto
    from public.facturas f
    join public.clientes c on c.id = f.cliente_id
    left join lateral (select sum(fl.subtotal) as total from public.factura_lineas fl where fl.factura_id = f.id) t on true
   where coalesce(c.unificado_en, c.id) = p_origen;

  -- Primero el origen: el check exige estado inactivo y unificado_en en el mismo update.
  update public.clientes set estado = 'inactivo', unificado_en = p_destino where id = p_origen;
  -- Los alias se mueven (alias_norm es único) y el nombre del origen queda como alias.
  update public.cliente_alias set cliente_id = p_destino where cliente_id = p_origen;
  insert into public.cliente_alias (cliente_id, alias) values (p_destino, v_origen.nombre)
  on conflict on constraint cliente_alias_unico do nothing;

  perform interno.registrar(
    'Unificar clientes', 'clientes', v_origen.nombre || ' → ' || v_destino.nombre,
    format('%s facturas y %s pasan al destino; «%s» queda como alias',
           v_n, to_char(v_monto, 'FM$999,999,990.00'), v_origen.nombre),
    jsonb_build_object('origen_id', p_origen, 'destino_id', p_destino, 'facturas', v_n, 'monto', v_monto));

  return jsonb_build_object('facturas', v_n, 'monto', v_monto);
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Proyecto: no cerrar con egresos pendientes (HU-05.5, Esc. 4)
-- -----------------------------------------------------------------------------
create function interno.validar_cierre_proyecto() returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_pendiente numeric;
begin
  if new.estado = 'cerrado' and old.estado is distinct from 'cerrado' then
    select coalesce(sum(e.monto), 0) into v_pendiente
      from public.egresos e
      left join public.factura_lineas fl on fl.id = e.factura_linea_id
      left join public.facturas f on f.id = fl.factura_id
     where e.estado = 'pendiente'
       and coalesce(e.proyecto_id, f.proyecto_id) = new.id;
    if v_pendiente > 0 then
      raise exception 'PROYECTO_CON_PENDIENTES' using errcode = 'P0001', detail = v_pendiente::text;
    end if;
  end if;
  return new;
end;
$$;
create trigger proyectos_validar_cierre before update of estado on public.proyectos
  for each row execute function interno.validar_cierre_proyecto();

-- -----------------------------------------------------------------------------
-- 7. Vistas (security_invoker: aplican el RLS de quien consulta)
-- -----------------------------------------------------------------------------

-- Listado de clientes con alias y el historial consolidado de los unificados en cada uno.
create view public.v_clientes_listado with (security_invoker = true) as
select c.id, c.codigo, c.nombre, c.tipo, c.estado, c.industria, c.contacto, c.correo, c.notas,
       c.unificado_en, c.migrado,
       u.nombre as unificado_en_nombre,
       coalesce(a.alias, '{}'::text[]) as alias,
       coalesce(h.facturas, 0)::integer as facturas,
       coalesce(h.facturado, 0) as facturado
from public.clientes c
left join public.clientes u on u.id = c.unificado_en
left join lateral (
  select array_agg(ca.alias order by ca.alias) as alias
  from public.cliente_alias ca where ca.cliente_id = c.id
) a on true
left join lateral (
  select count(*) filter (where f.estado <> 'anulada') as facturas,
         coalesce(sum(t.total) filter (where f.estado = 'emitida'), 0) as facturado
  from public.facturas f
  join public.clientes cl on cl.id = f.cliente_id
  left join lateral (select sum(fl.subtotal) as total from public.factura_lineas fl where fl.factura_id = f.id) t on true
  where coalesce(cl.unificado_en, cl.id) = c.id
) h on true;

create view public.v_contratos with (security_invoker = true) as
select k.*,
       ce.id as cliente_efectivo_id,
       ce.nombre as cliente_nombre,
       s.nombre as servicio_nombre,
       k.fee * 12 as valor_anual,
       case when k.fin is null then 'sin_fecha_fin'
            when k.fin < h.hoy then 'vencido'
            when k.fin - h.hoy <= p.alerta_dias then 'por_vencer'
            else 'vigente' end as estado,
       (k.fin is null or k.horas_incluidas is null) as incompleto
from public.contratos k
join public.clientes c on c.id = k.cliente_id
join public.clientes ce on ce.id = coalesce(c.unificado_en, c.id)
join public.servicios s on s.codigo = k.servicio_codigo
cross join (select alerta_dias from public.parametros where id = 1) p
cross join (select interno.hoy() as hoy) h;

-- Proyectos con costo real y desvío. Sin movimientos devuelve 0, nunca null.
create view public.v_proyectos with (security_invoker = true) as
with fact as (
  select f.proyecto_id,
         count(distinct f.id) as n_facturas,
         coalesce(sum(fl.subtotal), 0) as facturado
  from public.facturas f
  left join public.factura_lineas fl on fl.factura_id = f.id
  where f.estado = 'emitida' and f.proyecto_id is not null
  group by f.proyecto_id
),
tk as (
  select t.proyecto_id, sum(t.horas) as horas, sum(t.costo) as mano_obra
  from public.v_tickets t
  where t.proyecto_id is not null
  group by t.proyecto_id
),
eg as (
  select coalesce(e.proyecto_id, f.proyecto_id) as proyecto_id,
         sum(e.monto) filter (where e.estado = 'aprobado' and e.naturaleza = 'directo' and e.grupo = 'licencias') as licencias,
         sum(e.monto) filter (where e.estado = 'aprobado' and e.naturaleza = 'directo' and e.grupo = 'hardware_materiales') as hardware_materiales,
         sum(e.monto) filter (where e.estado = 'aprobado' and e.naturaleza = 'directo' and e.grupo = 'tecnicos_subcontratistas') as tecnicos_subcontratistas,
         sum(e.monto) filter (where e.estado = 'aprobado' and e.naturaleza = 'directo'
                                and (e.grupo = 'otros_directos' or e.grupo is null)) as otros_directos,
         sum(e.monto) filter (where e.estado = 'pendiente') as pendientes
  from public.v_egresos e
  left join public.factura_lineas fl on fl.id = e.factura_linea_id
  left join public.facturas f on f.id = fl.factura_id
  where coalesce(e.proyecto_id, f.proyecto_id) is not null
  group by coalesce(e.proyecto_id, f.proyecto_id)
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
  join public.clientes c on c.id = p.cliente_id
  join public.clientes ce on ce.id = coalesce(c.unificado_en, c.id)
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

-- Subcategorías con su uso. "abiertos_*": egresos aprobados aún sin congelar (los que cambian al reclasificar, D6).
create view public.v_categorias with (security_invoker = true) as
select cg.*,
       count(e.id)::integer as registros,
       coalesce(sum(e.monto) filter (where e.estado = 'aprobado'), 0) as monto_aprobado,
       (count(e.id) filter (where e.estado = 'aprobado' and e.naturaleza_cierre is null))::integer as abiertos_n,
       coalesce(sum(e.monto) filter (where e.estado = 'aprobado' and e.naturaleza_cierre is null), 0) as abiertos_monto,
       (count(e.id) filter (where e.estado = 'aprobado' and e.naturaleza_cierre is null
                              and (e.factura_linea_id is not null or e.contrato_id is not null or e.proyecto_id is not null)))::integer as abiertos_vinculados
from public.categorias_gasto cg
left join public.egresos e on e.subcategoria_id = cg.id
group by cg.id;

-- -----------------------------------------------------------------------------
-- 8. Permisos
-- -----------------------------------------------------------------------------
revoke all on function public.guardar_cliente(bigint, jsonb, text[], text[]),
                       public.unificar_clientes(bigint, bigint),
                       public.fecha_hoy() from public, anon;
grant execute on function public.guardar_cliente(bigint, jsonb, text[], text[]),
                          public.unificar_clientes(bigint, bigint),
                          public.fecha_hoy() to authenticated;
revoke all on function interno.validar_cierre_proyecto() from public, anon, authenticated;
revoke all on public.v_clientes_listado, public.v_contratos, public.v_proyectos, public.v_categorias
  from anon, authenticated;
grant select on public.v_clientes_listado, public.v_contratos, public.v_proyectos, public.v_categorias
  to authenticated;

commit;
