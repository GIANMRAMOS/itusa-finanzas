import { describe, expect, it } from 'vitest'
import { agruparDocumentos, resolverLineaQbo } from '../quickbooks/documentos'
import { documentosDe } from './fixtures'

describe('resolverLineaQbo', () => {
  it('cantidad × precio cuadra: se carga tal cual', () => {
    const r = resolverLineaQbo(2, 50, 100, 'factura')
    expect(r).toEqual({ linea: { cantidad: 2, precio: 50, monto: 100, descripcionExtra: null }, advertencia: null, error: null })
  })

  it('Esc. 9: cantidad × precio ≠ monto es error', () => {
    const r = resolverLineaQbo(2, 50, 90, 'factura')
    expect(r.error).toContain('no coincide con el monto')
    expect(r.linea).toBeNull()
  })

  it('diferencia de un centavo: cantidad 1, precio = monto y marca [QB: c × p] con advertencia', () => {
    const r = resolverLineaQbo(3, 33.33, 100, 'factura')
    expect(r.error).toBeNull()
    expect(r.linea).toEqual({ cantidad: 1, precio: 100, monto: 100, descripcionExtra: '[QB: 3 × 33.33]' })
    expect(r.advertencia).toContain('un centavo')
  })

  it('cantidad o precio vacíos: cantidad 1 y precio = monto con advertencia', () => {
    expect(resolverLineaQbo(null, 10, 30, 'factura')).toMatchObject({ linea: { cantidad: 1, precio: 30 }, advertencia: expect.stringContaining('sin cantidad') })
    expect(resolverLineaQbo(2, null, 30, 'factura')).toMatchObject({ linea: { cantidad: 1, precio: 30 }, advertencia: expect.stringContaining('sin precio') })
  })

  it('Esc. 15: Credit Memo con cantidad y monto negativos se guarda en positivo', () => {
    const r = resolverLineaQbo(-1, 280.17, -280.17, 'nota_credito')
    expect(r.linea).toEqual({ cantidad: 1, precio: 280.17, monto: 280.17, descripcionExtra: null })
    expect(r.error).toBeNull()
  })

  it('Credit Memo con precio negativo y cantidad positiva también se normaliza', () => {
    const r = resolverLineaQbo(1, -50, -50, 'nota_credito')
    expect(r.linea).toMatchObject({ cantidad: 1, precio: 50, monto: 50 })
  })

  it('Credit Memo en positivo es error; factura en negativo (descuento) es error', () => {
    expect(resolverLineaQbo(1, 40, 40, 'nota_credito').error).toContain('debe ser negativo')
    expect(resolverLineaQbo(1, -40, -40, 'factura').error).toContain('negativo')
  })

  it('falta el monto, cantidad 0 y precio negativo con cantidad positiva son errores', () => {
    expect(resolverLineaQbo(1, 10, null, 'factura').error).toBe('falta el monto')
    expect(resolverLineaQbo(0, 10, 0, 'factura').error).toContain('cantidad')
    expect(resolverLineaQbo(-1, 10, 10, 'factura').error).toContain('mayor que 0')
    expect(resolverLineaQbo(1, -10, 10, 'factura').error).toContain('precio')
  })

  it('excede los máximos de las columnas', () => {
    expect(resolverLineaQbo(1, 10_000_000_000, 10_000_000_000, 'factura').error).toContain('máximo')
    expect(resolverLineaQbo(100_000_000, 1, 100_000_000, 'factura').error).toContain('máximo')
  })

  it('más de 2 decimales en cantidad que cuadra por producto: usa la regla de tolerancia', () => {
    const r = resolverLineaQbo(0.3333, 300, 100, 'factura')
    expect(r.linea).toMatchObject({ cantidad: 1, precio: 100, descripcionExtra: '[QB: 0.3333 × 300]' })
  })
})

