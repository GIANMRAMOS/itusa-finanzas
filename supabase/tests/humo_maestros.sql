-- Pruebas de humo de la migración 002 (maestros): RPC, vistas, triggers y permisos.
-- Se ejecuta sobre una base con stub_supabase.sql + 001 + 002 aplicadas. Todas deben dar ✅.
\set QUIET on
\pset tuples_only off
-- ---------- Datos semilla, como el script de migración ----------
set sifi.migracion = 'on';
insert into auth.users (id) values ('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-00000000000b'),('00000000-0000-0000-0000-00000000000c'),('00000000-0000-0000-0000-00000000000d');
insert into perfiles (id, nombre) values ('00000000-0000-0000-0000-00000000000a','Admin'),('00000000-0000-0000-0000-00000000000b','Analista'),('00000000-0000-0000-0000-00000000000c','Maestros'),('00000000-0000-0000-0000-00000000000d','Inactivo');
insert into usuario_roles (usuario_id, rol) values ('00000000-0000-0000-0000-00000000000a','admin'),('00000000-0000-0000-0000-00000000000b','analista'),('00000000-0000-0000-0000-00000000000c','maestros'),('00000000-0000-0000-0000-00000000000d','maestros');
update perfiles set activo = false where nombre = 'Inactivo';
insert into servicios (codigo, nombre, unidad, precio_ref) values ('MI:MS:LA','Managed services','Mes',1850),('BI:OS:LA','Visita en sitio','Hora',150);
insert into clientes (nombre) values ('Reardon Yacht'),('Reardon Yatch'),('SBK LEGAL'),('Wynwood Design Co');
insert into cliente_alias (cliente_id, alias) values (3, 'SBK');
-- Contratos del cliente 4 en los cuatro estados (la nota dice el estado esperado)
insert into contratos (cliente_id, servicio_codigo, inicio, fin, fee, horas_incluidas, notas) values
  (4,'MI:MS:LA', interno.hoy() - 400, null,                 1000, null, 'sin_fecha_fin'),
  (4,'MI:MS:LA', interno.hoy() - 400, interno.hoy() - 5,    1000, 10,   'vencido'),
  (4,'MI:MS:LA', interno.hoy() - 300, interno.hoy() + 20,   1000, 10,   'por_vencer'),
  (4,'MI:MS:LA', interno.hoy() - 100, interno.hoy() + 200,  1000, 10,   'vigente');
insert into proyectos (cliente_id, nombre, inicio, costo_presup, venta_presup) values (4,'Proyecto vacío','2026-11-01',null,null),(3,'Proyecto con costos','2026-11-01',300,1500);
insert into categorias_gasto (categoria, subcategoria, naturaleza, grupo) values ('Gastos de Proyectos','Hardware','directo','hardware_materiales'),('Gastos de Marketing','Publicidad digital','general',null);
insert into tecnicos (nombre, tipo, pago, cargas_pct, otros, horas_productivas) values ('Carlos Medina','planilla',4200,22,150,152);
-- Facturas de Reardon Yatch (id 2): una emitida de $300 y una anulada
insert into facturas (num, fecha, cliente_id, estado, origen, motivo_anulacion) values (5001,'2026-11-05',2,'emitida','historico',null),(5002,'2026-11-06',2,'anulada','historico','Duplicada');
insert into factura_lineas (factura_id, n, servicio_codigo, descripcion, cantidad, precio) values (1,1,'BI:OS:LA','Visita',2,150),(2,1,'BI:OS:LA','Visita',1,150);
-- Factura emitida de $1,000 del proyecto 2 (cliente 3)
insert into facturas (num, fecha, cliente_id, proyecto_id, estado, origen) values (5003,'2026-11-07',3,2,'emitida','historico');
insert into factura_lineas (factura_id, n, servicio_codigo, descripcion, cantidad, precio) values (3,1,'BI:OS:LA','Cableado',1,1000);
-- Egresos de Hardware: sep (cerrado, congelado), nov abierto vinculado al proyecto 2 y un pendiente del mismo proyecto
insert into egresos (fecha, proveedor, monto, subcategoria_id, estado, origen, naturaleza_cierre, grupo_cierre) values ('2026-09-12','CDW',500,1,'aprobado','historico','directo','hardware_materiales');
insert into egresos (fecha, proveedor, monto, subcategoria_id, estado, origen, cliente_id, proyecto_id) values
  ('2026-11-12','CDW',400,1,'aprobado','historico',3,2),
  ('2026-11-13','CDW',250,1,'pendiente','sistema',3,2);
