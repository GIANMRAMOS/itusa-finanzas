-- Pruebas de humo de la migración 005 (horas y tickets): RPC, helpers, vistas, permisos y D15 (H-F1).
-- Se ejecuta sobre una base con stub_supabase.sql + 001 + 002 + 003 + 004 + 005 aplicadas. Todas deben dar ✅.
-- El rollback (caso 34 del plan) se prueba aparte: aplicar supabase/rollback/20261206160000_horas.down.sql,
-- comprobar que tickets, excedentes_facturados y bitacora conservan sus filas, que emitir_factura vuelve a
-- ignorar tickets y excedente, y reaplicar la 005 sin errores.
-- Los humos de las migraciones anteriores también deben pasar sobre una base con la 005 aplicada.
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
insert into servicios (codigo, nombre, unidad, precio_ref) values
  ('MI:HD:LA','Help desk','Hora',65),('BI:OS:LA','Visita en sitio','Hora',150);
-- Técnicos: 1 planilla con costo hora 34.70, 2 subcontratado, 3 planilla sin horas productivas, 4 inactivo
insert into tecnicos (nombre, puesto, tipo, pago, horas_productivas, activo) values
  ('Carlos Medina','Soporte','planilla',3470,100,true),
  ('Sub Contratista','Soporte','subcontratado',0,null,true),
  ('Sin Horas','Soporte','planilla',3000,null,true),
  ('Tecnico Inactivo','Soporte','planilla',3470,100,false);
-- Clientes: 1 Brickell, 2 otro, 3 inactivo, 4 unificado en 1
insert into clientes (nombre) values ('Brickell Dental Group'),('Otro Cliente LLC');
insert into clientes (nombre, estado) values ('Cliente Inactivo','inactivo');
insert into clientes (nombre, estado, unificado_en) values ('Brickell Dental (duplicado)','inactivo',1);
-- Contratos: 1 con bolsa de 10 h y extra $70, 2 vencido el 2026-10-31, 3 inicia en 2027, 4 de otro cliente, 5 sin bolsa
insert into contratos (cliente_id, servicio_codigo, inicio, fin, fee, horas_incluidas, tarifa_extra) values
  (1,'MI:HD:LA','2026-01-01','2027-12-31',1850,10,70),
  (1,'MI:HD:LA','2026-01-01','2026-10-31',500,null,null),
  (1,'MI:HD:LA','2027-01-01',null,500,null,null),
  (2,'MI:HD:LA','2026-01-01',null,500,null,null),
  (1,'MI:HD:LA','2026-01-01',null,500,null,null);
insert into proyectos (cliente_id, nombre, inicio, estado) values
  (1,'Proyecto en curso','2026-11-01','en_curso'),(1,'Proyecto suspendido','2026-11-01','suspendido');
-- Facturas: 3886 emitida de dic a demanda (cliente 1), 3890 borrador de dic, 3884 emitida de nov del cliente 2, 3870 emitida de sep
insert into facturas (num, fecha, cliente_id, estado, origen, emitida_en) values
  (3886,'2026-12-01',1,'emitida','sistema',now()),
  (3884,'2026-11-05',2,'emitida','sistema',now()),
  (3870,'2026-09-10',1,'emitida','sistema',now());
insert into facturas (num, fecha, cliente_id, estado, origen) values (3890,'2026-12-01',1,'borrador','sistema');
insert into factura_lineas (factura_id, n, servicio_codigo, descripcion, cantidad, precio)
select f.id, 1, 'BI:OS:LA', 'Soporte', 1, 100 from facturas f where f.num in (3886, 3884, 3870, 3890);
-- Tickets semilla (antes de cerrar septiembre)
-- NJ-1: de sep, a demanda del cliente 1, con valores congelados (D7)
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, servicio_codigo, horas, descripcion,
                     horas_cobrar_cierre, tarifa_cierre, costo_hora_cierre) values
  ('NJ-1','2026-09-10','ninjaone',1,1,'MI:HD:LA',3,'Ticket de septiembre',3,65,34.70);
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, contrato_id, servicio_codigo, horas, descripcion) values
  ('NJ-2','2026-10-10','ninjaone',1,1,1,'MI:HD:LA',6,'Octubre de la bolsa'),
  ('NJ-3','2026-11-10','ninjaone',1,1,1,'MI:HD:LA',7.5,'Noviembre de la bolsa'),
  ('NJ-4','2026-11-11','ninjaone',1,1,1,'MI:HD:LA',6,'Noviembre de la bolsa');
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, servicio_codigo, horas, descripcion) values
  ('NJ-5','2026-11-12','ninjaone',1,1,'MI:HD:LA',2,'A demanda de noviembre'),
  ('NJ-6','2026-11-13','ninjaone',1,4,'MI:HD:LA',1,'A demanda del cliente unificado');
-- 12 h de T01 el día de hoy (de un proyecto, para no entrar en la bolsa ni en las horas a demanda)
insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, proyecto_id, servicio_codigo, horas, descripcion) values
  ('NJ-HOY12', interno.hoy(),'proyecto',1,1,1,'MI:HD:LA',12,'Jornada larga');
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

create temp table memo (k text primary key, v numeric);
grant all on memo to public;
-- "Hoy" de la empresa, igual que interno.hoy().
create function pg_temp.hoy() returns date language sql as $f$ select (now() at time zone 'America/New_York')::date $f$;
-- Ticket válido de base (cliente 1, CTR-005 sin bolsa, T01); "sobre" se mezcla encima (jsonb || jsonb).
create function pg_temp.t(sobre text default '{}') returns jsonb language sql as $f$
  select (jsonb_build_object('codigo','NJ-B','fecha',pg_temp.hoy()::text,'tecnico_id',1,'cliente_id',1,'contrato_id',5,
                             'proyecto_id',null,'servicio_codigo','MI:HD:LA','horas','1','ajuste','','descripcion','Prueba',
                             'linea_factura','') || sobre::jsonb) $f$;
-- Datos de factura a demanda del cliente 1 (dic); "sobre" se mezcla encima.
create function pg_temp.fd(num text, sobre text default '{}') returns jsonb language sql as $f$
  select (jsonb_build_object('num',num,'fecha','2026-12-01','cliente_id',1,'contrato_id',null,'proyecto_id',null,
                             'desde',null,'hasta',null) || sobre::jsonb) $f$;
