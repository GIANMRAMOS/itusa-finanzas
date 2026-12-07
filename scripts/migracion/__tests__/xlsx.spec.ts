// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { leerXlsx } from '../xlsx.ts'
import { construirZip } from './apoyo/zip.ts'
import { construirLibro, datosSinteticos, libroSintetico } from './fixtures/datos-sinteticos.ts'

const HOJA = (celdas: string): string => `<?xml version="1.0"?><worksheet><sheetData>${celdas}</sheetData></worksheet>`

/** Libro de una sola hoja con los XML a mano, para probar casos del formato real. */
function libroMinimo(opciones: { hoja: string; compartidas?: string; libroExtra?: string; metodo?: 0 | 8 }): Buffer {
  const metodo = opciones.metodo ?? 8
  return construirZip([
    {
      nombre: 'xl/workbook.xml',
      contenido: `<workbook xmlns:r="x"><workbookPr${opciones.libroExtra ?? ''}/><sheets><sheet name="Datos" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      metodo,
    },
    { nombre: 'xl/_rels/workbook.xml.rels', contenido: '<Relationships><Relationship Id="rId1" Type="t" Target="/xl/worksheets/sheet1.xml"/></Relationships>', metodo },
    ...(opciones.compartidas ? [{ nombre: 'xl/sharedStrings.xml', contenido: opciones.compartidas, metodo }] : []),
    { nombre: 'xl/worksheets/sheet1.xml', contenido: opciones.hoja, metodo },
  ])
}

describe('leerXlsx', () => {
  it('lee el mismo contenido con textos en línea y con textos compartidos', () => {
    const enLinea = leerXlsx(libroSintetico({ textos: 'inline' }))
    const compartidos = leerXlsx(libroSintetico({ textos: 'compartidos' }))
    expect([...enLinea.keys()]).toEqual([...compartidos.keys()])
    expect(enLinea.get('Clientes')!.filas.get(4)![0]).toBe('Alfa Servicios SA')
    expect(compartidos.get('Clientes')!.filas.get(4)![0]).toBe('Alfa Servicios SA')
    expect(compartidos.get('Clientes')!.filas).toEqual(enLinea.get('Clientes')!.filas)
  })

  it('lee entradas sin comprimir (método 0) igual que las comprimidas', () => {
    const datos = datosSinteticos()
    const a = leerXlsx(construirLibro(datos, { metodo: 0 }))
    const b = leerXlsx(construirLibro(datos, { metodo: 8 }))
    expect(a.get('Facturas')!.filas).toEqual(b.get('Facturas')!.filas)
  })

  it('une el texto enriquecido, ignora la fonética y decodifica entidades', () => {
    const compartidas =
      '<sst><si><r><t>Pérez </t></r><r><rPr/><t xml:space="preserve">&amp; Hijos &lt;SA&gt; &#65;&#x42;</t></r><rPh sb="0"><t>ignorado</t></rPh></si></sst>'
    const libro = leerXlsx(libroMinimo({ compartidas, hoja: HOJA('<row r="1"><c r="A1" t="s"><v>0</v></c></row>') }))
    expect(libro.get('Datos')!.filas.get(1)![0]).toBe('Pérez & Hijos <SA> AB')
  })

  it('lee tipos de celda: número, texto de fórmula, booleano y error', () => {
    const hoja = HOJA(
      '<row r="1"><c r="A1"><v>12.5</v></c><c r="B1" t="str"><f>x</f><v>texto</v></c><c r="C1" t="b"><v>1</v></c><c r="D1" t="e"><v>#N/A</v></c><c r="E1" t="inlineStr"><is><r><t>a</t></r><r><t>b</t></r></is></c></row>',
    )
    const fila = leerXlsx(libroMinimo({ hoja })).get('Datos')!.filas.get(1)!
    expect(fila).toEqual([12.5, 'texto', true, null, 'ab'])
  })

  it('maneja celdas vacías sin <v> y filas o columnas salteadas', () => {
    const hoja = HOJA('<row r="4"><c r="A4"><v>1</v></c><c r="C4" s="2"/><c r="D4"><f>1+1</f></c></row><row r="10"><c r="B10" t="inlineStr"><is><t>x</t></is></c></row>')
    const filas = leerXlsx(libroMinimo({ hoja })).get('Datos')!.filas
    expect(filas.get(4)).toEqual([1, null, null, null])
    expect(filas.get(10)).toEqual([null, 'x'])
    expect([...filas.keys()]).toEqual([4, 10])
  })

  it('aborta si el libro usa el sistema de fechas 1904', () => {
    expect(() => leerXlsx(libroMinimo({ hoja: HOJA(''), libroExtra: ' date1904="1"' }))).toThrow(/1904/)
  })

  it('falla con un mensaje claro si no es un zip, si falta el archivo de una hoja o si el índice de texto no existe', () => {
    expect(() => leerXlsx(Buffer.from('esto no es un xlsx'))).toThrow(/no es un \.xlsx válido/)
    const sinHoja = construirZip([
      { nombre: 'xl/workbook.xml', contenido: '<workbook xmlns:r="x"><sheets><sheet name="Datos" sheetId="1" r:id="rId1"/></sheets></workbook>' },
      { nombre: 'xl/_rels/workbook.xml.rels', contenido: '<Relationships><Relationship Id="rId1" Type="t" Target="worksheets/sheet1.xml"/></Relationships>' },
    ])
    expect(() => leerXlsx(sinHoja)).toThrow(/Falta el archivo de la hoja «Datos»/)
    expect(() => leerXlsx(libroMinimo({ hoja: HOJA('<row r="1"><c r="A1" t="s"><v>7</v></c></row>') }))).toThrow(/índice de texto compartido/)
  })
})