-- Tickets de 1.10 h: sep (cerrado: 1.25 congelado) y nov (abierto)
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, servicio_codigo, horas, horas_cobrar_cierre, tarifa_cierre, costo_hora_cierre) values ('NJ-1','2026-09-10','ninjaone',1,4,'BI:OS:LA',1.1,1.25,65,30.63);
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, servicio_codigo, horas) values ('NJ-2','2026-11-10','ninjaone',1,4,'BI:OS:LA',1.1);
insert into periodos (mes, estado, cerrado_en, justificacion) values ('2026-09-01','cerrado',now(),'Migración QuickBooks'),('2026-10-01','abierto',null,null),('2026-11-01','abierto',null,null);
reset sifi.migracion;

create temp table resultados (n serial, caso text, ok boolean, obtenido text);
grant all on resultados to public; grant all on resultados_n_seq to public;

-- Ejecuta una sentencia y compara el mensaje de error (o 'OK') con lo esperado.
create function pg_temp.probar(caso text, como text, sql text, espera text) returns void language plpgsql as $f$
declare got text := 'OK';
begin
  begin
    if como is not null then
      perform set_config('request.jwt.claim.sub', como, true);
      execute 'set local role authenticated';
    end if;
    execute sql;
    execute 'reset role';
  exception when others then
    got := sqlerrm; execute 'reset role';
  end;
  insert into resultados (caso, ok, obtenido) values (caso, got ilike '%' || espera || '%', got);
end $f$;

-- Ejecuta una consulta que devuelve un booleano; el caso pasa si es verdadero.
create function pg_temp.afirmar(caso text, como text, consulta text) returns void language plpgsql as $f$
declare got boolean; err text := '';
begin
  begin
    if como is not null then
      perform set_config('request.jwt.claim.sub', como, true);
      execute 'set local role authenticated';
    end if;
    execute consulta into got;
    execute 'reset role';
  exception when others then
    err := sqlerrm; execute 'reset role';
  end;
  insert into resultados (caso, ok, obtenido) values (caso, coalesce(got, false), coalesce(nullif(err, ''), got::text));
end $f$;

-- Devuelve el DETAIL del error que produce la sentencia (como el usuario indicado).
create function pg_temp.detalle(como text, sql text) returns text language plpgsql as $f$
declare d text;
begin
  perform set_config('request.jwt.claim.sub', como, true);
  execute 'set local role authenticated';
  begin
    execute sql;
    d := 'SIN_ERROR';
  exception when others then
    get stacked diagnostics d = pg_exception_detail;
  end;
  execute 'reset role';
  return d;
end $f$;

-- Cuenta las filas que afecta una sentencia ejecutada como el usuario indicado.
create function pg_temp.filas_afectadas(como text, sql text) returns bigint language plpgsql as $f$
declare n bigint;
begin
  perform set_config('request.jwt.claim.sub', como, true);
  execute 'set local role authenticated';
  execute sql;
  get diagnostics n = row_count;
  execute 'reset role';
  return n;
end $f$;

\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''
\set C '''00000000-0000-0000-0000-00000000000c'''
\set I '''00000000-0000-0000-0000-00000000000d'''

\o /dev/null
-- 1. Catálogo
select pg_temp.afirmar('1. lineas_servicio: 6 filas con nombres largos y cortos', null,
  $$select (select count(*) from lineas_servicio) = 6
      and (select nombre from lineas_servicio where codigo='CI') = 'Cloud IT Services for Business'
      and (select nombre_corto from lineas_servicio where codigo='NC') = 'Network Cabling'$$);

-- 2-4. Unificar
select pg_temp.afirmar('2a. Maestros unifica Yatch en Yacht; la RPC devuelve 1 factura y $300 (la anulada no cuenta)', :C,
  $$select (r ->> 'facturas') = '1' and (r ->> 'monto')::numeric = 300 from (select public.unificar_clientes(2, 1) as r) x$$);
select pg_temp.afirmar('2b. Origen inactivo y unificado; facturas siguen con su cliente_id (H1); alias en el destino', null,
  $$select (select estado = 'inactivo' and unificado_en = 1 from clientes where id = 2)
      and (select count(*) = 2 from facturas where cliente_id = 2)
      and exists (select 1 from cliente_alias where cliente_id = 1 and alias = 'Reardon Yatch')$$);
