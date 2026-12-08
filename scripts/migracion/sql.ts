/*
 * Generador del SQL de carga: un solo archivo transaccional que se aplica con psql.
 * Nada se interpola sin escapar: todo texto pasa por `literal`, todo número por `numero` o `entero`.
 * La variante «ensayo» es idéntica a la de carga pero termina en rollback.
 */
import type { Control } from './controles.ts'
import type { Destino, EgresoDestino } from './transformar.ts'

export type VarianteSql = 'carga' | 'ensayo'

/** Filas por INSERT. */
export const FILAS_POR_BLOQUE = 500

const JUSTIFICACION_CIERRE = 'Migración QuickBooks (EP-10)'
const SQL_SEPARADOR = '\n'

/** Texto SQL entre comillas simples con la comilla duplicada (`standard_conforming_strings` activo); null → `null`. */
export function literal(texto: string | null | undefined): string {
  if (texto === null || texto === undefined) return 'null'
  if (texto.includes('\0')) throw new Error('Un texto de la fuente contiene un carácter nulo (NUL): no se puede escribir en SQL.')
  return `'${texto.replace(/'/g, "''")}'`
}

/** Número decimal con 2 decimales; null → `null`. Rechaza valores no finitos. */
export function numero(valor: number | null): string {
  if (valor === null) return 'null'
  if (!Number.isFinite(valor)) throw new Error(`Número no válido para SQL: ${valor}`)
  return valor.toFixed(2)
}

/** Entero; null → `null`. */
export function entero(valor: number | null): string {
  if (valor === null) return 'null'
  if (!Number.isInteger(valor)) throw new Error(`Entero no válido para SQL: ${valor}`)
  return String(valor)
}

function logico(valor: boolean): string {
  return valor ? 'true' : 'false'
}

function listaDe<T>(filas: T[], tamano: number = FILAS_POR_BLOQUE): T[][] {
  const bloques: T[][] = []
  for (let i = 0; i < filas.length; i += tamano) bloques.push(filas.slice(i, i + tamano))
  return bloques
}

function valores(filas: string[][]): string {
  return filas.map((f) => `  (${f.join(', ')})`).join(',\n')
}

function arregloTexto(textos: string[]): string {
  return textos.length === 0 ? 'array[]::text[]' : `array[${textos.map(literal).join(', ')}]::text[]`
}

function arregloEnteros(numeros: number[], tipo: 'bigint' | 'integer'): string {
  return numeros.length === 0 ? `array[]::${tipo}[]` : `array[${numeros.map(entero).join(', ')}]::${tipo}[]`
}

// ---------------------------------------------------------------------------
// Pasos del script
// ---------------------------------------------------------------------------

