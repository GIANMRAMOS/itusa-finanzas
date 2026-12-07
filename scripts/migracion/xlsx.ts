/*
 * Lector mínimo de archivos .xlsx (zip + xml) sin dependencias.
 * Solo usa node:zlib. Lee valores (no estilos): para fórmulas toma el valor en caché.
 */
import { inflateRawSync } from 'node:zlib'

/** Valor de una celda: texto, número, booleano o vacío. Los errores de fórmula (#N/A…) se leen como vacío. */
export type ValorCelda = string | number | boolean | null

/** Una hoja: filas por número de fila de Excel (desde 1); cada fila es un arreglo indexado por columna (A = 0). */
export interface HojaXlsx {
  nombre: string
  filas: Map<number, ValorCelda[]>
}

export type LibroXlsx = Map<string, HojaXlsx>

const FIRMA_FIN_DIRECTORIO = 0x06054b50
const FIRMA_DIRECTORIO_CENTRAL = 0x02014b50
const FIRMA_ARCHIVO_LOCAL = 0x04034b50

/** Entradas del zip: nombre → contenido ya descomprimido. */
function leerZip(datos: Buffer): Map<string, Buffer> {
  let fin = -1
  for (let i = datos.length - 22; i >= Math.max(0, datos.length - 22 - 65535); i--) {
    if (datos.readUInt32LE(i) === FIRMA_FIN_DIRECTORIO) {
      fin = i
      break
    }
  }
  if (fin < 0) throw new Error('El archivo no es un .xlsx válido (no se encontró el directorio del zip).')
  const totalEntradas = datos.readUInt16LE(fin + 10)
  let cursor = datos.readUInt32LE(fin + 16)
  if (totalEntradas === 0xffff || cursor === 0xffffffff) {
    throw new Error('Zip64 no está soportado por el lector de .xlsx.')
  }
  const entradas = new Map<string, Buffer>()
  for (let n = 0; n < totalEntradas; n++) {
    if (datos.readUInt32LE(cursor) !== FIRMA_DIRECTORIO_CENTRAL) {
      throw new Error('El directorio central del zip está dañado.')
    }
    const metodo = datos.readUInt16LE(cursor + 10)
    const tamanoComprimido = datos.readUInt32LE(cursor + 20)
    const largoNombre = datos.readUInt16LE(cursor + 28)
    const largoExtra = datos.readUInt16LE(cursor + 30)
    const largoComentario = datos.readUInt16LE(cursor + 32)
    const posicionLocal = datos.readUInt32LE(cursor + 42)
    const nombre = datos.toString('utf8', cursor + 46, cursor + 46 + largoNombre)
    cursor += 46 + largoNombre + largoExtra + largoComentario

    if (nombre.endsWith('/')) continue
    if (datos.readUInt32LE(posicionLocal) !== FIRMA_ARCHIVO_LOCAL) {
      throw new Error(`La entrada «${nombre}» del zip está dañada.`)
    }
    const inicio = posicionLocal + 30 + datos.readUInt16LE(posicionLocal + 26) + datos.readUInt16LE(posicionLocal + 28)
    const crudo = datos.subarray(inicio, inicio + tamanoComprimido)
    if (metodo === 0) entradas.set(nombre, Buffer.from(crudo))
    else if (metodo === 8) entradas.set(nombre, inflateRawSync(crudo))
    else throw new Error(`Método de compresión ${metodo} no soportado en «${nombre}».`)
  }
  return entradas
}

const ENTIDADES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

function decodificarEntidades(texto: string): string {
  return texto.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-z]+);/g, (completo, cuerpo: string) => {
    if (cuerpo.startsWith('#x')) return String.fromCodePoint(parseInt(cuerpo.slice(2), 16))
    if (cuerpo.startsWith('#')) return String.fromCodePoint(parseInt(cuerpo.slice(1), 10))
    return ENTIDADES[cuerpo] ?? completo
  })
}

/** Atributos de una etiqueta como diccionario (el nombre incluye el prefijo, p. ej. «r:id»). */
function leerAtributos(texto: string): Record<string, string> {
  const atributos: Record<string, string> = {}
  for (const m of texto.matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)) {
    atributos[m[1]!] = decodificarEntidades(m[2]!)
  }
  return atributos
}

/** Concatena todos los <t> de un fragmento (texto simple o enriquecido), ignorando la fonética (<rPh>). */
function textoDeFragmento(fragmento: string): string {
  const sinFonetica = fragmento.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '')
  let texto = ''
  for (const m of sinFonetica.matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)) {
    texto += decodificarEntidades(m[1] ?? '')
  }
  return texto
}

