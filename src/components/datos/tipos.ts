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

/** Destino de navegación como objeto plano (sin depender de vue-router). */
export interface DestinoRuta {
  name: string
  query?: Record<string, string>
}

/** Tarjeta de pendientes de la pantalla de Inicio. */
export interface TarjetaPendiente {
  clave: string
  titulo: string
  /** Número o texto grande de la tarjeta (por ejemplo '3' o '2.75 h'). */
  conteo: string
  nota: string
  clase: 'ok' | 'crit' | ''
  etiqueta: 'Al día' | 'Afecta el cierre' | null
  cta: 'Ver' | 'Resolver'
  destino: DestinoRuta
}
