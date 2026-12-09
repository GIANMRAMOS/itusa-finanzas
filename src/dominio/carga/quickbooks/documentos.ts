/*
 * Del reporte a documentos: agrupa las filas por (tipo, número, cliente, fecha) y resuelve cada línea.
 * Una nota de crédito (Credit Memo) llega con cantidad y monto negativos y se guarda en positivo.
 */
import { formatoMoneda, redondear2 } from '../../dinero'
import type { Hallazgo } from '../../validacion'
import { parsearFechaQbo } from './numeros'
import { textoTipoNoSoportado } from './textos'
import type { DocumentoQbo, FilaDetalleQbo, LineaQbo, ReporteQbo, TipoDocumentoQbo, TipoDocumentoSifi } from './tipos'

/** Límites de las columnas `cantidad numeric(10,2)` y `precio numeric(12,2)`. */
const CANTIDAD_MAXIMA = 99_999_999.99
const PRECIO_MAXIMO = 9_999_999_999.99
const TOLERANCIA = 0.01 + 1e-9

export interface LineaResuelta {
  cantidad: number
  precio: number
  monto: number
  /** `[QB: cantidad × precio]` cuando la línea no cabe tal cual y se carga como cantidad 1. */
  descripcionExtra: string | null
}

export type ResultadoLinea =
  | { linea: LineaResuelta; advertencia: string | null; error: null }
  | { linea: null; advertencia: null; error: string }

function decimales(n: number): number {
  const texto = String(n)
  const punto = texto.indexOf('.')
  return punto < 0 ? 0 : texto.length - punto - 1
}

const dosDecimales = (n: number): string => n.toFixed(2)

function fallo(error: string): ResultadoLinea {
  return { linea: null, advertencia: null, error }
}

/**
 * Decide cómo se carga una línea de QuickBooks (cantidad, precio y monto tal como vienen en el archivo).
 * - Nota de crédito: se invierte el signo (cantidad −1 → 1, monto −280.17 → 280.17).
 * - Cantidad vacía → 1 con precio = monto (advertencia). Precio vacío → cantidad 1 con precio = monto.
 * - Si cantidad × precio cuadra al centavo, se carga tal cual.
 * - Si la diferencia es de un centavo o menos, cantidad 1 y precio = monto con `[QB: c × p]` (advertencia).
 * - Si es mayor, error. Un monto negativo en una factura o positivo en una nota también es error.
 */
export function resolverLineaQbo(
  cantidad: number | null,
  precio: number | null,
  monto: number | null,
  tipo: TipoDocumentoSifi,
): ResultadoLinea {
  if (monto === null) return fallo('falta el monto')
  if (tipo === 'factura' && monto < 0) {
    return fallo(`el monto es negativo (${formatoMoneda(monto)}): los descuentos no se pueden importar`)
  }
  if (tipo === 'nota_credito' && monto > 0) {
    return fallo(`el monto de una nota de crédito debe ser negativo (viene ${formatoMoneda(monto)})`)
  }
  const montoPositivo = redondear2(tipo === 'nota_credito' ? -monto : monto)
  if (montoPositivo > PRECIO_MAXIMO) {
    return fallo('el monto excede el máximo permitido')
  }

  let c = cantidad
  let p = precio
  if (tipo === 'nota_credito') {
    if (c !== null && c < 0) c = -c
    else if (p !== null && p < 0) p = -p
  }
  if (c === null || p === null) {
    return {
      linea: { cantidad: 1, precio: montoPositivo, monto: montoPositivo, descripcionExtra: null },
      advertencia: c === null ? 'sin cantidad: se carga cantidad 1 con el monto como precio' : 'sin precio: se carga cantidad 1 con el monto como precio',
      error: null,
    }
  }
  if (c <= 0) return fallo('la cantidad debe ser mayor que 0')
  if (p < 0) return fallo('el precio no puede ser negativo')
  if (c > CANTIDAD_MAXIMA || p > PRECIO_MAXIMO) return fallo('la cantidad o el precio exceden el máximo permitido')

  const producto = redondear2(c * p)
  if (decimales(c) <= 2 && decimales(p) <= 2 && producto === montoPositivo) {
    return { linea: { cantidad: c, precio: p, monto: montoPositivo, descripcionExtra: null }, advertencia: null, error: null }
  }
  if (Math.abs(c * p - montoPositivo) <= TOLERANCIA) {
    return {
      linea: { cantidad: 1, precio: montoPositivo, monto: montoPositivo, descripcionExtra: `[QB: ${c} × ${p}]` },
      advertencia: `cantidad × precio (${c} × ${p}) difiere en un centavo o menos del monto: se carga cantidad 1 con el monto como precio`,
      error: null,
    }
  }
  return fallo(`cantidad × precio (${dosDecimales(producto)}) no coincide con el monto (${dosDecimales(montoPositivo)})`)
}

