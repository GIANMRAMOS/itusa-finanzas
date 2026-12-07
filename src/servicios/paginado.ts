/*
 * PostgREST corta cada respuesta en `max_rows` filas (1,000 por defecto) sin avisar. Para leer una
 * vista completa se piden páginas con `range` hasta recibir una incompleta. Quien lo use debe
 * ordenar por una clave única para que las páginas no se solapen ni se salten filas.
 */

/** Filas por página; coincide con el `max_rows` de PostgREST. */
export const TAMANO_PAGINA = 1000

export interface RespuestaPagina {
  data: unknown[] | null
  error: unknown
}

/** Lee todas las filas pidiendo `[desde, hasta]` página por página; propaga el primer error. */
export async function leerTodasLasFilas<T>(
  pedirPagina: (desde: number, hasta: number) => PromiseLike<RespuestaPagina>,
): Promise<T[]> {
  const filas: T[] = []
  for (let desde = 0; ; desde += TAMANO_PAGINA) {
    const { data, error } = await pedirPagina(desde, desde + TAMANO_PAGINA - 1)
    if (error) throw error
    const pagina = (data ?? []) as T[]
    filas.push(...pagina)
    if (pagina.length < TAMANO_PAGINA) return filas
  }
}
