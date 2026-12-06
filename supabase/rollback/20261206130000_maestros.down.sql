-- Rollback de 20261206130000_maestros.sql
-- No destructivo para los datos: NO borra lineas_servicio (los servicios la referencian)
-- ni la bitácora. Solo quita las vistas, funciones y el trigger de esta migración.
begin;

drop view if exists public.v_categorias, public.v_proyectos, public.v_contratos, public.v_clientes_listado;

drop trigger if exists proyectos_validar_cierre on public.proyectos;
drop function if exists interno.validar_cierre_proyecto();

drop function if exists public.unificar_clientes(bigint, bigint);
drop function if exists public.guardar_cliente(bigint, jsonb, text[], text[]);
drop function if exists public.fecha_hoy();

-- Restaura la función y el trigger de parámetros como los dejó la 001.
drop trigger if exists parametros_bitacora on public.parametros;
create or replace function interno.bitacora_maestro() returns trigger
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
create trigger parametros_bitacora after update on public.parametros
  for each row execute function interno.bitacora_maestro('parámetros', 'id');

commit;
