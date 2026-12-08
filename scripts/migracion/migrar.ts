/*
 * CLI de la migración del histórico (EP-10).
 *
 *   node scripts/migracion/migrar.ts validar       --excel <ruta> [--salida <dir>] [--d14 <csv>] [--d14-todos aprobado|rechazado] [--correcciones <csv>] [--cerrar-hasta 2026-09]
 *   node scripts/migracion/migrar.ts plantilla-d14 --excel <ruta> [--salida <dir>] [--correcciones <csv>]
 *   node scripts/migracion/migrar.ts generar       --excel <ruta> [--salida <dir>] [--d14 <csv>] [--d14-todos aprobado|rechazado] [--correcciones <csv>] [--cerrar-hasta 2026-09]
 *   node scripts/migracion/migrar.ts generar-maestros --excel <ruta> [--salida <dir>] [--correcciones <csv>]
 *   node scripts/migracion/migrar.ts generar-muestra
 *
 * La ruta del Excel también puede venir de la variable de entorno SIFI_MIGRACION_EXCEL.
 * Si no se indica --d14 ni --d14-todos y existe `revision-d14.csv` en la carpeta de salida, se usa ese archivo.
 * Las salidas llevan datos de clientes: nunca se escriben dentro del repositorio (solo `generar-muestra`, con datos sintéticos).
 * Ningún comando toca la base de datos: el SQL generado se aplica a mano con psql (ver README.md).
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { calcularControles } from './controles.ts'
import {
  ARCHIVO_D14,
  aplicarCorrecciones,
  decidirEnBloque,
  generarPlantillaD14,
  validarD14,
  type DecisionD14,
  type ResultadoD14,
} from './decisiones.ts'
import { leerFuente, type Fuente } from './fuente.ts'
import type { Hallazgo } from './hallazgos.ts'
import { generarSqlMuestra, generarSqlMuestraMaestros, RUTA_MUESTRA_EN_REPO, RUTA_MUESTRA_MAESTROS_EN_REPO } from './muestra.ts'
import { informeJson, informeMarkdown } from './reporte.ts'
import { generarSql, generarSqlMaestros } from './sql.ts'
import { transformar, transformarMaestros } from './transformar.ts'
import { CODIGO_D14_PENDIENTE, OPCIONES_POR_DEFECTO, separarHallazgos, validarFuente, type ResultadoValidacion } from './validar.ts'
import type { Control } from './controles.ts'

const RAIZ_REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const CARPETA_SALIDA_POR_DEFECTO = 'salida-migracion'
const NODE_MINIMO = [22, 18] as const
const COMANDOS = 'validar, plantilla-d14, generar, generar-maestros o generar-muestra'

interface Argumentos {
  comando: string
  excel: string
  salida: string
  d14: string | null
  d14Todos: DecisionD14 | null
  correcciones: string | null
  cerrarHasta: string
}

class ErrorDeUso extends Error {}

function comprobarVersionDeNode(): void {
  const [mayor = 0, menor = 0] = process.versions.node.split('.').map(Number)
  if (mayor < NODE_MINIMO[0] || (mayor === NODE_MINIMO[0] && menor < NODE_MINIMO[1])) {
    throw new ErrorDeUso(`Se necesita Node ${NODE_MINIMO.join('.')} o superior (hay ${process.versions.node}).`)
  }
}

/** Una ruta está dentro del repositorio si no escapa de su raíz. */
export function estaDentroDelRepo(ruta: string, raiz: string = RAIZ_REPO): boolean {
  const relativa = relative(raiz, resolve(ruta))
  return relativa === '' || !(relativa.startsWith('..') || isAbsolute(relativa))
}

