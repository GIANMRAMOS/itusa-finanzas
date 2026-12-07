/*
 * Sumas de filas mensuales para los reportes (EP-08). TypeScript puro.
 * Todo el dinero y las horas pasan por redondear2 (A6) para no arrastrar error de flotante.
 */
import { redondear2 } from '../dinero'

/** Nombres de los campos numéricos de T. */
export type CampoNumerico<T> = { [K in keyof T]: T[K] extends number ? K : never }[keyof T]

/** Suma los `campos` de todas las filas; cada total sale redondeado a 2 decimales. */
export function sumarCampos<T, C extends CampoNumerico<T>>(filas: readonly T[], campos: readonly C[]): Record<C, number> {
  const totales = {} as Record<C, number>
  for (const campo of campos) {
    let total = 0
    for (const fila of filas) total += fila[campo] as number
    totales[campo] = redondear2(total)
  }
  return totales
}

/** Agrupa por `clave` (en orden de aparición) y suma los `campos` de cada grupo. */
export function sumarPor<T, K, C extends CampoNumerico<T>>(
  filas: readonly T[],
  clave: (fila: T) => K,
  campos: readonly C[],
): Map<K, Record<C, number>> {
  const grupos = new Map<K, T[]>()
  for (const fila of filas) {
    const k = clave(fila)
    const grupo = grupos.get(k)
    if (grupo) grupo.push(fila)
    else grupos.set(k, [fila])
  }
  const resultado = new Map<K, Record<C, number>>()
  for (const [k, grupo] of grupos) resultado.set(k, sumarCampos(grupo, campos))
  return resultado
}