select pg_temp.afirmar('3. Bitácora Unificar clientes con registro y detalle', null,
  $$select exists (select 1 from bitacora where accion = 'Unificar clientes' and entidad = 'clientes'
        and registro = 'Reardon Yatch → Reardon Yacht'
        and detalle = '1 facturas y $300.00 pasan al destino; «Reardon Yatch» queda como alias')$$);
select pg_temp.afirmar('4. v_clientes_listado: el destino suma las facturas del origen y lista su nombre como alias', :B,
  $$select facturas = 1 and facturado = 300 and 'Reardon Yatch' = any (alias) from v_clientes_listado where id = 1$$);
select pg_temp.afirmar('4b. v_clientes_listado: el origen muestra unificado_en_nombre y 0 facturas', :B,
  $$select unificado_en_nombre = 'Reardon Yacht' and facturas = 0 from v_clientes_listado where id = 2$$);
select pg_temp.probar('5. Analista: unificar_clientes = SIN_PERMISO', :B, $$select public.unificar_clientes(3, 1)$$, 'SIN_PERMISO');
select pg_temp.probar('6. Anon: unificar_clientes = permission denied', null, $$set local role anon; select public.unificar_clientes(3, 1)$$, 'permission denied');
select pg_temp.probar('7. Origen = destino: UNIFICAR_MISMO_CLIENTE', :C, $$select public.unificar_clientes(1, 1)$$, 'UNIFICAR_MISMO_CLIENTE');
select pg_temp.probar('8. Origen ya unificado: CLIENTE_YA_UNIFICADO', :C, $$select public.unificar_clientes(2, 3)$$, 'CLIENTE_YA_UNIFICADO');
select pg_temp.probar('9. Destino unificado: UNIFICACION_EN_CADENA', :C, $$select public.unificar_clientes(3, 2)$$, 'UNIFICACION_EN_CADENA');
select pg_temp.probar('9b. Cliente inexistente: CLIENTE_NO_EXISTE', :C, $$select public.unificar_clientes(3, 999)$$, 'CLIENTE_NO_EXISTE');

-- 10-14. guardar_cliente
select pg_temp.probar('10a. guardar_cliente crea Reardon Yacht Club con parecido revisado', :C,
  $$select public.guardar_cliente(null, '{"nombre":"Reardon Yacht Club","tipo":"nuevo","estado":"activo","correo":"a@b.co"}', '{"RYC"}', '{"Reardon Yacht"}')$$, 'OK');
select pg_temp.afirmar('10b. Bitácora: Crear cliente y Parecido revisado con «Reardon Yacht»', null,
  $$select (select count(*) from bitacora where registro = (select codigo from clientes where nombre = 'Reardon Yacht Club')
              and accion in ('Crear cliente', 'Parecido revisado')) = 2
      and exists (select 1 from bitacora where accion = 'Parecido revisado'
              and detalle = 'Se parece a «Reardon Yacht». Confirmado como cliente distinto.')
      and exists (select 1 from cliente_alias where alias = 'RYC')$$);
select pg_temp.probar('11. Nombre repetido (sbk legal): CLIENTE_DUPLICADO', :C, $$select public.guardar_cliente(null, '{"nombre":"sbk  legal"}')$$, 'CLIENTE_DUPLICADO');
select pg_temp.probar('12. Alias de otro cliente: ALIAS_DUPLICADO', :C, $$select public.guardar_cliente(4, '{"nombre":"Wynwood Design Co"}', '{"sbk"}')$$, 'ALIAS_DUPLICADO');
select pg_temp.probar('13. Analista: guardar_cliente = SIN_PERMISO', :B, $$select public.guardar_cliente(null, '{"nombre":"Nuevo SA"}')$$, 'SIN_PERMISO');
select pg_temp.probar('14. Editar un unificado: CLIENTE_YA_UNIFICADO', :C, $$select public.guardar_cliente(2, '{"nombre":"Reardon Yatch"}')$$, 'CLIENTE_YA_UNIFICADO');
select pg_temp.probar('14b. Nombre con menos de 3 letras: NOMBRE_INVALIDO', :C, $$select public.guardar_cliente(null, '{"nombre":"AB"}')$$, 'NOMBRE_INVALIDO');
select pg_temp.probar('14c. Cliente inexistente al editar: CLIENTE_NO_EXISTE', :C, $$select public.guardar_cliente(999, '{"nombre":"Nadie SA"}')$$, 'CLIENTE_NO_EXISTE');
select pg_temp.probar('14d. Editar sincroniza alias (quita SBK, agrega Legal SBK) y vacíos pasan a null', :C,
  $$select public.guardar_cliente(3, '{"nombre":"SBK LEGAL","tipo":"","industria":"  "}', '{"Legal SBK"," "}')$$, 'OK');
