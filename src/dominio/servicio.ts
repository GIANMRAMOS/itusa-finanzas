/*
 * Reglas del catálogo de servicios a tres niveles: Línea → Subservicio → Tipo. El código tiene formato
 * LÍNEA:SUBSERVICIO:TIPO (como en la BD: dos letras, un segmento de 2 o 3 caracteres con minúsculas, y LA, LI o HW).
 * La línea se deduce del prefijo; el subservicio es un maestro con nombre (p. ej. NSu = Network Support).
 */
import { LINEAS, LINEAS_CORTAS, TIPOS_SERVICIO, UNIDADES } from './catalogos'
import { parsearNumero } from './dinero'
import { normalizar } from './texto'
import type { Hallazgo } from './validacion'

// El tipo se valida aparte (LA, LI o HW) para dar su propio mensaje.
export const REGEX_CODIGO = /^([A-Z]{2}):([A-Z][A-Za-z]{1,2}):([A-Z]{2})$/

/** Código de subservicio: 2 o 3 letras, la primera en mayúscula (NSu, BM, HD). */
export const REGEX_SUBSERVICIO = /^[A-Z][A-Za-z]{1,2}$/

/** Orden de los tipos dentro de un subservicio. */
const ORDEN_TIPOS = ['LA', 'LI', 'HW']

export interface FormSubservicio {
  codigo: string
  nombre: string
  estado: 'activo' | 'inactivo'
}

/** Subservicio (nivel 2): clave (línea, código). */
export interface SubservicioRef {
  linea: string
  codigo: string
  nombre: string
  activo: boolean
}

export interface GrupoServicios<T> {
  linea: string
  /** 'IT Networking Services (IN)' */
  titulo: string
  filas: T[]
}

export interface FormServicio {
  codigo: string
  nombre: string
  unidad: string
  precio: string
  notas: string
  estado: 'activo' | 'inactivo'
}

export const CHIP_TODAS = 'Todas'
export const CHIP_ACTIVOS = 'Activos'
export const CHIP_INACTIVOS = 'Inactivos'

export function formServicioVacio(): FormServicio {
  return { codigo: '', nombre: '', unidad: 'Servicio', precio: '', notas: '', estado: 'activo' }
}

/**
 * El código se normaliza con trim: la línea y el tipo en mayúsculas. El segmento central se conserva si ya trae
 * mayúsculas y minúsculas (NSu); si viene todo en minúsculas se pasa a mayúsculas (bk → BK).
 */
export function normalizarCodigo(codigo: string): string {
  const partes = codigo.trim().split(':')
  if (partes.length !== 3) return codigo.trim().toUpperCase()
  const central = (partes[1] ?? '').trim()
  return `${(partes[0] ?? '').trim().toUpperCase()}:${central === central.toLowerCase() ? central.toUpperCase() : central}:${(partes[2] ?? '').trim().toUpperCase()}`
}

/** Código compuesto desde los tres selectores del alta. */
export function componerCodigo(linea: string, subservicio: string, tipo: string): string {
  return `${linea}:${subservicio}:${tipo}`
}

/** El mismo código sin distinguir mayúsculas (la BD tiene un índice único así). */
const mismoCodigo = (a: string, b: string): boolean => a.toUpperCase() === b.toUpperCase()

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
  if (codigosExistentes.some((c) => mismoCodigo(c, codigo)) && !(codigoActual && mismoCodigo(codigoActual, codigo))) {
    hallazgos.push({ tipo: 'err', texto: `El código ${codigo} ya existe.` })
  }
  if (form.nombre.trim().length < 3) hallazgos.push({ tipo: 'err', texto: 'Indica un nombre comercial.' })
  if (!(parsearNumero(form.precio) >= 0)) {
    hallazgos.push({ tipo: 'err', texto: 'El precio referencial debe ser ≥ $0.' })
  }
  return hallazgos
}

/** Servicios que se ofrecen en un selector: los activos más los que ya usa el registro que se edita. */
export function serviciosOfrecibles<T extends { codigo: string; activo: boolean }>(
  filas: readonly T[],
  codigosEnUso: readonly string[] = [],
): T[] {
  return filas.filter((s) => s.activo || codigosEnUso.includes(s.codigo))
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
  return [
    CHIP_TODAS,
    ...Object.keys(LINEAS_CORTAS).map((linea) => `${LINEAS_CORTAS[linea]} (${linea})`),
    CHIP_ACTIVOS,
    CHIP_INACTIVOS,
  ]
}

