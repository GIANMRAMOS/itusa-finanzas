import { describe, expect, it } from 'vitest'
import { diasEntre, mesDeFecha, nombreMes } from '../fechas'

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
})
