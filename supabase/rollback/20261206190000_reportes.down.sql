-- Rollback de 20261206190000_reportes.sql
-- No destructivo: quita las 6 vistas de la migración 008. No toca tablas ni filas.
begin;

drop view if exists public.v_reporte_servicios_mes, public.v_reporte_segmentos_mes,
                    public.v_reporte_categorias_mes, public.v_reporte_contratos_mes,
                    public.v_reporte_tecnicos_mes, public.v_reporte_clientes_mes;

commit;
