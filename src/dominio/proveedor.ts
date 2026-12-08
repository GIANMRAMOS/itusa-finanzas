/*
 * Reglas del maestro de proveedores (HU-06.4). TypeScript puro: valida el formulario, filtra el
 * listado y busca proveedores para el egreso. La base de datos es la autoridad; aquí solo se adelanta el aviso.
 * Los nombres se comparan con `normalizarComoBd`, igual que la unicidad de la BD (conserva los signos).
 */
import { normalizarComoBd } from './texto'
import type { Hallazgo } from './validacion'

export const NOMBRE_MIN = 2
export const NOMBRE_MAX = 100

/** Letras mínimas (caracteres sin contar espacios) para buscar un proveedor. */
export const BUSQUEDA_MINIMO = 3
/** Máximo de opciones que devuelve la búsqueda. */
export const BUSQUEDA_LIMITE = 10

export const CHIPS_PROVEEDOR = ['Todos', 'Activos', 'Inactivos'] as const

export const MENSAJE_BUSQUEDA_CORTA = 'Escribe al menos 3 letras para buscar.'
export const MENSAJE_BUSQUEDA_VACIA = 'No hay proveedores que coincidan.'

export interface FormProveedor {
  nombre: string
  /** 'activo' | 'inactivo' (solo se edita en la modificación). */
  estado: string
}

/** Lo mínimo de un proveedor para validar nombres repetidos. */
export interface ProveedorExistente {
  id: number
  nombre: string
}

/** Lo que necesita la búsqueda y el listado. */
export interface ProveedorBuscable {
  id: number
  codigo: string
  nombre: string
  nombre_norm: string
  activo: boolean
}

export type ResultadoBusquedaProveedor<T> =
  | { estado: 'corto' }
  | { estado: 'sin_coincidencias' }
  | { estado: 'resultados'; filas: T[] }

export function formProveedorVacio(nombre = ''): FormProveedor {
  return { nombre, estado: 'activo' }
}

/** Hallazgos del formulario de proveedor, sin el resumen final. */
export function validarProveedor(
  form: Pick<FormProveedor, 'nombre'>,
  existentes: readonly ProveedorExistente[],
  idActual: number | null,
): Hallazgo[] {
  const hallazgos: Hallazgo[] = []
  const nombre = form.nombre.trim()
  if (nombre.length < NOMBRE_MIN || nombre.length > NOMBRE_MAX) {
    hallazgos.push({ tipo: 'err', texto: `El nombre debe tener entre ${NOMBRE_MIN} y ${NOMBRE_MAX} caracteres.` })
    return hallazgos
  }
  const clave = normalizarComoBd(nombre)
  if (existentes.some((p) => p.id !== idActual && normalizarComoBd(p.nombre) === clave)) {
    hallazgos.push({ tipo: 'err', texto: 'Ya existe un proveedor con ese nombre.' })
  }
  return hallazgos
}

/** Texto de una opción elegida: «Nombre · Código». */
export const textoProveedor = (fila: Pick<ProveedorBuscable, 'nombre' | 'codigo'>): string =>
  `${fila.nombre} · ${fila.codigo}`

/** Filtra el listado del maestro por chip (estado) y por búsqueda en nombre o código; orden alfabético. */
export function filtrarProveedores<T extends ProveedorBuscable>(filas: readonly T[], chip: string, busqueda: string): T[] {
  const q = normalizarComoBd(busqueda)
  return filas
    .filter((p) => (chip === 'Activos' ? p.activo : chip === 'Inactivos' ? !p.activo : true))
    .filter((p) => !q || normalizarComoBd(p.nombre).includes(q) || normalizarComoBd(p.codigo).includes(q))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }))
}

const comparar = (a: string, b: string): number => a.localeCompare(b, 'es', { sensitivity: 'base' })

/**
 * Busca entre los proveedores activos: desde 3 caracteres (sin contar espacios), por nombre o código que
 * contengan el texto. Primero los que empiezan por el texto y luego el resto, cada grupo en orden alfabético.
 */
export function buscarProveedores<T extends ProveedorBuscable>(
  filas: readonly T[],
  texto: string,
  limite: number = BUSQUEDA_LIMITE,
): ResultadoBusquedaProveedor<T> {
  const q = normalizarComoBd(texto)
  if (q.replace(/ /g, '').length < BUSQUEDA_MINIMO) return { estado: 'corto' }

  const coincidencias = filas
    .filter((p) => p.activo)
    .map((p) => ({ p, nombre: p.nombre_norm || normalizarComoBd(p.nombre), codigo: normalizarComoBd(p.codigo) }))
    .filter((c) => c.nombre.includes(q) || c.codigo.includes(q))
  const empieza = (c: (typeof coincidencias)[number]): boolean => c.nombre.startsWith(q) || c.codigo.startsWith(q)
  const ordenadas = [
    ...coincidencias.filter(empieza).sort((a, b) => comparar(a.p.nombre, b.p.nombre)),
    ...coincidencias.filter((c) => !empieza(c)).sort((a, b) => comparar(a.p.nombre, b.p.nombre)),
  ]
  if (ordenadas.length === 0) return { estado: 'sin_coincidencias' }
  return { estado: 'resultados', filas: ordenadas.slice(0, limite).map((c) => c.p) }
}
