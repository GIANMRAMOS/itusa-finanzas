/*
 * Reglas del catálogo de servicios. El código tiene formato LÍNEA:SUBSERVICIO:TIPO
 * (como en la BD: dos letras, dos letras y LA, LI o HW) y la línea se deduce del prefijo.
 */
import { LINEAS, LINEAS_CORTAS, TIPOS_SERVICIO, UNIDADES } from './catalogos'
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
  estado: 'activo' | 'inactivo'
}

export const CHIP_TODAS = 'Todas'
export const CHIP_ACTIVOS = 'Activos'
export const CHIP_INACTIVOS = 'Inactivos'

export function formServicioVacio(): FormServicio {
  return { codigo: '', nombre: '', unidad: 'Servicio', precio: '', notas: '', estado: 'activo' }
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

/** Servicio tal como lo necesita el buscador (compatible con ServicioFactura y FilaServicio). */
export interface ServicioBuscable {
  codigo: string
  nombre: string
  linea: string
  tipo: string
  unidad: string
  precio_ref: number | null
}

/** Filtros en cascada del buscador; '' significa «todas». */
export interface FiltroServicio {
  linea: string
  tipo: string
  unidad: string
}

export interface OpcionBuscador {
  valor: string
  texto: string
}

export function filtroServicioVacio(): FiltroServicio {
  return { linea: '', tipo: '', unidad: '' }
}

/** Cambia un filtro y reinicia los que dependen de él: línea → tipo → unidad. */
export function cambiarFiltroServicio(
  filtro: FiltroServicio,
  campo: keyof FiltroServicio,
  valor: string,
): FiltroServicio {
  if (campo === 'linea') return { linea: valor, tipo: '', unidad: '' }
  if (campo === 'tipo') return { ...filtro, tipo: valor, unidad: '' }
  return { ...filtro, unidad: valor }
}

/** Presentes en `presentes` según el orden conocido; los desconocidos van al final, alfabéticos. */
function ordenarSegun(presentes: Iterable<string>, orden: readonly string[]): string[] {
  const unicos = [...new Set(presentes)]
  const conocidos = orden.filter((c) => unicos.includes(c))
  const otros = unicos.filter((c) => !orden.includes(c)).sort((a, b) => a.localeCompare(b))
  return [...conocidos, ...otros]
}

/** Opciones de los tres combos y servicios resultantes para el filtro actual. */
export function opcionesBuscadorServicio(
  servicios: readonly ServicioBuscable[],
  filtro: FiltroServicio,
): { lineas: OpcionBuscador[]; tipos: OpcionBuscador[]; unidades: OpcionBuscador[]; resultados: ServicioBuscable[] } {
  const deLinea = servicios.filter((s) => !filtro.linea || s.linea === filtro.linea)
  const deLineaYTipo = deLinea.filter((s) => !filtro.tipo || s.tipo === filtro.tipo)

  const lineas = ordenarSegun(servicios.map((s) => s.linea), Object.keys(LINEAS)).map((codigo) => ({
    valor: codigo,
    texto: LINEAS[codigo] ? `${codigo} · ${LINEAS[codigo]}` : codigo,
  }))
  const tipos = ordenarSegun(deLinea.map((s) => s.tipo), Object.keys(TIPOS_SERVICIO)).map((codigo) => ({
    valor: codigo,
    texto: TIPOS_SERVICIO[codigo] ? `${codigo} · ${TIPOS_SERVICIO[codigo]}` : codigo,
  }))
  const unidades = ordenarSegun(deLineaYTipo.map((s) => s.unidad).filter((u) => u !== ''), UNIDADES).map(
    (unidad) => ({ valor: unidad, texto: unidad }),
  )
  const resultados = deLineaYTipo
    .filter((s) => !filtro.unidad || s.unidad === filtro.unidad)
    .sort((a, b) => a.codigo.localeCompare(b.codigo))

  return {
    lineas: [{ valor: '', texto: 'Todas las líneas' }, ...lineas],
    tipos: [{ valor: '', texto: 'Todos los tipos' }, ...tipos],
    unidades: [{ valor: '', texto: 'Todas las unidades' }, ...unidades],
    resultados,
  }
}