/** Paso 0: comprobaciones previas. Aborta sin escribir nada si ya hay histórico o si algo choca. */
function pasoComprobaciones(d: Destino): string {
  const primerMes = d.mesesACerrar[0]
  const ultimoMes = d.mesesACerrar[d.mesesACerrar.length - 1]
  const condicionPeriodos =
    primerMes && ultimoMes ? `exists (select 1 from public.periodos where estado = 'cerrado' and mes between ${literal(primerMes)}::date and ${literal(ultimoMes)}::date)` : 'false'
  return `-- 0. Comprobaciones previas: si algo falla, no se escribe nada.
-- 0a. La migración 010 (proveedores, HU-06.4) debe estar aplicada: el orden en remoto es 009, 010 y esta carga (D-3).
do $mig$
begin
  if to_regclass('public.proveedores') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'egresos' and column_name = 'proveedor_id') then
    raise exception 'FALTA_MIGRACION_010' using errcode = 'P0001',
      detail = 'Aplique la migración 010 (proveedores) antes de cargar el histórico.';
  end if;
end
$mig$;
-- 0b. Ambiente limpio y sin choques.
do $mig$
begin
  if exists (select 1 from public.parametros where migrado_hasta is not null)
     or exists (select 1 from public.facturas where origen = 'historico')
     or exists (select 1 from public.egresos where origen = 'historico')
     or exists (select 1 from public.migracion_controles) then
    raise exception 'YA_MIGRADO' using errcode = 'P0001',
      detail = 'El histórico ya está migrado: ejecute revertir.sql antes de volver a cargar.';
  end if;
  if ${condicionPeriodos} then
    raise exception 'PERIODO_CERRADO_EN_RANGO' using errcode = 'P0001',
      detail = 'Hay periodos cerrados dentro del rango que se va a cerrar.';
  end if;
  if exists (select 1 from public.contratos where id = any (${arregloEnteros(d.contratos.map((c) => c.id), 'bigint')}))
     or exists (select 1 from public.proyectos where id = any (${arregloEnteros(d.proyectos.map((p) => p.id), 'bigint')}))
     or exists (select 1 from public.facturas where num = any (${arregloEnteros(d.facturas.map((f) => f.num), 'integer')})) then
    raise exception 'CHOQUE_DE_IDS' using errcode = 'P0001',
      detail = 'Ya existen contratos, proyectos o facturas con los mismos identificadores.';
  end if;
  if exists (select 1 from public.servicios where codigo = any (${arregloTexto(d.servicios.map((s) => s.codigo))}))
     or exists (select 1 from public.categorias_gasto where subcategoria = any (${arregloTexto(d.categorias.map((c) => c.subcategoria))}))
     or exists (select 1 from public.clientes where nombre_norm = any (array(select interno.normalizar(n) from unnest(${arregloTexto(d.clientes.map((c) => c.nombre))}) as n))) then
    raise exception 'CHOQUE_DE_MAESTROS' using errcode = 'P0001',
      detail = 'Ya existen servicios, subcategorías o clientes con los mismos nombres: el ambiente no está limpio.';
  end if;
end
$mig$;`
}

function pasoServicios(d: Destino): string {
  return listaDe(d.servicios)
    .map(
      (bloque) => `insert into public.servicios (codigo, nombre, unidad, precio_ref, notas, migrado) values
${valores(bloque.map((s) => [literal(s.codigo), literal(s.nombre), literal(s.unidad), numero(s.precioRef), literal(s.notas), 'true']))};`,
    )
    .join(SQL_SEPARADOR)
}

function pasoCategorias(d: Destino): string {
  return listaDe(d.categorias)
    .map(
      (bloque) => `insert into public.categorias_gasto (categoria, subcategoria, naturaleza, grupo, migrado) values
${valores(bloque.map((c) => [literal(c.categoria), literal(c.subcategoria), literal(c.naturaleza), literal(c.grupo), 'true']))};`,
    )
    .join(SQL_SEPARADOR)
}

/** Un proveedor por nombre normalizado. Si ya existe (creado en la app o por el relleno de la 010) se reutiliza: no se marca migrado ni se borra al revertir. */
function pasoProveedores(d: Destino): string {
  if (d.proveedores.length === 0) return '-- (sin proveedores)'
  return listaDe(d.proveedores)
    .map(
      (bloque) => `insert into public.proveedores (nombre, activo, migrado) values
${valores(bloque.map((p) => [literal(p.nombre), logico(p.activo), 'true']))}
on conflict on constraint proveedores_nombre_unico do nothing;`,
    )
    .join(SQL_SEPARADOR)
}

function pasoClientes(d: Destino): string {
  const insertar = listaDe(d.clientes).map(
    (bloque) => `insert into public.clientes (nombre, tipo, industria, contacto, notas, migrado) values
${valores(bloque.map((c) => [literal(c.nombre), literal(c.tipo), literal(c.industria), literal(c.contacto), literal(c.notas), 'true']))};`,
  )
  const conAlias = d.clientes.filter((c) => c.alias !== null)
  const alias = listaDe(conAlias).map(
    (bloque) => `insert into public.cliente_alias (cliente_id, alias)
select c.id, v.alias
from (values
${valores(bloque.map((c) => [literal(c.nombre), literal(c.alias)]))}
) as v(nombre, alias)
join public.clientes c on c.nombre_norm = interno.normalizar(v.nombre);`,
  )
  return [...insertar, ...alias].join(SQL_SEPARADOR)
}