function leerArgumentos(argv: string[]): Argumentos {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      excel: { type: 'string' },
      salida: { type: 'string' },
      d14: { type: 'string' },
      'd14-todos': { type: 'string' },
      correcciones: { type: 'string' },
      'cerrar-hasta': { type: 'string' },
    },
  })
  const comando = positionals[0]
  if (!comando) throw new ErrorDeUso(`Falta el comando: ${COMANDOS}.`)
  // `generar-muestra` no lee el Excel: genera el SQL de prueba desde datos sintéticos y escribe dentro del repositorio.
  if (comando === 'generar-muestra') {
    return { comando, excel: '', salida: '', d14: null, d14Todos: null, correcciones: null, cerrarHasta: OPCIONES_POR_DEFECTO.cerrarHasta }
  }
  const excel = values.excel ?? process.env['SIFI_MIGRACION_EXCEL']
  if (!excel) throw new ErrorDeUso('Falta la ruta del Excel: use --excel <ruta> o la variable SIFI_MIGRACION_EXCEL.')
  const rutaExcel = resolve(excel)
  const salida = resolve(values.salida ?? join(dirname(rutaExcel), CARPETA_SALIDA_POR_DEFECTO))
  if (estaDentroDelRepo(salida)) {
    throw new ErrorDeUso('La carpeta de salida no puede estar dentro del repositorio: los informes llevan datos de clientes.')
  }
  const d14Todos = values['d14-todos']
  if (d14Todos !== undefined && d14Todos !== 'aprobado' && d14Todos !== 'rechazado') {
    throw new ErrorDeUso('--d14-todos acepta solo «aprobado» o «rechazado».')
  }
  if (comando === 'generar-maestros' && (values.d14 !== undefined || d14Todos !== undefined || values['cerrar-hasta'] !== undefined)) {
    throw new ErrorDeUso('generar-maestros no usa decisiones D14 ni --cerrar-hasta: quite --d14, --d14-todos y --cerrar-hasta.')
  }
  const cerrarHasta = values['cerrar-hasta'] ?? OPCIONES_POR_DEFECTO.cerrarHasta
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(cerrarHasta)) throw new ErrorDeUso('--cerrar-hasta debe tener el formato AAAA-MM.')
  return {
    comando,
    excel: rutaExcel,
    salida,
    d14: values.d14 ? resolve(values.d14) : null,
    d14Todos: d14Todos ?? null,
    correcciones: values.correcciones ? resolve(values.correcciones) : null,
    cerrarHasta,
  }
}

interface FuenteLista {
  fuente: Fuente
  sha256: string
  hallazgosPrevios: Hallazgo[]
  correccionesAplicadas: number
}

/** Lee el Excel y le aplica las correcciones, si se indicó el archivo. */
function cargarFuente(args: Argumentos): FuenteLista {
  const contenido = readFileSync(args.excel)
  const sha256 = createHash('sha256').update(contenido).digest('hex')
  let fuente = leerFuente(contenido)
  let hallazgosPrevios: Hallazgo[] = []
  let correccionesAplicadas = 0
  if (args.correcciones) {
    const resultado = aplicarCorrecciones(fuente, readFileSync(args.correcciones, 'utf8'))
    fuente = resultado.fuente
    hallazgosPrevios = resultado.hallazgos
    correccionesAplicadas = resultado.aplicadas.length
  }
  return { fuente, sha256, hallazgosPrevios, correccionesAplicadas }
}

interface Validado {
  lista: FuenteLista
  validacion: ResultadoValidacion
  decisiones: ResultadoD14 | null
  controles: Control[]
  opciones: { rangoDesde: string; cerrarHasta: string }
}

/** Ruta del CSV de decisiones D14: la indicada o, si no, `revision-d14.csv` en la carpeta de salida cuando existe. */
function rutaD14(args: Argumentos): string | null {
  if (args.d14) return args.d14
  const porDefecto = join(args.salida, ARCHIVO_D14)
  return args.d14Todos === null && existsSync(porDefecto) ? porDefecto : null
}

/** Lee, valida con las decisiones D14 (si hay) y calcula los controles. No escribe nada. */
function validarTodo(args: Argumentos): Validado {
  const lista = cargarFuente(args)
  const { fuente, sha256, hallazgosPrevios } = lista
  const opciones = { rangoDesde: OPCIONES_POR_DEFECTO.rangoDesde, cerrarHasta: args.cerrarHasta }

  // Primera pasada para conocer los «NOT approved» del rango; la segunda lleva las decisiones D14.
  const sinDecisiones = validarFuente(fuente, { ...opciones, decisionesD14: null })
  let decisiones: ResultadoD14 | null = null
  const csv = rutaD14(args)
  if (csv) decisiones = validarD14(sinDecisiones.notApprovedEnRango, readFileSync(csv, 'utf8'))
  else if (args.d14Todos) decisiones = decidirEnBloque(sinDecisiones.notApprovedEnRango, args.d14Todos)
  const validacion = decisiones ? validarFuente(fuente, { ...opciones, decisionesD14: decisiones }) : sinDecisiones
  validacion.hallazgos.unshift(...hallazgosPrevios)

  const controles = calcularControles(fuente, validacion, { ...opciones, decisionesD14: decisiones, sha256 })
  return { lista, validacion, decisiones, controles, opciones }
}

