/*
 * Normalización de textos y fechas para la migración.
 * TypeScript puro: replica en Node lo que la base hace en `interno.normalizar`.
 */
import { sonParecidos } from '../../src/dominio/texto.ts'

/**
 * Réplica de `interno.normalizar`: minúsculas, sin tildes, espacios colapsados y recortados.
 * A diferencia de `normalizar` del front, NO quita signos: sirve para predecir choques de unicidad en la base.
 */
export function normalizarBD(texto: string | null | undefined): string {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/** Dos nombres de cliente se consideran parecidos según el mismo algoritmo del front. */
export { sonParecidos }

const MS_POR_DIA = 86_400_000
const BASE_1900 = Date.UTC(1899, 11, 30)
const SERIAL_MINIMO = 61 // el sistema 1900 de Excel inventa el 29-feb-1900: antes del 1-mar-1900 no se acepta
const SERIAL_MAXIMO = 2_958_465 // 31-dic-9999

/** Serial de Excel (sistema 1900) → `AAAA-MM-DD`. Devuelve null si no es un serial válido. */
export function serialAFecha(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < SERIAL_MINIMO || serial > SERIAL_MAXIMO) return null
  const fecha = new Date(BASE_1900 + Math.floor(serial) * MS_POR_DIA)
  return fecha.toISOString().slice(0, 10)
}

/** Acepta `AAAA-MM-DD` real (calendario válido) y devuelve la misma cadena; si no, null. */
export function fechaIsoValida(texto: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) return null
  const fecha = new Date(`${texto}T00:00:00Z`)
  return Number.isNaN(fecha.getTime()) || fecha.toISOString().slice(0, 10) !== texto ? null : texto
}

/** `AAAA-MM-DD` → `AAAA-MM`. */
export function anioMes(fecha: string): string {
  return fecha.slice(0, 7)
}

/** Cantidad de decimales significativos de un número, ignorando el ruido binario más allá del 6.º (33.3333 → 4). */
export function decimales(valor: number): number {
  if (!Number.isFinite(valor)) return 0
  const texto = String(Number(valor.toFixed(6)))
  if (texto.includes('e-')) return 6
  return texto.split('.')[1]?.length ?? 0
}

/**
 * Convierte a centavos enteros redondeando mitad hacia afuera del cero, igual que `round(x, 2)` de Postgres sobre numeric.
 * Se redondea sobre la representación decimal (6 decimales) y no sobre el binario: 1.005 da 101 y -1.005 da -101.
 */
export function aCentavos(valor: number): number {
  if (!Number.isFinite(valor)) return 0
  const [entera = '0', fraccion = '000000'] = Math.abs(valor).toFixed(6).split('.')
  const centavos = Number(entera) * 100 + Number(fraccion.slice(0, 2)) + (Number(fraccion[2]) >= 5 ? 1 : 0)
  return valor < 0 && centavos !== 0 ? -centavos : centavos
}
