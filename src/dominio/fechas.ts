/*
 * Fechas de la pantalla. Las fechas viajan como texto ISO (YYYY-MM-DD) y el cálculo es en UTC,
 * así no depende de la zona horaria del navegador. El "hoy" lo da el servidor (A7).
 */

const MESES_ABREVIADOS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']

/** Días entre dos fechas ISO (a − b). */
export function diasEntre(a: string, b: string): number {
  return Math.round((new Date(`${a}T00:00:00Z`).getTime() - new Date(`${b}T00:00:00Z`).getTime()) / 86_400_000)
}

/** '2026-09' → 'Sep 2026'; devuelve null si el texto no es un mes válido. */
export function nombreMes(ym: string): string | null {
  const coincidencia = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(ym)
  if (!coincidencia) return null
  const mes = MESES_ABREVIADOS[Number(coincidencia[2]) - 1]
  return mes ? `${mes} ${coincidencia[1]}` : null
}

/** '2026-09-01' → '2026-09' */
export function mesDeFecha(fecha: string): string {
  return fecha.slice(0, 7)
}

/** '2026-11' → '2026-11-30'; cuenta los años bisiestos. Devuelve null si el texto no es un mes válido. */
export function ultimoDiaMes(ym: string): string | null {
  if (nombreMes(ym) === null) return null
  const [anio, mes] = ym.split('-').map(Number) as [number, number]
  const dia = new Date(Date.UTC(anio, mes, 0)).getUTCDate()
  return `${ym}-${String(dia).padStart(2, '0')}`
}

/** Fecha ISO real (YYYY-MM-DD): rechaza formatos distintos y días que no existen. */
export function esFechaIso(texto: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false
  const fecha = new Date(`${texto}T00:00:00Z`)
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === texto
}