/** Escribe el informe de validación y resume los hallazgos en la consola. Devuelve la cantidad de errores. */
function informar(args: Argumentos, validado: Validado): number {
  const { lista, validacion, decisiones, controles, opciones } = validado
  const entrada = {
    nombreArchivo: basename(args.excel),
    sha256: lista.sha256,
    fuente: lista.fuente,
    validacion,
    controles,
    opciones,
    correccionesAplicadas: lista.correccionesAplicadas,
    d14Cargado: decisiones !== null,
  }
  mkdirSync(args.salida, { recursive: true })
  writeFileSync(join(args.salida, 'informe-validacion.md'), informeMarkdown(entrada))
  writeFileSync(join(args.salida, 'informe-validacion.json'), informeJson(entrada))

  const { errores, advertencias } = separarHallazgos(validacion.hallazgos)
  console.log(`Informe escrito en ${args.salida}`)
  console.log(`Facturas ${validacion.conteos['facturas']}, líneas ${validacion.conteos['lineas']}, egresos ${validacion.conteos['egresosFuente']} (migrables ${validacion.conteos['egresosMigrables']}).`)
  console.log(`Errores: ${errores.length} · Advertencias: ${advertencias.length}`)
  const porCodigo = new Map<string, number>()
  for (const h of errores) porCodigo.set(h.codigo, (porCodigo.get(h.codigo) ?? 0) + 1)
  for (const [codigo, n] of porCodigo) console.log(`  ${codigo}: ${n}`)
  return errores.length
}

function ejecutarValidar(args: Argumentos): number {
  return informar(args, validarTodo(args)) > 0 ? 1 : 0
}

/** Marca de tiempo local `AAAAMMDD-HHMM` para el nombre de los archivos generados. */
function marcaDeTiempo(ahora: Date = new Date()): string {
  const dos = (n: number): string => String(n).padStart(2, '0')
  return `${ahora.getFullYear()}${dos(ahora.getMonth() + 1)}${dos(ahora.getDate())}-${dos(ahora.getHours())}${dos(ahora.getMinutes())}`
}

function ejecutarGenerar(args: Argumentos): number {
  const validado = validarTodo(args)
  const errores = informar(args, validado)
  const { validacion, decisiones, lista } = validado
  if (errores > 0) {
    const sinDecision = validacion.notApprovedEnRango.filter((e) => !decisiones?.decisiones.has(e.fila)).map((e) => e.fila)
    if (sinDecision.length > 0) {
      console.error(`Faltan las decisiones D14 de ${sinDecision.length} egreso(s) «NOT approved»: filas del Excel ${sinDecision.join(', ')}.`)
      console.error(`Complete ${ARCHIVO_D14} (o use --d14 <csv>) y vuelva a ejecutar.`)
    }
    console.error('No se generó ningún SQL: corrija los errores del informe de validación.')
    return 1
  }
  const destino = transformar({
    fuente: lista.fuente,
    validacion,
    decisiones: decisiones!,
    opciones: validado.opciones,
    nombreArchivo: basename(args.excel),
    sha256: lista.sha256,
  })
  const marca = marcaDeTiempo()
  const archivoCarga = join(args.salida, `carga-${marca}.sql`)
  const archivoEnsayo = join(args.salida, `ensayo-${marca}.sql`)
  writeFileSync(archivoCarga, generarSql(destino, 'carga'))
  writeFileSync(archivoEnsayo, generarSql(destino, 'ensayo'))
  writeFileSync(join(args.salida, `sha256-${marca}.txt`), `${lista.sha256}  ${basename(args.excel)}\n`)
  console.log(`SQL de ensayo (termina en rollback): ${archivoEnsayo}`)
  console.log(`SQL de carga (termina en commit):    ${archivoCarga}`)
  console.log('Aplíquelos con psql, en ese orden (ver scripts/migracion/README.md). Contienen datos de clientes: no los suba al repositorio.')
  return 0
}

/** Máximo de errores que se listan en consola al bloquear `generar-maestros`. */
const MAXIMO_ERRORES_EN_CONSOLA = 20