function pasoTecnicos(d: Destino): string {
  return listaDe(d.tecnicos)
    .map(
      (bloque) => `insert into public.tecnicos (nombre, puesto, tipo, pago, cargas_pct, otros, horas_productivas, notas, migrado) values
${valores(bloque.map((t) => [literal(t.nombre), literal(t.puesto), literal(t.tipo), numero(t.pago), numero(t.cargasPct), numero(t.otros), numero(t.horasProductivas), literal(t.notas), 'true']))};`,
    )
    .join(SQL_SEPARADOR)
}

function pasoContratos(d: Destino): string {
  if (d.contratos.length === 0) return '-- (sin contratos)'
  const insertar = listaDe(d.contratos).map(
    (bloque) => `insert into public.contratos (id, cliente_id, servicio_codigo, inicio, fin, fee, horas_incluidas, tarifa_extra, notas, migrado)
overriding system value
select v.id::bigint, c.id, v.servicio, v.inicio::date, v.fin::date, v.fee::numeric, v.horas::numeric, v.tarifa::numeric, v.notas, true
from (values
${valores(bloque.map((c) => [entero(c.id), literal(c.cliente), literal(c.servicio), literal(c.inicio), literal(c.fin), numero(c.fee), numero(c.horasIncluidas), numero(c.tarifaExtra), literal(c.notas)]))}
) as v(id, cliente, servicio, inicio, fin, fee, horas, tarifa, notas)
join public.clientes c on c.nombre_norm = interno.normalizar(v.cliente);`,
  )
  return [...insertar, `select setval(pg_get_serial_sequence('public.contratos', 'id'), (select max(id) from public.contratos));`].join(SQL_SEPARADOR)
}

function pasoProyectos(d: Destino): string {
  if (d.proyectos.length === 0) return '-- (sin proyectos)'
  const insertar = listaDe(d.proyectos).map(
    (bloque) => `insert into public.proyectos (id, cliente_id, nombre, inicio, fin, venta_presup, costo_presup, estado, migrado)
overriding system value
select v.id::bigint, c.id, v.nombre, v.inicio::date, v.fin::date, v.venta::numeric, v.costo::numeric, v.estado, true
from (values
${valores(bloque.map((p) => [entero(p.id), literal(p.cliente), literal(p.nombre), literal(p.inicio), literal(p.fin), numero(p.ventaPresup), numero(p.costoPresup), literal(p.estado)]))}
) as v(id, cliente, nombre, inicio, fin, venta, costo, estado)
join public.clientes c on c.nombre_norm = interno.normalizar(v.cliente);`,
  )
  return [...insertar, `select setval(pg_get_serial_sequence('public.proyectos', 'id'), (select max(id) from public.proyectos));`].join(SQL_SEPARADOR)
}

function pasoFacturas(d: Destino): string {
  const facturas = listaDe(d.facturas).map(
    (bloque) => `insert into public.facturas (num, fecha, cliente_id, contrato_id, proyecto_id, desde, hasta, estado, origen, emitida_en)
select v.num::integer, v.fecha::date, c.id, v.contrato::bigint, v.proyecto::bigint, v.desde::date, v.hasta::date, 'emitida', 'historico',
       (v.fecha::date + time '12:00') at time zone 'America/New_York'
from (values
${valores(bloque.map((f) => [entero(f.num), literal(f.fecha), literal(f.cliente), entero(f.contratoId), entero(f.proyectoId), literal(f.desde), literal(f.hasta)]))}
) as v(num, fecha, cliente, contrato, proyecto, desde, hasta)
join public.clientes c on c.nombre_norm = interno.normalizar(v.cliente)
order by v.num;`,
  )
  const lineas = listaDe(d.facturas.flatMap((f) => f.lineas.map((l) => ({ num: f.num, ...l })))).map(
    (bloque) => `insert into public.factura_lineas (factura_id, n, servicio_codigo, descripcion, cantidad, precio)
select f.id, v.n::smallint, v.servicio, v.descripcion, v.cantidad::numeric, v.precio::numeric
from (values
${valores(bloque.map((l) => [entero(l.num), entero(l.n), literal(l.servicio), literal(l.descripcion), numero(l.cantidad), numero(l.precio)]))}
) as v(num, n, servicio, descripcion, cantidad, precio)
join public.facturas f on f.num = v.num::integer;`,
  )
  return [...facturas, ...lineas].join(SQL_SEPARADOR)
}