/** Código de línea de una etiqueta de chip; 'Todas' si no hay filtro. */
export function lineaDeChip(chip: string): string {
  return /\(([A-Z]{2})\)$/.exec(chip)?.[1] ?? CHIP_TODAS
}

/** Estado que pide un chip ('Activos' o 'Inactivos'); null si el chip no filtra por estado. */
export function estadoDeChip(chip: string): 'activo' | 'inactivo' | null {
  if (chip === CHIP_ACTIVOS) return 'activo'
  if (chip === CHIP_INACTIVOS) return 'inactivo'
  return null
}

/** Filtra por línea (código o 'Todas'), por estado (opcional) y por búsqueda sobre código y nombre. */
export function filtrarServicios<T extends { codigo: string; nombre: string; linea: string; activo?: boolean }>(
  filas: readonly T[],
  lineaOTodas: string,
  busqueda: string,
  estado: 'activo' | 'inactivo' | null = null,
): T[] {
  const q = normalizar(busqueda)
  return filas
    .filter((s) => lineaOTodas === CHIP_TODAS || s.linea === lineaOTodas)
    .filter((s) => estado === null || (estado === 'activo') === (s.activo !== false))
    .filter((s) => !q || normalizar(`${s.codigo} ${s.nombre}`).includes(q))
}

/** Hallazgos del alta de un subservicio nuevo de una línea (código 2 o 3 letras, nombre, único sin distinguir mayúsculas). */
export function validarSubservicio(
  form: Pick<FormSubservicio, 'codigo' | 'nombre'>,
  linea: string,
  existentes: readonly SubservicioRef[],
): Hallazgo[] {
  const hallazgos: Hallazgo[] = []
  const codigo = form.codigo.trim()
  if (!REGEX_SUBSERVICIO.test(codigo)) {
    hallazgos.push({ tipo: 'err', texto: 'El código del subservicio tiene 2 o 3 letras, la primera en mayúscula (por ejemplo NSu).' })
  } else if (existentes.some((s) => s.linea === linea && mismoCodigo(s.codigo, codigo))) {
    hallazgos.push({ tipo: 'err', texto: `El subservicio ${codigo} ya existe en la línea ${linea}.` })
  }
  if (form.nombre.trim().length < 2) hallazgos.push({ tipo: 'err', texto: 'Indica el nombre del subservicio.' })
  return hallazgos
}

/** Nombre del subservicio de un servicio; el código si el maestro no lo trae. */
export function nombreSubservicio(subservicios: readonly SubservicioRef[], linea: string, codigo: string): string {
  return subservicios.find((s) => s.linea === linea && s.codigo === codigo)?.nombre ?? codigo
}

/**
 * Agrupa los servicios por línea (en el orden del catálogo de líneas) y, dentro de cada una, por subservicio
 * (por nombre) y tipo (mano de obra, licencias, hardware). Las líneas sin servicios no aparecen.
 */
export function agruparPorLinea<T extends { codigo: string; linea: string; subservicio: string; tipo: string }>(
  filas: readonly T[],
  subservicios: readonly SubservicioRef[],
): GrupoServicios<T>[] {
  const nombre = (f: T): string => nombreSubservicio(subservicios, f.linea, f.subservicio)
  const lineas = [...new Set([...Object.keys(LINEAS), ...filas.map((f) => f.linea)])]
  return lineas
    .map((linea) => ({
      linea,
      titulo: `${LINEAS[linea] ?? linea} (${linea})`,
      filas: filas
        .filter((f) => f.linea === linea)
        .sort(
          (a, b) =>
            nombre(a).localeCompare(nombre(b), 'es') ||
            ORDEN_TIPOS.indexOf(a.tipo) - ORDEN_TIPOS.indexOf(b.tipo) ||
            a.codigo.localeCompare(b.codigo),
        ),
    }))
    .filter((g) => g.filas.length > 0)
}