function tipoDeQbo(tipoQbo: string): TipoDocumentoQbo {
  const normalizado = tipoQbo.trim().toLowerCase()
  if (normalizado === 'invoice') return 'factura'
  if (normalizado === 'credit memo') return 'nota_credito'
  return 'otro'
}

const PREFIJO_CLAVE: Record<TipoDocumentoQbo, string> = { factura: 'F', nota_credito: 'NC', otro: 'OTRO' }

function numeroEntero(texto: string): number | null {
  if (!/^\d+$/.test(texto)) return null
  const n = Number(texto)
  return Number.isSafeInteger(n) && n > 0 && n <= 2_147_483_647 ? n : null
}

const centavos = (n: number): number => Math.round(n * 100)

/** Resuelve las líneas de un documento; devuelve las líneas y los hallazgos (advertencias y errores). */
function resolverLineas(
  filas: readonly FilaDetalleQbo[],
  tipo: TipoDocumentoSifi,
): { lineas: LineaQbo[]; hallazgos: Hallazgo[] } {
  const lineas: LineaQbo[] = []
  const hallazgos: Hallazgo[] = []
  filas.forEach((fila, posicion) => {
    const n = posicion + 1
    const resultado = resolverLineaQbo(fila.cantidad, fila.precio, fila.monto, tipo)
    if (resultado.error !== null) {
      hallazgos.push({ tipo: 'err', texto: `Línea ${n}: ${resultado.error}` })
      return
    }
    if (resultado.advertencia !== null) hallazgos.push({ tipo: 'warn', texto: `Línea ${n}: ${resultado.advertencia}` })
    const { cantidad, precio, monto, descripcionExtra } = resultado.linea
    const descripcion = [fila.descripcion, descripcionExtra].filter((t) => t !== null && t !== '').join(' ')
    if (descripcion === '') {
      hallazgos.push({ tipo: 'err', texto: `Línea ${n}: falta la descripción` })
      return
    }
    lineas.push({ n, filaArchivo: fila.filaArchivo, servicioQbo: fila.productoQbo, descripcion, cantidad, precio, monto })
  })
  return { lineas, hallazgos }
}

/** Agrupa las filas del reporte en documentos, en orden de aparición. */
export function agruparDocumentos(reporte: ReporteQbo): DocumentoQbo[] {
  const grupos = new Map<string, FilaDetalleQbo[]>()
  for (const fila of reporte.filas) {
    const clave = [fila.tipoQbo, fila.numTexto, fila.clienteQbo, fila.fechaTexto].join('\u0000')
    const grupo = grupos.get(clave)
    if (grupo) grupo.push(fila)
    else grupos.set(clave, [fila])
  }

  const clavesUsadas = new Set<string>()
  const documentos: DocumentoQbo[] = []
  for (const filas of grupos.values()) {
    const primera = filas[0]
    if (!primera) continue
    const tipo = tipoDeQbo(primera.tipoQbo)
    const num = numeroEntero(primera.numTexto)
    const fecha = parsearFechaQbo(primera.fechaTexto)
    const hallazgos: Hallazgo[] = []

    if (tipo !== 'otro' && num === null) {
      hallazgos.push({ tipo: 'err', texto: `El número «${primera.numTexto}» no es un entero positivo` })
    }
    if (tipo !== 'otro' && fecha === null) {
      hallazgos.push({ tipo: 'err', texto: `La fecha «${primera.fechaTexto}» no es válida (se esperaba mes/día/año)` })
    }

    let lineas: LineaQbo[] = []
    if (tipo === 'otro') {
      hallazgos.push({ tipo: 'err', texto: textoTipoNoSoportado(primera.tipoQbo) })
    } else {
      const resueltas = resolverLineas(filas, tipo)
      hallazgos.push(...resueltas.hallazgos)
      lineas = resueltas.hallazgos.some((h) => h.tipo === 'err') ? [] : resueltas.lineas
    }

    const base = `${PREFIJO_CLAVE[tipo]}:${primera.numTexto || `fila${primera.filaArchivo}`}`
    let clave = base
    for (let repeticion = 2; clavesUsadas.has(clave); repeticion++) clave = `${base}#${repeticion}`
    clavesUsadas.add(clave)

    documentos.push({
      clave,
      tipo,
      tipoQbo: primera.tipoQbo,
      num,
      numTexto: primera.numTexto,
      fecha,
      fechaTexto: primera.fechaTexto,
      clienteQbo: primera.clienteQbo,
      lineas,
      totalQbo: filas.reduce((suma, fila) => suma + centavos(fila.monto ?? 0), 0) / 100,
      hallazgos,
      filasArchivo: filas.map((fila) => fila.filaArchivo),
    })
  }
  return documentos
}
