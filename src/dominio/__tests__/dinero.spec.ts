import { describe, expect, it } from 'vitest'
import { formatoMoneda, formatoMonedaEntera, formatoPorcentaje, parsearNumero, redondear2 } from '../dinero'

describe('dinero', () => {
  it('redondear2 evita el error de flotante', () => {
    expect(redondear2(1.005)).toBe(1.01)
    expect(redondear2(0.1 + 0.2)).toBe(0.3)
  })
  it('formatoMoneda: miles, dos decimales y negativos', () => {
    expect(formatoMoneda(1234.5)).toBe('$1,234.50')
    expect(formatoMoneda(-50)).toBe('-$50.00')
    expect(formatoMoneda(null)).toBe('$0.00')
  })
  it('formatoMonedaEntera redondea', () => {
    expect(formatoMonedaEntera(1234.56)).toBe('$1,235')
    expect(formatoMonedaEntera(-0.4)).toBe('$0')
  })
  it('formatoPorcentaje usa un decimal y guion si no hay base', () => {
    expect(formatoPorcentaje(10, 100)).toBe('10.0%')
    expect(formatoPorcentaje(10, 0)).toBe('—')
    expect(formatoPorcentaje(0.2, 100)).toBe('—')
  })
  it('parsearNumero acepta coma decimal y devuelve NaN si no es número', () => {
    expect(parsearNumero('0,5')).toBe(0.5)
    expect(parsearNumero(' 12.5 ')).toBe(12.5)
    expect(parsearNumero('')).toBeNaN()
    expect(parsearNumero('abc')).toBeNaN()
  })
})
