-- Pruebas de humo del esquema inicial: 32 casos de reglas, permisos y vistas.
-- Se ejecuta sobre una base con stub_supabase.sql y la migración aplicadas. Todas deben dar ✅.
\set QUIET on
\pset tuples_only off
-- ---------- Datos semilla, como el script de migración ----------
set sifi.migracion = 'on';
insert into auth.users (id) values ('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-00000000000b'),('00000000-0000-0000-0000-00000000000c'),('00000000-0000-0000-0000-00000000000d');
insert into perfiles (id, nombre) values ('00000000-0000-0000-0000-00000000000a','Admin'),('00000000-0000-0000-0000-00000000000b','Analista'),('00000000-0000-0000-0000-00000000000c','Maestros'),('00000000-0000-0000-0000-00000000000d','Inactivo');
insert into usuario_roles (usuario_id, rol) values ('00000000-0000-0000-0000-00000000000a','admin'),('00000000-0000-0000-0000-00000000000a','cierre'),('00000000-0000-0000-0000-00000000000b','analista'),('00000000-0000-0000-0000-00000000000b','aprobador'),('00000000-0000-0000-0000-00000000000c','maestros'),('00000000-0000-0000-0000-00000000000d','maestros');
update perfiles set activo = false where nombre = 'Inactivo';
insert into lineas_servicio values ('MI','Managed IT','MI'),('BI','Break-fix','BI'),('NC','Cableado','NC') on conflict (codigo) do nothing;
insert into servicios (codigo, nombre, unidad, precio_ref) values ('MI:MS:LA','Managed services','Mes',1850),('BI:OS:LA','Visita en sitio','Hora',150),('NC:CT:HW','Cable Cat6','Caja',210);
insert into clientes (nombre) values ('Brickell Dental Group'),('Doral Logistics LLC'),('Reardon Yacht'),('Reardon Yatch');
insert into contratos (cliente_id, servicio_codigo, inicio, fee, horas_incluidas, tarifa_extra) values (1,'MI:MS:LA','2026-01-01',1850,20,75);
insert into proyectos (cliente_id, nombre, inicio) values (2,'Cableado bodega','2026-11-01');
insert into categorias_gasto (categoria, subcategoria, naturaleza, grupo) values ('Gastos de Proyectos','Hardware','directo','hardware_materiales'),('Gastos de Marketing','Publicidad digital','general',null);
insert into tecnicos (nombre, tipo, pago, cargas_pct, otros, horas_productivas) values ('Carlos Medina','planilla',4200,22,150,152),('Pedro Alvarez','subcontratado',0,0,0,null);
insert into facturas (num, fecha, cliente_id, contrato_id, estado, origen) values (3001,'2026-09-05',1,1,'emitida','historico');
insert into factura_lineas (factura_id, n, servicio_codigo, descripcion, cantidad, precio) values (1,1,'MI:MS:LA','Managed sep',1,1850);
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, servicio_codigo, horas) values ('NJ-1','2026-09-10','ninjaone',1,2,'BI:OS:LA',1.1),('NJ-2','2026-11-10','ninjaone',1,2,'BI:OS:LA',0.3);
insert into egresos (fecha, proveedor, monto, subcategoria_id, estado, origen) values ('2026-09-12','CDW',500,1,'aprobado','historico');
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, contrato_id, servicio_codigo, horas) values ('NJ-3','2026-11-11','ninjaone',2,1,1,'MI:MS:LA',2);
insert into periodos (mes, estado, cerrado_en, justificacion) values ('2026-09-01','cerrado',now(),'Migración QuickBooks'),('2026-10-01','abierto',null,null),('2026-11-01','abierto',null,null);
reset sifi.migracion;

create temp table resultados (n serial, caso text, ok boolean, obtenido text);
grant all on resultados to public; grant all on resultados_n_seq to public;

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

\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''
\set C '''00000000-0000-0000-0000-00000000000c'''
\set I '''00000000-0000-0000-0000-00000000000d'''

