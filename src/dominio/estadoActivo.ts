/*
 * Estado Activo/Inactivo de los maestros que se desactivan (técnicos y subcategorías; proveedores
 * ya lo tienen). Desactivar no afecta lo ya registrado: solo deja de ofrecerse en los selectores (D43).
 */

export const CHIPS_ESTADO = ['Todos', 'Activos', 'Inactivos'] as const

export const OPCIONES_ESTADO = [
  { valor: 'activo', texto: 'Activo' },
  { valor: 'inactivo', texto: 'Inactivo' },
]

/** Texto del estado para formularios y etiquetas. */
export const textoEstado = (activo: boolean): 'activo' | 'inactivo' => (activo ? 'activo' : 'inactivo')

/** Filtra por el chip de estado ('Activos', 'Inactivos'; cualquier otro valor deja todo). */
export function filtrarPorEstado<T extends { activo: boolean }>(filas: readonly T[], chip: string): T[] {
  return filas.filter((f) => (chip === 'Activos' ? f.activo : chip === 'Inactivos' ? !f.activo : true))
}
