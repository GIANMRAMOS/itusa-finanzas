-- Pruebas de humo de la migración 003 (facturación): RPC, helpers, vistas y permisos.
-- Se ejecuta sobre una base con stub_supabase.sql + 001 + 002 + 003 aplicadas. Todas deben dar ✅.
-- D13: las líneas del borrador deben estar completas; la 003 no cambia factura_lineas.
\set QUIET on
\pset tuples_only off
-- ---------- Datos semilla, como el script de migración ----------
set sifi.migracion = 'on';
insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-00000000000b'),('00000000-0000-0000-0000-00000000000c'),
  ('00000000-0000-0000-0000-00000000000d'),('00000000-0000-0000-0000-00000000000e');
insert into perfiles (id, nombre) values
  ('00000000-0000-0000-0000-00000000000a','Admin'),('00000000-0000-0000-0000-00000000000b','Analista'),('00000000-0000-0000-0000-00000000000c','Maestros'),
  ('00000000-0000-0000-0000-00000000000d','Inactivo'),('00000000-0000-0000-0000-00000000000e','Gerencia');
insert into usuario_roles (usuario_id, rol) values
  ('00000000-0000-0000-0000-00000000000a','admin'),('00000000-0000-0000-0000-00000000000b','analista'),('00000000-0000-0000-0000-00000000000c','maestros'),
  ('00000000-0000-0000-0000-00000000000d','analista'),('00000000-0000-0000-0000-00000000000e','gerencia');
update perfiles set activo = false where nombre = 'Inactivo';
insert into servicios (codigo, nombre, unidad, precio_ref) values ('MI:MS:LA','Managed services','Mes',1850),('BI:OS:LA','Visita en sitio','Hora',150);
-- Clientes: 1 activo, 2 inactivo, 3 unificado en el 1, 4 activo (otro cliente)
insert into clientes (nombre, estado) values ('Brickell Dental Group','activo'),('Inactivo SA','inactivo');
insert into clientes (nombre, estado, unificado_en) values ('Origen Unificado','inactivo',1);
insert into clientes (nombre) values ('Otro Cliente LLC');
-- Contratos: CTR-001 vigente, CTR-002 vencido, CTR-003 futuro (cliente 1); CTR-004 de otro cliente
insert into contratos (cliente_id, servicio_codigo, inicio, fin, fee) values
  (1,'MI:MS:LA','2026-01-01','2027-12-31',1850),
  (1,'MI:MS:LA','2025-01-01','2025-12-31',1850),
  (1,'MI:MS:LA','2027-06-01',null,1850),
  (4,'MI:MS:LA','2026-01-01',null,1000);
-- Proyectos: PRY-1001 en curso con venta, PRY-1002 cerrado, PRY-1003 suspendido (cliente 1); PRY-1004 de otro cliente
insert into proyectos (cliente_id, nombre, inicio, venta_presup, estado) values
  (1,'Proyecto en curso','2026-11-01',5000,'en_curso'),
  (1,'Proyecto cerrado','2026-01-01',null,'cerrado'),
  (1,'Proyecto suspendido','2026-01-01',null,'suspendido'),
  (4,'Proyecto ajeno','2026-01-01',null,'en_curso');
insert into categorias_gasto (categoria, subcategoria, naturaleza, grupo) values ('Gastos de Proyectos','Hardware','directo','hardware_materiales');
insert into tecnicos (nombre, tipo, pago, cargas_pct, otros, horas_productivas) values ('Carlos Medina','planilla',4200,22,150,152);
insert into lotes (tipo, archivo, estado) values ('facturas','facturas.csv','contabilizado');
-- Facturas
--  3884 sistema emitida (nov) con egresos: aprobado 400, pendiente 100 y rechazado 50 en la línea 1
--  3885 histórica emitida (nov), un egreso aprobado de 250 sobre una línea de 100 (margen negativo)
--  3886 sistema emitida (dic), su único egreso vinculado está rechazado
--  3887 sistema emitida (dic) con 2 tickets (nov y sep congelado) y un excedente
--  3890 borrador de septiembre (se inserta antes de cerrar el mes)
--  3891 de carga (lote L-001), 3892 sistema emitida de septiembre, 3893 histórica del cliente unificado
insert into facturas (num, fecha, cliente_id, contrato_id, estado, origen, emitida_en) values
  (3884,'2026-11-05',1,1,'emitida','sistema',now()),
  (3885,'2026-11-06',1,null,'emitida','historico',null),
  (3886,'2026-12-01',1,null,'emitida','sistema',now()),
  (3887,'2026-12-01',1,1,'emitida','sistema',now());
