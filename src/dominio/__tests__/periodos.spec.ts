import { describe, expect, it } from 'vitest'
import { mesCerrado, textoMesesAbiertos, type PeriodoMes } from '../periodos'

const periodos: PeriodoMes[] = [
  { mes: '2026-09-01', estado: 'cerrado' },
  { mes: '2026-12-01', estado: 'abierto' },
  { mes: '2026-10-01', estado: 'abierto' },
  { mes: '2026-11-01', estado: 'abierto' },
]

describe('mesCerrado', () => {
  it('una fecha en un mes con fila cerrada está cerrada', () => {
    expect(mesCerrado('2026-09-15', periodos)).toBe(true)
  })

  it('una fecha en un mes con fila abierta no está cerrada', () => {
    expect(mesCerrado('2026-10-31', periodos)).toBe(false)
  })

  it('un mes sin fila se considera abierto, igual que en la base de datos', () => {
    expect(mesCerrado('2025-01-10', periodos)).toBe(false)
    expect(mesCerrado('2026-12-05', [])).toBe(false)
  })
})

describe('textoMesesAbiertos', () => {
  it('lista solo los abiertos, en orden cronológico', () => {
    expect(textoMesesAbiertos(periodos)).toBe('Oct 2026, Nov 2026, Dic 2026')
  })

  it('sin meses abiertos devuelve vacío', () => {
    expect(textoMesesAbiertos([{ mes: '2026-09-01', estado: 'cerrado' }])).toBe('')
    expect(textoMesesAbiertos([])).toBe('')
  })
})