function filaEgreso(e: EgresoDestino): string[] {
  return [
    entero(e.pos),
    literal(e.fecha),
    literal(e.proveedor),
    literal(e.descripcion),
    numero(e.monto),
    logico(e.devolucion),
    literal(e.subcategoria),
    entero(e.facturaNum),
    entero(e.facturaLinea),
    literal(e.cliente),
    entero(e.contratoId),
    entero(e.proyectoId),
    literal(e.estado),
    literal(e.motivoRechazo),
    literal(e.metodoPago),
    literal(e.qboRef),
    literal(e.qboClase),
    literal(e.qboAprobacion),
    literal(e.clienteOrigen),
    literal(e.observacion),
    literal(e.naturalezaCierre),
    literal(e.grupoCierre),
  ]
}

/** Egresos en orden de fecha y fila: los códigos E-00001… salen reproducibles. Incluye los `_cierre` de los meses que se cerrarán. */
function pasoEgresos(d: Destino): string {
  const insertar = listaDe(d.egresos).map(
    (bloque) => `insert into public.egresos (fecha, proveedor, proveedor_id, descripcion, monto, devolucion, subcategoria_id, factura_linea_id, cliente_id, contrato_id, proyecto_id,
                            estado, motivo_rechazo, origen, metodo_pago, qbo_ref, qbo_clase, qbo_aprobacion, cliente_origen, observacion,
                            naturaleza_cierre, grupo_cierre)
select v.fecha::date, v.proveedor, pv.id, v.descripcion, v.monto::numeric, v.devolucion::boolean, sc.id, fl.id, c.id, v.contrato::bigint, v.proyecto::bigint,
       v.estado, v.motivo, 'historico', v.metodo, v.qbo_ref, v.qbo_clase, v.qbo_aprobacion, v.cliente_origen, v.observacion,
       v.naturaleza_cierre, v.grupo_cierre
from (values
${valores(bloque.map(filaEgreso))}
) as v(pos, fecha, proveedor, descripcion, monto, devolucion, subcategoria, factura_num, factura_linea, cliente, contrato, proyecto,
       estado, motivo, metodo, qbo_ref, qbo_clase, qbo_aprobacion, cliente_origen, observacion, naturaleza_cierre, grupo_cierre)
join public.categorias_gasto sc on sc.subcategoria = v.subcategoria
join public.proveedores pv on pv.nombre_norm = interno.normalizar(v.proveedor)
left join public.clientes c on c.nombre_norm = interno.normalizar(v.cliente)
left join (public.factura_lineas fl join public.facturas f on f.id = fl.factura_id)
  on f.num = v.factura_num::integer and fl.n = v.factura_linea::smallint
order by v.pos;`,
  )
  const conLinea = d.egresos.filter((e) => e.facturaNum !== null).length
  const conCliente = d.egresos.filter((e) => e.cliente !== null).length
  const conContrato = d.egresos.filter((e) => e.contratoId !== null).length
  const conProyecto = d.egresos.filter((e) => e.proyectoId !== null).length
  const verificacion = `-- Comprobaciones internas: los códigos siguen el orden de carga y no se perdió ningún vínculo.
do $mig$
begin
  if exists (select 1 from (select fecha, lag(fecha) over (order by id) as previa from public.egresos where origen = 'historico') t where t.fecha < t.previa) then
    raise exception 'ORDEN_EGRESOS' using errcode = 'P0001', detail = 'Los códigos de egreso no siguen el orden de fecha de la carga.';
  end if;
  if (select count(*) filter (where factura_linea_id is not null) from public.egresos where origen = 'historico') <> ${conLinea}
     or (select count(*) filter (where cliente_id is not null) from public.egresos where origen = 'historico') <> ${conCliente}
     or (select count(*) filter (where contrato_id is not null) from public.egresos where origen = 'historico') <> ${conContrato}
     or (select count(*) filter (where proyecto_id is not null) from public.egresos where origen = 'historico') <> ${conProyecto} then
    raise exception 'VINCULOS_PERDIDOS' using errcode = 'P0001', detail = 'Algún egreso quedó sin su vínculo (línea, cliente, contrato o proyecto).';
  end if;
  if (select count(*) from public.egresos where origen = 'historico') <> ${d.egresos.length}
     or (select count(distinct proveedor_id) from public.egresos where origen = 'historico') <> ${d.proveedores.length} then
    raise exception 'PROVEEDORES_PERDIDOS' using errcode = 'P0001', detail = 'Algún egreso quedó sin proveedor o los proveedores enlazados no son los esperados.';
  end if;
end
$mig$;`
  return [...insertar, verificacion].join(SQL_SEPARADOR)
}

