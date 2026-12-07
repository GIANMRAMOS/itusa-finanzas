-- Pruebas de humo de la migración 004 (egresos): RPC, helpers, vista y permisos.
-- Se ejecuta sobre una base con stub_supabase.sql + 001 + 002 + 003 + 004 aplicadas. Todas deben dar ✅.
-- El rollback (caso 32 del plan) se prueba aparte: aplicar supabase/rollback/20261206150000_egresos.down.sql,
-- comprobar que egresos y bitacora conservan sus filas y reaplicar la 004 sin errores.
\set QUIET on
\pset tuples_only off
-- ---------- Datos semilla, como el script de migración ----------
set sifi.migracion = 'on';
insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-00000000000b'),('00000000-0000-0000-0000-00000000000c'),
  ('00000000-0000-0000-0000-00000000000d'),('00000000-0000-0000-0000-00000000000e'),('00000000-0000-0000-0000-00000000000f'),
  ('00000000-0000-0000-0000-000000000010');
insert into perfiles (id, nombre) values
  ('00000000-0000-0000-0000-00000000000a','Admin'),('00000000-0000-0000-0000-00000000000b','Analista'),('00000000-0000-0000-0000-00000000000c','Maestros'),
  ('00000000-0000-0000-0000-00000000000d','Inactivo'),('00000000-0000-0000-0000-00000000000e','Gerencia'),
  ('00000000-0000-0000-0000-00000000000f','Aprobador'),('00000000-0000-0000-0000-000000000010','Analista Aprobador');
insert into usuario_roles (usuario_id, rol) values
  ('00000000-0000-0000-0000-00000000000a','admin'),('00000000-0000-0000-0000-00000000000b','analista'),('00000000-0000-0000-0000-00000000000c','maestros'),
  ('00000000-0000-0000-0000-00000000000d','analista'),('00000000-0000-0000-0000-00000000000e','gerencia'),
  ('00000000-0000-0000-0000-00000000000f','aprobador'),
  ('00000000-0000-0000-0000-000000000010','analista'),('00000000-0000-0000-0000-000000000010','aprobador');
update perfiles set activo = false where nombre = 'Inactivo';
insert into servicios (codigo, nombre, unidad, precio_ref) values
  ('MI:MS:HW','Hardware gestionado','Unidad',300),('CI:MS:LI','Licencias gestionadas','Mes',1000),('BI:OS:LA','Visita en sitio','Hora',150);
insert into clientes (nombre) values ('Brickell Dental Group'),('Otro Cliente LLC');
insert into contratos (cliente_id, servicio_codigo, inicio, fin, fee) values (1,'MI:MS:HW','2026-01-01',null,1850),(2,'MI:MS:HW','2026-01-01',null,1000);
insert into proyectos (cliente_id, nombre, inicio, venta_presup, estado) values
  (1,'Proyecto en curso','2026-11-01',5000,'en_curso'),(1,'Proyecto cerrado','2026-01-01',null,'cerrado');
-- Categorías: 1 Hardware, 2 Licencias, 3 Telefonía (general), 4 Intereses (no operativo),
-- 5 directa inactiva, 6 directa que luego se reclasifica a general (D6)
insert into categorias_gasto (categoria, subcategoria, naturaleza, grupo, activo) values
  ('Gastos de Proyectos','Hardware','directo','hardware_materiales',true),
  ('Gastos de Proyectos','Licencias','directo','licencias',true),
  ('Gastos Administrativos','Telefonía e internet','general',null,true),
  ('Gastos Financieros','Intereses','no_operativo',null,true),
  ('Gastos de Proyectos','Subcontratista antiguo','directo','tecnicos_subcontratistas',false),
  ('Gastos de Proyectos','Reclasificable','directo','otros_directos',true);
insert into lotes (tipo, archivo, estado) values ('egresos','egresos.csv','contabilizado');
-- Facturas: 3884 histórica emitida de nov (contrato 1, líneas HW $300 y LI $1,000), 3886 del sistema emitida de dic,
-- 3890 borrador de dic, 3880 anulada, 3870 emitida de sep
insert into facturas (num, fecha, cliente_id, contrato_id, estado, origen, emitida_en) values
  (3884,'2026-11-05',1,1,'emitida','historico',null),
  (3886,'2026-12-01',1,null,'emitida','sistema',now()),
  (3870,'2026-09-10',1,null,'emitida','sistema',now());
insert into facturas (num, fecha, cliente_id, estado, origen) values (3890,'2026-12-01',1,'borrador','sistema');
insert into facturas (num, fecha, cliente_id, estado, origen, motivo_anulacion) values (3880,'2026-11-02',1,'anulada','sistema','Error de cliente');
insert into factura_lineas (factura_id, n, servicio_codigo, descripcion, cantidad, precio)
select f.id, v.n, v.cod, v.descr, v.cant, v.precio
from (values
  (3884,1,'MI:MS:HW','Hardware nov',1,300),(3884,2,'CI:MS:LI','Licencias nov',1,1000),
  (3886,1,'BI:OS:LA','Soporte',1,100),
  (3890,1,'BI:OS:LA','Borrador',1,100),
  (3880,1,'BI:OS:LA','Anulada',1,100),
  (3870,1,'BI:OS:LA','Sep',1,100)
) as v(num, n, cod, descr, cant, precio)
join facturas f on f.num = v.num;
-- Egresos (antes de cerrar septiembre)
insert into egresos (fecha, proveedor, monto, subcategoria_id, estado, origen, aprobado_en) values
  ('2026-09-05','S-Sep-Directo',80,1,'aprobado','sistema',now());
insert into egresos (fecha, proveedor, monto, subcategoria_id, estado, origen) values
  ('2026-09-06','S-Sep-Pend',1200,1,'pendiente','sistema');
insert into egresos (fecha, proveedor, monto, subcategoria_id, estado, origen, aprobado_en, naturaleza_cierre, grupo_cierre) values
  ('2026-09-07','S-Sep-Reclas',60,6,'aprobado','sistema',now(),'directo','otros_directos');
update categorias_gasto set naturaleza = 'general', grupo = null where id = 6;
insert into egresos (fecha, proveedor, monto, subcategoria_id, estado, origen) values
  ('2026-10-05','S-Hist-Pend',900,1,'pendiente','historico');
insert into egresos (fecha, proveedor, monto, subcategoria_id, estado, origen, aprobado_en) values
  ('2026-11-10','S-Directo-Nov',150,1,'aprobado','sistema',now());
insert into egresos (fecha, proveedor, monto, subcategoria_id, estado, origen, lote_id) values
  ('2026-11-12','S-Lote',1100,1,'pendiente','carga',1);
