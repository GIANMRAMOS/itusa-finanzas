/*
 * Tipo común de los hallazgos (errores y advertencias) que producen las validaciones.
 */

export type Severidad = 'error' | 'advertencia'

export interface Hallazgo {
  severidad: Severidad
  /** Código estable, p. ej. `E-FAC-CLIENTE-INEXISTENTE`. */
  codigo: string
  /** Hoja del Excel (o nombre del archivo de decisiones). */
  hoja: string
  /** Fila del Excel; null si el hallazgo es de la hoja completa. */
  fila: number | null
  mensaje: string
}

export function error(codigo: string, hoja: string, fila: number | null, mensaje: string): Hallazgo {
  return { severidad: 'error', codigo, hoja, fila, mensaje }
}

export function advertencia(codigo: string, hoja: string, fila: number | null, mensaje: string): Hallazgo {
  return { severidad: 'advertencia', codigo, hoja, fila, mensaje }
}