insert into facturas (num, fecha, cliente_id, estado, origen) values (3890,'2026-09-15',1,'borrador','sistema');
insert into facturas (num, fecha, cliente_id, estado, origen, lote_id) values (3891,'2026-11-07',1,'emitida','carga',1);
insert into facturas (num, fecha, cliente_id, estado, origen) values (3892,'2026-09-10',1,'emitida','sistema'),(3893,'2026-11-08',3,'emitida','historico');
insert into factura_lineas (factura_id, n, servicio_codigo, descripcion, cantidad, precio)
select f.id, v.n, v.cod, v.descr, v.cant, v.precio
from (values
  (3884,1,'MI:MS:LA','Managed nov',1,1000),(3884,2,'BI:OS:LA','Visita',2,150),
  (3885,1,'BI:OS:LA','Cableado',1,100),
  (3886,1,'BI:OS:LA','Soporte',1,100),
  (3887,1,'MI:MS:LA','Managed dic',1,500),
  (3890,1,'BI:OS:LA','Borrador sep',1,100),
  (3891,1,'BI:OS:LA','Carga',1,200),
  (3892,1,'BI:OS:LA','Sep',1,100),
  (3893,1,'BI:OS:LA','Unificado',1,50)
) as v(num, n, cod, descr, cant, precio)
join facturas f on f.num = v.num;
insert into egresos (fecha, proveedor, monto, subcategoria_id, factura_linea_id, estado, origen, motivo_rechazo)
select '2026-11-10', 'CDW', v.monto, 1, fl.id, v.estado, 'historico', v.motivo
from (values (3884,1,400,'aprobado',null),(3884,1,100,'pendiente',null),(3884,1,50,'rechazado','Duplicado'),
             (3885,1,250,'aprobado',null),(3886,1,70,'rechazado','Error de captura')) as v(num, n, monto, estado, motivo)
join facturas f on f.num = v.num join factura_lineas fl on fl.factura_id = f.id and fl.n = v.n;
-- Tickets vinculados a la línea de la 3887: uno de nov y uno de sep (con valores congelados)
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, servicio_codigo, horas, horas_cobrar_cierre, tarifa_cierre, costo_hora_cierre, factura_linea_id)
select v.codigo, v.fecha::date, 'ninjaone', 1, 1, 'BI:OS:LA', v.horas, v.hc, v.tar, v.ch,
       (select fl.id from factura_lineas fl join facturas f on f.id = fl.factura_id where f.num = 3887 and fl.n = 1)
from (values ('NJ-1','2026-11-10',2.0,null::numeric,null::numeric,null::numeric),('NJ-2','2026-09-10',1.0,1.0,65,30)) as v(codigo, fecha, horas, hc, tar, ch);
insert into excedentes_facturados (contrato_id, mes, factura_id) select 1, '2026-12-01', id from facturas where num = 3887;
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
\set G '''00000000-0000-0000-0000-00000000000e'''

create temp table memo (k text primary key, v numeric);
grant all on memo to public;
-- Datos y líneas válidos de base; "sobre" se mezcla encima (jsonb || jsonb).
create function pg_temp.d(sobre text default '{}') returns jsonb language sql as $f$
  select ('{"num":"4001","fecha":"2026-12-01","cliente_id":1,"contrato_id":1,"proyecto_id":null,"desde":"2026-12-01","hasta":"2026-12-31"}'::jsonb || sobre::jsonb) $f$;
create function pg_temp.l(sobre text default '{}') returns jsonb language sql as $f$
  select jsonb_build_array('{"servicio_codigo":"MI:MS:LA","descripcion":"Managed Services diciembre","cantidad":"1","precio":"1850"}'::jsonb || sobre::jsonb) $f$;
grant execute on function pg_temp.d(text), pg_temp.l(text) to public;

\o /dev/null
-- 1-3. Emitir
select pg_temp.probar('1a. Analista emite una factura válida con contrato', :B, $$select public.emitir_factura(null, pg_temp.d(), pg_temp.l())$$, 'OK');
select pg_temp.afirmar('1b. Queda emitida, segmento recurrente, total 1850, emitida_en y registrado_por', null,
  $$select f.estado = 'emitida' and f.segmento = 'recurrente' and f.total = 1850 and f.emitida_en is not null
      and f.registrado_por = '00000000-0000-0000-0000-00000000000b' and f.origen = 'sistema'
      from v_facturas f where f.num = 4001$$);
select pg_temp.afirmar('2. Bitácora Emitir factura con cliente y monto', null,
  $$select exists (select 1 from bitacora where accion = 'Emitir factura' and entidad = 'facturas' and registro = 'Factura 4001'
        and detalle = 'Brickell Dental Group · $1,850.00' and (datos ->> 'segmento') = 'recurrente')$$);
select pg_temp.probar('3a. Emitir con advertencias confirmadas', :B,
  $$select public.emitir_factura(null, pg_temp.d('{"num":"4002"}'), pg_temp.l(), '{"Posible duplicado"}')$$, 'OK');
select pg_temp.afirmar('3b. El detalle dice advertencias revisadas', null,
  $$select exists (select 1 from bitacora where registro = 'Factura 4002' and detalle like '% · advertencias revisadas')$$);

-- 4. Permisos de rol
select pg_temp.probar('4a. Gerencia: emitir_factura = SIN_PERMISO', :G, $$select public.emitir_factura(null, pg_temp.d('{"num":"4100"}'), pg_temp.l())$$, 'SIN_PERMISO');
select pg_temp.probar('4b. Maestros: guardar_borrador = SIN_PERMISO', :C, $$select public.guardar_borrador(null, pg_temp.d('{"num":"4100"}'), pg_temp.l())$$, 'SIN_PERMISO');
select pg_temp.probar('4c. Inactivo con rol analista: eliminar_borrador = SIN_PERMISO', :I, $$select public.eliminar_borrador(1)$$, 'SIN_PERMISO');
select pg_temp.probar('4d. Gerencia: anular_factura = SIN_PERMISO', :G, $$select public.anular_factura(1, 'Error de cliente')$$, 'SIN_PERMISO');
select pg_temp.probar('4e. Inactivo: emitir_factura = SIN_PERMISO', :I, $$select public.emitir_factura(null, pg_temp.d('{"num":"4100"}'), pg_temp.l())$$, 'SIN_PERMISO');
select pg_temp.probar('4f. Admin tampoco emite (solo analista)', :A, $$select public.emitir_factura(null, pg_temp.d('{"num":"4100"}'), pg_temp.l())$$, 'SIN_PERMISO');