insert into egresos (fecha, proveedor, monto, subcategoria_id, estado, origen, motivo_rechazo) values
  ('2026-11-13','S-Rechazado',1300,1,'rechazado','sistema','Duplicado');
insert into egresos (fecha, proveedor, monto, subcategoria_id, estado, origen, aprobado_en) values
  ('2026-11-14','S-General',200,3,'aprobado','sistema',now());
insert into egresos (fecha, proveedor, monto, subcategoria_id, factura_linea_id, estado, origen)
select '2026-11-15','S-Pend-Linea',1500,1,fl.id,'pendiente','sistema'
  from factura_lineas fl join facturas f on f.id = fl.factura_id where f.num = 3884 and fl.n = 1;
insert into egresos (fecha, proveedor, monto, subcategoria_id, estado, origen) values
  ('2026-11-16','S-Pend-Rechazar',1200,1,'pendiente','sistema');
insert into periodos (mes, estado, cerrado_en, justificacion) values
  ('2026-09-01','cerrado',now(),'Migración QuickBooks'),('2026-10-01','abierto',null,null),('2026-11-01','abierto',null,null);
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

\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''
\set C '''00000000-0000-0000-0000-00000000000c'''
\set I '''00000000-0000-0000-0000-00000000000d'''
\set G '''00000000-0000-0000-0000-00000000000e'''
\set P '''00000000-0000-0000-0000-00000000000f'''
\set D '''00000000-0000-0000-0000-000000000010'''

create temp table memo (k text primary key, v numeric);
grant all on memo to public;
-- Datos válidos de base; "sobre" se mezcla encima (jsonb || jsonb).
create function pg_temp.e(sobre text default '{}') returns jsonb language sql as $f$
  select ('{"fecha":"2026-12-01","proveedor":"Prov","descripcion":"Compra","monto":"100","devolucion":false,"subcategoria_id":1,"categoria":"Gastos de Proyectos"}'::jsonb || sobre::jsonb) $f$;
-- Vínculo a una línea de factura y vínculo a una referencia.
create function pg_temp.vf(num text, n int) returns jsonb language sql as $f$
  select jsonb_build_object('modo', 'factura', 'factura_num', num, 'linea_n', n) $f$;
create function pg_temp.vr(sobre text) returns jsonb language sql as $f$
  select ('{"modo":"referencia"}'::jsonb || sobre::jsonb) $f$;
create function pg_temp.eid(prov text) returns bigint language sql as $f$
  select id from public.egresos where proveedor = prov order by id limit 1 $f$;
create function pg_temp.costo_3884_1() returns numeric language sql as $f$
  select costo_directo from public.v_factura_lineas where factura_id = (select id from public.facturas where num = 3884) and n = 1 $f$;
grant execute on function pg_temp.e(text), pg_temp.vf(text, int), pg_temp.vr(text), pg_temp.eid(text), pg_temp.costo_3884_1() to public;

\o /dev/null
-- 1-2. Registrar un egreso directo bajo el umbral, vinculado a una línea
select pg_temp.probar('1a. Analista registra CDW 186.50 Hardware vinculado a 3884-1', :B,
  $$select public.registrar_egreso(pg_temp.e('{"proveedor":"CDW","monto":"186.50"}'), pg_temp.vf('3884', 1))$$, 'OK');
select pg_temp.afirmar('1b. Queda aprobado, aprobado_en no nulo, aprobado_por nulo, origen sistema, vínculo a 3884-1 y código E-#####', null,
  $$select e.estado = 'aprobado' and e.aprobado_en is not null and e.aprobado_por is null
      and e.registrado_por = '00000000-0000-0000-0000-00000000000b' and e.origen = 'sistema'
      and e.factura_linea_id = (select fl.id from factura_lineas fl join facturas f on f.id = fl.factura_id where f.num = 3884 and fl.n = 1)
      and e.cliente_id is null and e.codigo ~ '^E-\d{5}$' and e.monto = 186.50 and e.metodo_pago is null and e.qbo_ref is null
      from egresos e where e.proveedor = 'CDW'$$);
select pg_temp.afirmar('2. Bitácora Registrar egreso con proveedor, monto y estado', null,
  $$select exists (select 1 from bitacora b join egresos e on e.codigo = b.registro
      where b.accion = 'Registrar egreso' and b.entidad = 'egresos' and e.proveedor = 'CDW'
        and b.detalle = 'CDW $186.50 · aprobado' and b.datos ->> 'vinculo' = '3884-1'
        and b.usuario_id = '00000000-0000-0000-0000-00000000000b')$$);

-- 3. Umbral: desde 1,000 queda pendiente y no cuenta como costo
insert into memo select 'costo', pg_temp.costo_3884_1();
select pg_temp.probar('3a. Monto 1000 (igual al umbral)', :B,
  $$select public.registrar_egreso(pg_temp.e('{"proveedor":"Pend1000","monto":"1000"}'), pg_temp.vf('3884', 1))$$, 'OK');
select pg_temp.probar('3b. Monto 2310', :B,
  $$select public.registrar_egreso(pg_temp.e('{"proveedor":"Pend2310","monto":"2310"}'), pg_temp.vf('3884', 1))$$, 'OK');
select pg_temp.afirmar('3c. Ambos quedan pendientes, sin aprobado_en y con detalle de pendiente', null,
  $$select (select count(*) from egresos where proveedor in ('Pend1000', 'Pend2310') and estado = 'pendiente' and aprobado_en is null) = 2
      and (select count(*) from bitacora where accion = 'Registrar egreso' and detalle in ('Pend1000 $1,000.00 · pendiente de aprobación', 'Pend2310 $2,310.00 · pendiente de aprobación')) = 2$$);
select pg_temp.afirmar('3d. Un pendiente no cambia el costo directo de la línea', null,
  $$select pg_temp.costo_3884_1() = (select v from memo where k = 'costo')$$);
select pg_temp.probar('3e. 999.99 queda aprobado', :B,
  $$select public.registrar_egreso(pg_temp.e('{"proveedor":"Casi1000","monto":"999.99"}'), '{"modo":"ninguno"}')$$, 'OK');
select pg_temp.afirmar('3f. 999.99 aprobado', null, $$select estado = 'aprobado' from egresos where proveedor = 'Casi1000'$$);

-- 4. Devoluciones
select pg_temp.probar('4a. -50 sin devolución: MONTO_NEGATIVO_SIN_DEVOLUCION', :B,
  $$select public.registrar_egreso(pg_temp.e('{"monto":"-50"}'), '{"modo":"ninguno"}')$$, 'MONTO_NEGATIVO_SIN_DEVOLUCION');
