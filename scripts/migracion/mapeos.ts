/*
 * Catálogos y equivalencias entre el vocabulario del Excel v3 y el del esquema de la base.
 * TypeScript puro.
 */
import { aCentavos, decimales, normalizarBD } from './normalizar.ts'

export type Segmento = 'recurrente' | 'proyecto' | 'a_demanda'
export type TipoCliente = 'recurrente' | 'golondrino' | 'nuevo'
export type Naturaleza = 'directo' | 'general' | 'no_operativo'
export type Grupo = 'licencias' | 'hardware_materiales' | 'tecnicos_subcontratistas' | 'otros_directos'
export type TipoTecnico = 'planilla' | 'subcontratado'
export type EstadoProyecto = 'en_curso' | 'suspendido' | 'cerrado'

/** Líneas de servicio del catálogo fijo (`lineas_servicio`). */
export const LINEAS_SERVICIO = ['MI', 'BI', 'NC', 'IN', 'CI', 'AD'] as const

/** Formato del código de servicio que exige la base. */
export const PATRON_CODIGO_SERVICIO = /^[A-Z]{2}:[A-Z]{2}:(LA|LI|HW)$/

const SEGMENTOS: Record<string, Segmento> = {
  'recurrente (anual)': 'recurrente',
  recurrente: 'recurrente',
  r: 'recurrente',
  proyecto: 'proyecto',
  p: 'proyecto',
  'a demanda': 'a_demanda',
}

const TIPOS_CLIENTE: Record<string, TipoCliente> = {
  recurrente: 'recurrente',
  golondrino: 'golondrino',
  nuevo: 'nuevo',
}

const NATURALEZAS: Record<string, Naturaleza> = {
  directo: 'directo',
  general: 'general',
  'no operativo': 'no_operativo',
}

const GRUPOS: Record<string, Grupo> = {
  licencias: 'licencias',
  'hardware y materiales': 'hardware_materiales',
  'tecnicos y subcontratistas': 'tecnicos_subcontratistas',
  'otros directos': 'otros_directos',
}

const ESTADOS_PROYECTO: Record<string, EstadoProyecto> = {
  'en curso': 'en_curso',
  suspendido: 'suspendido',
  cerrado: 'cerrado',
}

export function mapearSegmento(texto: string | null): Segmento | null {
  return texto === null ? null : (SEGMENTOS[normalizarBD(texto)] ?? null)
}

export function mapearTipoCliente(texto: string | null): TipoCliente | null {
  return texto === null ? null : (TIPOS_CLIENTE[normalizarBD(texto)] ?? null)
}

export function mapearNaturaleza(texto: string | null): Naturaleza | null {
  return texto === null ? null : (NATURALEZAS[normalizarBD(texto)] ?? null)
}

export function mapearGrupo(texto: string | null): Grupo | null {
  return texto === null ? null : (GRUPOS[normalizarBD(texto)] ?? null)
}

export function mapearEstadoProyecto(texto: string | null): EstadoProyecto | null {
  return texto === null ? null : (ESTADOS_PROYECTO[normalizarBD(texto)] ?? null)
}

/** Rol de Personal: «Planilla» → planilla; cualquier otro rol (subcontratado por pago por trabajo) → subcontratado. */
export function mapearTipoTecnico(rol: string | null): TipoTecnico {
  return normalizarBD(rol) === 'planilla' ? 'planilla' : 'subcontratado'
}

/** `% cargas y beneficios`: si es ≤ 1 se toma como fracción (× 100); si es mayor, ya es porcentaje. */
export function mapearCargasPct(valor: number | null): number {
  if (valor === null) return 0
  return valor <= 1 ? Math.round(valor * 10000) / 100 : valor
}

/** Decisión de origen de «Aprobación (origen)» (pregunta 2 de GATE 1). */
export type ClaseAprobacion = 'aprobado' | 'd14'

export interface AprobacionMapeada {
  clase: ClaseAprobacion
  /** Texto original (o vacío) que se guarda en `qbo_aprobacion`. */
  original: string
  /** Clave estable para contar por valor original: minúsculas, «(vacío)» si no hay texto. */
  clave: string
}

/**
 * «NOT approved» (sin distinguir mayúsculas) requiere la decisión D14; todo lo demás
 * («approved», «José», «josé», «Itusa» y el vacío) se carga como aprobado, con el texto original conservado.
 */