-- Línea de factura con tickets opcionales (tickets es un texto json, ej. '[12]').
create function pg_temp.lin(descr text, tickets text default null, cant text default '1', precio text default '65') returns jsonb language sql as $f$
  select jsonb_build_object('servicio_codigo','MI:HD:LA','descripcion',descr,'cantidad',cant,'precio',precio)
         || case when tickets is null then '{}'::jsonb else jsonb_build_object('tickets', tickets::jsonb) end $f$;
create function pg_temp.tid(cod text) returns bigint language sql as $f$ select id from public.tickets where codigo = cod $f$;
grant execute on function pg_temp.hoy(), pg_temp.t(text), pg_temp.fd(text, text), pg_temp.lin(text, text, text, text), pg_temp.tid(text) to public;

\o /dev/null
-- 1-2. Registrar horas de un contrato con bolsa
select pg_temp.probar('1a. Analista registra NJ-48213 hoy, T01, cliente 1, CTR-001, 5.25 h', :B,
  $$select public.registrar_horas(pg_temp.t('{"codigo":"NJ-48213","contrato_id":1,"horas":"5.25"}'))$$, 'OK');
select pg_temp.afirmar('1b. Origen ninjaone, registrado_por B, código sin tocar', null,
  $$select origen = 'ninjaone' and registrado_por = '00000000-0000-0000-0000-00000000000b' and contrato_id = 1
      and proyecto_id is null and factura_linea_id is null and horas = 5.25 and ajuste is null
      from tickets where codigo = 'NJ-48213'$$);
select pg_temp.afirmar('1c. v_tickets: a cobrar 5.25, tarifa 70, valor 367.50, costo 182.18, en bolsa', null,
  $$select horas_cobrar = 5.25 and tarifa = 70 and valor = 367.50 and costo = 182.18 and costo_hora = 34.70
      and en_bolsa and estado_facturacion = 'bolsa'
      from v_tickets where codigo = 'NJ-48213'$$);
select pg_temp.afirmar('2. Bitácora Registrar horas con cliente y horas a cobrar', null,
  $$select exists (select 1 from bitacora b where b.accion = 'Registrar horas' and b.entidad = 'tickets'
      and b.registro = 'NJ-48213' and b.detalle = 'Brickell Dental Group · 5.25 h'
      and (b.datos ->> 'horas_cobrar')::numeric = 5.25 and (b.datos ->> 'valor')::numeric = 367.50
      and b.datos ->> 'tecnico' = 'T01'
      and b.usuario_id = '00000000-0000-0000-0000-00000000000b')$$);

-- 3-4. Código del ticket
select pg_temp.probar('3a. Mismo código: TICKET_DUPLICADO', :B,
  $$select public.registrar_horas(pg_temp.t('{"codigo":"NJ-48213"}'))$$, 'TICKET_DUPLICADO');
select pg_temp.probar('3b. Código con otra capitalización y espacios: TICKET_DUPLICADO', :B,
  $$select public.registrar_horas(pg_temp.t('{"codigo":" nj-48213 "}'))$$, 'TICKET_DUPLICADO');
select pg_temp.afirmar('3c. El detail de TICKET_DUPLICADO es el código recibido sin espacios', null,
  format($$select pg_temp.detalle(%L, 'select public.registrar_horas(pg_temp.t(''{"codigo":" nj-48213 "}''))') = 'nj-48213'$$, :B));
select pg_temp.probar('4a. Código vacío: TICKET_CODIGO_INVALIDO', :B,
  $$select public.registrar_horas(pg_temp.t('{"codigo":"  "}'))$$, 'TICKET_CODIGO_INVALIDO');
select pg_temp.probar('4b. Código de 31 caracteres: TICKET_CODIGO_INVALIDO', :B,
  $$select public.registrar_horas(pg_temp.t('{"codigo":"' || repeat('X', 31) || '"}'))$$, 'TICKET_CODIGO_INVALIDO');

-- 5. Fecha
select pg_temp.probar('5a. Fecha 2026-13-01: FECHA_INVALIDA', :B,
  $$select public.registrar_horas(pg_temp.t('{"fecha":"2026-13-01"}'))$$, 'FECHA_INVALIDA');
select pg_temp.probar('5b. Fecha en septiembre cerrado: MES_CERRADO', :B,
  $$select public.registrar_horas(pg_temp.t('{"fecha":"2026-09-10"}'))$$, 'MES_CERRADO');
select pg_temp.afirmar('5c. MES_CERRADO lleva el detail del trigger', null,
  format($$select pg_temp.detalle(%L, 'select public.registrar_horas(pg_temp.t(''{"fecha":"2026-09-10"}''))') = 'tickets: el mes 2026-09 está cerrado.'$$, :B));
select pg_temp.probar('5d. Fecha de mañana: FECHA_FUTURA', :B,
  $$select public.registrar_horas(pg_temp.t(jsonb_build_object('fecha', (pg_temp.hoy() + 1)::text)::text))$$, 'FECHA_FUTURA');

-- 6. Técnico
select pg_temp.probar('6a. T03 sin horas productivas: TECNICO_SIN_COSTO_HORA', :B,
  $$select public.registrar_horas(pg_temp.t('{"tecnico_id":3}'))$$, 'TECNICO_SIN_COSTO_HORA');
select pg_temp.afirmar('6b. El detail es el nombre del técnico', null,
  format($$select pg_temp.detalle(%L, 'select public.registrar_horas(pg_temp.t(''{"tecnico_id":3}''))') = 'Sin Horas'$$, :B));
select pg_temp.probar('6c. T04 inactivo: TECNICO_INACTIVO', :B,
  $$select public.registrar_horas(pg_temp.t('{"tecnico_id":4}'))$$, 'TECNICO_INACTIVO');
select pg_temp.probar('6d. Técnico 999: TECNICO_NO_EXISTE', :B,
  $$select public.registrar_horas(pg_temp.t('{"tecnico_id":999}'))$$, 'TECNICO_NO_EXISTE');
select pg_temp.probar('6e. T02 subcontratado no exige costo hora', :B,
  $$select public.registrar_horas(pg_temp.t('{"codigo":"NJ-T02","tecnico_id":2,"horas":"2"}'))$$, 'OK');
select pg_temp.afirmar('6f. El subcontratado cuesta 0 y es subcontratado', null,
  $$select costo = 0 and tipo_tecnico = 'subcontratado' from v_tickets where codigo = 'NJ-T02'$$);