describe('agruparDocumentos', () => {
  it('agrupa las filas de la misma factura y suma el total', () => {
    const { documentos } = documentosDe([
      {
        cliente: 'Cliente Uno SA',
        filas: [
          { num: 9001, monto: '100.00', descripcion: 'A' },
          { num: 9001, monto: '50.00', descripcion: 'B' },
        ],
      },
    ])
    expect(documentos).toHaveLength(1)
    expect(documentos[0]).toMatchObject({ clave: 'F:9001', tipo: 'factura', num: 9001, fecha: '2026-12-02', totalQbo: 150, filasArchivo: [6, 7] })
    expect(documentos[0]!.lineas.map((l) => [l.n, l.monto])).toEqual([[1, 100], [2, 50]])
  })

  it('Esc. 10: el mismo número con otra fecha o cliente es otro documento y recibe clave distinta', () => {
    const { documentos } = documentosDe([
      { cliente: 'Cliente Uno SA', filas: [{ num: 9001, monto: '10.00' }] },
      { cliente: 'Cliente Dos SA', filas: [{ num: 9001, monto: '20.00' }, { num: 9001, fecha: '12/03/2026', monto: '30.00' }] },
    ])
    expect(documentos.map((d) => d.clave)).toEqual(['F:9001', 'F:9001#2', 'F:9001#3'])
  })

  it('Esc. 15: Credit Memo → nota_credito con líneas en positivo y total del archivo con su signo', () => {
    const { documentos } = documentosDe([
      { cliente: 'Cliente Uno SA', filas: [{ tipo: 'Credit Memo', num: 9003, cantidad: '-1', precio: '40.00', monto: '-40.00' }] },
    ])
    const d = documentos[0]!
    expect(d).toMatchObject({ clave: 'NC:9003', tipo: 'nota_credito', totalQbo: -40 })
    expect(d.lineas[0]).toMatchObject({ cantidad: 1, precio: 40, monto: 40 })
  })

  it('Esc. 16: otro tipo de transacción queda como «otro» con su error y sin líneas', () => {
    const { documentos } = documentosDe([{ cliente: 'Cliente Uno SA', filas: [{ tipo: 'Payment', num: 5, monto: '10.00' }] }])
    expect(documentos[0]).toMatchObject({ tipo: 'otro', lineas: [] })
    expect(documentos[0]!.clave).toBe('OTRO:5')
    expect(documentos[0]!.hallazgos[0]!.texto).toContain('Payment')
  })

  it('fecha MM/DD/YYYY inválida y número no entero dejan errores', () => {
    const { documentos } = documentosDe([
      { cliente: 'Cliente Uno SA', filas: [{ num: 'A-1', fecha: '02/30/2026', monto: '10.00' }] },
    ])
    const textos = documentos[0]!.hallazgos.map((h) => h.texto)
    expect(documentos[0]!.num).toBeNull()
    expect(documentos[0]!.fecha).toBeNull()
    expect(textos.some((t) => t.includes('entero positivo'))).toBe(true)
    expect(textos.some((t) => t.includes('no es válida'))).toBe(true)
  })

  it('Esc. 9: una línea con error deja el documento sin líneas y con hallazgo de la línea', () => {
    const { documentos } = documentosDe([
      { cliente: 'Cliente Uno SA', filas: [{ num: 1, monto: '90.00', cantidad: '2', precio: '50.00' }] },
    ])
    expect(documentos[0]!.lineas).toEqual([])
    expect(documentos[0]!.hallazgos[0]).toMatchObject({ tipo: 'err' })
    expect(documentos[0]!.hallazgos[0]!.texto).toContain('Línea 1')
  })

  it('una línea sin descripción es error', () => {
    const { documentos } = documentosDe([{ cliente: 'Cliente Uno SA', filas: [{ num: 1, monto: '10.00', descripcion: '' }] }])
    expect(documentos[0]!.hallazgos.some((h) => h.texto.includes('falta la descripción'))).toBe(true)
  })

  it('la marca [QB: …] se agrega a la descripción', () => {
    const { documentos } = documentosDe([
      { cliente: 'Cliente Uno SA', filas: [{ num: 1, cantidad: '3', precio: '33.33', monto: '100.00', descripcion: 'Horas' }] },
    ])
    expect(documentos[0]!.lineas[0]!.descripcion).toBe('Horas [QB: 3 × 33.33]')
    expect(documentos[0]!.hallazgos[0]).toMatchObject({ tipo: 'warn' })
  })

  it('sin filas no hay documentos', () => {
    expect(agruparDocumentos({ filas: [] } as never)).toEqual([])
  })
})
