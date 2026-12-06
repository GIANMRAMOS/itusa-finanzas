/*
 * Reglas del catálogo de servicios. El código tiene formato LÍNEA:SUBSERVICIO:TIPO
 * (como en la BD: dos letras, dos letras y LA, LI o HW) y la línea se deduce del prefijo.
 */
import { LINEAS, LINEAS_CORTAS, TIPOS_SERVICIO } from './catalogos'
import { parsearNumero } from './dinero'
import { normalizar } from './texto'
import type { Hallazgo } from './validacion'

export const REGEX_CODIGO = /^([A-Z]{2}):([A-Z]{2}):([A-Z]{2})$/

export interface FormServicio {
  codigo: string
  nombre: string
  unidad: string
  precio: string
  notas: string
}

export const CHIP_TODAS = 'Todas'

export function formServicioVacio(): FormServicio {
  return { codigo: '', nombre: '', unidad: 'Servicio', precio: '', notas: '' }
}

/** El código se normaliza con trim y mayúsculas antes de validarlo y guardarlo. */
export function normalizarCodigo(codigo: string): string {
  return codigo.trim().toUpperCase()
}

/** Hallazgos del formulario de servicio, sin el resumen final. */
export function validarServicio(
  form: FormServicio,
  codigosExistentes: readonly string[],
  codigoActual?: string | null,
): Hallazgo[] {
  const hallazgos: Hallazgo[] = []
  const codigo = normalizarCodigo(form.codigo)
  const partes = REGEX_CODIGO.exec(codigo)

  if (!partes) {
    hallazgos.push({ tipo: 'err', texto: 'El código debe tener el formato LÍNEA:SUBSERVICIO:TIPO, por ejemplo BI:PC:LA.' })
  } else {
    const [, linea = '', , tipo = ''] = partes
    if (!LINEAS[linea]) hallazgos.push({ tipo: 'err', texto: `El prefijo ${linea} no es una línea de servicio.` })
    if (!TIPOS_SERVICIO[tipo]) hallazgos.push({ tipo: 'err', texto: 'El tipo debe ser LA, LI o HW.' })
  }
  if (codigosExistentes.includes(codigo) && codigo !== codigoActual) {
    hallazgos.push({ tipo: 'err', texto: `El código ${codigo} ya existe.` })
  }
  if (form.nombre.trim().length < 3) hallazgos.push({ tipo: 'err', texto: 'Indica un nombre comercial.' })
  if (!(parsearNumero(form.precio) >= 0)) {
    hallazgos.push({ tipo: 'err', texto: 'El precio referencial debe ser ≥ $0.' })
  }
  return hallazgos
}

/** 'CI:BK:LA' → 'Cloud IT Services for Business · Mano de obra'; '—' si no se puede deducir. */
export function deducirLineaTipo(codigo: string): string {
  const partes = REGEX_CODIGO.exec(normalizarCodigo(codigo))
  const linea = partes?.[1]
  if (!partes || !linea || !LINEAS[linea]) return '—'
  return `${LINEAS[linea]} · ${TIPOS_SERVICIO[partes[3] ?? ''] ?? '—'}`
}

/** Etiquetas de los chips: 'Todas', 'Managed IT (MI)', … */
export function chipsServicio(): string[] {
  return [CHIP_TODAS, ...Object.keys(LINEAS_CORTAS).map((linea) => `${LINEAS_CORTAS[linea]} (${linea})`)]
}

/** Código de línea de una etiqueta de chip; 'Todas' si no hay filtro. */
export function lineaDeChip(chip: string): string {
  return /\(([A-Z]{2})\)$/.exec(chip)?.[1] ?? CHIP_TODAS
}

/** Filtra por línea (código o 'Todas') y por búsqueda sobre código y nombre. */
export function filtrarServicios<T extends { codigo: string; nombre: string; linea: string }>(
  filas: readonly T[],
  lineaOTodas: string,
  busqueda: string,
): T[] {
  const q = normalizar(busqueda)
  return filas
    .filter((s) => lineaOTodas === CHIP_TODAS || s.linea === lineaOTodas)
    .filter((s) => !q || normalizar(`${s.codigo} ${s.nombre}`).includes(q))
}