-- 5. Número
select pg_temp.probar('5a. Número repetido: FACTURA_DUPLICADA', :B, $$select public.emitir_factura(null, pg_temp.d('{"num":"4001"}'), pg_temp.l())$$, 'FACTURA_DUPLICADA');
select pg_temp.afirmar('5b. FACTURA_DUPLICADA lleva el número en detail', null,
  format($$select pg_temp.detalle(%L, 'select public.emitir_factura(null, pg_temp.d(''{"num":"4001"}''), pg_temp.l())') = '4001'$$, :B));
select pg_temp.probar('5c. Número 38A1: FACTURA_NUM_INVALIDO', :B, $$select public.emitir_factura(null, pg_temp.d('{"num":"38A1"}'), pg_temp.l())$$, 'FACTURA_NUM_INVALIDO');
select pg_temp.probar('5d. Número 0: FACTURA_NUM_INVALIDO', :B, $$select public.emitir_factura(null, pg_temp.d('{"num":"0"}'), pg_temp.l())$$, 'FACTURA_NUM_INVALIDO');
select pg_temp.probar('5e. Número vacío: FACTURA_NUM_INVALIDO', :B, $$select public.emitir_factura(null, pg_temp.d('{"num":""}'), pg_temp.l())$$, 'FACTURA_NUM_INVALIDO');

-- 6-7. Fecha
select pg_temp.probar('6. Fecha de mañana: FECHA_FUTURA', :B,
  format($$select public.emitir_factura(null, pg_temp.d('{"num":"4101","fecha":"%s"}'), pg_temp.l())$$, interno.hoy() + 1), 'FECHA_FUTURA');
select pg_temp.probar('6b. Fecha inválida: FECHA_INVALIDA', :B, $$select public.emitir_factura(null, pg_temp.d('{"num":"4101","fecha":"2026-02-30"}'), pg_temp.l())$$, 'FECHA_INVALIDA');
select pg_temp.probar('7a. Fecha en septiembre cerrado: MES_CERRADO', :B, $$select public.emitir_factura(null, pg_temp.d('{"num":"4101","fecha":"2026-09-15"}'), pg_temp.l())$$, 'MES_CERRADO');
select pg_temp.afirmar('7b. MES_CERRADO con detail que incluye 2026-09', null,
  format($$select pg_temp.detalle(%L, 'select public.emitir_factura(null, pg_temp.d(''{"num":"4101","fecha":"2026-09-15"}''), pg_temp.l())') like '%%2026-09%%'$$, :B));

-- 8. Cliente
select pg_temp.probar('8a. Cliente inexistente: CLIENTE_NO_EXISTE', :B, $$select public.emitir_factura(null, pg_temp.d('{"num":"4102","cliente_id":999,"contrato_id":null}'), pg_temp.l())$$, 'CLIENTE_NO_EXISTE');
select pg_temp.probar('8b. Cliente inactivo: CLIENTE_INACTIVO', :B, $$select public.emitir_factura(null, pg_temp.d('{"num":"4102","cliente_id":2,"contrato_id":null}'), pg_temp.l())$$, 'CLIENTE_INACTIVO');
select pg_temp.probar('8c. Cliente unificado: CLIENTE_UNIFICADO', :B, $$select public.emitir_factura(null, pg_temp.d('{"num":"4102","cliente_id":3,"contrato_id":null}'), pg_temp.l())$$, 'CLIENTE_UNIFICADO');
select pg_temp.afirmar('8d. CLIENTE_UNIFICADO lleva el nombre del destino', null,
  format($$select pg_temp.detalle(%L, 'select public.emitir_factura(null, pg_temp.d(''{"num":"4102","cliente_id":3,"contrato_id":null}''), pg_temp.l())') = 'Brickell Dental Group'$$, :B));

-- 9. Referencia
select pg_temp.probar('9a. Contrato de otro cliente: REFERENCIA_OTRO_CLIENTE', :B, $$select public.emitir_factura(null, pg_temp.d('{"num":"4103","contrato_id":4}'), pg_temp.l())$$, 'REFERENCIA_OTRO_CLIENTE');
select pg_temp.afirmar('9b. detail = CTR-004', null,
  format($$select pg_temp.detalle(%L, 'select public.emitir_factura(null, pg_temp.d(''{"num":"4103","contrato_id":4}''), pg_temp.l())') = 'CTR-004'$$, :B));
select pg_temp.probar('9c. Proyecto de otro cliente: REFERENCIA_OTRO_CLIENTE', :B, $$select public.emitir_factura(null, pg_temp.d('{"num":"4103","contrato_id":null,"proyecto_id":4}'), pg_temp.l())$$, 'REFERENCIA_OTRO_CLIENTE');
select pg_temp.afirmar('9d. detail = PRY-1004', null,
  format($$select pg_temp.detalle(%L, 'select public.emitir_factura(null, pg_temp.d(''{"num":"4103","contrato_id":null,"proyecto_id":4}''), pg_temp.l())') = 'PRY-1004'$$, :B));
select pg_temp.probar('9e. Contrato y proyecto a la vez: REFERENCIA_DOBLE', :B, $$select public.emitir_factura(null, pg_temp.d('{"num":"4103","proyecto_id":1}'), pg_temp.l())$$, 'REFERENCIA_DOBLE');

