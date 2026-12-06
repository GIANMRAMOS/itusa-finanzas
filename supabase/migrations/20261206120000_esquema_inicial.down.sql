-- Rollback de 20261206120000_esquema_inicial.sql
-- ⚠️ DESTRUCTIVO: borra todas las tablas y sus datos. DevOps debe exigir un respaldo verificado.
begin;
drop view if exists public.v_facturas, public.v_egresos, public.v_tickets, public.v_costo_hora, public.v_clientes;
drop table if exists
  public.bitacora, public.excedentes_facturados, public.tickets, public.egresos, public.factura_lineas,
  public.facturas, public.lotes, public.tecnicos, public.categorias_gasto, public.proyectos, public.contratos,
  public.cliente_alias, public.clientes, public.servicios, public.lineas_servicio, public.periodos,
  public.parametros, public.usuario_roles, public.perfiles
cascade;
drop schema if exists interno cascade;
commit;