export function mapearAprobacion(texto: string | null): AprobacionMapeada {
  const original = texto ?? ''
  const clave = original.trim() === '' ? '(vacío)' : original.trim()
  return { clase: normalizarBD(original) === 'not approved' ? 'd14' : 'aprobado', original, clave }
}

export type ReferenciaFuente =
  | { tipo: 'contrato'; id: number; codigo: string }
  | { tipo: 'proyecto'; id: number; codigo: string }
  | { tipo: 'invalida'; texto: string }

/** `CTR-nnn` → id nnn; `PRY-n` → id n − 1000 (exige n > 1000). Cualquier otra forma es inválida. */
export function interpretarReferencia(texto: string): ReferenciaFuente {
  const limpio = texto.trim().toUpperCase()
  const contrato = /^CTR-(\d+)$/.exec(limpio)
  if (contrato) {
    const id = Number(contrato[1])
    if (id > 0) return { tipo: 'contrato', id, codigo: limpio }
  }
  const proyecto = /^PRY-(\d+)$/.exec(limpio)
  if (proyecto) {
    const numero = Number(proyecto[1])
    if (numero > 1000) return { tipo: 'proyecto', id: numero - 1000, codigo: limpio }
  }
  return { tipo: 'invalida', texto }
}

/**
 * D29: códigos de QuickBooks que la base no admite (3 letras en la parte central) y servicio propio al que se migran.
 * Todas las líneas de factura y los contratos que usan el código original pasan al código nuevo.
 */
export const CODIGOS_SERVICIO_REMAPEADOS: Readonly<Record<string, string>> = {
  'IN:NSu:LA': 'IN:NU:LA',
  'IN:NSu:LI': 'IN:NU:LI',
}

/** Devuelve el código con que se carga un servicio (el mismo, salvo los remapeados por D29). */
export function remapearCodigoServicio(codigo: string): string {
  return CODIGOS_SERVICIO_REMAPEADOS[codigo] ?? codigo
}

/** Nota del servicio remapeado: conserva el código original de QuickBooks. */
export function notaServicioRemapeado(codigoOriginal: string): string {
  return `Código en QuickBooks: ${codigoOriginal}`
}

/** Límites de las columnas `cantidad numeric(10,2)` y `precio numeric(12,2)`. */
const CANTIDAD_MAXIMA = 99_999_999.99
const PRECIO_MAXIMO = 9_999_999_999.99

export interface LineaResuelta {
  /** Cantidad con que se carga (siempre > 0). */
  cantidad: number
  /** Precio con que se carga; negativo en los descuentos (D30). */
  precio: number
  /** Subtotal redondeado por fila a centavos: es lo que calcula la base (`round(cantidad × precio, 2)`). */
  subtotal: number
  /** Texto `[QB: cantidad × precio]` que se agrega a la descripción cuando la línea no cabe tal cual. */
  descripcionExtra: string | null
  /** La cantidad venía negativa: se normalizó a cantidad positiva y precio con el signo contrario (D30). */
  signoNormalizado: boolean
}

/**
 * Decide cómo se carga una línea de factura. Devuelve null si la cantidad es 0 (no hay forma de cargarla).
 * - Cantidad negativa: se invierte el signo de cantidad y precio (el producto no cambia).
 * - Si cantidad y precio tienen hasta 2 decimales y `round(cantidad × precio, 2)` da el subtotal del Excel, se cargan tal cual
 *   (el precio puede ser negativo: descuento, D30).
 * - Si no, se carga cantidad 1 y precio = subtotal, con `[QB: …]` en la descripción: el monto facturado cuadra al centavo.
 */
export function resolverLinea(cantidad: number, precio: number, subtotal: number): LineaResuelta | null {
  const signoNormalizado = cantidad < 0
  const c = signoNormalizado ? -cantidad : cantidad
  const p = signoNormalizado ? (precio === 0 ? 0 : -precio) : precio
  if (c === 0) return null
  const sub = aCentavos(subtotal) / 100
  const cabe =
    decimales(c) <= 2 && decimales(p) <= 2 && c <= CANTIDAD_MAXIMA && Math.abs(p) <= PRECIO_MAXIMO && aCentavos(c * p) === aCentavos(subtotal)
  if (cabe) return { cantidad: c, precio: p, subtotal: sub, descripcionExtra: null, signoNormalizado }
  return { cantidad: 1, precio: sub, subtotal: sub, descripcionExtra: `[QB: ${cantidad} × ${precio}]`, signoNormalizado }
}