function leerCadenasCompartidas(xml: string | undefined): string[] {
  if (!xml) return []
  const cadenas: string[] = []
  for (const m of xml.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)) {
    cadenas.push(textoDeFragmento(m[1] ?? ''))
  }
  return cadenas
}

/** «AB12» → columna 27 (0-based). */
function columnaDeReferencia(referencia: string): number {
  const letras = /^[A-Z]+/.exec(referencia)?.[0]
  if (!letras) throw new Error(`Referencia de celda inválida: «${referencia}».`)
  let columna = 0
  for (const letra of letras) columna = columna * 26 + (letra.charCodeAt(0) - 64)
  return columna - 1
}

function filaDeReferencia(referencia: string): number {
  const digitos = /\d+$/.exec(referencia)?.[0]
  if (!digitos) throw new Error(`Referencia de celda inválida: «${referencia}».`)
  return Number(digitos)
}

function leerHoja(nombre: string, xml: string, cadenas: string[]): HojaXlsx {
  const filas = new Map<number, ValorCelda[]>()
  for (const m of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const atributos = leerAtributos(m[1]!)
    const referencia = atributos['r']
    if (!referencia) continue
    const cuerpo = m[2] ?? ''
    const tipo = atributos['t'] ?? 'n'
    const crudo = /<v\b[^>]*?>([\s\S]*?)<\/v>/.exec(cuerpo)?.[1]

    let valor: ValorCelda = null
    if (tipo === 'inlineStr') {
      valor = textoDeFragmento(cuerpo)
    } else if (crudo !== undefined) {
      const texto = decodificarEntidades(crudo)
      if (tipo === 's') {
        const indice = Number(texto)
        const cadena = cadenas[indice]
        if (cadena === undefined) throw new Error(`${nombre}!${referencia}: índice de texto compartido inexistente (${texto}).`)
        valor = cadena
      } else if (tipo === 'str' || tipo === 'd') valor = texto
      else if (tipo === 'b') valor = texto === '1'
      else if (tipo === 'e') valor = null
      else {
        const numero = Number(texto)
        if (!Number.isFinite(numero)) throw new Error(`${nombre}!${referencia}: número inválido «${texto}».`)
        valor = numero
      }
    }

    const numeroFila = filaDeReferencia(referencia)
    let fila = filas.get(numeroFila)
    if (!fila) {
      fila = []
      filas.set(numeroFila, fila)
    }
    const columna = columnaDeReferencia(referencia)
    while (fila.length < columna) fila.push(null)
    fila[columna] = valor
  }
  return { nombre, filas }
}

/** Lee todas las hojas del libro. Aborta si usa el sistema de fechas 1904. */
export function leerXlsx(datos: Buffer): LibroXlsx {
  const entradas = leerZip(datos)
  const texto = (ruta: string): string | undefined => entradas.get(ruta)?.toString('utf8')

  const libroXml = texto('xl/workbook.xml')
  const relacionesXml = texto('xl/_rels/workbook.xml.rels')
  if (!libroXml || !relacionesXml) throw new Error('El archivo no tiene la estructura de un libro de Excel.')

  const propiedades = /<workbookPr\b([^>]*)>/.exec(libroXml)
  const fecha1904 = propiedades ? leerAtributos(propiedades[1]!)['date1904'] : undefined
  if (fecha1904 === '1' || fecha1904 === 'true') {
    throw new Error('El libro usa el sistema de fechas 1904: el lector solo soporta el sistema 1900.')
  }

  const destinos = new Map<string, string>()
  for (const m of relacionesXml.matchAll(/<Relationship\b([^>]*?)\/?>/g)) {
    const a = leerAtributos(m[1]!)
    if (a['Id'] && a['Target']) destinos.set(a['Id'], a['Target'])
  }

  const cadenas = leerCadenasCompartidas(texto('xl/sharedStrings.xml'))
  const libro: LibroXlsx = new Map()
  for (const m of libroXml.matchAll(/<sheet\b([^>]*?)\/?>/g)) {
    const a = leerAtributos(m[1]!)
    const nombre = a['name']
    const destino = destinos.get(a['r:id'] ?? '')
    if (!nombre || !destino) continue
    const ruta = destino.startsWith('/') ? destino.slice(1) : `xl/${destino}`
    const xml = texto(ruta)
    if (xml === undefined) throw new Error(`Falta el archivo de la hoja «${nombre}» (${ruta}).`)
    libro.set(nombre, leerHoja(nombre, xml, cadenas))
  }
  return libro
}
