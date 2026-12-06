import { describe, expect, it } from 'vitest'
import { iniciales, rutaRedireccionSegura } from '../usuario'

describe('iniciales', () => {
  it('toma la inicial de las dos primeras palabras', () => {
    expect(iniciales('Gianmarco Ramos')).toBe('GR')
    expect(iniciales('Ana María de la Cruz')).toBe('AM')
  })

  it('con una sola palabra devuelve una letra en mayúscula', () => {
    expect(iniciales('ana')).toBe('A')
  })

  it('maneja tildes y espacios extra', () => {
    expect(iniciales('Ángela Núñez')).toBe('ÁN')
    expect(iniciales('  ana   pérez  ')).toBe('AP')
  })

  it('vacío o solo espacios devuelve "?"', () => {
    expect(iniciales('')).toBe('?')
    expect(iniciales('  ')).toBe('?')
  })
})

describe('rutaRedireccionSegura (evita open redirect)', () => {
  it('acepta rutas internas, con query y hash', () => {
    expect(rutaRedireccionSegura('/egresos')).toBe('/egresos')
    expect(rutaRedireccionSegura('/reportes/ventas?mes=2026-09#x')).toBe('/reportes/ventas?mes=2026-09#x')
  })

  it.each([
    ['//evil.com'],
    ['/\\evil.com'],
    ['https://evil.com'],
    ['javascript:alert(1)'],
    ['egresos'],
    [''],
    ['/ingresar'],
    ['/ingresar?redirect=/egresos'],
    [undefined],
    [null],
    [['/a']],
    [42],
  ])('rechaza %j y devuelve "/"', (valor) => {
    expect(rutaRedireccionSegura(valor)).toBe('/')
  })
})
