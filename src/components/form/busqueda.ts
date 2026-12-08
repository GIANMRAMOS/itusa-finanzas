/** Resultado de una búsqueda para `CampoBusqueda`: lo escrito es corto, no hay coincidencias o hay opciones. */
export type ResultadoBusqueda<T> =
  | { estado: 'corto' }
  | { estado: 'sin_coincidencias' }
  | { estado: 'resultados'; filas: T[] }

/** Texto de una opción: lo principal (en negrita) y lo secundario (en gris, por ejemplo el código). */
export interface TextoOpcion {
  principal: string
  secundario: string
}