-- 7. Cliente
select pg_temp.probar('7a. Cliente 999: CLIENTE_NO_EXISTE', :B, $$select public.registrar_horas(pg_temp.t('{"cliente_id":999,"contrato_id":null}'))$$, 'CLIENTE_NO_EXISTE');
select pg_temp.probar('7b. Cliente inactivo: CLIENTE_INACTIVO', :B, $$select public.registrar_horas(pg_temp.t('{"cliente_id":3,"contrato_id":null}'))$$, 'CLIENTE_INACTIVO');
select pg_temp.probar('7c. Cliente unificado: CLIENTE_UNIFICADO', :B, $$select public.registrar_horas(pg_temp.t('{"cliente_id":4,"contrato_id":null}'))$$, 'CLIENTE_UNIFICADO');

-- 8. Referencia
select pg_temp.probar('8a. CTR-004 con el cliente 1: REFERENCIA_OTRO_CLIENTE', :B,
  $$select public.registrar_horas(pg_temp.t('{"contrato_id":4}'))$$, 'REFERENCIA_OTRO_CLIENTE');
select pg_temp.afirmar('8b. El detail es CTR-004', null,
  format($$select pg_temp.detalle(%L, 'select public.registrar_horas(pg_temp.t(''{"contrato_id":4}''))') = 'CTR-004'$$, :B));
select pg_temp.probar('8c. Contrato y proyecto a la vez: REFERENCIA_DOBLE', :B,
  $$select public.registrar_horas(pg_temp.t('{"contrato_id":1,"proyecto_id":1}'))$$, 'REFERENCIA_DOBLE');
select pg_temp.probar('8d. CTR-002 con fecha de noviembre (vencido en octubre): CONTRATO_VENCIDO', :B,
  $$select public.registrar_horas(pg_temp.t('{"contrato_id":2,"fecha":"2026-11-10"}'))$$, 'CONTRATO_VENCIDO');
select pg_temp.probar('8e. CTR-002 con fecha de octubre (aún vigente ese día): OK', :B,
  $$select public.registrar_horas(pg_temp.t('{"codigo":"NJ-C2","contrato_id":2,"fecha":"2026-10-15"}'))$$, 'OK');
select pg_temp.probar('8f. CTR-003 que inicia en 2027: CONTRATO_NO_INICIA', :B,
  $$select public.registrar_horas(pg_temp.t('{"contrato_id":3}'))$$, 'CONTRATO_NO_INICIA');
select pg_temp.probar('8g. PRY-1002 suspendido: PROYECTO_NO_EN_CURSO', :B,
  $$select public.registrar_horas(pg_temp.t('{"contrato_id":null,"proyecto_id":2}'))$$, 'PROYECTO_NO_EN_CURSO');
select pg_temp.afirmar('8h. El detail es PRY-1002', null,
  format($$select pg_temp.detalle(%L, 'select public.registrar_horas(pg_temp.t(''{"contrato_id":null,"proyecto_id":2}''))') = 'PRY-1002'$$, :B));

-- 9. Servicio
select pg_temp.probar('9a. Servicio BI:ZZ:LA: SERVICIO_NO_EXISTE', :B,
  $$select public.registrar_horas(pg_temp.t('{"servicio_codigo":"BI:ZZ:LA"}'))$$, 'SERVICIO_NO_EXISTE');
select pg_temp.afirmar('9b. El detail es el código del servicio', null,
  format($$select pg_temp.detalle(%L, 'select public.registrar_horas(pg_temp.t(''{"servicio_codigo":"BI:ZZ:LA"}''))') = 'BI:ZZ:LA'$$, :B));
select pg_temp.afirmar('9c. Sin código de servicio el detail es (vacío)', null,
  format($$select pg_temp.detalle(%L, 'select public.registrar_horas(pg_temp.t(''{"servicio_codigo":""}''))') = '(vacío)'$$, :B));

-- 10. Horas
select pg_temp.probar('10a. Horas 0: HORAS_INVALIDAS', :B, $$select public.registrar_horas(pg_temp.t('{"horas":"0"}'))$$, 'HORAS_INVALIDAS');
select pg_temp.probar('10b. Horas abc: HORAS_INVALIDAS', :B, $$select public.registrar_horas(pg_temp.t('{"horas":"abc"}'))$$, 'HORAS_INVALIDAS');
select pg_temp.probar('10c. Horas vacías: HORAS_INVALIDAS', :B, $$select public.registrar_horas(pg_temp.t('{"horas":""}'))$$, 'HORAS_INVALIDAS');
select pg_temp.probar('10d. Horas 12.01: HORAS_MAXIMO', :B, $$select public.registrar_horas(pg_temp.t('{"horas":"12.01"}'))$$, 'HORAS_MAXIMO');
select pg_temp.probar('10e. Horas 12: OK (borde)', :B, $$select public.registrar_horas(pg_temp.t('{"codigo":"NJ-H12","horas":"12"}'))$$, 'OK');

-- 11. Ajuste de horas a cobrar
select pg_temp.probar('11a. Ajuste 2 sobre 5 h invertidas: OK', :B,
  $$select public.registrar_horas(pg_temp.t('{"codigo":"NJ-A2","horas":"5","ajuste":"2"}'))$$, 'OK');
select pg_temp.afirmar('11b. Se cobra el ajuste sin redondeo: 2.00 h', null,
  $$select horas_cobrar = 2.00 and ajuste = 2 from v_tickets where codigo = 'NJ-A2'$$);
select pg_temp.probar('11c. Ajuste -1: AJUSTE_INVALIDO', :B, $$select public.registrar_horas(pg_temp.t('{"ajuste":"-1"}'))$$, 'AJUSTE_INVALIDO');
select pg_temp.probar('11d. Ajuste x: AJUSTE_INVALIDO', :B, $$select public.registrar_horas(pg_temp.t('{"ajuste":"x"}'))$$, 'AJUSTE_INVALIDO');
select pg_temp.probar('11e. Ajuste 1000: AJUSTE_INVALIDO', :B, $$select public.registrar_horas(pg_temp.t('{"ajuste":"1000"}'))$$, 'AJUSTE_INVALIDO');
select pg_temp.probar('11f. Ajuste vacío: OK y queda nulo', :B, $$select public.registrar_horas(pg_temp.t('{"codigo":"NJ-A0","ajuste":""}'))$$, 'OK');
select pg_temp.afirmar('11g. Ajuste nulo', null, $$select ajuste is null from tickets where codigo = 'NJ-A0'$$);