/** Genera solo los maestros (clientes y alias, subcategorías, proveedores): no pide decisiones D14 y se puede aplicar más de una vez. */
function ejecutarGenerarMaestros(args: Argumentos): number {
  const lista = cargarFuente(args)
  const { fuente, sha256, hallazgosPrevios } = lista
  const validacion = validarFuente(fuente, { rangoDesde: OPCIONES_POR_DEFECTO.rangoDesde, cerrarHasta: OPCIONES_POR_DEFECTO.cerrarHasta, decisionesD14: null })
  validacion.hallazgos.unshift(...hallazgosPrevios)
  const bloqueantes = separarHallazgos(validacion.hallazgos).errores.filter((h) => h.codigo !== CODIGO_D14_PENDIENTE)
  if (bloqueantes.length > 0) {
    for (const h of bloqueantes.slice(0, MAXIMO_ERRORES_EN_CONSOLA)) {
      console.error(`${h.codigo} · ${h.hoja}${h.fila === null ? '' : ` · fila ${h.fila}`} · ${h.mensaje}`)
    }
    if (bloqueantes.length > MAXIMO_ERRORES_EN_CONSOLA) console.error(`… y ${bloqueantes.length - MAXIMO_ERRORES_EN_CONSOLA} error(es) más.`)
    console.error(`Errores: ${bloqueantes.length}. No se generó ningún SQL: corra «validar» para ver el informe completo.`)
    return 1
  }
  const maestros = transformarMaestros({ fuente, validacion, nombreArchivo: basename(args.excel), sha256 })
  const marca = marcaDeTiempo()
  mkdirSync(args.salida, { recursive: true })
  const archivoCarga = join(args.salida, `carga-maestros-${marca}.sql`)
  const archivoEnsayo = join(args.salida, `ensayo-maestros-${marca}.sql`)
  writeFileSync(archivoCarga, generarSqlMaestros(maestros, 'carga'))
  writeFileSync(archivoEnsayo, generarSqlMaestros(maestros, 'ensayo'))
  writeFileSync(join(args.salida, `sha256-maestros-${marca}.txt`), `${sha256}  ${basename(args.excel)}\n`)
  const conAlias = maestros.clientes.filter((c) => c.alias !== null).length
  console.log(`Maestros: ${maestros.clientes.length} clientes (${conAlias} alias), ${maestros.categorias.length} subcategorías, ${maestros.proveedores.length} proveedores.`)
  console.log(`SQL de ensayo (termina en rollback): ${archivoEnsayo}`)
  console.log(`SQL de carga (termina en commit):    ${archivoCarga}`)
  console.log('Aplíquelos con psql, en ese orden (ver scripts/migracion/README.md); se pueden volver a aplicar sin duplicar. Contienen datos de clientes: no los suba al repositorio.')
  if (validacion.notApprovedEnRango.length > 0) {
    console.log(`Quedan ${validacion.notApprovedEnRango.length} decisiones D14 pendientes: no afectan a esta carga.`)
  }
  return 0
}

/** Escribe los SQL de muestra en el repositorio. Es el único comando que escribe dentro de él y solo usa datos sintéticos. */
function ejecutarGenerarMuestra(): number {
  const muestras = [
    { ruta: RUTA_MUESTRA_EN_REPO, sql: generarSqlMuestra() },
    { ruta: RUTA_MUESTRA_MAESTROS_EN_REPO, sql: generarSqlMuestraMaestros() },
  ]
  for (const { ruta, sql } of muestras) {
    const destino = join(RAIZ_REPO, ruta)
    mkdirSync(dirname(destino), { recursive: true })
    writeFileSync(destino, sql)
    console.log(`SQL de muestra (datos sintéticos) escrito en ${destino}`)
  }
  return 0
}

function ejecutarPlantillaD14(args: Argumentos): number {
  const { fuente } = cargarFuente(args)
  const validacion = validarFuente(fuente, { rangoDesde: OPCIONES_POR_DEFECTO.rangoDesde, cerrarHasta: args.cerrarHasta, decisionesD14: null })
  mkdirSync(args.salida, { recursive: true })
  const destino = join(args.salida, ARCHIVO_D14)
  writeFileSync(destino, generarPlantillaD14(validacion.notApprovedEnRango))
  console.log(`Plantilla D14 con ${validacion.notApprovedEnRango.length} egresos «NOT approved» en ${destino}`)
  console.log('Complete decision (aprobado o rechazado), motivo (obligatorio si rechaza) y decidido_por.')
  return 0
}

function principal(argv: string[]): number {
  comprobarVersionDeNode()
  const args = leerArgumentos(argv)
  if (args.comando === 'validar') return ejecutarValidar(args)
  if (args.comando === 'plantilla-d14') return ejecutarPlantillaD14(args)
  if (args.comando === 'generar') return ejecutarGenerar(args)
  if (args.comando === 'generar-maestros') return ejecutarGenerarMaestros(args)
  if (args.comando === 'generar-muestra') return ejecutarGenerarMuestra()
  throw new ErrorDeUso(`Comando desconocido: «${args.comando}». Use ${COMANDOS}.`)
}

// Solo se ejecuta cuando se invoca como script, no al importarlo desde las pruebas.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = principal(process.argv.slice(2))
  } catch (causa) {
    console.error(causa instanceof Error ? causa.message : String(causa))
    process.exitCode = causa instanceof ErrorDeUso ? 2 : 3
  }
}
