// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { aCentavos, anioMes, decimales, fechaIsoValida, normalizarBD, serialAFecha } from '../normalizar.ts'

describe('aCentavos · mitad hacia afuera del cero', () => {
  it('redondea 1.005 a 101 y -1.005 a -101 (el binario de 1.005 es 1.00499…)', () => {
    expect(aCentavos(1.005)).toBe(101)
    expect(aCentavos(-1.005)).toBe(-101)
  })

  it('redondea otros casos de mitad exacta y de menos de la mitad', () => {
    expect(aCentavos(2.675)).toBe(268)
    expect(aCentavos(-2.675)).toBe(-268)
    expect(aCentavos(0.015)).toBe(2)
    expect(aCentavos(10.004)).toBe(1000)
    expect(aCentavos(10.0049)).toBe(1000)
    expect(aCentavos(-10.0049)).toBe(-1000)
  })

  it('un valor que redondea a cero no devuelve -0; los no finitos dan 0', () => {
    expect(Object.is(aCentavos(-0.004), 0)).toBe(true)
    expect(aCentavos(0)).toBe(0)
    expect(aCentavos(Number.NaN)).toBe(0)
    expect(aCentavos(Number.POSITIVE_INFINITY)).toBe(0)
  })

  it('conserva montos grandes al centavo', () => {
    expect(aCentavos(1673913.02)).toBe(167391302)
    expect(aCentavos(-1614649.84)).toBe(-161464984)
  })
})

describe('decimales', () => {
  it('cuenta los decimales ignorando el ruido binario', () => {
    expect(decimales(33.3333)).toBe(4)
    expect(decimales(0.1 + 0.2)).toBe(1)
    expect(decimales(5)).toBe(0)
    expect(decimales(12.5)).toBe(1)
    expect(decimales(Number.NaN)).toBe(0)
  })
})

describe('fechas', () => {
  it('serialAFecha convierte seriales de Excel y rechaza fuera de rango', () => {
    expect(serialAFecha(45658)).toBe('2025-01-01')
    expect(serialAFecha(45658.9)).toBe('2025-01-01')
    expect(serialAFecha(60)).toBeNull()
    expect(serialAFecha(0)).toBeNull()
    expect(serialAFecha(Number.NaN)).toBeNull()
    expect(serialAFecha(3_000_000)).toBeNull()
  })

  it('fechaIsoValida exige calendario real', () => {
    expect(fechaIsoValida('2024-02-29')).toBe('2024-02-29')
    expect(fechaIsoValida('2025-02-29')).toBeNull()
    expect(fechaIsoValida('2025-13-01')).toBeNull()
    expect(fechaIsoValida('2025-1-01')).toBeNull()
    expect(fechaIsoValida('')).toBeNull()
  })

  it('anioMes recorta a AAAA-MM', () => {
    expect(anioMes('2026-09-30')).toBe('2026-09')
  })
})

describe('normalizarBD', () => {
  it('quita tildes, baja a minúsculas y colapsa espacios, pero conserva los signos', () => {
    expect(normalizarBD('  Épsilon   Industrial ')).toBe('epsilon industrial')
    expect(normalizarBD('A.B., S.A.')).toBe('a.b., s.a.')
    expect(normalizarBD(null)).toBe('')
    expect(normalizarBD(undefined)).toBe('')
  })
})
