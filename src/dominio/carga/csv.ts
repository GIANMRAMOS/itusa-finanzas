/*
 * Lector CSV (RFC 4180): campos entre comillas con comas y saltos de línea, comillas escapadas con "",
 * fin de línea CRLF, LF o CR, BOM de UTF-8 al inicio y filas de distinto largo. TypeScript puro.
 */

const BOM_UTF8 = 0xfeff

/** Convierte el texto de un CSV en filas de campos. Una línea en blanco da la fila `['']`. */
export function parsearCsv(texto: string): string[][] {
  const contenido = texto.charCodeAt(0) === BOM_UTF8 ? texto.slice(1) : texto
  const filas: string[][] = []
  let fila: string[] = []
  let campo = ''
  let entreComillas = false

  const cerrarCampo = () => {
    fila.push(campo)
    campo = ''
  }
  const cerrarFila = () => {
    cerrarCampo()
    filas.push(fila)
    fila = []
  }

  for (let i = 0; i < contenido.length; i++) {
    const caracter = contenido[i]
    if (entreComillas) {
      if (caracter !== '"') {
        campo += caracter
      } else if (contenido[i + 1] === '"') {
        campo += '"'
        i++
      } else {
        entreComillas = false
      }
    } else if (caracter === '"' && campo === '') {
      entreComillas = true
    } else if (caracter === ',') {
      cerrarCampo()
    } else if (caracter === '\n') {
      cerrarFila()
    } else if (caracter === '\r') {
      if (contenido[i + 1] === '\n') i++
      cerrarFila()
    } else {
      campo += caracter
    }
  }
  // Última fila sin salto de línea al final.
  if (campo !== '' || fila.length > 0) cerrarFila()
  return filas
}
