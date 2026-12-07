import { describe, expect, it } from 'vitest'
import { diasEntre, mesDeFecha, nombreMes, ultimoDiaMes } from '../fechas'

describe('fechas', () => {
  it('diasEntre cuenta días (a − b)', () => {
    expect(diasEntre('2026-12-25', '2026-12-05')).toBe(20)
    expect(diasEntre('2026-12-05', '2026-12-25')).toBe(-20)
  })
  it('nombreMes traduce meses válidos y devuelve null si no', () => {
    expect(nombreMes('2026-09')).toBe('Sep 2026')
    expect(nombreMes('2026-13')).toBeNull()
  })
  it('mesDeFecha toma año y mes', () => {
    expect(mesDeFecha('2026-09-01')).toBe('2026-09')
  })
  it('ultimoDiaMes da el último día del mes y cuenta los bisiestos', () => {
    expect(ultimoDiaMes('2026-11')).toBe('2026-11-30')
    expect(ultimoDiaMes('2026-12')).toBe('2026-12-31')
    expect(ultimoDiaMes('2028-02')).toBe('2028-02-29')
    expect(ultimoDiaMes('2026-02')).toBe('2026-02-28')
  })
  it('ultimoDiaMes devuelve null si el texto no es un mes válido', () => {
    expect(ultimoDiaMes('2026-13')).toBeNull()
    expect(ultimoDiaMes('2026-11-01')).toBeNull()
  })
})
