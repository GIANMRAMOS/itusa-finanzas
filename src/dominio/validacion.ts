/*
 * Resultado de la validación en vivo de un formulario.
 * Errores bloquean; advertencias exigen confirmar; info y ok solo informan.
 */

export type TipoHallazgo = 'err' | 'warn' | 'info' | 'ok'

export interface Hallazgo {
  tipo: TipoHallazgo
  texto: string
}

export const hayErrores = (hallazgos: readonly Hallazgo[]): boolean => hallazgos.some((h) => h.tipo === 'err')

export const hayAdvertencias = (hallazgos: readonly Hallazgo[]): boolean => hallazgos.some((h) => h.tipo === 'warn')

/** Sin errores, antepone el resumen: 'Listo para guardar.' o 'Sin errores. Revisa las advertencias.' */
export function conResumen(hallazgos: Hallazgo[]): Hallazgo[] {
  if (hayErrores(hallazgos)) return hallazgos
  const texto = hayAdvertencias(hallazgos) ? 'Sin errores. Revisa las advertencias.' : 'Listo para guardar.'
  return [{ tipo: 'ok', texto }, ...hallazgos]
}

/** Se puede guardar sin errores y, si hay advertencias, solo tras confirmarlas. */
export function puedeGuardar(hallazgos: readonly Hallazgo[], confirmado: boolean): boolean {
  if (hayErrores(hallazgos)) return false
  return !hayAdvertencias(hallazgos) || confirmado
}
