import { describe, expect, it } from 'vitest'
import { compararDocumento, descripcionNormalizada, esIdentico, soloCambiaDescripcion, totalComparable } from '../quickbooks/diferencias'
import type { DocumentoComparable } from '../quickbooks/tipos'

const base: DocumentoComparable = {
  fecha: '2026-12-02',
  clienteId: 7,
  clienteNombre: 'Cliente Uno SA',
  lineas: [
    { servicio_codigo: 'BI:OI:HW', descripcion: 'Equipo', cantidad: 1, precio: 100 },
    { servicio_codigo: 'IN:NS:LA', descripcion: 'Mano de obra', cantidad: 2, precio: 25.5 },
  ],
}
const con = (cambios: Partial<DocumentoComparable>): DocumentoComparable => ({ ...base, ...cambios })

describe('descripcionNormalizada', () => {
  it('recorta y colapsa espacios y saltos de línea', () => {
    expect(descripcionNormalizada('  Equipo \r\n  nuevo\t x ')).toBe('Equipo nuevo x')
  })
})

describe('compararDocumento / esIdentico', () => {
  it('Esc. 12: idéntico → sin diferencias', () => {
    expect(compararDocumento(base, structuredClone(base))).toEqual([])
    expect(esIdentico(base, structuredClone(base))).toBe(true)
  })

  it('una descripción con espacios o CRLF distintos sigue siendo idéntica', () => {
    const otra = con({ lineas: [{ ...base.lineas[0]!, descripcion: '  Equipo  ' }, { ...base.lineas[1]!, descripcion: 'Mano\r\nde   obra' }] })
    expect(esIdentico(base, otra)).toBe(true)
  })

  it('precio con diferencias de redondeo menores a un centavo es idéntico', () => {
    const otra = con({ lineas: [{ ...base.lineas[0]!, precio: 100.001 }, base.lineas[1]!] })
    expect(esIdentico(base, otra)).toBe(true)
  })

  it('Esc. 13: detecta fecha, cliente, campo de línea y total', () => {
    const otra = con({ fecha: '2026-12-03', clienteId: 8, clienteNombre: 'Otro SA', lineas: [{ ...base.lineas[0]!, precio: 120 }, base.lineas[1]!] })
    const d = compararDocumento(base, otra)
    expect(d).toEqual([
      { tipo: 'fecha', antes: '2026-12-02', despues: '2026-12-03' },
      { tipo: 'cliente', antes: 'Cliente Uno SA', despues: 'Otro SA' },
      { tipo: 'linea_cambiada', n: 1, campo: 'precio', antes: 100, despues: 120 },
      { tipo: 'total', antes: 151, despues: 171 },
    ])
  })

  it('detecta servicio, descripción y cantidad cambiados en la misma línea', () => {
    const otra = con({ lineas: [{ servicio_codigo: 'IN:NS:LA', descripcion: 'Otra', cantidad: 3, precio: 100 }, base.lineas[1]!] })
    const campos = compararDocumento(base, otra).flatMap((d) => (d.tipo === 'linea_cambiada' ? [d.campo] : []))
    expect(campos).toEqual(['servicio_codigo', 'descripcion', 'cantidad'])
  })

  it('línea agregada y línea quitada', () => {
    const extra = { servicio_codigo: 'BI:OI:HW', descripcion: 'Extra', cantidad: 1, precio: 10 }
    expect(compararDocumento(base, con({ lineas: [...base.lineas, extra] })).map((d) => d.tipo)).toEqual(['linea_agregada', 'total'])
    expect(compararDocumento(base, con({ lineas: [base.lineas[0]!] })).map((d) => d.tipo)).toEqual(['linea_quitada', 'total'])
  })

  it('totalComparable suma cantidad × precio redondeado', () => {
    expect(totalComparable(base)).toBe(151)
  })
})

describe('soloCambiaDescripcion', () => {
  it('verdadero solo si todas las diferencias son de descripción', () => {
    const soloDesc = compararDocumento(base, con({ lineas: [{ ...base.lineas[0]!, descripcion: 'Distinta' }, base.lineas[1]!] }))
    expect(soloCambiaDescripcion(soloDesc)).toBe(true)
    expect(soloCambiaDescripcion([])).toBe(false)
    const mixto = compararDocumento(base, con({ lineas: [{ ...base.lineas[0]!, descripcion: 'Distinta', precio: 5 }, base.lineas[1]!] }))
    expect(soloCambiaDescripcion(mixto)).toBe(false)
  })
})
