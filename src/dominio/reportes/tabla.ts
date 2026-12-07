/*
 * Definición única de tabla para la pantalla y para el CSV de Reportes (EP-08).
 * Cada columna trae su texto de pantalla (`valor`) y, si hace falta, su valor de CSV (`csv`),
 * así lo que se exporta es lo que se ve (HU-08.5 Esc. 2).
 */
import { formatoHoras, formatoMoneda, formatoMonedaEntera, formatoPorcentaje, redondear2 } from '../dinero'

/** Texto que se muestra cuando una razón no tiene base. */
export const SIN_DATO = '—'

/** Estructuralmente compatible con Columna<T> de components/datos/tipos.ts. */
export interface ColumnaReporte<T> {
  clave: string
  etiqueta: string
  numerica?: boolean
  /** Texto de pantalla. */
  valor: (fila: T) => string | number | null
  /** Valor para ordenar; si falta se ordena por `valor`. */
  orden?: (fila: T) => number | string
  clase?: (fila: T) => string
  sinOrden?: boolean
  /** Valor del CSV; si falta se usa `valor`. */
  csv?: (fila: T) => string | number
}

export interface PieReporte {
  /** Una celda de texto por columna. */
  pantalla: string[]
  csv: (string | number)[]
}

export interface TablaReporte<T> {
  id: string
  titulo: string
  columnas: ColumnaReporte<T>[]
  filas: T[]
  clave: (fila: T) => string | number
  pie?: PieReporte
  claseFila?: (fila: T) => string
  /** Clases extra de la tabla (por ejemplo 'stmt'). */
  clase?: string
  sinOrden?: boolean
  /** 0 = sin paginar. */
  tamanoPagina: number
  vacio: { titulo: string; sub?: string }
  nota?: string
}

/** Tabla de cualquier tipo de fila (para listas heterogéneas de la pestaña y el CSV). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type TablaCualquiera = TablaReporte<any>

type Extra<T> = Pick<ColumnaReporte<T>, 'clase' | 'sinOrden'>

const MENOR_NUMERO = -Number.MAX_VALUE

/** Monto con centavos: '$1,234.56'; CSV: 1234.56. */
export function colMoneda<T>(clave: string, etiqueta: string, monto: (fila: T) => number, extra: Extra<T> = {}): ColumnaReporte<T> {
  return {
    clave,
    etiqueta,
    numerica: true,
    valor: (f) => formatoMoneda(monto(f)),
    orden: (f) => monto(f),
    csv: (f) => redondear2(monto(f)),
    ...extra,
  }
}

/** Monto sin decimales: '$1,235'; CSV: 1234.56 (sin perder los centavos). */
export function colMonedaEntera<T>(clave: string, etiqueta: string, monto: (fila: T) => number, extra: Extra<T> = {}): ColumnaReporte<T> {
  return {
    clave,
    etiqueta,
    numerica: true,
    valor: (f) => formatoMonedaEntera(monto(f)),
    orden: (f) => monto(f),
    csv: (f) => redondear2(monto(f)),
    ...extra,
  }
}

/** Horas con dos decimales: '12.00'; CSV: 12. */
export function colHoras<T>(clave: string, etiqueta: string, horas: (fila: T) => number, extra: Extra<T> = {}): ColumnaReporte<T> {
  return {
    clave,
    etiqueta,
    numerica: true,
    valor: (f) => formatoHoras(horas(f)),
    orden: (f) => horas(f),
    csv: (f) => redondear2(horas(f)),
    ...extra,
  }
}

/** Entero con miles: '1,200'; CSV: 1200. */
export function colEntero<T>(clave: string, etiqueta: string, n: (fila: T) => number, extra: Extra<T> = {}): ColumnaReporte<T> {
  return {
    clave,
    etiqueta,
    numerica: true,
    valor: (f) => n(f).toLocaleString('en-US'),
    orden: (f) => n(f),
    csv: (f) => n(f),
    ...extra,
  }
}

/** Porcentaje de a sobre b ('50.0%' o '—' sin base); el CSV lleva el mismo texto que la pantalla. */
export function colPct<T>(clave: string, etiqueta: string, a: (fila: T) => number, b: (fila: T) => number, extra: Extra<T> = {}): ColumnaReporte<T> {
  return {
    clave,
    etiqueta,
    numerica: true,
    valor: (f) => formatoPorcentaje(a(f), b(f)),
    orden: (f) => (b(f) ? a(f) / b(f) : MENOR_NUMERO),
    ...extra,
  }
}

/** Razón a / b con el formato dado; '—' si no hay base. En el CSV va el número sin formato. */
export function colRazon<T>(
  clave: string,
  etiqueta: string,
  a: (fila: T) => number,
  b: (fila: T) => number,
  formato: (n: number) => string,
  extra: Extra<T> = {},
): ColumnaReporte<T> {
  return {
    clave,
    etiqueta,
    numerica: true,
    valor: (f) => (b(f) > 0.005 ? formato(a(f) / b(f)) : SIN_DATO),
    orden: (f) => (b(f) > 0.005 ? a(f) / b(f) : MENOR_NUMERO),
    csv: (f) => (b(f) > 0.005 ? redondear2(a(f) / b(f)) : SIN_DATO),
    ...extra,
  }
}

/** Monto por hora: '$65.00' o '—' sin horas. */
export function colPorHora<T>(clave: string, etiqueta: string, monto: (fila: T) => number, horas: (fila: T) => number, extra: Extra<T> = {}): ColumnaReporte<T> {
  return colRazon(clave, etiqueta, monto, horas, formatoMoneda, extra)
}

/** Texto simple, con la misma cadena en pantalla y en el CSV. */
export function colTexto<T>(clave: string, etiqueta: string, texto: (fila: T) => string, extra: Extra<T> = {}): ColumnaReporte<T> {
  return { clave, etiqueta, valor: texto, ...extra }
}

/** Clase 'neg' para las cifras negativas (utilidades en pérdida). */
export function claseNegativa(valor: number): string {
  return valor < 0 ? 'neg' : ''
}

/** Celda del pie con su texto de pantalla y su valor de CSV. */
export interface CeldaPie {
  texto: string
  csv: string | number
}

export const celdaTexto = (texto: string): CeldaPie => ({ texto, csv: texto })
export const celdaMoneda = (n: number): CeldaPie => ({ texto: formatoMoneda(n), csv: redondear2(n) })
export const celdaMonedaEntera = (n: number): CeldaPie => ({ texto: formatoMonedaEntera(n), csv: redondear2(n) })
export const celdaHoras = (n: number): CeldaPie => ({ texto: formatoHoras(n), csv: redondear2(n) })
export const celdaEntero = (n: number): CeldaPie => ({ texto: n.toLocaleString('en-US'), csv: n })
export const celdaPct = (a: number, b: number): CeldaPie => celdaTexto(formatoPorcentaje(a, b))

/** a / b con el formato dado; '—' si no hay base. */
export function celdaRazon(a: number, b: number, formato: (n: number) => string): CeldaPie {
  return b > 0.005 ? { texto: formato(a / b), csv: redondear2(a / b) } : celdaTexto(SIN_DATO)
}

/** Arma el pie de pantalla y de CSV a partir de una celda por columna. */
export function armarPie(celdas: readonly CeldaPie[]): PieReporte {
  return { pantalla: celdas.map((c) => c.texto), csv: celdas.map((c) => c.csv) }
}
