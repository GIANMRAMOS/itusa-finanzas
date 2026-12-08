-- =============================================================================
-- Reversión de los DATOS de la migración del histórico (EP-10). No lleva datos: es igual para cualquier carga.
--
-- Uso (conexión directa o session pooler; nunca el transaction pooler):
--   psql "$SIFI_DB_URL" -v ON_ERROR_STOP=1 -f scripts/migracion/revertir.sql
--
-- En producción lo preferido es restaurar el respaldo tomado antes de cargar. Este script es para ambientes de prueba
-- o para deshacer una carga antes de salir en vivo. Todo ocurre en una sola transacción, en este orden:
--   1. borra los periodos cerrados por la migración (de 2025-01 a migrado_hasta);
--   2. deja migrado_hasta en nulo;
--   3. borra los egresos históricos;
--   4. borra las facturas históricas (sus líneas caen en cascada);
--   5. borra los maestros con migrado = true (proyectos, contratos, técnicos, clientes con sus alias, subcategorías y servicios);
--   6. borra los proveedores con migrado = true, solo si la tabla existe (migración 010, HU-06.4); los proveedores que ya
--      existían antes de la carga (creados en la app o por el relleno de la 010) no están marcados y se conservan;
--   7. borra los valores de control (migracion_controles);
--   8. deja la bitácora «Revertir migración».
--
-- La bitácora de la carga NO se borra (es de solo inserción): queda como rastro, junto con las entradas «Eliminar …».
-- Si algo del sistema ya depende de lo migrado (un egreso vinculado a una línea histórica, una factura de un cliente
-- migrado, un egreso del sistema con un proveedor migrado…) la clave foránea lo impide y se deshace todo sin perder nada.
-- Si octubre de 2026 ya se cerró desde la app, falla con MES_CERRADO: primero hay que reabrirlo.
--
-- También revierte una carga «solo maestros» (generar-maestros): quita los clientes con sus alias, las subcategorías y los
-- proveedores con migrado = true. Como en ese caso migrado_hasta es nulo, el paso 1 no borra periodos (mes <= null es falso).
-- Es todo o nada: no hay modo de revertir solo el histórico y conservar los maestros. Si la app ya usa algún maestro migrado
-- (un egreso del sistema con una subcategoría o proveedor migrado, una factura de un cliente migrado) la reversión aborta
-- entera por clave foránea, sin borrar nada.
-- =============================================================================
\set ON_ERROR_STOP on
begin;
set local statement_timeout = 0;
set local sifi.migracion = 'on';

do $rev$
declare
  v_periodos   integer;
  v_egresos    integer;
  v_facturas   integer;
  v_proyectos  integer;
  v_contratos  integer;
  v_tecnicos   integer;
  v_alias      integer;
  v_clientes   integer;
  v_categorias integer;
  v_servicios  integer;
  v_proveedores integer := 0;
  v_controles  integer;
begin
  -- 1 y 2. Periodos cerrados por la migración y marca de migrado_hasta.
  delete from public.periodos
   where mes >= date '2025-01-01'
     and mes <= (select migrado_hasta from public.parametros where id = 1);
  get diagnostics v_periodos = row_count;
  update public.parametros set migrado_hasta = null where id = 1;

  -- 3 y 4. Movimientos históricos.
  delete from public.egresos where origen = 'historico';
  get diagnostics v_egresos = row_count;
  delete from public.facturas where origen = 'historico';
  get diagnostics v_facturas = row_count;

  -- 5. Maestros migrados, de los que dependen a los que no dependen de nadie.
  delete from public.proyectos where migrado;
  get diagnostics v_proyectos = row_count;
  delete from public.contratos where migrado;
  get diagnostics v_contratos = row_count;
  delete from public.tecnicos where migrado;
  get diagnostics v_tecnicos = row_count;
  delete from public.cliente_alias where cliente_id in (select id from public.clientes where migrado);
  get diagnostics v_alias = row_count;
  delete from public.clientes where migrado;
  get diagnostics v_clientes = row_count;
  delete from public.categorias_gasto where migrado;
  get diagnostics v_categorias = row_count;
  delete from public.servicios where migrado;
  get diagnostics v_servicios = row_count;

  -- 6. Proveedores migrados. Los egresos históricos ya se borraron, así que solo quedan los del sistema que los usen (la clave foránea lo impide).
  -- Dinámico para que el script siga sirviendo si la 010 se revirtió y la tabla ya no existe.
  if to_regclass('public.proveedores') is not null then
    execute 'delete from public.proveedores where migrado';
    get diagnostics v_proveedores = row_count;
  end if;

  -- 7. Valores de control.
  delete from public.migracion_controles;
  get diagnostics v_controles = row_count;

  -- 8. Rastro en la bitácora.
  perform interno.registrar(
    'Revertir migración', 'migracion', 'EP-10',
    format('Se revirtieron %s facturas, %s egresos y %s periodos cerrados.', v_facturas, v_egresos, v_periodos),
    jsonb_build_object(
      'periodos', v_periodos, 'egresos', v_egresos, 'facturas', v_facturas,
      'proyectos', v_proyectos, 'contratos', v_contratos, 'tecnicos', v_tecnicos,
      'alias', v_alias, 'clientes', v_clientes, 'categorias', v_categorias,
      'servicios', v_servicios, 'proveedores', v_proveedores, 'controles', v_controles));
end
$rev$;

commit;