select pg_temp.probar('Mes cerrado: insertar factura en sep', null, $$insert into facturas (num, fecha, cliente_id) values (3002,'2026-09-20',2)$$, 'MES_CERRADO');
select pg_temp.probar('Mes cerrado: cambiar línea de factura de sep', null, $$update factura_lineas set precio = 1 where id = 1$$, 'MES_CERRADO');
select pg_temp.probar('Mes cerrado: mover factura de nov a sep', null, $$insert into facturas (num, fecha, cliente_id) values (3010,'2026-11-02',2); update facturas set fecha = '2026-09-30' where num = 3010$$, 'MES_CERRADO');
select pg_temp.probar('Mes cerrado: cambiar horas de ticket de sep', null, $$update tickets set horas = 2 where codigo = 'NJ-1'$$, 'MES_CERRADO');
select pg_temp.probar('Excepción: facturar ticket de sep (solo factura_linea_id)', null, $$update tickets set factura_linea_id = 1 where codigo = 'NJ-1'$$, 'OK');
select pg_temp.probar('Excepción: vincular egreso de sep a una línea (D11)', null, $$update egresos set factura_linea_id = 1 where fecha = '2026-09-12'$$, 'OK');
select pg_temp.probar('Mes cerrado: cambiar monto de egreso de sep', null, $$update egresos set monto = 1 where fecha = '2026-09-12'$$, 'MES_CERRADO');
select pg_temp.probar('Mes cerrado: aprobar o cambiar estado de egreso de sep', null, $$update egresos set estado = 'rechazado', motivo_rechazo = 'x' where fecha = '2026-09-12'$$, 'MES_CERRADO');
select pg_temp.probar('Mes abierto: factura de nov', null, $$insert into facturas (num, fecha, cliente_id) values (3003,'2026-11-20',2)$$, 'OK');
select pg_temp.probar('Cerrar nov con oct abierto', null, $$update periodos set estado='cerrado', cerrado_en=now() where mes='2026-11-01'$$, 'MES_ANTERIOR_ABIERTO');
select pg_temp.probar('Unicidad cliente (mayúsculas, espacios, tildes)', null, $$insert into clientes (nombre) values ('  BRÍCKELL   dental group ')$$, 'clientes_nombre_unico');
select pg_temp.probar('Factura con contrato de otro cliente', null, $$insert into facturas (num, fecha, cliente_id, contrato_id) values (3004,'2026-11-20',2,1)$$, 'foreign key');
select pg_temp.probar('Factura con contrato y proyecto a la vez', null, $$insert into facturas (num, fecha, cliente_id, contrato_id, proyecto_id) values (3005,'2026-11-20',1,1,1)$$, 'violates');
select pg_temp.probar('Número de factura repetido', null, $$insert into facturas (num, fecha, cliente_id) values (3003,'2026-11-21',2)$$, 'duplicate key');
select pg_temp.probar('Anular sin motivo', null, $$update facturas set estado='anulada' where num=3003$$, 'violates');
select pg_temp.probar('Egreso negativo sin devolución', null, $$insert into egresos (fecha, proveedor, monto, subcategoria_id, estado) values ('2026-11-10','CDW',-50,1,'pendiente')$$, 'violates');
select pg_temp.probar('Egreso devolución negativa', null, $$insert into egresos (fecha, proveedor, monto, devolucion, subcategoria_id, estado) values ('2026-11-10','CDW',-50,true,1,'pendiente')$$, 'OK');
select pg_temp.probar('Subcategoría directa sin grupo', null, $$insert into categorias_gasto (categoria, subcategoria, naturaleza) values ('X','Y','directo')$$, 'violates');
select pg_temp.probar('Servicio con formato inválido', null, $$insert into servicios (codigo, nombre, unidad) values ('MI-MS-LA','x','Mes')$$, 'violates');
select pg_temp.probar('Unificar en cadena', null, $$set local sifi.migracion='on'; update clientes set estado='inactivo', unificado_en=3 where id=4; update clientes set estado='inactivo', unificado_en=1 where id=3$$, 'UNIFICACION_EN_CADENA');
-- Permisos y RLS
select pg_temp.probar('Anon no lee facturas', null, $$set local role anon; select 1 from facturas$$, 'permission denied');
select pg_temp.probar('Analista lee facturas', :B, $$select 1 from v_facturas$$, 'OK');
select pg_temp.probar('Analista NO inserta factura directo', :B, $$insert into facturas (num, fecha, cliente_id) values (3100,'2026-11-20',2)$$, 'permission denied');
select pg_temp.probar('Analista NO crea cliente (RLS)', :B, $$insert into clientes (nombre) values ('Nuevo SA')$$, 'row-level security');
select pg_temp.probar('Maestros crea cliente', :C, $$insert into clientes (nombre) values ('Nuevo SA')$$, 'OK');
select pg_temp.probar('Maestros NO toca unificado_en', :C, $$update clientes set unificado_en = 1 where nombre='Nuevo SA'$$, 'permission denied');
select pg_temp.probar('Maestros NO borra clientes', :C, $$delete from clientes where nombre='Nuevo SA'$$, 'permission denied');
select pg_temp.probar('Nadie modifica la bitácora', :A, $$update bitacora set detalle='x'$$, 'permission denied');
select pg_temp.probar('Usuario inactivo no ve filas', :I, 'do $d$ begin if (select count(*) from facturas) > 0 then raise exception ''VE_FILAS''; end if; end $d$', 'OK');
select pg_temp.probar('Inactivo con rol maestros no escribe', :I, $$insert into clientes (nombre) values ('Otro SA')$$, 'row-level security');
select pg_temp.probar('Quitar el último admin', null, $$set local sifi.migracion='on'; delete from usuario_roles where rol='admin'; set constraints all immediate$$, 'ULTIMO_ADMIN');
select pg_temp.probar('Escritura sin sesión fuera de la migración', null, $$insert into clientes (nombre) values ('Sin sesión LLC')$$, 'SIN_USUARIO');

\pset footer off
select n, case when ok then '✅' else '❌' end as r, caso, case when ok then '' else obtenido end as detalle from resultados order by n;

\echo '--- Bitácora del cliente creado por Maestros'
select b.accion, b.entidad, b.registro, p.nombre as usuario, b.origen from bitacora b left join perfiles p on p.id=b.usuario_id where b.entidad = 'clientes' and b.usuario_id is not null;
\echo '--- v_tickets (fracción 0.25, mínimo 0.5, tarifa 65, contrato extra 75)'
select codigo, horas, horas_cobrar, tarifa, valor, costo_hora, costo, estado_facturacion from v_tickets order by codigo;
\echo '--- v_facturas y segmento'
select num, segmento, total, costo_directo, mano_obra, margen from v_facturas order by num;
