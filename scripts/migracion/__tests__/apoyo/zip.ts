/*
 * Escritor mínimo de zip para armar libros .xlsx sintéticos en las pruebas.
 * Soporta método 0 (sin comprimir) y 8 (deflate).
 */
import { deflateRawSync } from 'node:zlib'

export interface EntradaZip {
  nombre: string
  contenido: string | Buffer
  /** 0 = sin comprimir; 8 = deflate (por defecto). */
  metodo?: 0 | 8
}

const TABLA_CRC = (() => {
  const tabla = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    tabla[n] = c >>> 0
  }
  return tabla
})()

function crc32(datos: Buffer): number {
  let c = 0xffffffff
  for (const byte of datos) c = TABLA_CRC[(c ^ byte) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

export function construirZip(entradas: EntradaZip[]): Buffer {
  const locales: Buffer[] = []
  const centrales: Buffer[] = []
  let posicion = 0
  for (const entrada of entradas) {
    const nombre = Buffer.from(entrada.nombre, 'utf8')
    const original = Buffer.isBuffer(entrada.contenido) ? entrada.contenido : Buffer.from(entrada.contenido, 'utf8')
    const metodo = entrada.metodo ?? 8
    const guardado = metodo === 8 ? deflateRawSync(original) : original
    const crc = crc32(original)

    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(metodo, 8)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(guardado.length, 18)
    local.writeUInt32LE(original.length, 22)
    local.writeUInt16LE(nombre.length, 26)
    locales.push(local, nombre, guardado)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(metodo, 10)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(guardado.length, 20)
    central.writeUInt32LE(original.length, 24)
    central.writeUInt16LE(nombre.length, 28)
    central.writeUInt32LE(posicion, 42)
    centrales.push(central, nombre)
    posicion += local.length + nombre.length + guardado.length
  }
  const directorio = Buffer.concat(centrales)
  const fin = Buffer.alloc(22)
  fin.writeUInt32LE(0x06054b50, 0)
  fin.writeUInt16LE(entradas.length, 8)
  fin.writeUInt16LE(entradas.length, 10)
  fin.writeUInt32LE(directorio.length, 12)
  fin.writeUInt32LE(posicion, 16)
  return Buffer.concat([...locales, directorio, fin])
}