-- 10. Reglas de referencia solo al emitir
select pg_temp.probar('10a. Contrato que aún no inicia: CONTRATO_NO_INICIA', :B, $$select public.emitir_factura(null, pg_temp.d('{"num":"4110","contrato_id":3}'), pg_temp.l())$$, 'CONTRATO_NO_INICIA');
select pg_temp.probar('10b. Contrato vencido: CONTRATO_VENCIDO', :B, $$select public.emitir_factura(null, pg_temp.d('{"num":"4110","contrato_id":2}'), pg_temp.l())$$, 'CONTRATO_VENCIDO');
select pg_temp.probar('10c. Proyecto cerrado: PROYECTO_CERRADO', :B, $$select public.emitir_factura(null, pg_temp.d('{"num":"4110","contrato_id":null,"proyecto_id":2}'), pg_temp.l())$$, 'PROYECTO_CERRADO');
select pg_temp.probar('10d. Proyecto suspendido: se emite (solo advertencia)', :B, $$select public.emitir_factura(null, pg_temp.d('{"num":"4113","contrato_id":null,"proyecto_id":3}'), pg_temp.l())$$, 'OK');

-- 11. Periodo
select pg_temp.probar('11a. Solo desde: PERIODO_INCOMPLETO', :B, $$select public.emitir_factura(null, pg_temp.d('{"num":"4120","hasta":null}'), pg_temp.l())$$, 'PERIODO_INCOMPLETO');
select pg_temp.probar('11b. Periodo invertido: PERIODO_INVERTIDO', :B, $$select public.emitir_factura(null, pg_temp.d('{"num":"4120","desde":"2026-12-31","hasta":"2026-12-01"}'), pg_temp.l())$$, 'PERIODO_INVERTIDO');

-- 12. Líneas al emitir
select pg_temp.probar('12a. Sin líneas: FACTURA_SIN_LINEAS', :B, $$select public.emitir_factura(null, pg_temp.d('{"num":"4130"}'), '[]'::jsonb)$$, 'FACTURA_SIN_LINEAS');
select pg_temp.probar('12b. Línea sin código: LINEA_INVALIDA', :B, $$select public.emitir_factura(null, pg_temp.d('{"num":"4130"}'), pg_temp.l('{"servicio_codigo":null}'))$$, 'LINEA_INVALIDA');
select pg_temp.probar('12c. Código inexistente: LINEA_INVALIDA', :B, $$select public.emitir_factura(null, pg_temp.d('{"num":"4130"}'), pg_temp.l('{"servicio_codigo":"ZZ:ZZ:LA"}'))$$, 'LINEA_INVALIDA');
select pg_temp.probar('12d. Cantidad 0: LINEA_INVALIDA', :B, $$select public.emitir_factura(null, pg_temp.d('{"num":"4130"}'), pg_temp.l('{"cantidad":"0"}'))$$, 'LINEA_INVALIDA');
select pg_temp.probar('12e. Precio -5: LINEA_INVALIDA', :B, $$select public.emitir_factura(null, pg_temp.d('{"num":"4130"}'), pg_temp.l('{"precio":"-5"}'))$$, 'LINEA_INVALIDA');
select pg_temp.probar('12f. Sin descripción: LINEA_INVALIDA', :B, $$select public.emitir_factura(null, pg_temp.d('{"num":"4130"}'), pg_temp.l('{"descripcion":"  "}'))$$, 'LINEA_INVALIDA');
select pg_temp.probar('12g. Precio 0 (total 0): TOTAL_CERO', :B, $$select public.emitir_factura(null, pg_temp.d('{"num":"4130"}'), pg_temp.l('{"precio":"0"}'))$$, 'TOTAL_CERO');
select pg_temp.probar('12h. Cantidad no numérica: LINEA_INVALIDA', :B, $$select public.emitir_factura(null, pg_temp.d('{"num":"4130"}'), pg_temp.l('{"cantidad":"abc"}'))$$, 'LINEA_INVALIDA');
select pg_temp.afirmar('12i. LINEA_INVALIDA indica el número de la línea (2)', null,
  format($$select pg_temp.detalle(%L, 'select public.emitir_factura(null, pg_temp.d(''{"num":"4130"}''), pg_temp.l() || pg_temp.l(''{"precio":"-1"}''))') = '2'$$, :B));
select pg_temp.probar('12j. Emitir 3 x 33.33', :B, $$select public.emitir_factura(null, pg_temp.d('{"num":"4131"}'), pg_temp.l('{"cantidad":"3","precio":"33.33"}'))$$, 'OK');
select pg_temp.afirmar('12k. El total tiene decimales exactos: 99.99', null, $$select total = 99.99 from v_facturas where num = 4131$$);

-- 13. D13: el borrador exige líneas completas y válidas
select pg_temp.probar('13a. Borrador con una línea sin precio: LINEA_INVALIDA', :B, $$select public.guardar_borrador(null, pg_temp.d('{"num":"4140"}'), pg_temp.l('{"precio":null}'))$$, 'LINEA_INVALIDA');
select pg_temp.probar('13b. Borrador con una línea sin código: LINEA_INVALIDA', :B, $$select public.guardar_borrador(null, pg_temp.d('{"num":"4140"}'), pg_temp.l('{"servicio_codigo":""}'))$$, 'LINEA_INVALIDA');
select pg_temp.probar('13c. Borrador con cantidad vacía: LINEA_INVALIDA', :B, $$select public.guardar_borrador(null, pg_temp.d('{"num":"4140"}'), pg_temp.l('{"cantidad":""}'))$$, 'LINEA_INVALIDA');
select pg_temp.probar('13d. Borrador con descripción vacía: LINEA_INVALIDA', :B, $$select public.guardar_borrador(null, pg_temp.d('{"num":"4140"}'), pg_temp.l('{"descripcion":""}'))$$, 'LINEA_INVALIDA');
select pg_temp.afirmar('13e. El rechazo es atómico: no queda el borrador 4140 ni su bitácora', null,
  $$select not exists (select 1 from facturas where num = 4140) and not exists (select 1 from bitacora where registro = 'Factura 4140')$$);
