/*
 * Utilidades de texto para búsquedas y detección de parecidos.
 * TypeScript puro: sin Vue ni Supabase.
 */

/** Minúsculas, sin tildes ni signos, con espacios colapsados. Sirve para comparar y buscar. */
export function normalizar(texto: string | null | undefined): string {
  return String(texto ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Igual que `interno.normalizar` de la base: minúsculas, sin tildes y con espacios colapsados,
 * pero conservando los signos («lt-» sigue siendo «lt-»). Sirve para comparar con la unicidad de la BD.
 */
export function normalizarComoBd(texto: string | null | undefined): string {
  return String(texto ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

const DISTANCIA_MAXIMA = 2
const DISTANCIA_FUERA_DE_RANGO = 9

/**
 * Distancia de Levenshtein acotada: devuelve 9 si la diferencia de largo supera 2
 * o si ninguna ruta puede quedar en 2 o menos.
 */
export function levenshteinAcotado(a: string, b: string): number {
  if (a === b) return 0
  if (Math.abs(a.length - b.length) > DISTANCIA_MAXIMA) return DISTANCIA_FUERA_DE_RANGO
  let anterior: number[] = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const actual: number[] = [i]
    let minimoFila = i
    for (let j = 1; j <= b.length; j++) {
      const costo = a[i - 1] === b[j - 1] ? 0 : 1
      const valor = Math.min((anterior[j] ?? 0) + 1, (actual[j - 1] ?? 0) + 1, (anterior[j - 1] ?? 0) + costo)
      actual[j] = valor
      if (valor < minimoFila) minimoFila = valor
    }
    if (minimoFila > DISTANCIA_MAXIMA) return DISTANCIA_FUERA_DE_RANGO
    anterior = actual
  }
  return anterior[b.length] ?? DISTANCIA_FUERA_DE_RANGO
}

/** Dos nombres se parecen si son iguales, uno contiene al otro (largo mínimo 5) o difieren en 2 letras o menos. */
export function sonParecidos(a: string, b: string): boolean {
  const x = normalizar(a)
  const y = normalizar(b)
  if (!x || !y) return false
  if (x === y) return true
  if (Math.min(x.length, y.length) >= 5 && (x.includes(y) || y.includes(x))) return true
  return levenshteinAcotado(x, y) <= DISTANCIA_MAXIMA
}

/** Cantidad de letras (incluye acentos y ñ). */
export function contarLetras(texto: string): number {
  return (texto.match(/[A-Za-zÁÉÍÓÚÑáéíóúñ]/g) ?? []).length
}

/** Texto vacío o solo espacios → null; el resto, tal cual. */
export const textoONulo = (valor: string | null): string | null => (valor === null || valor.trim() === '' ? null : valor)

/** Los formularios aceptan coma decimal (parsearNumero); la BD solo entiende el punto. */
export const numeroParaBd = (valor: string | null): string | null => textoONulo(valor)?.trim().replace(',', '.') ?? null
