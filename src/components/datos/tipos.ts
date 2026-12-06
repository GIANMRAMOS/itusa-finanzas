/** Definición de una columna de TablaDatos. */
export interface Columna<T> {
  /** Identificador único; también nombra la ranura `celda-<clave>`. */
  clave: string
  etiqueta: string
  /** Alinea a la derecha y usa cifras tabulares. */
  numerica?: boolean
  /** Texto de la celda. */
  valor: (fila: T) => string | number | null
  /** Segunda línea más pequeña bajo el valor. */
  sub?: (fila: T) => string
  /** Valor para ordenar; si falta se ordena por `valor`. */
  orden?: (fila: T) => number | string
  /** Clases extra de la celda (por ejemplo 'neg'). */
  clase?: (fila: T) => string
  /** Sin encabezado ordenable. */
  sinOrden?: boolean
}

export interface TarjetaKpi {
  etiqueta: string
  valor: string | number
  nota?: string
  /** Resalta la tarjeta principal. */
  clave?: boolean
  clase?: string
}

export interface OpcionCampo {
  valor: string
  texto: string
}
