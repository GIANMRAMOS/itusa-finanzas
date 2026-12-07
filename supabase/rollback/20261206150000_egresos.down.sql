-- Rollback de 20261206150000_egresos.sql
-- No destructivo: la migración 004 no cambió tablas ni datos, así que solo quita la vista y
-- las funciones que creó. NO borra egresos ni la bitácora.
begin;

drop view if exists public.v_egresos_listado;

drop function if exists public.vincular_egreso(bigint, jsonb);
drop function if exists public.rechazar_egreso(bigint, text);
drop function if exists public.aprobar_egreso(bigint);
drop function if exists public.registrar_egreso(jsonb, jsonb, text[]);

drop function if exists interno.leer_vinculo_egreso(jsonb, boolean);
drop function if exists interno.texto_vinculo_egreso(bigint, bigint, bigint);
drop function if exists interno.monto_texto(numeric);

commit;
