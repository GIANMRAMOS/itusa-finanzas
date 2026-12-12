import { describe, expect, it } from 'vitest'
import { antesDelInicio, FECHA_INICIO_SISTEMA } from '../periodos'

describe('antesDelInicio (cota de fecha, QA-FUN-01)', () => {
  it('el día justo antes de la cota está antes del inicio', () => {
    expect(antesDelInicio('2024-12-31')).toBe(true)
  })

  it('el día de la cota no está antes del inicio', () => {
    expect(antesDelInicio(FECHA_INICIO_SISTEMA)).toBe(false)
    expect(antesDelInicio('2025-01-01')).toBe(false)
  })

  it('fechas posteriores no están antes del inicio', () => {
    expect(antesDelInicio('2025-01-02')).toBe(false)
    expect(antesDelInicio('2026-12-12')).toBe(false)
  })

  it('una fecha muy antigua está antes del inicio', () => {
    expect(antesDelInicio('1900-01-01')).toBe(true)
  })

  it('una fecha con formato inválido no está antes del inicio por error (el llamador valida el formato antes)', () => {
    // Comparación de texto: «abc» es mayor que «2025…»; lo importante es que no lance.
    expect(() => antesDelInicio('abc')).not.toThrow()
    expect(antesDelInicio('abc')).toBe(false)
    expect(antesDelInicio('')).toBe(true)
  })
})
