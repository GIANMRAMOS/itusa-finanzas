-- Rollback de 20261206140000_facturacion.sql
-- No destructivo: la migración 003 no cambió tablas ni datos (D13), así que solo
-- quita las vistas y funciones que creó. NO borra facturas, líneas ni la bitácora.
begin;

drop view if exists public.v_factura_lineas, public.v_facturas_listado;

drop function if exists public.anular_factura(bigint, text);
drop function if exists public.eliminar_borrador(bigint);
drop function if exists public.emitir_factura(bigint, jsonb, jsonb, text[]);
drop function if exists public.guardar_borrador(bigint, jsonb, jsonb, text[]);

drop function if exists interno.escribir_lineas(bigint, jsonb, boolean);
drop function if exists interno.leer_factura_datos(jsonb, boolean, bigint);
drop function if exists interno.a_fecha(text);
drop function if exists interno.a_numero(text);

commit;