select pg_temp.probar('13f. Borrador con datos pendientes de cabecera (sin referencia ni periodo) y líneas completas', :B,
  $$select public.guardar_borrador(null, pg_temp.d('{"num":"4141","contrato_id":null,"desde":null,"hasta":null}'), pg_temp.l())$$, 'OK');
select pg_temp.afirmar('13g. Queda borrador del sistema, sin emitida_en, líneas completas', null,
  $$select f.estado = 'borrador' and f.origen = 'sistema' and f.emitida_en is null and f.segmento = 'a_demanda'
      and f.registrado_por = '00000000-0000-0000-0000-00000000000b'
      and (select count(*) from factura_lineas where factura_id = f.id) = 1 from facturas f where f.num = 4141$$);
select pg_temp.afirmar('13h. El borrador no suma al facturado del cliente', :B,
  $$select facturado = (select coalesce(sum(t.total), 0) from facturas f
        left join lateral (select sum(subtotal) as total from factura_lineas where factura_id = f.id) t on true
        where f.cliente_id in (1, 3) and f.estado = 'emitida') from v_clientes_listado where id = 1$$);
select pg_temp.afirmar('13i. Bitácora Guardar borrador sin advertencias', null,
  $$select exists (select 1 from bitacora where accion = 'Guardar borrador' and registro = 'Factura 4141' and detalle = 'Brickell Dental Group · $1,850.00')$$);
select pg_temp.probar('13j. Borrador con contrato vencido: las reglas de emisión no aplican', :B, $$select public.guardar_borrador(null, pg_temp.d('{"num":"4142","contrato_id":2}'), pg_temp.l())$$, 'OK');
select pg_temp.probar('13k. Borrador sin líneas se acepta', :B, $$select public.guardar_borrador(null, pg_temp.d('{"num":"4143"}'), '[]'::jsonb)$$, 'OK');

-- 14. Datos base del borrador
select pg_temp.probar('14a. Borrador: número repetido', :B, $$select public.guardar_borrador(null, pg_temp.d('{"num":"4001"}'), pg_temp.l())$$, 'FACTURA_DUPLICADA');
select pg_temp.probar('14b. Borrador: sin cliente', :B, $$select public.guardar_borrador(null, pg_temp.d('{"num":"4144","cliente_id":null,"contrato_id":null}'), pg_temp.l())$$, 'CLIENTE_NO_EXISTE');
select pg_temp.probar('14c. Borrador: mes cerrado', :B, $$select public.guardar_borrador(null, pg_temp.d('{"num":"4144","fecha":"2026-09-20"}'), pg_temp.l())$$, 'MES_CERRADO');
select pg_temp.probar('14d. Borrador: periodo invertido', :B, $$select public.guardar_borrador(null, pg_temp.d('{"num":"4144","desde":"2026-12-31","hasta":"2026-12-01"}'), pg_temp.l())$$, 'PERIODO_INVERTIDO');
select pg_temp.probar('14e. Borrador: p_id inexistente', :B, $$select public.guardar_borrador(99999, pg_temp.d('{"num":"4144"}'), pg_temp.l())$$, 'FACTURA_NO_EXISTE');

-- 15. Actualizar un borrador
insert into memo select 'id4141', id from facturas where num = 4141;
select pg_temp.afirmar('15a. guardar_borrador(p_id) devuelve el mismo id, cambia el número y reemplaza las líneas', :B,
  $$select public.guardar_borrador((select v::bigint from memo where k = 'id4141'),
        pg_temp.d('{"num":"4145","contrato_id":null}'),
        pg_temp.l() || pg_temp.l('{"descripcion":"Segunda línea","cantidad":"2","precio":"10"}'))
      = (select v::bigint from memo where k = 'id4141')$$);
select pg_temp.afirmar('15b. Quedan 2 líneas con n = 1 y 2 y el número nuevo', null,
  $$select (select num from facturas where id = (select v::bigint from memo where k = 'id4141')) = 4145
      and (select array_agg(n order by n) from factura_lineas where factura_id = (select v::bigint from memo where k = 'id4141')) = array[1, 2]::smallint[]$$);

-- 16-17. Emitir un borrador (misma fila)
insert into memo select 'n_facturas', count(*) from facturas;
select pg_temp.afirmar('16a. emitir_factura(p_id borrador) devuelve el mismo id', :B,
  $$select public.emitir_factura((select v::bigint from memo where k = 'id4141'),
        pg_temp.d('{"num":"4145","contrato_id":null}'),
        pg_temp.l() || pg_temp.l('{"descripcion":"Segunda línea","cantidad":"2","precio":"10"}'))
      = (select v::bigint from memo where k = 'id4141')$$);
