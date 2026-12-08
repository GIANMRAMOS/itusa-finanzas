import { describe, expect, it } from 'vitest'
import { contarLetras, levenshteinAcotado, normalizar, normalizarComoBd, sonParecidos } from '../texto'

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

describe('normalizarComoBd (igual que interno.normalizar)', () => {
  it('quita tildes, pasa a minúsculas y colapsa espacios', () => {
    expect(normalizarComoBd('  Línea   Técnica ')).toBe('linea tecnica')
  })
  it('conserva los signos: «LT-» sigue siendo de 3 caracteres', () => {
    expect(normalizarComoBd('LT-')).toBe('lt-')
    expect(normalizarComoBd('LT-')).toHaveLength(3)
  })
  it('«CDW, Inc» y «CDW Inc» son distintos', () => {
    expect(normalizarComoBd('CDW, Inc')).not.toBe(normalizarComoBd('CDW Inc'))
  })
  it('tolera null y undefined', () => {
    expect(normalizarComoBd(null)).toBe('')
    expect(normalizarComoBd(undefined)).toBe('')
  })
  it('la ñ pierde la tilde como en unaccent: «Ñandú» = «nandu», y «ÑANDÚ» igual', () => {
    expect(normalizarComoBd('Ñandú')).toBe('nandu')
    expect(normalizarComoBd('ÑANDÚ')).toBe('nandu')
  })
  it('mayúsculas con tildes, tabulaciones y saltos de línea se colapsan en un espacio', () => {
    expect(normalizarComoBd('CORPORACIÓN\t\tDE   Línea\n Técnica')).toBe('corporacion de linea tecnica')
  })
  it('conserva signos como & # . , \' y paréntesis', () => {
    expect(normalizarComoBd("  A&B #1, S.A. (O'Brien) ")).toBe("a&b #1, s.a. (o'brien)")
  })
  it('es idempotente y no cambia el largo de un nombre ya normalizado', () => {
    const una = normalizarComoBd('  Pingüino   NORTE-Ñ ')
    expect(normalizarComoBd(una)).toBe(una)
  })
  it('solo espacios da cadena vacía', () => {
    expect(normalizarComoBd('   \t ')).toBe('')
  })
})
