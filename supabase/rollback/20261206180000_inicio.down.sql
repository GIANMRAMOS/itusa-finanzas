-- Rollback de 20261206180000_inicio.sql
-- No destructivo: quita las vistas, los triggers y la función de la migración 007. NO borra filas:
-- la bitácora conserva todas sus entradas. Tras el rollback, la bitácora vuelve a ser protegida solo
-- por permisos (el dueño de la tabla y la service role pueden volver a modificarla).
begin;

drop view if exists public.v_bitacora, public.v_pendientes_inicio;

drop trigger if exists bitacora_sin_truncate on public.bitacora;
drop trigger if exists bitacora_inmutable on public.bitacora;
drop function if exists interno.bitacora_inmutable();

commit;