-- 12. Redondeo de horas a cobrar (fracción 0.25, mínimo 0.5)
select pg_temp.probar('12a. 0.10 h', :B, $$select public.registrar_horas(pg_temp.t('{"codigo":"NJ-R1","horas":"0.10"}'))$$, 'OK');
select pg_temp.probar('12b. 1.10 h', :B, $$select public.registrar_horas(pg_temp.t('{"codigo":"NJ-R2","horas":"1.10"}'))$$, 'OK');
select pg_temp.probar('12c. 1.00 h', :B, $$select public.registrar_horas(pg_temp.t('{"codigo":"NJ-R3","horas":"1.00"}'))$$, 'OK');
select pg_temp.afirmar('12d. A cobrar 0.50, 1.25 y 1.00', null,
  $$select (select horas_cobrar from v_tickets where codigo = 'NJ-R1') = 0.50
      and (select horas_cobrar from v_tickets where codigo = 'NJ-R2') = 1.25
      and (select horas_cobrar from v_tickets where codigo = 'NJ-R3') = 1.00$$);

-- 13. Origen deducido de la referencia
select pg_temp.probar('13a. Ticket de PRY-1001', :B,
  $$select public.registrar_horas(pg_temp.t('{"codigo":"NJ-PRY","contrato_id":null,"proyecto_id":1}'))$$, 'OK');
select pg_temp.probar('13b. Ticket sin referencia (cliente 2)', :B,
  $$select public.registrar_horas(pg_temp.t('{"codigo":"NJ-SR","cliente_id":2,"contrato_id":null}'))$$, 'OK');
select pg_temp.afirmar('13c. PRY-1001 es origen proyecto; sin referencia es ninjaone', null,
  $$select (select origen from tickets where codigo = 'NJ-PRY') = 'proyecto'
      and (select proyecto_id from tickets where codigo = 'NJ-PRY') = 1
      and (select origen from tickets where codigo = 'NJ-SR') = 'ninjaone'$$);

-- 14. Jornada de 16 h: la BD no bloquea, solo registra que se revisó la advertencia
select pg_temp.probar('14a. T01 con 12 h hoy registra 5 h más con la advertencia revisada', :B,
  $$select public.registrar_horas(pg_temp.t('{"codigo":"NJ-J16","horas":"5"}'), '{"Carlos Medina pasaría de 16 h"}')$$, 'OK');
select pg_temp.afirmar('14b. El detalle de la bitácora termina en advertencias revisadas', null,
  $$select exists (select 1 from bitacora where accion = 'Registrar horas' and registro = 'NJ-J16'
      and detalle = 'Brickell Dental Group · 5.00 h · advertencias revisadas')$$);

-- 15. Vínculo opcional a una línea de factura
insert into memo select 'mano_obra', mano_obra from v_factura_lineas where factura_id = (select id from facturas where num = 3886) and n = 1;
select pg_temp.probar('15a. Línea abc: LINEA_FACTURA_INVALIDA', :B,
  $$select public.registrar_horas(pg_temp.t('{"linea_factura":"abc"}'))$$, 'LINEA_FACTURA_INVALIDA');
select pg_temp.probar('15b. Línea 3886-9 inexistente: LINEA_FACTURA_NO_EXISTE', :B,
  $$select public.registrar_horas(pg_temp.t('{"linea_factura":"3886-9"}'))$$, 'LINEA_FACTURA_NO_EXISTE');
select pg_temp.afirmar('15c. El detail es la línea escrita', null,
  format($$select pg_temp.detalle(%L, 'select public.registrar_horas(pg_temp.t(''{"linea_factura":"3886-9"}''))') = '3886-9'$$, :B));
select pg_temp.probar('15d. Línea de un borrador: LINEA_FACTURA_NO_EMITIDA', :B,
  $$select public.registrar_horas(pg_temp.t('{"linea_factura":"3890-1"}'))$$, 'LINEA_FACTURA_NO_EMITIDA');
select pg_temp.probar('15e. Línea de otro cliente: LINEA_OTRO_CLIENTE', :B,
  $$select public.registrar_horas(pg_temp.t('{"linea_factura":"3884-1"}'))$$, 'LINEA_OTRO_CLIENTE');
select pg_temp.probar('15f. Línea 3886-1 emitida del mismo cliente: OK', :B,
  $$select public.registrar_horas(pg_temp.t('{"codigo":"NJ-L1","linea_factura":"3886-1"}'))$$, 'OK');
select pg_temp.afirmar('15g. El ticket queda facturado y la mano de obra de la línea sube', null,
  $$select (select estado_facturacion from v_tickets where codigo = 'NJ-L1') = 'facturado'
      and (select mano_obra from v_factura_lineas where factura_id = (select id from facturas where num = 3886) and n = 1)
          > (select v from memo where k = 'mano_obra')$$);
select pg_temp.probar('15h. Línea de una factura de septiembre cerrado: OK (solo se lee)', :B,
  $$select public.registrar_horas(pg_temp.t('{"codigo":"NJ-L2","linea_factura":"3870-1"}'))$$, 'OK');

-- 16. Permisos por rol
select pg_temp.probar('16a. Gerencia no registra horas', :G, $$select public.registrar_horas(pg_temp.t())$$, 'SIN_PERMISO');
select pg_temp.probar('16b. Maestros no registra horas', :C, $$select public.registrar_horas(pg_temp.t())$$, 'SIN_PERMISO');
select pg_temp.probar('16c. Analista inactivo no registra horas', :I, $$select public.registrar_horas(pg_temp.t())$$, 'SIN_PERMISO');

-- 17. Atomicidad
select pg_temp.probar('17a. Línea inválida: error', :B,
  $$select public.registrar_horas(pg_temp.t('{"codigo":"NJ-ATOM","linea_factura":"3886-9"}'))$$, 'LINEA_FACTURA_NO_EXISTE');
select pg_temp.afirmar('17b. No queda el ticket ni la bitácora', null,
  $$select not exists (select 1 from tickets where codigo = 'NJ-ATOM') and not exists (select 1 from bitacora where registro = 'NJ-ATOM')$$);

