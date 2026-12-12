/*
 * Apoyo para las escrituras directas a tablas: con RLS, un update que no pasa la política no da error,
 * solo afecta 0 filas. Estas ayudas convierten ese caso en un error de negocio que `traducirError` entiende.
 */

/** Error con la misma forma que el que devuelve la base para un `raise exception` de negocio (P0001). */
export function errorNegocio(codigo: string, detalle = ''): { code: string; message: string; details: string } {
  return { code: 'P0001', message: codigo, details: detalle }
}

/** Lanza SIN_PERMISO si la escritura (con `.select()`) no afectó ninguna fila. */
export function exigirFilas(data: unknown): void {
  if (!Array.isArray(data) || data.length === 0) throw errorNegocio('SIN_PERMISO')
}