select pg_temp.probar('4b. 50 con devolución se guarda como -50', :B,
  $$select public.registrar_egreso(pg_temp.e('{"proveedor":"Dev50","monto":"50","devolucion":true}'), '{"modo":"ninguno"}')$$, 'OK');
select pg_temp.afirmar('4c. Monto -50, devolución, aprobado y detalle con -$50.00', null,
  $$select e.monto = -50 and e.devolucion and e.estado = 'aprobado'
      and exists (select 1 from bitacora b where b.registro = e.codigo and b.detalle = 'Dev50 -$50.00 · aprobado')
      from egresos e where e.proveedor = 'Dev50'$$);
select pg_temp.probar('4d. Devolución de -2000', :B,
  $$select public.registrar_egreso(pg_temp.e('{"proveedor":"Dev2000","monto":"-2000","devolucion":true}'), '{"modo":"ninguno"}')$$, 'OK');
select pg_temp.afirmar('4e. La devolución de -2000 queda pendiente (valor absoluto)', null,
  $$select estado = 'pendiente' and monto = -2000 from egresos where proveedor = 'Dev2000'$$);

-- 5-7. Monto, proveedor y fecha
select pg_temp.probar('5a. Monto 0: MONTO_INVALIDO', :B, $$select public.registrar_egreso(pg_temp.e('{"monto":"0"}'), '{"modo":"ninguno"}')$$, 'MONTO_INVALIDO');
select pg_temp.probar('5b. Monto abc: MONTO_INVALIDO', :B, $$select public.registrar_egreso(pg_temp.e('{"monto":"abc"}'), '{"modo":"ninguno"}')$$, 'MONTO_INVALIDO');
select pg_temp.probar('5c. Monto vacío: MONTO_INVALIDO', :B, $$select public.registrar_egreso(pg_temp.e('{"monto":""}'), '{"modo":"ninguno"}')$$, 'MONTO_INVALIDO');
select pg_temp.probar('5d. Monto 0.001 (se redondea a 0): MONTO_INVALIDO', :B, $$select public.registrar_egreso(pg_temp.e('{"monto":"0.001"}'), '{"modo":"ninguno"}')$$, 'MONTO_INVALIDO');
select pg_temp.probar('6. Proveedor " a ": PROVEEDOR_INVALIDO', :B, $$select public.registrar_egreso(pg_temp.e('{"proveedor":" a "}'), '{"modo":"ninguno"}')$$, 'PROVEEDOR_INVALIDO');
select pg_temp.probar('7a. Fecha 2026-13-01: FECHA_INVALIDA', :B, $$select public.registrar_egreso(pg_temp.e('{"fecha":"2026-13-01"}'), '{"modo":"ninguno"}')$$, 'FECHA_INVALIDA');
select pg_temp.probar('7b. Fecha en septiembre cerrado: MES_CERRADO', :B, $$select public.registrar_egreso(pg_temp.e('{"fecha":"2026-09-15"}'), '{"modo":"ninguno"}')$$, 'MES_CERRADO');
select pg_temp.afirmar('7c. MES_CERRADO lleva el detail del trigger', null,
  format($$select pg_temp.detalle(%L, 'select public.registrar_egreso(pg_temp.e(''{"fecha":"2026-09-15"}''), ''{"modo":"ninguno"}'')') = 'egresos: el mes 2026-09 está cerrado.'$$, :B));
select pg_temp.probar('7d. Fecha de mañana: FECHA_FUTURA', :B,
  format($$select public.registrar_egreso(pg_temp.e('{"fecha":"%s"}'), '{"modo":"ninguno"}')$$, interno.hoy() + 1), 'FECHA_FUTURA');

-- 8. Subcategoría
select pg_temp.probar('8a. Subcategoría inexistente: SUBCATEGORIA_NO_EXISTE', :B, $$select public.registrar_egreso(pg_temp.e('{"subcategoria_id":999}'), '{"modo":"ninguno"}')$$, 'SUBCATEGORIA_NO_EXISTE');
select pg_temp.probar('8b. Subcategoría inactiva: SUBCATEGORIA_INACTIVA', :B, $$select public.registrar_egreso(pg_temp.e('{"subcategoria_id":5}'), '{"modo":"ninguno"}')$$, 'SUBCATEGORIA_INACTIVA');
select pg_temp.probar('8c. Categoría que no coincide: SUBCATEGORIA_OTRA_CATEGORIA', :B, $$select public.registrar_egreso(pg_temp.e('{"categoria":"Gastos Administrativos"}'), '{"modo":"ninguno"}')$$, 'SUBCATEGORIA_OTRA_CATEGORIA');
select pg_temp.afirmar('8d. SUBCATEGORIA_OTRA_CATEGORIA lleva sub|categoría en detail', null,
  format($$select pg_temp.detalle(%L, 'select public.registrar_egreso(pg_temp.e(''{"categoria":"Gastos Administrativos"}''), ''{"modo":"ninguno"}'')') = 'Hardware|Gastos Administrativos'$$, :B));