-- 18. v_horas_a_demanda
select pg_temp.afirmar('18a. Cliente 1 con NJ-1, NJ-5 y NJ-6 (unificado) en ese orden', null,
  $$select tickets = 3 and ticket_ids = array[pg_temp.tid('NJ-1'), pg_temp.tid('NJ-5'), pg_temp.tid('NJ-6')]
      and cliente_efectivo_nombre = 'Brickell Dental Group'
      from v_horas_a_demanda where cliente_efectivo_id = 1$$);
select pg_temp.afirmar('18b. Horas a cobrar y monto cuadran con la suma de los tickets (NJ-1 usa sus valores de cierre)', null,
  $$select h.horas_cobrar = 3 + 2 + 1 and h.monto = (select sum(valor) from v_tickets where codigo in ('NJ-1', 'NJ-5', 'NJ-6'))
      and h.monto = 195 + 130 + 65
      from v_horas_a_demanda h where h.cliente_efectivo_id = 1$$);
select pg_temp.afirmar('18c. Excluye contratos, proyectos y facturados; el cliente unificado no tiene fila propia', null,
  $$select not exists (select 1 from v_horas_a_demanda where cliente_efectivo_id = 4)
      and (select count(*) from v_horas_a_demanda) = 2
      and (select tickets from v_horas_a_demanda where cliente_efectivo_id = 2) = 1$$);

-- 19-20. HU-03.3: facturar horas a demanda (incluye un ticket de un mes cerrado, D10)
select pg_temp.probar('19a. Emitir 4001 de dic a demanda con los tres tickets, uno por línea', :B,
  $$select public.emitir_factura(null, pg_temp.fd('4001'), jsonb_build_array(
      pg_temp.lin('Ticket NJ-1', '[' || pg_temp.tid('NJ-1') || ']', '3'),
      pg_temp.lin('Ticket NJ-5', '[' || pg_temp.tid('NJ-5') || ']', '2'),
      pg_temp.lin('Ticket NJ-6', '[' || pg_temp.tid('NJ-6') || ']', '1')))$$, 'OK');
select pg_temp.afirmar('19b. Cada ticket queda vinculado a su línea y facturado', null,
  $$select count(*) = 3 and bool_and(t.estado_facturacion = 'facturado')
      and bool_and(fl.n = case t.codigo when 'NJ-1' then 1 when 'NJ-5' then 2 else 3 end)
      from v_tickets t join factura_lineas fl on fl.id = t.factura_linea_id
      join facturas f on f.id = fl.factura_id
      where f.num = 4001 and t.codigo in ('NJ-1', 'NJ-5', 'NJ-6')$$);
select pg_temp.afirmar('19c. El cliente sale de las horas a demanda', null,
  $$select not exists (select 1 from v_horas_a_demanda where cliente_efectivo_id = 1)$$);
select pg_temp.afirmar('19d. La bitácora registra 3 tickets y sin excedente', null,
  $$select exists (select 1 from bitacora where accion = 'Emitir factura' and registro = 'Factura 4001'
      and (datos ->> 'tickets')::int = 3 and datos -> 'excedente' = 'null'::jsonb)$$);
select pg_temp.afirmar('20. D10: NJ-1 es de septiembre cerrado y sus horas y valores de cierre no cambiaron', null,
  $$select horas = 3 and horas_cobrar_cierre = 3 and tarifa_cierre = 65 and costo_hora_cierre = 34.70
      and (select estado = 'cerrado' from periodos where mes = '2026-09-01')
      from tickets where codigo = 'NJ-1'$$);

-- 21. Errores de emitir con tickets
select pg_temp.probar('21a. Ticket sin facturar para las pruebas', :B,
  $$select public.registrar_horas(pg_temp.t('{"codigo":"NJ-D1","contrato_id":null}'))$$, 'OK');
select pg_temp.probar('21b. Ticket ya facturado: TICKET_YA_FACTURADO', :B,
  $$select public.emitir_factura(null, pg_temp.fd('4002'), jsonb_build_array(pg_temp.lin('X', '[' || pg_temp.tid('NJ-5') || ']')))$$, 'TICKET_YA_FACTURADO');
select pg_temp.afirmar('21c. El detail es el código del ticket', null,
  format($$select pg_temp.detalle(%L, 'select public.emitir_factura(null, pg_temp.fd(''4002''), jsonb_build_array(pg_temp.lin(''X'', ''['' || pg_temp.tid(''NJ-5'') || '']'')))') = 'NJ-5'$$, :B));
select pg_temp.probar('21d. Mismo ticket en dos líneas: TICKET_REPETIDO', :B,
  $$select public.emitir_factura(null, pg_temp.fd('4003'), jsonb_build_array(
      pg_temp.lin('A', '[' || pg_temp.tid('NJ-D1') || ']'), pg_temp.lin('B', '[' || pg_temp.tid('NJ-D1') || ']')))$$, 'TICKET_REPETIDO');
select pg_temp.probar('21e. Mismo ticket dos veces en una línea: TICKET_REPETIDO', :B,
  $$select public.emitir_factura(null, pg_temp.fd('4003'), jsonb_build_array(
      pg_temp.lin('A', '[' || pg_temp.tid('NJ-D1') || ',' || pg_temp.tid('NJ-D1') || ']')))$$, 'TICKET_REPETIDO');
select pg_temp.probar('21f. Ticket 99999: TICKET_NO_EXISTE', :B,
  $$select public.emitir_factura(null, pg_temp.fd('4004'), jsonb_build_array(pg_temp.lin('X', '[99999]')))$$, 'TICKET_NO_EXISTE');
select pg_temp.probar('21g. Ticket del cliente 2: TICKET_OTRO_CLIENTE', :B,
  $$select public.emitir_factura(null, pg_temp.fd('4005'), jsonb_build_array(pg_temp.lin('X', '[' || pg_temp.tid('NJ-SR') || ']')))$$, 'TICKET_OTRO_CLIENTE');
select pg_temp.probar('21h. Ticket de CTR-001 (bolsa): TICKET_EN_BOLSA', :B,
  $$select public.emitir_factura(null, pg_temp.fd('4006'), jsonb_build_array(pg_temp.lin('X', '[' || pg_temp.tid('NJ-48213') || ']')))$$, 'TICKET_EN_BOLSA');
