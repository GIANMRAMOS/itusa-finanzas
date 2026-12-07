/*
 * Dinero y números: redondeo sin error de flotante (A6) y formatos de pantalla.
 * Los montos se muestran como en el prototipo: $1,234.56 (en-US).
 */

/** Redondea a 2 decimales pasando por centavos enteros. */
export function redondear2(n: number): number {
  const centavos = Math.round((n + Math.sign(n) * Number.EPSILON) * 100)
  return centavos / 100
}

/** $1,234.56 · -$1,234.56 */
export function formatoMoneda(n: number | null | undefined): string {
  const valor = redondear2(n ?? 0)
  const texto = Math.abs(valor).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return `${valor < 0 ? '-$' : '$'}${texto}`
}

/** Horas con dos decimales: 5.25 · 12.00 */
export function formatoHoras(n: number | null | undefined): string {
  return redondear2(n ?? 0).toFixed(2)
}

/** $1,235 (sin decimales) */
export function formatoMonedaEntera(n: number | null | undefined): string {
  const valor = Math.round(n ?? 0)
  return `${valor < 0 ? '-$' : '$'}${Math.abs(valor).toLocaleString('en-US')}`
}

/** Porcentaje de a sobre b con un decimal; '—' si no hay base o el monto es despreciable. */
export function formatoPorcentaje(a: number, b: number): string {
  if (!b || Math.abs(b) < 0.005 || Math.abs(a) < 0.5) return '—'
  return `${((a / b) * 100).toFixed(1)}%`
}

/** Lee un número escrito con punto o coma decimal. Devuelve NaN si no es un número. */
export function parsearNumero(texto: string | number | null | undefined): number {
  const limpio = String(texto ?? '').trim().replace(',', '.')
  if (limpio === '') return NaN
  return Number(limpio)
}
