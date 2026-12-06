import { describe, expect, it } from 'vitest'
import { conResumen, hayAdvertencias, hayErrores, puedeGuardar, type Hallazgo } from '../validacion'

const error: Hallazgo = { tipo: 'err', texto: 'x' }
const aviso: Hallazgo = { tipo: 'warn', texto: 'y' }

describe('validacion', () => {
  it('conResumen: sin hallazgos dice "Listo para guardar."', () => {
    expect(conResumen([])).toEqual([{ tipo: 'ok', texto: 'Listo para guardar.' }])
  })
  it('conResumen: con advertencias pide revisarlas', () => {
    expect(conResumen([aviso])[0]).toEqual({ tipo: 'ok', texto: 'Sin errores. Revisa las advertencias.' })
  })
  it('conResumen: con errores no antepone nada', () => {
    expect(conResumen([error])).toEqual([error])
  })
  it('hayErrores y hayAdvertencias', () => {
    expect(hayErrores([aviso])).toBe(false)
    expect(hayAdvertencias([aviso])).toBe(true)
  })
  it('puedeGuardar: errores bloquean; advertencias exigen confirmar', () => {
    expect(puedeGuardar([error], true)).toBe(false)
    expect(puedeGuardar([aviso], false)).toBe(false)
    expect(puedeGuardar([aviso], true)).toBe(true)
    expect(puedeGuardar([], false)).toBe(true)
  })
})
