import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { descargarTexto } from '../useDescargaArchivo'

describe('descargarTexto', () => {
  let blobs: Blob[]
  let clic: ReturnType<typeof vi.spyOn>
  let nombres: string[]

  beforeEach(() => {
    blobs = []
    nombres = []
    URL.createObjectURL = vi.fn((blob: Blob | MediaSource) => {
      blobs.push(blob as Blob)
      return 'blob:falso'
    })
    URL.revokeObjectURL = vi.fn()
    clic = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      nombres.push(this.download)
    })
  })

  afterEach(() => {
    clic.mockRestore()
  })

  it('descarga con el nombre, el BOM y el tipo CSV por defecto', async () => {
    descargarTexto('reporte.csv', 'a;b\n1;2')
    expect(nombres).toEqual(['reporte.csv'])
    expect(blobs[0]!.type).toBe('text/csv;charset=utf-8')
    const bytes = new Uint8Array(await blobs[0]!.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    expect(new TextDecoder().decode(bytes.slice(3))).toBe('a;b\n1;2')
  })

  it('acepta otro tipo, libera la URL y no deja el enlace en el documento', () => {
    descargarTexto('nota.txt', 'hola', 'text/plain')
    expect(blobs[0]!.type).toBe('text/plain')
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:falso')
    expect(document.querySelector('a[download]')).toBeNull()
  })
})