select pg_temp.afirmar('14e. Alias sincronizados y campos vacíos en null', null,
  $$select (select array_agg(alias order by alias) from cliente_alias where cliente_id = 3) = array['Legal SBK']
      and (select tipo is null and industria is null from clientes where id = 3)$$);
select pg_temp.probar('14f. Correo inválido: la BD lo rechaza', :C, $$select public.guardar_cliente(null, '{"nombre":"Correo Malo","correo":"x@y"}')$$, 'violates');

-- 15. v_contratos
select pg_temp.afirmar('15a. v_contratos: sin_fecha_fin / vencido / por_vencer / vigente', :B,
  $$select (select estado from v_contratos where notas = 'sin_fecha_fin') = 'sin_fecha_fin'
      and (select estado from v_contratos where notas = 'vencido') = 'vencido'
      and (select estado from v_contratos where notas = 'por_vencer') = 'por_vencer'
      and (select estado from v_contratos where notas = 'vigente') = 'vigente'$$);
select pg_temp.afirmar('15b. v_contratos: valor_anual = fee*12 e incompleto; analista lee (interno.hoy en vista)', :B,
  $$select (select valor_anual from v_contratos where notas = 'vigente') = 12000
      and (select incompleto from v_contratos where notas = 'sin_fecha_fin')
      and not (select incompleto from v_contratos where notas = 'vigente')
      and (select cliente_nombre from v_contratos where notas = 'vigente') = 'Wynwood Design Co'
      and (select servicio_nombre from v_contratos where notas = 'vigente') = 'Managed services'$$);

-- 16. v_proyectos
select pg_temp.afirmar('16a. v_proyectos sin movimientos: todo en 0, margen null, sin desvío', :B,
  $$select facturado = 0 and horas = 0 and mano_obra = 0 and licencias = 0 and hardware_materiales = 0
      and tecnicos_subcontratistas = 0 and otros_directos = 0 and pendientes = 0 and costo_total = 0
      and utilidad = 0 and margen is null and desvio_costo is null and avance_venta is null and not sobrecosto
      from v_proyectos where id = 1$$);
select pg_temp.afirmar('16b. v_proyectos con hardware aprobado, pendiente y factura', :B,
  $$select facturado = 1000 and n_facturas = 1 and hardware_materiales = 400 and pendientes = 250
      and costo_total = 400 and utilidad = 600 and margen = 0.6 and desvio_costo = 100
      and sobrecosto and round(avance_venta, 4) = 0.6667
      from v_proyectos where id = 2$$);

-- 17. Cierre de proyecto
select pg_temp.afirmar('17a. Cerrar proyecto con pendiente: PROYECTO_CON_PENDIENTES con el monto en detail', null,
  format($$select pg_temp.detalle(%L, 'update proyectos set estado = ''cerrado'' where id = 2') = '250.00'$$, :C));
select pg_temp.probar('17b. Mismo error de negocio', :C, $$update proyectos set estado = 'cerrado' where id = 2$$, 'PROYECTO_CON_PENDIENTES');
select pg_temp.probar('17c. Cerrar proyecto sin pendientes: OK', :C, $$update proyectos set estado = 'cerrado' where id = 1$$, 'OK');

-- 18. D6
select pg_temp.afirmar('18a. v_categorias: abiertos_n = 1 y abiertos_monto 400 antes de reclasificar', :B,
  $$select abiertos_n = 1 and abiertos_monto = 400 and abiertos_vinculados = 1 and registros = 3 and monto_aprobado = 900
      from v_categorias where id = 1$$);
select pg_temp.probar('18b. Maestros reclasifica Hardware: directo a general (grupo null)', :C,
  $$update categorias_gasto set naturaleza = 'general', grupo = null where id = 1$$, 'OK');