select pg_temp.probar('21i. Ticket de PRY-1001 en una factura a demanda: TICKET_OTRA_REFERENCIA', :B,
  $$select public.emitir_factura(null, pg_temp.fd('4007'), jsonb_build_array(pg_temp.lin('X', '[' || pg_temp.tid('NJ-PRY') || ']')))$$, 'TICKET_OTRA_REFERENCIA');
select pg_temp.probar('21j. tickets no es un arreglo: LINEA_INVALIDA', :B,
  $$select public.emitir_factura(null, pg_temp.fd('4008'), jsonb_build_array(pg_temp.lin('X', '"x"')))$$, 'LINEA_INVALIDA');
select pg_temp.probar('21k. Un ticket que no es un entero positivo: LINEA_INVALIDA', :B,
  $$select public.emitir_factura(null, pg_temp.fd('4008'), jsonb_build_array(pg_temp.lin('X', '[-3]')))$$, 'LINEA_INVALIDA');
select pg_temp.afirmar('21l. Ninguna de esas facturas quedó creada', null,
  $$select not exists (select 1 from facturas where num between 4002 and 4008)$$);

-- 22. Atomicidad de emitir con un ticket inválido en la línea 2
select pg_temp.probar('22a. Línea 1 válida y línea 2 con un ticket inexistente', :B,
  $$select public.emitir_factura(null, pg_temp.fd('4010'), jsonb_build_array(
      pg_temp.lin('A', '[' || pg_temp.tid('NJ-D1') || ']'), pg_temp.lin('B', '[99999]')))$$, 'TICKET_NO_EXISTE');
select pg_temp.afirmar('22b. No queda la factura, sus líneas, el vínculo del ticket ni la bitácora', null,
  $$select not exists (select 1 from facturas where num = 4010)
      and (select factura_linea_id is null from tickets where codigo = 'NJ-D1')
      and not exists (select 1 from bitacora where registro = 'Factura 4010')$$);

-- 23. CP-03.3.4: anular la factura libera los tickets, también el de un mes cerrado
select pg_temp.probar('23a. Anular la factura 4001', :B, $$select public.anular_factura((select id from facturas where num = 4001), 'Error de cliente')$$, 'OK');
select pg_temp.afirmar('23b. Los 3 tickets vuelven a NULL (incluido el de septiembre) y a sin facturar', null,
  $$select count(*) = 3 and bool_and(factura_linea_id is null) and bool_and(estado_facturacion = 'sin_facturar')
      from v_tickets where codigo in ('NJ-1', 'NJ-5', 'NJ-6')$$);
select pg_temp.afirmar('23c. El cliente vuelve a las horas a demanda con 4 tickets (los 3 y NJ-D1)', null,
  $$select tickets = 4 from v_horas_a_demanda where cliente_efectivo_id = 1$$);

-- 24. v_bolsas_mes (HU-03.4): mes a mes, sin compensación
select pg_temp.afirmar('24a. CTR-001 octubre: 6 de 10 h, excedente 0', null,
  $$select incluidas = 10 and consumidas = 6 and excedente = 0 and monto = 0 and not facturado and tickets = 1
      from v_bolsas_mes where contrato_codigo = 'CTR-001' and mes = '2026-10-01'$$);
select pg_temp.afirmar('24b. CTR-001 noviembre: 13.5 h, excedente 3.50 × $70 = $245.00 sin facturar', null,
  $$select consumidas = 13.5 and excedente = 3.5 and tarifa = 70 and monto = 245.00 and not facturado
      and factura_id is null and factura_num is null and not mes_cerrado and tickets = 2
      and cliente_efectivo_nombre = 'Brickell Dental Group' and servicio_codigo = 'MI:HD:LA'
      from v_bolsas_mes where contrato_codigo = 'CTR-001' and mes = '2026-11-01'$$);
select pg_temp.afirmar('24c. Octubre y noviembre no se compensan', null,
  $$select (select sum(excedente) from v_bolsas_mes where contrato_codigo = 'CTR-001' and mes in ('2026-10-01', '2026-11-01')) = 3.5$$);
select pg_temp.afirmar('24d. CTR-005 y los demás contratos sin bolsa no aparecen', null,
  $$select not exists (select 1 from v_bolsas_mes where contrato_codigo in ('CTR-002', 'CTR-003', 'CTR-004', 'CTR-005'))$$);

-- 25-26. HU-03.4: facturar el excedente
select pg_temp.probar('25a. Emitir 4020 de dic a CTR-001, periodo de noviembre, con el excedente de noviembre', :B,
  $$select public.emitir_factura(null,
      pg_temp.fd('4020', '{"contrato_id":1,"desde":"2026-11-01","hasta":"2026-11-30","excedente":{"contrato_id":1,"mes":"2026-11"}}'),
      jsonb_build_array(pg_temp.lin('Horas excedentes — Nov 2026 (3.50 h × $70.00)', null, '3.5', '70')))$$, 'OK');
select pg_temp.afirmar('25b. Queda la fila del excedente y la bolsa pasa a facturada con el número de factura', null,
  $$select exists (select 1 from excedentes_facturados e join facturas f on f.id = e.factura_id
        where e.contrato_id = 1 and e.mes = '2026-11-01' and f.num = 4020)
      and (select facturado and factura_num = 4020 from v_bolsas_mes where contrato_codigo = 'CTR-001' and mes = '2026-11-01')$$);
select pg_temp.afirmar('25c. La bitácora registra el excedente y 0 tickets', null,
  $$select exists (select 1 from bitacora where accion = 'Emitir factura' and registro = 'Factura 4020'
      and datos -> 'excedente' = '{"contrato": "CTR-001", "mes": "2026-11"}'::jsonb and (datos ->> 'tickets')::int = 0)$$);
select pg_temp.probar('26a. Facturar otra vez el mismo excedente: EXCEDENTE_YA_FACTURADO', :B,
  $$select public.emitir_factura(null, pg_temp.fd('4021', '{"contrato_id":1,"excedente":{"contrato_id":1,"mes":"2026-11"}}'), jsonb_build_array(pg_temp.lin('X')))$$, 'EXCEDENTE_YA_FACTURADO');
select pg_temp.probar('26b. Excedente de octubre (0 h): EXCEDENTE_SIN_HORAS', :B,
  $$select public.emitir_factura(null, pg_temp.fd('4022', '{"contrato_id":1,"excedente":{"contrato_id":1,"mes":"2026-10"}}'), jsonb_build_array(pg_temp.lin('X')))$$, 'EXCEDENTE_SIN_HORAS');