select pg_temp.afirmar('16b. Queda emitida con emitida_en, total 1870 y sin facturas nuevas', null,
  $$select f.estado = 'emitida' and f.emitida_en is not null and f.total = 1870
      and (select count(*) from facturas) = (select v from memo where k = 'n_facturas')
      from v_facturas f where f.id = (select v::bigint from memo where k = 'id4141')$$);
select pg_temp.probar('17a. emitir_factura con p_id de una emitida: FACTURA_NO_BORRADOR', :B,
  $$select public.emitir_factura((select id from facturas where num = 4001), pg_temp.d(), pg_temp.l())$$, 'FACTURA_NO_BORRADOR');
select pg_temp.probar('17b. guardar_borrador con p_id de una emitida: FACTURA_NO_BORRADOR', :B,
  $$select public.guardar_borrador((select id from facturas where num = 4001), pg_temp.d(), pg_temp.l())$$, 'FACTURA_NO_BORRADOR');
select pg_temp.probar('17c. emitir sobre el borrador de septiembre: MES_CERRADO', :B,
  $$select public.emitir_factura((select id from facturas where num = 3890), pg_temp.d('{"num":"3890"}'), pg_temp.l())$$, 'MES_CERRADO');
select pg_temp.probar('17d. emitir sobre p_id inexistente: FACTURA_NO_EXISTE', :B, $$select public.emitir_factura(99999, pg_temp.d(), pg_temp.l())$$, 'FACTURA_NO_EXISTE');

-- 18-19. Eliminar borrador
insert into memo select 'id4142', id from facturas where num = 4142;
select pg_temp.probar('18a. Eliminar un borrador', :B, $$select public.eliminar_borrador((select v::bigint from memo where k = 'id4142'))$$, 'OK');
select pg_temp.afirmar('18b. Se borran la fila y las líneas; la bitácora lo registra', null,
  $$select not exists (select 1 from facturas where num = 4142)
      and not exists (select 1 from factura_lineas where factura_id = (select v::bigint from memo where k = 'id4142'))
      and exists (select 1 from bitacora where accion = 'Eliminar borrador' and registro = 'Factura 4142'
                    and detalle = 'Borrador sin efecto en el resultado')$$);
select pg_temp.probar('19a. Eliminar una emitida: FACTURA_NO_BORRADOR', :B, $$select public.eliminar_borrador((select id from facturas where num = 4001))$$, 'FACTURA_NO_BORRADOR');
select pg_temp.probar('19b. Eliminar el borrador de septiembre: MES_CERRADO', :B, $$select public.eliminar_borrador((select id from facturas where num = 3890))$$, 'MES_CERRADO');
select pg_temp.probar('19c. Eliminar inexistente: FACTURA_NO_EXISTE', :B, $$select public.eliminar_borrador(99999)$$, 'FACTURA_NO_EXISTE');

-- 25. Atomicidad al emitir (antes de tocar tickets): línea 2 inválida no deja rastro
insert into memo select 'n_lineas', count(*) from factura_lineas;
insert into memo select 'n_bitacora', count(*) from bitacora;
select pg_temp.probar('25a. Emitir con la línea 2 inválida', :B,
  $$select public.emitir_factura(null, pg_temp.d('{"num":"4190"}'), pg_temp.l() || pg_temp.l('{"cantidad":"0"}'))$$, 'LINEA_INVALIDA');
select pg_temp.afirmar('25b. No queda la factura, ni la línea 1 ni la bitácora', null,
  $$select not exists (select 1 from facturas where num = 4190)
      and (select count(*) from factura_lineas) = (select v from memo where k = 'n_lineas')
      and (select count(*) from bitacora) = (select v from memo where k = 'n_bitacora')$$);

-- 26-27. Vistas
select pg_temp.afirmar('26a. v_facturas_listado 3884: total, costos, margen y egresos vinculados (sin el rechazado)', :B,
  $$select total = 1300 and costo_directo = 400 and mano_obra = 0 and costo_vinculado = 400 and margen = 900
      and round(margen_pct, 4) = 0.6923 and egresos_vinculados = 2 and n_lineas = 2
      and referencia = 'CTR-001' and contrato_codigo = 'CTR-001' and proyecto_codigo is null
      and descripciones like '%Managed nov%' and descripciones like '%Visita%'
      and cliente_nombre = 'Brickell Dental Group' and not mes_cerrado
      from v_facturas_listado where num = 3884$$);
select pg_temp.afirmar('26b. Factura del cliente unificado: muestra el cliente efectivo (H1)', :B,
  $$select cliente_nombre = 'Origen Unificado' and cliente_efectivo_nombre = 'Brickell Dental Group' and cliente_efectivo_id = 1
      from v_facturas_listado where num = 3893$$);
select pg_temp.afirmar('26c. mes_cerrado verdadero en septiembre y lote_codigo en la de carga', :B,
  $$select (select mes_cerrado from v_facturas_listado where num = 3892)
      and (select lote_codigo from v_facturas_listado where num = 3891) = 'L-001'$$);
select pg_temp.afirmar('26d. Referencia de proyecto y margen_pct nulo con total cero', :B,
  $$select (select referencia from v_facturas_listado where num = 4113) = 'PRY-1003'
      and (select margen_pct is null and n_lineas = 0 and egresos_vinculados = 0 from v_facturas_listado where num = 4143)$$);
select pg_temp.afirmar('27a. v_factura_lineas: margen de la línea 1 de 3884 y sus datos de línea', :B,
  $$select costo_directo = 400 and mano_obra = 0 and margen = 600 and round(margen_pct, 4) = 0.6 and egresos_vinculados = 2
      and linea = 'MI' and tipo = 'LA' and servicio_codigo = 'MI:MS:LA' and subtotal = 1000 and tickets = 0
      from v_factura_lineas where factura_id = (select id from facturas where num = 3884) and n = 1$$);