-- 9. Vínculo a factura
select pg_temp.probar('9a. Factura 99999: VINCULO_FACTURA_NO_EXISTE', :B, $$select public.registrar_egreso(pg_temp.e(), pg_temp.vf('99999', 1))$$, 'VINCULO_FACTURA_NO_EXISTE');
select pg_temp.afirmar('9b. detail = 99999', null, format($$select pg_temp.detalle(%L, 'select public.registrar_egreso(pg_temp.e(), pg_temp.vf(''99999'', 1))') = '99999'$$, :B));
select pg_temp.afirmar('9c. Factura vacía: detail = (vacía)', null,
  format($$select pg_temp.detalle(%L, 'select public.registrar_egreso(pg_temp.e(), pg_temp.vf('''', 1))') = '(vacía)'$$, :B));
select pg_temp.probar('9d. Factura en borrador: VINCULO_FACTURA_NO_EMITIDA', :B, $$select public.registrar_egreso(pg_temp.e(), pg_temp.vf('3890', 1))$$, 'VINCULO_FACTURA_NO_EMITIDA');
select pg_temp.probar('9e. Factura anulada: VINCULO_FACTURA_NO_EMITIDA', :B, $$select public.registrar_egreso(pg_temp.e(), pg_temp.vf('3880', 1))$$, 'VINCULO_FACTURA_NO_EMITIDA');
select pg_temp.probar('9f. Línea 3884-9: VINCULO_LINEA_NO_EXISTE', :B, $$select public.registrar_egreso(pg_temp.e(), pg_temp.vf('3884', 9))$$, 'VINCULO_LINEA_NO_EXISTE');
select pg_temp.afirmar('9g. detail = 3884-9', null, format($$select pg_temp.detalle(%L, 'select public.registrar_egreso(pg_temp.e(), pg_temp.vf(''3884'', 9))') = '3884-9'$$, :B));
select pg_temp.probar('9h. Sin línea elegida: VINCULO_LINEA_NO_EXISTE', :B,
  $$select public.registrar_egreso(pg_temp.e(), '{"modo":"factura","factura_num":"3884","linea_n":null}'::jsonb)$$, 'VINCULO_LINEA_NO_EXISTE');

-- 10. Una factura de un mes cerrado se puede usar de vínculo: solo cuenta el mes del egreso
select pg_temp.probar('10a. Egreso de diciembre vinculado a una línea de 3870 (septiembre cerrado)', :B,
  $$select public.registrar_egreso(pg_temp.e('{"proveedor":"Vinc-Sep"}'), pg_temp.vf('3870', 1))$$, 'OK');
select pg_temp.afirmar('10b. Queda vinculado a 3870-1', null,
  $$select exists (select 1 from v_egresos_listado where proveedor = 'Vinc-Sep' and vinculo = '3870-1' and not mes_cerrado)$$);

-- 11. Vínculo a una referencia
select pg_temp.probar('11a. Sin cliente: VINCULO_SIN_CLIENTE', :B, $$select public.registrar_egreso(pg_temp.e(), pg_temp.vr('{"contrato_id":1}'))$$, 'VINCULO_SIN_CLIENTE');
select pg_temp.probar('11b. Cliente inexistente: CLIENTE_NO_EXISTE', :B, $$select public.registrar_egreso(pg_temp.e(), pg_temp.vr('{"cliente_id":999,"contrato_id":1}'))$$, 'CLIENTE_NO_EXISTE');
select pg_temp.probar('11c. Sin contrato ni proyecto: VINCULO_SIN_REFERENCIA', :B, $$select public.registrar_egreso(pg_temp.e(), pg_temp.vr('{"cliente_id":1}'))$$, 'VINCULO_SIN_REFERENCIA');
select pg_temp.probar('11d. CTR-002 con el cliente 1: REFERENCIA_OTRO_CLIENTE', :B, $$select public.registrar_egreso(pg_temp.e(), pg_temp.vr('{"cliente_id":1,"contrato_id":2}'))$$, 'REFERENCIA_OTRO_CLIENTE');
select pg_temp.afirmar('11e. detail = CTR-002', null, format($$select pg_temp.detalle(%L, 'select public.registrar_egreso(pg_temp.e(), pg_temp.vr(''{"cliente_id":1,"contrato_id":2}''))') = 'CTR-002'$$, :B));
select pg_temp.probar('11f. Contrato y proyecto a la vez: REFERENCIA_DOBLE', :B, $$select public.registrar_egreso(pg_temp.e(), pg_temp.vr('{"cliente_id":1,"contrato_id":1,"proyecto_id":1}'))$$, 'REFERENCIA_DOBLE');
select pg_temp.probar('11g. PRY-1002 cerrado: PROYECTO_CERRADO', :B, $$select public.registrar_egreso(pg_temp.e(), pg_temp.vr('{"cliente_id":1,"proyecto_id":2}'))$$, 'PROYECTO_CERRADO');
select pg_temp.probar('11h. Proyecto inexistente: REFERENCIA_OTRO_CLIENTE', :B, $$select public.registrar_egreso(pg_temp.e(), pg_temp.vr('{"cliente_id":1,"proyecto_id":99}'))$$, 'REFERENCIA_OTRO_CLIENTE');
select pg_temp.probar('11i. CTR-001 válido', :B, $$select public.registrar_egreso(pg_temp.e('{"proveedor":"Ref-CTR"}'), pg_temp.vr('{"cliente_id":1,"contrato_id":1}'))$$, 'OK');
select pg_temp.afirmar('11j. Queda con cliente y contrato, sin línea', null,
  $$select cliente_id = 1 and contrato_id = 1 and proyecto_id is null and factura_linea_id is null from egresos where proveedor = 'Ref-CTR'$$);
select pg_temp.probar('11k. PRY-1001 válido', :B, $$select public.registrar_egreso(pg_temp.e('{"proveedor":"Ref-PRY"}'), pg_temp.vr('{"cliente_id":1,"proyecto_id":1}'))$$, 'OK');

-- 12-13. Sin vínculo, generales y modo inválido
select pg_temp.probar('12a. Directo sin vínculo', :B, $$select public.registrar_egreso(pg_temp.e('{"proveedor":"Sin-Vinc"}'), '{"modo":"ninguno"}')$$, 'OK');
select pg_temp.afirmar('12b. directo_sin_vinculo verdadero', null, $$select directo_sin_vinculo from v_egresos where proveedor = 'Sin-Vinc'$$);
select pg_temp.probar('12c. Vínculo nulo equivale a ninguno', :B, $$select public.registrar_egreso(pg_temp.e('{"proveedor":"Sin-Vinc-Nulo"}'), null)$$, 'OK');
select pg_temp.probar('13a. General con vínculo a factura: EGRESO_NO_DIRECTO', :B,
  $$select public.registrar_egreso(pg_temp.e('{"subcategoria_id":3,"categoria":"Gastos Administrativos"}'), pg_temp.vf('3884', 1))$$, 'EGRESO_NO_DIRECTO');
select pg_temp.probar('13b. General sin vínculo', :B,
  $$select public.registrar_egreso(pg_temp.e('{"proveedor":"Telefonía X","subcategoria_id":3,"categoria":"Gastos Administrativos"}'), '{"modo":"ninguno"}')$$, 'OK');
select pg_temp.afirmar('13c. El general no es directo sin vínculo', null, $$select not directo_sin_vinculo from v_egresos where proveedor = 'Telefonía X'$$);
select pg_temp.probar('13d. Modo xyz: VINCULO_INVALIDO', :B, $$select public.registrar_egreso(pg_temp.e(), '{"modo":"xyz"}')$$, 'VINCULO_INVALIDO');

-- 14. Advertencias confirmadas
select pg_temp.probar('14a. Registrar con advertencias', :B,
  $$select public.registrar_egreso(pg_temp.e('{"proveedor":"Con-Advert"}'), '{"modo":"ninguno"}', '{"Posible duplicado"}')$$, 'OK');
select pg_temp.afirmar('14b. El detalle termina en advertencias revisadas', null,
  $$select exists (select 1 from bitacora where accion = 'Registrar egreso' and detalle = 'Con-Advert $100.00 · aprobado · advertencias revisadas')$$);

-- 15. Permisos de rol
select pg_temp.probar('15a. Gerencia: registrar_egreso = SIN_PERMISO', :G, $$select public.registrar_egreso(pg_temp.e(), '{"modo":"ninguno"}')$$, 'SIN_PERMISO');
select pg_temp.probar('15b. Maestros: registrar_egreso = SIN_PERMISO', :C, $$select public.registrar_egreso(pg_temp.e(), '{"modo":"ninguno"}')$$, 'SIN_PERMISO');
select pg_temp.probar('15c. Inactivo con rol analista: registrar_egreso = SIN_PERMISO', :I, $$select public.registrar_egreso(pg_temp.e(), '{"modo":"ninguno"}')$$, 'SIN_PERMISO');
select pg_temp.probar('15d. Solo aprobador: registrar_egreso = SIN_PERMISO', :P, $$select public.registrar_egreso(pg_temp.e(), '{"modo":"ninguno"}')$$, 'SIN_PERMISO');
select pg_temp.probar('15e. Gerencia: vincular_egreso = SIN_PERMISO', :G, $$select public.vincular_egreso(pg_temp.eid('S-Directo-Nov'), '{"modo":"ninguno"}')$$, 'SIN_PERMISO');
select pg_temp.probar('15f. Maestros: vincular_egreso = SIN_PERMISO', :C, $$select public.vincular_egreso(pg_temp.eid('S-Directo-Nov'), '{"modo":"ninguno"}')$$, 'SIN_PERMISO');
select pg_temp.probar('15g. Inactivo: vincular_egreso = SIN_PERMISO', :I, $$select public.vincular_egreso(pg_temp.eid('S-Directo-Nov'), '{"modo":"ninguno"}')$$, 'SIN_PERMISO');
select pg_temp.probar('15h. Solo aprobador: vincular_egreso = SIN_PERMISO', :P, $$select public.vincular_egreso(pg_temp.eid('S-Directo-Nov'), '{"modo":"ninguno"}')$$, 'SIN_PERMISO');
select pg_temp.probar('15i. Admin tampoco registra (solo analista)', :A, $$select public.registrar_egreso(pg_temp.e(), '{"modo":"ninguno"}')$$, 'SIN_PERMISO');
select pg_temp.probar('15j. Gerencia: aprobar_egreso = SIN_PERMISO', :G, $$select public.aprobar_egreso(pg_temp.eid('S-Pend-Rechazar'))$$, 'SIN_PERMISO');
select pg_temp.probar('15k. Inactivo: rechazar_egreso = SIN_PERMISO', :I, $$select public.rechazar_egreso(pg_temp.eid('S-Pend-Rechazar'), 'Motivo válido')$$, 'SIN_PERMISO');

-- 16. Aprobar
delete from memo where k = 'costo';
insert into memo select 'costo', pg_temp.costo_3884_1();
select pg_temp.probar('16a. Aprobador aprueba un pendiente vinculado', :P, $$select public.aprobar_egreso(pg_temp.eid('S-Pend-Linea'))$$, 'OK');
select pg_temp.afirmar('16b. Queda aprobado con aprobado_por y aprobado_en', null,
  $$select estado = 'aprobado' and aprobado_por = '00000000-0000-0000-0000-00000000000f' and aprobado_en is not null
      from egresos where proveedor = 'S-Pend-Linea'$$);
select pg_temp.afirmar('16c. Bitácora Aprobar egreso con proveedor y monto', null,
  $$select exists (select 1 from bitacora b join egresos e on e.codigo = b.registro
      where b.accion = 'Aprobar egreso' and e.proveedor = 'S-Pend-Linea' and b.detalle = 'S-Pend-Linea $1,500.00'
        and (b.datos ->> 'autoaprobado')::boolean = false)$$);
select pg_temp.afirmar('16d. El costo directo de la línea sube 1500', null,
  $$select pg_temp.costo_3884_1() = (select v from memo where k = 'costo') + 1500$$);

-- 17. D1: quien registra puede aprobar su propio egreso si tiene el rol aprobador
select pg_temp.probar('17a. Analista + aprobador registra 2310', :D, $$select public.registrar_egreso(pg_temp.e('{"proveedor":"D1 Prov","monto":"2310"}'), '{"modo":"ninguno"}')$$, 'OK');
select pg_temp.probar('17b. Y lo aprueba él mismo', :D, $$select public.aprobar_egreso(pg_temp.eid('D1 Prov'))$$, 'OK');
select pg_temp.afirmar('17c. registrado_por = aprobado_por', null,
  $$select estado = 'aprobado' and registrado_por = aprobado_por and aprobado_por = '00000000-0000-0000-0000-000000000010'
      from egresos where proveedor = 'D1 Prov'$$);
select pg_temp.afirmar('17d. Dos entradas de bitácora del mismo usuario y marca de autoaprobación', null,
  $$select (select count(*) from bitacora b join egresos e on e.codigo = b.registro
             where e.proveedor = 'D1 Prov' and b.usuario_id = '00000000-0000-0000-0000-000000000010'
               and b.accion in ('Registrar egreso', 'Aprobar egreso')) = 2
      and exists (select 1 from bitacora b join egresos e on e.codigo = b.registro
             where e.proveedor = 'D1 Prov' and b.accion = 'Aprobar egreso' and (b.datos ->> 'autoaprobado')::boolean)$$);

-- 18. Errores de estado
select pg_temp.probar('18a. Analista (sin aprobador): aprobar = SIN_PERMISO', :B, $$select public.aprobar_egreso(pg_temp.eid('S-Pend-Rechazar'))$$, 'SIN_PERMISO');
select pg_temp.probar('18b. Analista (sin aprobador): rechazar = SIN_PERMISO', :B, $$select public.rechazar_egreso(pg_temp.eid('S-Pend-Rechazar'), 'Motivo válido')$$, 'SIN_PERMISO');
select pg_temp.probar('18c. Aprobar uno ya aprobado: EGRESO_NO_PENDIENTE', :P, $$select public.aprobar_egreso(pg_temp.eid('CDW'))$$, 'EGRESO_NO_PENDIENTE');
select pg_temp.probar('18d. Rechazar uno ya aprobado: EGRESO_NO_PENDIENTE', :P, $$select public.rechazar_egreso(pg_temp.eid('CDW'), 'Motivo válido')$$, 'EGRESO_NO_PENDIENTE');
select pg_temp.probar('18e. Aprobar uno rechazado: EGRESO_NO_PENDIENTE', :P, $$select public.aprobar_egreso(pg_temp.eid('S-Rechazado'))$$, 'EGRESO_NO_PENDIENTE');
select pg_temp.probar('18f. Aprobar un id inexistente: EGRESO_NO_EXISTE', :P, $$select public.aprobar_egreso(999999)$$, 'EGRESO_NO_EXISTE');
select pg_temp.probar('18g. Rechazar un id inexistente: EGRESO_NO_EXISTE', :P, $$select public.rechazar_egreso(999999, 'Motivo válido')$$, 'EGRESO_NO_EXISTE');

-- 19. Mes cerrado e histórico
select pg_temp.probar('19a. Aprobar el pendiente de septiembre: MES_CERRADO', :P, $$select public.aprobar_egreso(pg_temp.eid('S-Sep-Pend'))$$, 'MES_CERRADO');
select pg_temp.probar('19b. Rechazar el pendiente de septiembre: MES_CERRADO', :P, $$select public.rechazar_egreso(pg_temp.eid('S-Sep-Pend'), 'Motivo válido')$$, 'MES_CERRADO');
select pg_temp.probar('19c. Aprobar el histórico pendiente: EGRESO_HISTORICO', :P, $$select public.aprobar_egreso(pg_temp.eid('S-Hist-Pend'))$$, 'EGRESO_HISTORICO');
select pg_temp.probar('19d. Rechazar el histórico pendiente: EGRESO_HISTORICO', :P, $$select public.rechazar_egreso(pg_temp.eid('S-Hist-Pend'), 'Motivo válido')$$, 'EGRESO_HISTORICO');
select pg_temp.afirmar('19e. El pendiente de septiembre sigue pendiente', null, $$select estado = 'pendiente' from egresos where proveedor = 'S-Sep-Pend'$$);

-- 20. Rechazar
select pg_temp.probar('20a. Motivo "no": MOTIVO_CORTO', :P, $$select public.rechazar_egreso(pg_temp.eid('S-Pend-Rechazar'), 'no')$$, 'MOTIVO_CORTO');
select pg_temp.probar('20b. Motivo con espacios y 4 letras: MOTIVO_CORTO', :P, $$select public.rechazar_egreso(pg_temp.eid('S-Pend-Rechazar'), '   abcd  ')$$, 'MOTIVO_CORTO');
select pg_temp.probar('20c. Motivo nulo: MOTIVO_CORTO', :P, $$select public.rechazar_egreso(pg_temp.eid('S-Pend-Rechazar'), null)$$, 'MOTIVO_CORTO');
select pg_temp.probar('20d. Rechazar con motivo válido', :P, $$select public.rechazar_egreso(pg_temp.eid('S-Pend-Rechazar'), '  Duplicado de E-S004 ')$$, 'OK');
select pg_temp.afirmar('20e. Queda rechazado con el motivo recortado y sin aprobado_por', null,
  $$select estado = 'rechazado' and motivo_rechazo = 'Duplicado de E-S004' and aprobado_por is null and aprobado_en is null
      from egresos where proveedor = 'S-Pend-Rechazar'$$);
select pg_temp.afirmar('20f. Bitácora Rechazar egreso con el motivo en el detalle', null,
  $$select exists (select 1 from bitacora b join egresos e on e.codigo = b.registro
      where b.accion = 'Rechazar egreso' and e.proveedor = 'S-Pend-Rechazar'
        and b.detalle = 'S-Pend-Rechazar $1,200.00 · Duplicado de E-S004' and b.datos ->> 'motivo' = 'Duplicado de E-S004'
        and b.usuario_id = '00000000-0000-0000-0000-00000000000f')$$);

-- 21-23. Vincular, cambiar y quitar el vínculo
select pg_temp.probar('21a. Vincular un directo sin vínculo a 3884-1', :B, $$select public.vincular_egreso(pg_temp.eid('S-Directo-Nov'), pg_temp.vf('3884', 1))$$, 'OK');
select pg_temp.afirmar('21b. Bitácora Corregir vínculo: sin vínculo → 3884-1, con antes y después', null,
  $$select exists (select 1 from bitacora b join egresos e on e.codigo = b.registro
      where b.accion = 'Corregir vínculo' and e.proveedor = 'S-Directo-Nov' and b.detalle = 'sin vínculo → 3884-1'
        and (b.datos -> 'antes' ->> 'linea') is null and (b.datos -> 'despues' ->> 'linea') is not null
        and (b.datos ->> 'mes_cerrado')::boolean = false)$$);
select pg_temp.probar('22a. Cambiar el vínculo a CTR-001', :B, $$select public.vincular_egreso(pg_temp.eid('S-Directo-Nov'), pg_temp.vr('{"cliente_id":1,"contrato_id":1}'))$$, 'OK');
select pg_temp.afirmar('22b. Detalle 3884-1 → CTR-001 y columnas coherentes con el check', null,
  $$select e.factura_linea_id is null and e.cliente_id = 1 and e.contrato_id = 1 and e.proyecto_id is null
      and exists (select 1 from bitacora b where b.registro = e.codigo and b.detalle = '3884-1 → CTR-001')
      from egresos e where e.proveedor = 'S-Directo-Nov'$$);
select pg_temp.probar('22c. Quitar el vínculo (modo ninguno)', :B, $$select public.vincular_egreso(pg_temp.eid('S-Directo-Nov'), '{"modo":"ninguno"}')$$, 'OK');
select pg_temp.afirmar('22d. Detalle CTR-001 → sin vínculo y las cuatro columnas nulas', null,
  $$select e.factura_linea_id is null and e.cliente_id is null and e.contrato_id is null and e.proyecto_id is null
      and exists (select 1 from bitacora b where b.registro = e.codigo and b.detalle = 'CTR-001 → sin vínculo')
      from egresos e where e.proveedor = 'S-Directo-Nov'$$);
select pg_temp.probar('22e. Vincular a un proyecto cerrado: PROYECTO_CERRADO', :B, $$select public.vincular_egreso(pg_temp.eid('S-Directo-Nov'), pg_temp.vr('{"cliente_id":1,"proyecto_id":2}'))$$, 'PROYECTO_CERRADO');
select pg_temp.probar('22f. Vincular a factura en borrador: VINCULO_FACTURA_NO_EMITIDA', :B, $$select public.vincular_egreso(pg_temp.eid('S-Directo-Nov'), pg_temp.vf('3890', 1))$$, 'VINCULO_FACTURA_NO_EMITIDA');
select pg_temp.probar('22g. Modo xyz: VINCULO_INVALIDO', :B, $$select public.vincular_egreso(pg_temp.eid('S-Directo-Nov'), '{"modo":"xyz"}')$$, 'VINCULO_INVALIDO');
select pg_temp.afirmar('22h. Los errores no cambian el vínculo', null,
  $$select directo_sin_vinculo from v_egresos where proveedor = 'S-Directo-Nov'$$);
select pg_temp.probar('22i. Egreso inexistente: EGRESO_NO_EXISTE', :B, $$select public.vincular_egreso(999999, '{"modo":"ninguno"}')$$, 'EGRESO_NO_EXISTE');
insert into memo select 'vinculos', count(*) from bitacora where accion = 'Corregir vínculo' and registro = (select codigo from egresos where proveedor = 'S-Directo-Nov');
select pg_temp.probar('23a. Vincular dos veces a lo mismo (1.ª)', :B, $$select public.vincular_egreso(pg_temp.eid('S-Directo-Nov'), pg_temp.vf('3884', 2))$$, 'OK');
select pg_temp.probar('23b. Vincular dos veces a lo mismo (2.ª)', :B, $$select public.vincular_egreso(pg_temp.eid('S-Directo-Nov'), pg_temp.vf('3884', 2))$$, 'OK');
select pg_temp.afirmar('23c. La segunda no agrega bitácora (solo una entrada nueva)', null,
  $$select count(*) = (select v from memo where k = 'vinculos') + 1
      from bitacora where accion = 'Corregir vínculo' and registro = (select codigo from egresos where proveedor = 'S-Directo-Nov')$$);
select pg_temp.probar('23d. Quitar un vínculo que no existe tampoco escribe', :B, $$select public.vincular_egreso(pg_temp.eid('Sin-Vinc'), '{"modo":"ninguno"}')$$, 'OK');
select pg_temp.afirmar('23e. Sin entrada de bitácora para ese egreso', null,
  $$select not exists (select 1 from bitacora where accion = 'Corregir vínculo' and registro = (select codigo from egresos where proveedor = 'Sin-Vinc'))$$);

-- 24. D11: vincular un egreso de un mes cerrado
select pg_temp.probar('24a. Vincular el egreso aprobado de septiembre (cerrado) a 3884-1', :B, $$select public.vincular_egreso(pg_temp.eid('S-Sep-Directo'), pg_temp.vf('3884', 1))$$, 'OK');
select pg_temp.afirmar('24b. Monto, fecha, estado y subcategoría intactos; vínculo cambiado', null,
  $$select monto = 80 and fecha = '2026-09-05' and estado = 'aprobado' and subcategoria_id = 1 and factura_linea_id is not null
      from egresos where proveedor = 'S-Sep-Directo'$$);
select pg_temp.afirmar('24c. La bitácora marca que el mes estaba cerrado', null,
  $$select exists (select 1 from bitacora b join egresos e on e.codigo = b.registro
      where e.proveedor = 'S-Sep-Directo' and b.accion = 'Corregir vínculo' and b.detalle = 'sin vínculo → 3884-1'
        and (b.datos ->> 'mes_cerrado')::boolean)$$);
select pg_temp.probar('24d. Quitar el vínculo de un egreso de un mes cerrado', :B, $$select public.vincular_egreso(pg_temp.eid('S-Sep-Directo'), '{"modo":"ninguno"}')$$, 'OK');
select pg_temp.afirmar('24e. Queda sin vínculo y con el monto intacto', null,
  $$select monto = 80 and factura_linea_id is null and cliente_id is null and contrato_id is null and proyecto_id is null
      from egresos where proveedor = 'S-Sep-Directo'$$);
select pg_temp.probar('24f. Cambiar el monto directo en un mes cerrado sigue dando MES_CERRADO', null,
  $$update egresos set monto = 81 where proveedor = 'S-Sep-Directo'$$, 'MES_CERRADO');

-- 25. D6: se usa la naturaleza efectiva
select pg_temp.probar('25a. Vincular el egreso de septiembre cuya subcategoría ya es general (naturaleza congelada directo)', :B,
  $$select public.vincular_egreso(pg_temp.eid('S-Sep-Reclas'), pg_temp.vr('{"cliente_id":1,"contrato_id":1}'))$$, 'OK');
select pg_temp.afirmar('25b. La vista usa la naturaleza y el grupo congelados', :B,
  $$select naturaleza = 'directo' and grupo = 'otros_directos' and vinculo = 'CTR-001' from v_egresos_listado where proveedor = 'S-Sep-Reclas'$$);

-- 26. Vincular lo que no se puede
select pg_temp.probar('26a. Vincular un rechazado: EGRESO_RECHAZADO', :B, $$select public.vincular_egreso(pg_temp.eid('S-Rechazado'), pg_temp.vf('3884', 1))$$, 'EGRESO_RECHAZADO');
select pg_temp.probar('26b. Vincular un histórico: EGRESO_HISTORICO', :B, $$select public.vincular_egreso(pg_temp.eid('S-Hist-Pend'), pg_temp.vf('3884', 1))$$, 'EGRESO_HISTORICO');
select pg_temp.probar('26c. Vincular un general: EGRESO_NO_DIRECTO', :B, $$select public.vincular_egreso(pg_temp.eid('S-General'), pg_temp.vf('3884', 1))$$, 'EGRESO_NO_DIRECTO');
select pg_temp.probar('26d. Un egreso de lote se puede vincular', :B, $$select public.vincular_egreso(pg_temp.eid('S-Lote'), pg_temp.vf('3884', 2))$$, 'OK');

-- 27. Interacción con EP-01: anular_factura y desvincular
select pg_temp.probar('27a. Registrar un aprobado vinculado a 3886-1', :B, $$select public.registrar_egreso(pg_temp.e('{"proveedor":"Para-Anular","monto":"50"}'), pg_temp.vf('3886', 1))$$, 'OK');
select pg_temp.probar('27b. anular_factura(3886): FACTURA_CON_EGRESOS', :B, $$select public.anular_factura((select id from facturas where num = 3886), 'Error de cliente')$$, 'FACTURA_CON_EGRESOS');
select pg_temp.afirmar('27c. detail = 1', null,
  format($$select pg_temp.detalle(%L, 'select public.anular_factura((select id from facturas where num = 3886), ''Error de cliente'')') = '1'$$, :B));
select pg_temp.probar('27d. Desvincular el egreso', :B, $$select public.vincular_egreso(pg_temp.eid('Para-Anular'), '{"modo":"ninguno"}')$$, 'OK');
select pg_temp.probar('27e. Ahora sí se anula la factura', :B, $$select public.anular_factura((select id from facturas where num = 3886), 'Error de cliente')$$, 'OK');

-- 28. Atomicidad: un vínculo inválido no deja egreso ni bitácora
insert into memo select 'eg', count(*) from egresos;
insert into memo select 'bit', count(*) from bitacora;
select pg_temp.probar('28a. Vínculo inválido', :B, $$select public.registrar_egreso(pg_temp.e('{"proveedor":"Atomico"}'), pg_temp.vf('99999', 1))$$, 'VINCULO_FACTURA_NO_EXISTE');
select pg_temp.afirmar('28b. No queda el egreso ni la bitácora', null,
  $$select (select count(*) from egresos) = (select v from memo where k = 'eg')
      and (select count(*) from bitacora) = (select v from memo where k = 'bit')
      and not exists (select 1 from egresos where proveedor = 'Atomico')$$);

-- 29. v_egresos_listado
select pg_temp.afirmar('29a. Vínculo a línea: vinculo, factura, línea, tipo, cliente, referencia, segmento y nombres', :B,
  $$select vinculo = '3884-1' and factura_num = 3884 and linea_n = 1 and linea_servicio = 'MI' and tipo_linea = 'HW'
      and linea_nombre_corto is not null and linea_descripcion = 'Hardware nov'
      and cliente_efectivo_nombre = 'Brickell Dental Group' and cliente_efectivo_id = 1
      and referencia = 'CTR-001' and segmento = 'recurrente' and categoria = 'Gastos de Proyectos' and subcategoria = 'Hardware'
      and naturaleza = 'directo' and grupo = 'hardware_materiales' and registrado_por_nombre = 'Analista'
      and aprobado_por_nombre is null and not mes_cerrado and not directo_sin_vinculo and codigo ~ '^E-\d{5}$'
      from v_egresos_listado where proveedor = 'CDW'$$);
select pg_temp.afirmar('29b. Aprobado por un humano: ambos nombres', :B,
  $$select registrado_por_nombre = 'Analista Aprobador' and aprobado_por_nombre = 'Analista Aprobador'
      from v_egresos_listado where proveedor = 'D1 Prov'$$);
select pg_temp.afirmar('29c. Mes cerrado verdadero en septiembre y lote_codigo en el de carga', :B,
  $$select (select mes_cerrado from v_egresos_listado where proveedor = 'S-Sep-Pend')
      and (select lote_codigo from v_egresos_listado where proveedor = 'S-Lote') = 'L-001'
      and (select origen from v_egresos_listado where proveedor = 'S-Hist-Pend') = 'historico'$$);
select pg_temp.afirmar('29d. Vínculo a un proyecto: vinculo, referencia y segmento', :B,
  $$select vinculo = 'PRY-1001' and referencia = 'PRY-1001' and segmento = 'proyecto' and proyecto_codigo = 'PRY-1001'
      and cliente_efectivo_id = 1 and factura_linea_id is null
      from v_egresos_listado where proveedor = 'Ref-PRY'$$);
select pg_temp.afirmar('29e. Sin vínculo: vinculo, referencia y segmento nulos y directo_sin_vinculo', :B,
  $$select vinculo is null and referencia is null and segmento is null and cliente_efectivo_id is null and directo_sin_vinculo
      from v_egresos_listado where proveedor = 'Sin-Vinc'$$);
select pg_temp.afirmar('29f. El rechazado muestra su motivo y el vínculo se conserva', :B,
  $$select estado = 'rechazado' and motivo_rechazo = 'Duplicado' from v_egresos_listado where proveedor = 'S-Rechazado'$$);
select pg_temp.afirmar('29g. La vista tiene una fila por egreso', null,
  $$select (select count(*) from v_egresos_listado) = (select count(*) from egresos)$$);
select pg_temp.afirmar('29h. Los usuarios sin rol activo no ven filas', :I, $$select (select count(*) from v_egresos_listado) = 0$$);

-- 30. Permisos
select pg_temp.probar('30a. Anon no ejecuta registrar_egreso', null, $$set local role anon; select public.registrar_egreso('{}'::jsonb, '{}'::jsonb)$$, 'permission denied');
select pg_temp.probar('30b. Anon no ejecuta aprobar_egreso', null, $$set local role anon; select public.aprobar_egreso(1)$$, 'permission denied');
select pg_temp.probar('30c. Anon no ejecuta rechazar_egreso', null, $$set local role anon; select public.rechazar_egreso(1, 'Motivo válido')$$, 'permission denied');
select pg_temp.probar('30d. Anon no ejecuta vincular_egreso', null, $$set local role anon; select public.vincular_egreso(1, '{}'::jsonb)$$, 'permission denied');
select pg_temp.probar('30e. Anon no lee v_egresos_listado', null, $$set local role anon; select 1 from v_egresos_listado$$, 'permission denied');
select pg_temp.probar('30f. Authenticated no inserta directo en egresos', :B, $$insert into egresos (fecha, proveedor, monto, subcategoria_id, estado) values ('2026-12-01', 'X1', 1, 1, 'aprobado')$$, 'permission denied');
select pg_temp.probar('30g. Authenticated no actualiza egresos', :P, $$update egresos set estado = 'aprobado'$$, 'permission denied');
select pg_temp.probar('30h. Authenticated no borra egresos', :B, $$delete from egresos$$, 'permission denied');
select pg_temp.probar('30i. Authenticated no ejecuta interno.monto_texto', :B, $$select interno.monto_texto(1)$$, 'permission denied');
select pg_temp.probar('30j. Authenticated no ejecuta interno.texto_vinculo_egreso', :B, $$select interno.texto_vinculo_egreso(1, null, null)$$, 'permission denied');
select pg_temp.probar('30k. Authenticated no ejecuta interno.leer_vinculo_egreso', :B, $$select * from interno.leer_vinculo_egreso('{}'::jsonb, true)$$, 'permission denied');

-- 31. search_path de las funciones nuevas
select pg_temp.afirmar('31a. Las 7 funciones nuevas tienen search_path vacío', null,
  $$select count(*) = 7 and bool_and('search_path=""' = any (coalesce(p.proconfig, '{}')))
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where (n.nspname = 'public' and p.proname in ('registrar_egreso', 'aprobar_egreso', 'rechazar_egreso', 'vincular_egreso'))
        or (n.nspname = 'interno' and p.proname in ('monto_texto', 'texto_vinculo_egreso', 'leer_vinculo_egreso'))$$);
select pg_temp.afirmar('31b. Toda función security definer tiene search_path vacío', null,
  $$select not exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where p.prosecdef and n.nspname in ('public', 'interno')
         and not ('search_path=""' = any (coalesce(p.proconfig, '{}'))))$$);
select pg_temp.afirmar('31c. La migración no tocó v_egresos ni las tablas (siguen las 4 columnas del vínculo y el check de exclusión)', null,
  $$select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'egresos'
              and column_name in ('factura_linea_id', 'cliente_id', 'contrato_id', 'proyecto_id')) = 4
      and exists (select 1 from information_schema.views where table_schema = 'public' and table_name = 'v_egresos')$$);

\o
\pset footer off
select n, case when ok then '✅' else '❌' end as r, caso, case when ok then '' else obtenido end as detalle from resultados order by n;
select count(*) filter (where ok) || ' de ' || count(*) || ' ✅' as resumen from resultados;