select pg_temp.afirmar('26c. El detail de EXCEDENTE_SIN_HORAS es CTR-001|2026-10', null,
  format($$select pg_temp.detalle(%L, 'select public.emitir_factura(null, pg_temp.fd(''4022'', ''{"contrato_id":1,"excedente":{"contrato_id":1,"mes":"2026-10"}}''), jsonb_build_array(pg_temp.lin(''X'')))') = 'CTR-001|2026-10'$$, :B));
select pg_temp.probar('26d. Factura a CTR-005 con el excedente de CTR-001: EXCEDENTE_OTRO_CONTRATO', :B,
  $$select public.emitir_factura(null, pg_temp.fd('4023', '{"contrato_id":5,"excedente":{"contrato_id":1,"mes":"2026-11"}}'), jsonb_build_array(pg_temp.lin('X')))$$, 'EXCEDENTE_OTRO_CONTRATO');
select pg_temp.probar('26e. Excedente de un contrato sin bolsa: EXCEDENTE_SIN_BOLSA', :B,
  $$select public.emitir_factura(null, pg_temp.fd('4024', '{"contrato_id":5,"excedente":{"contrato_id":5,"mes":"2026-11"}}'), jsonb_build_array(pg_temp.lin('X')))$$, 'EXCEDENTE_SIN_BOLSA');
select pg_temp.probar('26f. Mes nov: EXCEDENTE_INVALIDO', :B,
  $$select public.emitir_factura(null, pg_temp.fd('4025', '{"contrato_id":1,"excedente":{"contrato_id":1,"mes":"nov"}}'), jsonb_build_array(pg_temp.lin('X')))$$, 'EXCEDENTE_INVALIDO');
select pg_temp.probar('26g. Excedente sin contrato: EXCEDENTE_INVALIDO', :B,
  $$select public.emitir_factura(null, pg_temp.fd('4025', '{"contrato_id":1,"excedente":{"mes":"2026-11"}}'), jsonb_build_array(pg_temp.lin('X')))$$, 'EXCEDENTE_INVALIDO');
select pg_temp.probar('26h. Excedente que no es un objeto: EXCEDENTE_INVALIDO', :B,
  $$select public.emitir_factura(null, pg_temp.fd('4025', '{"contrato_id":1,"excedente":"x"}'), jsonb_build_array(pg_temp.lin('X')))$$, 'EXCEDENTE_INVALIDO');
select pg_temp.afirmar('26i. Ninguna de esas facturas quedó creada y el excedente sigue siendo uno solo', null,
  $$select not exists (select 1 from facturas where num between 4021 and 4025)
      and (select count(*) from excedentes_facturados) = 1$$);

-- 27-29. D15 (H-F1): el vínculo del excedente cuenta en el mes de la factura
set sifi.migracion = 'on';
update periodos set estado = 'cerrado', cerrado_en = now(), justificacion = 'Humo' where mes = '2026-10-01';
update periodos set estado = 'cerrado', cerrado_en = now(), justificacion = 'Humo' where mes = '2026-11-01';
reset sifi.migracion;
select pg_temp.probar('27a. Con octubre y noviembre cerrados, anular la factura 4020 (de diciembre)', :B,
  $$select public.anular_factura((select id from facturas where num = 4020), 'Corrección de excedente')$$, 'OK');
select pg_temp.afirmar('27b. El excedente de noviembre se borró aunque noviembre esté cerrado', null,
  $$select not exists (select 1 from excedentes_facturados) and (select not facturado from v_bolsas_mes where contrato_codigo = 'CTR-001' and mes = '2026-11-01')$$);
select pg_temp.probar('28a. Con noviembre cerrado, emitir en diciembre el excedente de noviembre', :B,
  $$select public.emitir_factura(null,
      pg_temp.fd('4030', '{"contrato_id":1,"desde":"2026-11-01","hasta":"2026-11-30","excedente":{"contrato_id":1,"mes":"2026-11"}}'),
      jsonb_build_array(pg_temp.lin('Horas excedentes — Nov 2026', null, '3.5', '70')))$$, 'OK');
select pg_temp.afirmar('28b. La bolsa de noviembre cerrado figura facturada con la 4030', null,
  $$select facturado and mes_cerrado and factura_num = 4030 from v_bolsas_mes where contrato_codigo = 'CTR-001' and mes = '2026-11-01'$$);
select pg_temp.probar('29. Insertar a mano un excedente de una factura de septiembre cerrado: MES_CERRADO', null,
  $$insert into excedentes_facturados (contrato_id, mes, factura_id) values (1, '2026-10-01', (select id from facturas where num = 3870))$$, 'MES_CERRADO');

-- 30. Interacción con EP-01: sin tickets ni excedente, emitir_factura se comporta como en la 003
insert into memo select 'vinculados', count(*) from tickets where factura_linea_id is not null;
select pg_temp.probar('30a. Emitir una factura recurrente sin tickets ni excedente', :B,
  $$select public.emitir_factura(null, pg_temp.fd('4040', '{"contrato_id":1}'), jsonb_build_array(pg_temp.lin('Managed Services', null, '1', '1850')))$$, 'OK');
select pg_temp.afirmar('30b. Mismo detalle de bitácora que la 003 y ningún ticket ni excedente tocado', null,
  $$select exists (select 1 from bitacora where accion = 'Emitir factura' and registro = 'Factura 4040'
        and detalle = 'Brickell Dental Group · $1,850.00' and (datos ->> 'segmento') = 'recurrente')
      and (select count(*) from tickets where factura_linea_id is not null) = (select v from memo where k = 'vinculados')
      and (select count(*) from excedentes_facturados) = 1$$);
select pg_temp.probar('30c. tickets nulo, vacío o ausente en la línea se ignora', :B,
  $$select public.emitir_factura(null, pg_temp.fd('4041'), jsonb_build_array(
      pg_temp.lin('A', 'null'), pg_temp.lin('B', '[]'), pg_temp.lin('C')))$$, 'OK');
select pg_temp.probar('30d. excedente nulo se ignora', :B,
  $$select public.emitir_factura(null, pg_temp.fd('4042', '{"excedente":null}'), jsonb_build_array(pg_temp.lin('A')))$$, 'OK');

