import { describe, expect, it } from 'vitest'
import { parsearFechaQbo, parsearMontoQbo, parsearRangoReporteQbo } from '../quickbooks/numeros'

describe('parsearMontoQbo', () => {
  it.each([
    ['100', 100],
    ['1,250.00', 1250],
    ['$2,599.00', 2599],
    ['-280.17', -280.17],
    ['(280.17)', -280.17],
    ['-$5.00', -5],
    ['  12.5 ', 12.5],
    ['1,234,567.89', 1234567.89],
  ])('«%s» → %s', (texto, esperado) => {
    expect(parsearMontoQbo(texto)).toBe(esperado)
  })

  it.each(['', '   ', 'abc', '1,2', '1,2345.00', '12..3', '1.2.3', '--5', '$'])('«%s» no es un número', (texto) => {
    expect(parsearMontoQbo(texto)).toBeNull()
  })

  it('no devuelve -0', () => {
    expect(Object.is(parsearMontoQbo('-0.00'), 0)).toBe(true)
  })
})

describe('parsearFechaQbo', () => {
  it('lee mes/día/año', () => {
    expect(parsearFechaQbo('12/07/2026')).toBe('2026-12-07')
    expect(parsearFechaQbo('2/3/2026')).toBe('2026-02-03')
  })

  it.each(['13/01/2026', '02/30/2026', '00/10/2026', '12/00/2026', '2026-12-07', '12/07/26', 'abc', ''])(
    '«%s» es inválida',
    (texto) => {
      expect(parsearFechaQbo(texto)).toBeNull()
    },
  )

  it('acepta 29 de febrero solo en bisiesto', () => {
    expect(parsearFechaQbo('02/29/2028')).toBe('2028-02-29')
    expect(parsearFechaQbo('02/29/2026')).toBeNull()
  })
})

describe('parsearRangoReporteQbo', () => {
  const rango = (t: string) => parsearRangoReporteQbo(t).rango

  it('mismo mes', () => {
    expect(rango('December 1-8, 2026')).toEqual({ desde: '2026-12-01', hasta: '2026-12-08' })
    expect(rango('Dec 1 – 8, 2026')).toEqual({ desde: '2026-12-01', hasta: '2026-12-08' })
  })

  it('meses distintos del mismo año', () => {
    expect(rango('November 1 - December 8, 2026')).toEqual({ desde: '2026-11-01', hasta: '2026-12-08' })
  })

  it('cruce de año: el inicio es del año anterior', () => {
    expect(rango('November 1 - January 8, 2027')).toEqual({ desde: '2026-11-01', hasta: '2027-01-08' })
  })

  it('con año en ambos extremos', () => {
    expect(rango('November 1, 2026 - January 8, 2027')).toEqual({ desde: '2026-11-01', hasta: '2027-01-08' })
  })

  it('mes completo (con febrero bisiesto) y un solo día', () => {
    expect(rango('November 2026')).toEqual({ desde: '2026-11-01', hasta: '2026-11-30' })
    expect(rango('February 2028')).toEqual({ desde: '2028-02-01', hasta: '2028-02-29' })
    expect(rango('December 8, 2026')).toEqual({ desde: '2026-12-08', hasta: '2026-12-08' })
  })

  it('abreviaturas con punto y espacios repetidos', () => {
    expect(rango('Sept.  1-8, 2026')).toEqual({ desde: '2026-09-01', hasta: '2026-09-08' })
  })

  it('«All Dates» no da rango y explica el motivo', () => {
    const l = parsearRangoReporteQbo('All Dates')
    expect(l.rango).toBeNull()
    expect(l.motivo).toContain('All Dates')
  })

  it('texto vacío, mes inexistente, día inválido o rango invertido no dan rango', () => {
    expect(parsearRangoReporteQbo('').rango).toBeNull()
    expect(parsearRangoReporteQbo('Foo 1-8, 2026').rango).toBeNull()
    expect(parsearRangoReporteQbo('February 30-31, 2026').rango).toBeNull()
    expect(parsearRangoReporteQbo('December 9-8, 2026').rango).toBeNull()
    expect(parsearRangoReporteQbo('Last month').rango).toBeNull()
    expect(parsearRangoReporteQbo('Last month').motivo).toContain('Last month')
  })
})
