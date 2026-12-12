/** Helpers movidos en la limpieza de alcance: esFechaIso (fechas) y textoONulo / numeroParaBd (texto). */
import { describe, expect, it } from 'vitest'
import { esFechaIso } from '../fechas'
import { numeroParaBd, textoONulo } from '../texto'

describe('esFechaIso', () => {
  it('acepta una fecha ISO real, incluido el 29 de febrero de un año bisiesto', () => {
    expect(esFechaIso('2026-12-05')).toBe(true)
    expect(esFechaIso('2028-02-29')).toBe(true)
  })

  it.each(['2027-02-29', '2026-02-30', '2026-13-01', '2026-00-10', '2026-04-31', '2026-01-00'])(
    'rechaza el día que no existe %s',
    (texto) => expect(esFechaIso(texto)).toBe(false),
  )

  it.each(['', '2026-1-5', '05/12/2026', '2026-12-05T00:00:00Z', ' 2026-12-05', '2026-12-05 ', 'hoy', '20261205'])(
    'rechaza el formato distinto de YYYY-MM-DD: "%s"',
    (texto) => expect(esFechaIso(texto)).toBe(false),
  )
})

describe('textoONulo', () => {
  it('devuelve el texto tal cual cuando tiene contenido', () => {
    expect(textoONulo('Cliente')).toBe('Cliente')
    expect(textoONulo('  con espacios  ')).toBe('  con espacios  ')
  })

  it('vacío, solo espacios o null dan null', () => {
    expect(textoONulo('')).toBeNull()
    expect(textoONulo('   ')).toBeNull()
    expect(textoONulo('\t\n')).toBeNull()
    expect(textoONulo(null)).toBeNull()
  })

  it('el cero escrito es texto y se conserva', () => {
    expect(textoONulo('0')).toBe('0')
  })
})

describe('numeroParaBd', () => {
  it('cambia la coma decimal por punto', () => {
    expect(numeroParaBd('34,70')).toBe('34.70')
  })

  it('deja intacto un número con punto y recorta los espacios', () => {
    expect(numeroParaBd('34.70')).toBe('34.70')
    expect(numeroParaBd('  12,5 ')).toBe('12.5')
    expect(numeroParaBd('0')).toBe('0')
  })

  it('vacío, solo espacios o null dan null', () => {
    expect(numeroParaBd('')).toBeNull()
    expect(numeroParaBd('  ')).toBeNull()
    expect(numeroParaBd(null)).toBeNull()
  })
})
