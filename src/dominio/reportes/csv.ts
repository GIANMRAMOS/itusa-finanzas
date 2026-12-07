/*
 * CSV de Reportes (EP-08). TypeScript puro. Decisión GATE 1 (opción B): CSV para Excel en inglés de EE. UU.
 * Separador coma, fin de línea CRLF, montos y horas como número sin formato (punto decimal, sin $ ni miles),
 * porcentajes y "—" como en pantalla. Sin BOM: lo agrega la descarga (useDescargaArchivo).
 */
import { redondear2 } from '../dinero'
import type { TablaCualquiera } from './tabla'

const SEPARADOR = ','
const FIN_LINEA = '\r\n'

/**
 * Celda del CSV. Los números van sin formato; el texto va entre comillas si trae coma, comilla, salto de
 * línea o espacios en los bordes, duplicando las comillas. El texto que empieza con "=", "+" o "@" lleva un
 * espacio delante para que Excel no lo tome como fórmula (por ejemplo "= Utilidad bruta").
 */
export function celdaCsv(valor: string | number | null | undefined): string {
  if (valor === null || valor === undefined) return ''
  if (typeof valor === 'number') return String(redondear2(valor))
  const texto = /^[=+@]/.test(valor) ? ` ${valor}` : valor
  const necesitaComillas = /[,"\r\n]/.test(texto) || texto !== texto.trim()
  return necesitaComillas ? `"${texto.replace(/"/g, '""')}"` : texto
}

function lineaCsv(celdas: readonly (string | number | null | undefined)[]): string {
  return celdas.map(celdaCsv).join(SEPARADOR)
}

/** Un bloque: título, encabezados, todas las filas (no solo la página) y el pie. */
export function tablaACsv(tabla: TablaCualquiera): string {
  const lineas = [lineaCsv([tabla.titulo]), lineaCsv(tabla.columnas.map((c) => c.etiqueta))]
  for (const fila of tabla.filas) {
    lineas.push(lineaCsv(tabla.columnas.map((c) => (c.csv ? c.csv(fila) : c.valor(fila)))))
  }
  if (tabla.pie) lineas.push(lineaCsv(tabla.pie.csv))
  return lineas.join(FIN_LINEA)
}

/** Todas las tablas de la pestaña, separadas por una línea vacía, con CRLF al final. */
export function reporteACsv(tablas: readonly TablaCualquiera[]): string {
  return tablas.map(tablaACsv).join(FIN_LINEA + FIN_LINEA) + FIN_LINEA
}