function pasoControles(controles: Control[]): string {
  return listaDe(controles)
    .map(
      (bloque) => `insert into public.migracion_controles (clave, orden, grupo, descripcion, tipo, valor_fuente, bloqueante, nota) values
${valores(bloque.map((c) => [literal(c.clave), entero(c.orden), literal(c.grupo), literal(c.descripcion), literal(c.tipo), numero(c.valorFuente), logico(c.bloqueante), literal(c.nota)]))};`,
    )
    .join(SQL_SEPARADOR)
}

function pasoBitacora(d: Destino): string {
  const rechazados = d.decisionesD14.filter((x) => x.decision === 'rechazado').length
  const resumen = {
    archivo: d.meta.nombreArchivo,
    sha256: d.meta.sha256,
    facturas: d.facturas.length,
    lineas: d.facturas.reduce((s, f) => s + f.lineas.length, 0),
    egresos: d.egresos.length,
    clientes: d.clientes.length,
    contratos: d.contratos.length,
    proyectos: d.proyectos.length,
    servicios: d.servicios.length,
    categorias: d.categorias.length,
    proveedores: d.proveedores.length,
    tecnicos: d.tecnicos.length,
    decisiones_d14: d.decisionesD14.length,
    rechazados_d14: rechazados,
    meses_cerrados: d.mesesACerrar.length,
  }
  const resumenTexto = `${d.facturas.length} facturas, ${d.egresos.length} egresos, ${d.mesesACerrar.length} meses cerrados`
  const cabecera = `select interno.registrar('Migrar histórico', 'migracion', 'EP-10', ${literal(`Archivo ${d.meta.nombreArchivo} (sha256 ${d.meta.sha256}): ${resumenTexto}`)}, ${literal(JSON.stringify(resumen))}::jsonb);`
  const decisiones = listaDe(d.decisionesD14).map(
    (bloque) => `select interno.registrar('Decidir egreso migrado (D14)', 'egresos', e.codigo,
         case when v.decision = 'rechazado' then 'Rechazado: ' || v.motivo else 'Aprobado' end,
         jsonb_build_object('decision', v.decision, 'motivo', v.motivo, 'decidido_por', v.decidido_por, 'fila_excel', v.fila))
from (values
${valores(bloque.map((x) => [entero(x.pos), entero(x.fila), literal(x.decision), literal(x.motivo), literal(x.decididoPor)]))}
) as v(pos, fila, decision, motivo, decidido_por)
join (select codigo, row_number() over (order by id) as pos from public.egresos where origen = 'historico') e on e.pos = v.pos::bigint
order by v.pos;`,
  )
  return [cabecera, ...decisiones].join(SQL_SEPARADOR)
}