select pg_temp.afirmar('27b. v_factura_lineas: margen negativo cuando el costo supera el subtotal', :B,
  $$select subtotal = 100 and costo_directo = 250 and margen = -150 and margen_pct = -1.5
      from v_factura_lineas where factura_id = (select id from facturas where num = 3885) and n = 1$$);
select pg_temp.afirmar('27c. v_factura_lineas: la línea de 3887 cuenta 2 tickets y su mano de obra', :B,
  $$select tickets = 2 and mano_obra > 30 and margen = subtotal - mano_obra
      from v_factura_lineas where factura_id = (select id from facturas where num = 3887) and n = 1$$);
select pg_temp.afirmar('27d. v_facturas_listado suma la mano de obra de los tickets vinculados', :B,
  $$select mano_obra = (select mano_obra from v_factura_lineas where factura_id = v.id) and costo_vinculado = mano_obra
      from v_facturas_listado v where num = 3887$$);
select pg_temp.afirmar('27e. Los usuarios sin rol activo no ven filas en las vistas nuevas', :I,
  $$select (select count(*) from v_facturas_listado) = 0 and (select count(*) from v_factura_lineas) = 0$$);

-- 20-24. Anular
select pg_temp.probar('21a. Motivo abc: MOTIVO_CORTO', :B, $$select public.anular_factura((select id from facturas where num = 3887), 'abc')$$, 'MOTIVO_CORTO');
select pg_temp.probar('21b. Motivo con espacios y 4 letras: MOTIVO_CORTO', :B, $$select public.anular_factura((select id from facturas where num = 3887), '   abcd  ')$$, 'MOTIVO_CORTO');
select pg_temp.probar('21c. Motivo nulo: MOTIVO_CORTO', :B, $$select public.anular_factura((select id from facturas where num = 3887), null)$$, 'MOTIVO_CORTO');
select pg_temp.probar('20a. Anular 3887 (con tickets de nov y sep) con motivo', :B, $$select public.anular_factura((select id from facturas where num = 3887), '  Error de cliente ')$$, 'OK');
select pg_temp.afirmar('20b. Anulada con motivo recortado y anulada_en', null,
  $$select estado = 'anulada' and motivo_anulacion = 'Error de cliente' and anulada_en is not null from facturas where num = 3887$$);
select pg_temp.afirmar('20c. Sus 2 tickets (incluido el de septiembre, D10) quedan libres y sin facturar', null,
  $$select (select count(*) from tickets where codigo in ('NJ-1', 'NJ-2') and factura_linea_id is null) = 2
      and (select count(*) from v_tickets where codigo in ('NJ-1', 'NJ-2') and estado_facturacion <> 'facturado') = 2$$);
select pg_temp.afirmar('20d. El excedente se borra y la bitácora lleva el motivo y los conteos', null,
  $$select not exists (select 1 from excedentes_facturados where factura_id = (select id from facturas where num = 3887))
      and exists (select 1 from bitacora where accion = 'Anular factura' and registro = 'Factura 3887' and detalle = 'Error de cliente'
                    and (datos ->> 'tickets_liberados')::int = 2 and (datos ->> 'excedentes_borrados')::int = 1)$$);
select pg_temp.afirmar('20e. v_facturas_listado muestra la anulada con su motivo', :B,
  $$select estado = 'anulada' and motivo_anulacion = 'Error de cliente' from v_facturas_listado where num = 3887$$);
select pg_temp.probar('20f. Anular de nuevo: FACTURA_NO_EMITIDA', :B, $$select public.anular_factura((select id from facturas where num = 3887), 'Error de cliente')$$, 'FACTURA_NO_EMITIDA');
select pg_temp.probar('22a. Anular con egresos aprobado y pendiente: FACTURA_CON_EGRESOS', :B, $$select public.anular_factura((select id from facturas where num = 3884), 'Error de cliente')$$, 'FACTURA_CON_EGRESOS');
select pg_temp.afirmar('22b. detail = 2 (el rechazado no cuenta)', null,
  format($$select pg_temp.detalle(%L, 'select public.anular_factura((select id from facturas where num = 3884), ''Error de cliente'')') = '2'$$, :B));
select pg_temp.probar('23a. Anular una cuyo único egreso está rechazado', :B, $$select public.anular_factura((select id from facturas where num = 3886), 'Error de cliente')$$, 'OK');
select pg_temp.afirmar('23b. Queda anulada', null, $$select estado = 'anulada' from facturas where num = 3886$$);
select pg_temp.probar('24a. Anular histórica: FACTURA_HISTORICA', :B, $$select public.anular_factura((select id from facturas where num = 3885), 'Error de cliente')$$, 'FACTURA_HISTORICA');
select pg_temp.probar('24b. Anular de lote: FACTURA_DE_LOTE', :B, $$select public.anular_factura((select id from facturas where num = 3891), 'Error de cliente')$$, 'FACTURA_DE_LOTE');
select pg_temp.probar('24c. Anular un borrador: FACTURA_NO_EMITIDA', :B, $$select public.anular_factura((select id from facturas where num = 3890), 'Error de cliente')$$, 'FACTURA_NO_EMITIDA');
select pg_temp.probar('24d. Anular emitida de septiembre: MES_CERRADO', :B, $$select public.anular_factura((select id from facturas where num = 3892), 'Error de cliente')$$, 'MES_CERRADO');
select pg_temp.probar('24e. Anular inexistente: FACTURA_NO_EXISTE', :B, $$select public.anular_factura(99999, 'Error de cliente')$$, 'FACTURA_NO_EXISTE');