-- 31. v_tickets_listado
select pg_temp.afirmar('31a. NJ-L1: línea de factura, factura, técnico y registrador', null,
  $$select linea_factura = '3886-1' and factura_num = 3886 and factura_estado = 'emitida' and linea_n = 1
      and tecnico_nombre = 'Carlos Medina' and tecnico_codigo = 'T01' and tecnico_puesto = 'Soporte'
      and registrado_por_nombre = 'Analista' and creado_en is not null and estado_facturacion = 'facturado'
      from v_tickets_listado where codigo = 'NJ-L1'$$);
select pg_temp.afirmar('31b. NJ-6: el cliente unificado se resuelve a su destino y es a demanda', null,
  $$select cliente_id = 4 and cliente_efectivo_id = 1 and cliente_efectivo_nombre = 'Brickell Dental Group'
      and cliente_nombre = 'Brickell Dental (duplicado)' and referencia is null and segmento = 'a_demanda'
      and linea_factura is null and factura_num is null
      from v_tickets_listado where codigo = 'NJ-6'$$);
select pg_temp.afirmar('31c. NJ-48213: referencia, segmento, línea de servicio y margen', null,
  $$select referencia = 'CTR-001' and contrato_codigo = 'CTR-001' and segmento = 'recurrente' and linea_servicio = 'MI'
      and linea_nombre_corto is not null and margen = valor - costo and margen = 367.50 - 182.18
      and not subcontratado and en_bolsa and not mes_cerrado
      from v_tickets_listado where codigo = 'NJ-48213'$$);
select pg_temp.afirmar('31d. NJ-PRY es de proyecto; NJ-T02 es subcontratado', null,
  $$select (select referencia = 'PRY-1001' and segmento = 'proyecto' and proyecto_codigo = 'PRY-1001' from v_tickets_listado where codigo = 'NJ-PRY')
      and (select subcontratado and costo = 0 and margen = valor from v_tickets_listado where codigo = 'NJ-T02')$$);
select pg_temp.afirmar('31e. NJ-1 es de septiembre cerrado y conserva su valor congelado', null,
  $$select mes_cerrado and horas_cobrar = 3 and tarifa = 65 and valor = 195 from v_tickets_listado where codigo = 'NJ-1'$$);
select pg_temp.afirmar('31f. Una fila por ticket', null,
  $$select (select count(*) from v_tickets_listado) = (select count(*) from tickets)$$);
select pg_temp.afirmar('31g. Los usuarios sin rol activo no ven filas', :I,
  $$select (select count(*) from v_tickets_listado) = 0 and (select count(*) from v_horas_a_demanda) = 0 and (select count(*) from v_bolsas_mes) = 0$$);
select pg_temp.afirmar('31h. Una factura con tickets vinculados muestra su mano de obra (v_facturas ya la suma)', null,
  $$select mano_obra = 34.70 from v_facturas where num = 3886$$);

-- 32. Permisos
select pg_temp.probar('32a. Anon no ejecuta registrar_horas', null, $$set local role anon; select public.registrar_horas('{}'::jsonb)$$, 'permission denied');
select pg_temp.probar('32b. Anon no lee v_tickets_listado', null, $$set local role anon; select 1 from v_tickets_listado$$, 'permission denied');
select pg_temp.probar('32c. Anon no lee v_horas_a_demanda', null, $$set local role anon; select 1 from v_horas_a_demanda$$, 'permission denied');
select pg_temp.probar('32d. Anon no lee v_bolsas_mes', null, $$set local role anon; select 1 from v_bolsas_mes$$, 'permission denied');
select pg_temp.probar('32e. Anon no ejecuta emitir_factura', null, $$set local role anon; select public.emitir_factura(null, '{}'::jsonb, '[]'::jsonb)$$, 'permission denied');
select pg_temp.probar('32f. Authenticated no inserta directo en tickets', :B,
  $$insert into tickets (codigo, fecha, origen, tecnico_id, cliente_id, servicio_codigo, horas) values ('X1', '2026-12-01', 'ninjaone', 1, 1, 'MI:HD:LA', 1)$$, 'permission denied');
select pg_temp.probar('32g. Authenticated no actualiza tickets', :B, $$update tickets set horas = 1$$, 'permission denied');
select pg_temp.probar('32h. Authenticated no borra tickets', :B, $$delete from tickets$$, 'permission denied');
select pg_temp.probar('32i. Authenticated no escribe en excedentes_facturados', :B, $$delete from excedentes_facturados$$, 'permission denied');
select pg_temp.probar('32j. Authenticated no inserta en excedentes_facturados', :B,
  $$insert into excedentes_facturados (contrato_id, mes, factura_id) values (1, '2026-12-01', 1)$$, 'permission denied');
select pg_temp.probar('32k. Authenticated no ejecuta interno.texto_horas', :B, $$select interno.texto_horas(1)$$, 'permission denied');
select pg_temp.probar('32l. Authenticated no ejecuta interno.leer_ticket_datos', :B, $$select * from interno.leer_ticket_datos('{}'::jsonb)$$, 'permission denied');

-- 33. search_path de las funciones nuevas o reemplazadas
select pg_temp.afirmar('33a. Las 5 funciones nuevas o reemplazadas tienen search_path vacío', null,
  $$select count(*) = 5 and bool_and('search_path=""' = any (coalesce(p.proconfig, '{}')))
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where (n.nspname = 'public' and p.proname in ('registrar_horas', 'emitir_factura'))
        or (n.nspname = 'interno' and p.proname in ('texto_horas', 'leer_ticket_datos', 'exigir_mes_abierto'))$$);
select pg_temp.afirmar('33b. Toda función security definer tiene search_path vacío', null,
  $$select not exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where p.prosecdef and n.nspname in ('public', 'interno')
         and not ('search_path=""' = any (coalesce(p.proconfig, '{}'))))$$);
select pg_temp.afirmar('33c. Los triggers de mes cerrado siguen siendo los 5 originales y usan la misma función', null,
  $$select count(*) = 5 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
     where p.proname = 'exigir_mes_abierto' and not t.tgisinternal$$);
select pg_temp.afirmar('33d. La 005 no tocó tablas: tickets y excedentes_facturados conservan sus columnas', null,
  $$select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'tickets') = 20
      and (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'excedentes_facturados') = 3$$);

\o
\pset footer off
select n, case when ok then '✅' else '❌' end as r, caso, case when ok then '' else obtenido end as detalle from resultados order by n;
select count(*) filter (where ok) || ' de ' || count(*) || ' ✅' as resumen from resultados;