/** Pasos 11 y 12: `migrado_hasta` y los periodos cerrados en orden ascendente, cada uno con su «Cerrar mes». */
function pasoCierre(d: Destino): string {
  const ultimo = d.mesesACerrar[d.mesesACerrar.length - 1]
  const partes: string[] = []
  if (ultimo) partes.push(`update public.parametros set migrado_hasta = ${literal(ultimo)}::date where id = 1;`)
  for (const mes of d.mesesACerrar) {
    partes.push(`insert into public.periodos (mes, estado, cerrado_en, cerrado_por, justificacion) values (${literal(mes)}::date, 'cerrado', now(), null, ${literal(JUSTIFICACION_CIERRE)});`)
    partes.push(
      `select interno.registrar('Cerrar mes', 'periodos', interno.nombre_mes(${literal(mes)}::date), 'Migración del histórico (EP-10)', jsonb_build_object('mes', ${literal(mes.slice(0, 7))}, 'migracion', true));`,
    )
  }
  return partes.join(SQL_SEPARADOR)
}

/** Genera el SQL completo. El resultado es determinista: mismos datos, mismo texto. */
export function generarSql(destino: Destino, variante: VarianteSql): string {
  const titulo = variante === 'carga' ? 'CARGA' : 'ENSAYO (termina en rollback)'
  const secciones = [
    `-- =============================================================================
-- Migración del histórico (EP-10) · ${titulo}
-- Archivo de origen: ${destino.meta.nombreArchivo.replace(/[\r\n]/g, ' ')}
-- sha256: ${destino.meta.sha256}
-- Rango: desde ${destino.meta.rangoDesde}; cierre hasta ${destino.meta.cerrarHasta}
-- Contenido: ${destino.facturas.length} facturas, ${destino.egresos.length} egresos, ${destino.clientes.length} clientes.
-- Se aplica con psql, conexión directa o session pooler (nunca el transaction pooler):
--   psql "$SIFI_DB_URL" -v ON_ERROR_STOP=1 -f <este archivo>
-- Una sola transacción: si algo falla o el cuadre no da 0, no queda nada cargado.
-- =============================================================================
\\set ON_ERROR_STOP on
set standard_conforming_strings = on;
begin;
set local statement_timeout = 0;
set local sifi.migracion = 'on';`,
    pasoComprobaciones(destino),
    `-- 1. servicios\n${pasoServicios(destino)}`,
    `-- 2. categorias_gasto\n${pasoCategorias(destino)}`,
    `-- 2b. proveedores (uno por nombre normalizado; «Sin proveedor» desactivado; los existentes se reutilizan)\n${pasoProveedores(destino)}`,
    `-- 3. clientes (y el alias de los nombres unificados, D31)\n${pasoClientes(destino)}`,
    `-- 4. tecnicos\n${pasoTecnicos(destino)}`,
    `-- 5. contratos (con su id del Excel; luego se ajusta la secuencia)\n${pasoContratos(destino)}`,
    `-- 6. proyectos (con su id del Excel; luego se ajusta la secuencia)\n${pasoProyectos(destino)}`,
    `-- 7. facturas y líneas\n${pasoFacturas(destino)}`,
    `-- 8. egresos (con los _cierre de los meses que se cerrarán)\n${pasoEgresos(destino)}`,
    `-- 9. valores de control de la fuente\n${pasoControles(destino.controles)}`,
    `-- 10. bitácora de la migración\n${pasoBitacora(destino)}`,
    `-- 11 y 12. migrado_hasta y cierre de los meses migrados (al final, para que el trigger de mes cerrado no estorbe)\n${pasoCierre(destino)}`,
    `-- 13. verificación del cuadre: CUADRE_FALLIDO deshace todo\nselect interno.verificar_cuadre();`,
    `-- 14. cuadre completo (queda en la salida de psql)\nselect clave, descripcion, valor_fuente, valor_sistema, diferencia, estado, bloqueante from interno.cuadre_migracion() order by orden;`,
    variante === 'carga' ? 'commit;' : 'rollback;',
  ]
  return `${secciones.join('\n\n')}\n`
}
