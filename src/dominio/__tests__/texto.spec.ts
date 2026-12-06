import { describe, expect, it } from 'vitest'
import { contarLetras, levenshteinAcotado, normalizar, sonParecidos } from '../texto'

describe('normalizar', () => {
  it('quita tildes, signos y espacios repetidos', () => {
    expect(normalizar('  S.B.K.   Légal ')).toBe('sbk legal')
  })
  it('tolera null y undefined', () => {
    expect(normalizar(null)).toBe('')
    expect(normalizar(undefined)).toBe('')
  })
})

describe('levenshteinAcotado', () => {
  it('iguales = 0 y una letra distinta = 1', () => {
    expect(levenshteinAcotado('yacht', 'yacht')).toBe(0)
    expect(levenshteinAcotado('yacht', 'yatch')).toBe(2)
    expect(levenshteinAcotado('yacht', 'yachs')).toBe(1)
  })
  it('devuelve 9 si el largo difiere en más de 2', () => {
    expect(levenshteinAcotado('abc', 'abcdef')).toBe(9)
  })
  it('devuelve 9 si ninguna ruta queda en 2 o menos', () => {
    expect(levenshteinAcotado('abcdef', 'uvwxyz')).toBe(9)
  })
})

describe('sonParecidos', () => {
  it('Reardon Yacht y Reardon Yatch se parecen', () => {
    expect(sonParecidos('Reardon Yacht', 'Reardon Yatch')).toBe(true)
  })
  it('uno contiene al otro con largo mínimo 5', () => {
    expect(sonParecidos('Reardon Yacht Club', 'Reardon Yacht')).toBe(true)
  })
  it('un texto corto contenido no cuenta', () => {
    expect(sonParecidos('Sol', 'Sol Naciente Marina')).toBe(false)
  })
  it('textos vacíos no se parecen', () => {
    expect(sonParecidos('', 'algo')).toBe(false)
  })
})

describe('contarLetras', () => {
  it('cuenta solo letras, con acentos y ñ', () => {
    expect(contarLetras('A1 ñÁ-9')).toBe(3)
  })
})