select pg_temp.afirmar('18c. v_egresos: sep sigue directo; nov (abierto) pasa a general', :B,
  $$select (select naturaleza from v_egresos where fecha = '2026-09-12') = 'directo'
      and (select grupo from v_egresos where fecha = '2026-09-12') = 'hardware_materiales'
      and (select naturaleza from v_egresos where fecha = '2026-11-12') = 'general'$$);

-- 19. Parámetros
select pg_temp.probar('19a. Maestros cambia el umbral a 1500', :C, $$update parametros set umbral = 1500, actualizado_en = now()$$, 'OK');
select pg_temp.afirmar('19b. Bitácora Cambiar parámetros con antes y después', null,
  $$select exists (select 1 from bitacora where accion = 'Cambiar parámetros' and entidad = 'parametros'
        and (datos -> 'umbral' ->> 'antes')::numeric = 1000 and (datos -> 'umbral' ->> 'despues')::numeric = 1500)$$);
select pg_temp.afirmar('19c. Analista no modifica parámetros (RLS: 0 filas)', null,
  $$select pg_temp.filas_afectadas('00000000-0000-0000-0000-00000000000b', 'update parametros set umbral = 9') = 0$$);
select pg_temp.afirmar('19d. Valor intacto tras el intento del analista', null, $$select umbral = 1500 from parametros$$);
select pg_temp.afirmar('19e. Los otros triggers conservan su acción (Crear cliente / Modificar cliente)', null,
  $$select exists (select 1 from bitacora where accion = 'Crear cliente') and exists (select 1 from bitacora where accion = 'Modificar cliente')$$);

-- 20. D7 / CP-06.3.6
select pg_temp.afirmar('20a. Antes: ticket de nov 1.10 h = 1.25 con fracción 0.25', null, $$select horas_cobrar = 1.25 from v_tickets where codigo = 'NJ-2'$$);
select pg_temp.probar('20b. Maestros cambia la fracción a 0.5', :C, $$update parametros set fraccion = 0.5, actualizado_en = now()$$, 'OK');
select pg_temp.afirmar('20c. Nov se recalcula a 1.50; sep sigue en 1.25', null,
  $$select (select horas_cobrar from v_tickets where codigo = 'NJ-2') = 1.50 and (select horas_cobrar from v_tickets where codigo = 'NJ-1') = 1.25$$);

-- 21-23. Permisos
select pg_temp.afirmar('21a. fecha_hoy() la ejecuta authenticated', :B, $$select public.fecha_hoy() = interno.hoy()$$);
select pg_temp.probar('21b. Anon no ejecuta fecha_hoy()', null, $$set local role anon; select public.fecha_hoy()$$, 'permission denied');
select pg_temp.probar('22a. Anon no lee v_clientes_listado', null, $$set local role anon; select 1 from v_clientes_listado$$, 'permission denied');
select pg_temp.probar('22b. Anon no lee v_contratos', null, $$set local role anon; select 1 from v_contratos$$, 'permission denied');
select pg_temp.probar('22c. Anon no lee v_proyectos', null, $$set local role anon; select 1 from v_proyectos$$, 'permission denied');
select pg_temp.probar('22d. Anon no lee v_categorias', null, $$set local role anon; select 1 from v_categorias$$, 'permission denied');
select pg_temp.afirmar('22e. Usuario inactivo no ve filas en las 4 vistas', :I,
  $$select (select count(*) from v_contratos) = 0 and (select count(*) from v_clientes_listado) = 0
      and (select count(*) from v_proyectos) = 0 and (select count(*) from v_categorias) = 0$$);
select pg_temp.probar('22f. Authenticated no ejecuta el trigger interno directamente', :B, $$select interno.validar_cierre_proyecto()$$, 'permission denied');
select pg_temp.afirmar('23. Toda función security definer tiene search_path vacío', null,
  $$select not exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where p.prosecdef and n.nspname in ('public', 'interno')
         and not ('search_path=""' = any (coalesce(p.proconfig, '{}'))))$$);
select pg_temp.afirmar('24. El trigger parametros_bitacora quedó con 3 argumentos', null,
  $$select (select tgnargs from pg_trigger where tgname = 'parametros_bitacora') = 3$$);

\o
\pset footer off
select n, case when ok then '✅' else '❌' end as r, caso, case when ok then '' else obtenido end as detalle from resultados order by n;
select count(*) filter (where ok) || ' de ' || count(*) || ' ✅' as resumen from resultados;