-- 28. Permisos
select pg_temp.probar('28a. Anon no ejecuta emitir_factura', null, $$set local role anon; select public.emitir_factura(null, '{}'::jsonb, '[]'::jsonb)$$, 'permission denied');
select pg_temp.probar('28b. Anon no ejecuta guardar_borrador', null, $$set local role anon; select public.guardar_borrador(null, '{}'::jsonb, '[]'::jsonb)$$, 'permission denied');
select pg_temp.probar('28c. Anon no ejecuta eliminar_borrador', null, $$set local role anon; select public.eliminar_borrador(1)$$, 'permission denied');
select pg_temp.probar('28d. Anon no ejecuta anular_factura', null, $$set local role anon; select public.anular_factura(1, 'Error de cliente')$$, 'permission denied');
select pg_temp.probar('28e. Anon no lee v_facturas_listado', null, $$set local role anon; select 1 from v_facturas_listado$$, 'permission denied');
select pg_temp.probar('28f. Anon no lee v_factura_lineas', null, $$set local role anon; select 1 from v_factura_lineas$$, 'permission denied');
select pg_temp.probar('28g. Authenticated no inserta directo en facturas', :B, $$insert into facturas (num, fecha, cliente_id) values (9999, '2026-12-01', 1)$$, 'permission denied');
select pg_temp.probar('28h. Authenticated no actualiza facturas', :B, $$update facturas set estado = 'borrador'$$, 'permission denied');
select pg_temp.probar('28i. Authenticated no borra facturas', :B, $$delete from facturas$$, 'permission denied');
select pg_temp.probar('28j. Authenticated no inserta directo en factura_lineas', :B, $$insert into factura_lineas (factura_id, n, servicio_codigo, descripcion, cantidad, precio) values (1, 9, 'MI:MS:LA', 'x', 1, 1)$$, 'permission denied');
select pg_temp.probar('28k. Authenticated no actualiza factura_lineas', :B, $$update factura_lineas set precio = 1$$, 'permission denied');
select pg_temp.probar('28l. Authenticated no borra factura_lineas', :B, $$delete from factura_lineas$$, 'permission denied');
select pg_temp.probar('28m. Authenticated no ejecuta interno.a_numero', :B, $$select interno.a_numero('1')$$, 'permission denied');
select pg_temp.probar('28n. Authenticated no ejecuta interno.a_fecha', :B, $$select interno.a_fecha('2026-12-01')$$, 'permission denied');
select pg_temp.probar('28o. Authenticated no ejecuta interno.leer_factura_datos', :B, $$select * from interno.leer_factura_datos('{}'::jsonb, false, null)$$, 'permission denied');
select pg_temp.probar('28p. Authenticated no ejecuta interno.escribir_lineas', :B, $$select interno.escribir_lineas(1, '[]'::jsonb, false)$$, 'permission denied');

-- 29. search_path de las funciones nuevas
select pg_temp.afirmar('29a. Las 8 funciones nuevas tienen search_path vacío', null,
  $$select count(*) = 8 and bool_and('search_path=""' = any (coalesce(p.proconfig, '{}')))
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where (n.nspname = 'public' and p.proname in ('guardar_borrador', 'emitir_factura', 'eliminar_borrador', 'anular_factura'))
        or (n.nspname = 'interno' and p.proname in ('a_numero', 'a_fecha', 'leer_factura_datos', 'escribir_lineas'))$$);
select pg_temp.afirmar('29b. Toda función security definer tiene search_path vacío', null,
  $$select not exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where p.prosecdef and n.nspname in ('public', 'interno')
         and not ('search_path=""' = any (coalesce(p.proconfig, '{}'))))$$);

-- 30. D13: factura_lineas no cambia
select pg_temp.afirmar('30a. servicio_codigo, cantidad y precio siguen NOT NULL', null,
  $$select count(*) = 3 from information_schema.columns
     where table_schema = 'public' and table_name = 'factura_lineas'
       and column_name in ('servicio_codigo', 'cantidad', 'precio') and is_nullable = 'NO'$$);
select pg_temp.afirmar('30b. No existe el trigger exigir_lineas_completas', null,
  $$select not exists (select 1 from pg_proc where proname = 'exigir_lineas_completas')
      and not exists (select 1 from pg_trigger where tgname in ('facturas_lineas_completas', 'factura_lineas_completas'))$$);
select pg_temp.afirmar('30c. Ninguna línea guardada tiene datos incompletos', null,
  $$select not exists (select 1 from factura_lineas where btrim(descripcion) = '' or cantidad <= 0 or precio < 0)$$);
select pg_temp.afirmar('30d. Un borrador con línea incompleta se rechaza con el número de línea en detail', null,
  format($$select pg_temp.detalle(%L, 'select public.guardar_borrador(null, pg_temp.d(''{"num":"4150"}''), pg_temp.l() || pg_temp.l(''{"precio":null}''))') = '2'$$, :B));

\o
\pset footer off
select n, case when ok then '✅' else '❌' end as r, caso, case when ok then '' else obtenido end as detalle from resultados order by n;
select count(*) filter (where ok) || ' de ' || count(*) || ' ✅' as resumen from resultados;
