-- Rollback de 20261206200000_migracion.sql
-- Quita las 2 vistas, las 2 funciones, la tabla migracion_controles y la columna migrado de servicios y
-- categorias_gasto. DESTRUCTIVO solo para las marcas: se pierden los valores de control y el migrado de
-- esos dos maestros. No toca facturas, egresos, periodos ni la bitácora.
-- Si hay datos migrados, correr antes scripts/migracion/revertir.sql o aceptar perder las marcas.
-- Además restaura los checks originales (precio >= 0 en factura_lineas y fin >= inicio en proyectos): si hay
-- líneas con precio negativo (D30) o proyectos migrados con fin < inicio (D34), este rollback FALLA. En ese
-- caso hay que correr antes scripts/migracion/revertir.sql, que borra los datos migrados.
begin;

drop trigger if exists factura_lineas_validar_precio on public.factura_lineas;
drop function if exists interno.validar_precio_linea();
alter table public.factura_lineas add constraint factura_lineas_precio_check check (precio >= 0);

alter table public.proyectos drop constraint if exists proyectos_fin_check;
alter table public.proyectos add constraint proyectos_check check (fin is null or fin >= inicio);

drop view if exists public.v_cuadre_migracion, public.v_movimientos_origen;
drop function if exists interno.verificar_cuadre();
drop function if exists interno.cuadre_migracion();
drop table if exists public.migracion_controles;

alter table public.servicios        drop column if exists migrado;
alter table public.categorias_gasto drop column if exists migrado;

commit;
