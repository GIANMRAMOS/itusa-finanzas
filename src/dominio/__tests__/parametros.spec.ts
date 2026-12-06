/** Cubre CP-06.3.2 a CP-06.3.5 (dominio de parámetros). */
import { describe, expect, it } from 'vitest'
import {
  aPayload,
  formDesdeValores,
  hayCambios,
  tablasDeReferencia,
  validarParametros,
  type FormParametros,
  type ValoresParametros,
} from '../parametros'
import { hayErrores } from '../validacion'

const guardados: ValoresParametros = { fraccion: 0.25, minimo: 0.5, tarifa: 85, umbral: 1000, alerta_dias: 30 }
const f = (c: Partial<FormParametros> = {}): FormParametros => ({ ...formDesdeValores(guardados), ...c })
const textos = (form: FormParametros) => validarParametros(form).map((h) => `${h.tipo}:${h.texto}`)

describe('validarParametros', () => {
  it('valores guardados son válidos: "Parámetros válidos."', () => {
    expect(textos(f())).toEqual(['ok:Parámetros válidos.'])
  })
  it('fracción en 0 es error (CP-06.3.2); 0.01 y 1 son válidos; 1.5 no', () => {
    const msg = 'err:La fracción facturable debe estar entre 0.01 y 1 h.'
    expect(textos(f({ fraccion: '0', minimo: '0' }))).toContain(msg)
    expect(textos(f({ fraccion: '1.5' }))).toContain(msg)
    expect(textos(f({ fraccion: '' }))).toContain(msg)
    expect(textos(f({ fraccion: '0.01', minimo: '0.5' }))).not.toContain(msg)
    expect(textos(f({ fraccion: '1', minimo: '1' }))).toEqual(['ok:Parámetros válidos.'])
  })
  it('mínimo fuera de 0 a 4', () => {
    expect(textos(f({ minimo: '5' }))).toContain('err:El mínimo por ticket debe estar entre 0 y 4 h.')
    expect(textos(f({ minimo: '-1' }))).toContain('err:El mínimo por ticket debe estar entre 0 y 4 h.')
    expect(textos(f({ minimo: '0' }))).toEqual(['ok:Parámetros válidos.'])
  })
  it('mínimo 0.6 con fracción 0.25: advertencia, no error (CP-06.3.4)', () => {
    const h = validarParametros(f({ minimo: '0.6' }))
    expect(h).toEqual([{ tipo: 'warn', texto: 'El mínimo no es múltiplo de la fracción: habrá redondeos irregulares.' }])
    expect(hayErrores(h)).toBe(false)
  })
  it('tarifa en 0 o negativa', () => {
    expect(textos(f({ tarifa: '0' }))).toEqual(['err:La tarifa estándar debe ser mayor que $0.'])
  })
  it('umbral: 0 es válido; vacío o negativo no', () => {
    expect(textos(f({ umbral: '0' }))).toEqual(['ok:Parámetros válidos.'])
    expect(textos(f({ umbral: '' }))).toEqual(['err:El umbral de aprobación debe ser un monto válido.'])
    expect(textos(f({ umbral: '-5' }))).toEqual(['err:El umbral de aprobación debe ser un monto válido.'])
  })
  it('alerta de 200 días es error (CP-06.3.3); 1 y 180 son válidos; 0 no', () => {
    const msg = 'err:La alerta de vencimiento debe estar entre 1 y 180 días.'
    expect(textos(f({ alertaDias: '200' }))).toEqual([msg])
    expect(textos(f({ alertaDias: '0' }))).toEqual([msg])
    expect(textos(f({ alertaDias: '180' }))).toEqual(['ok:Parámetros válidos.'])
    expect(textos(f({ alertaDias: '1' }))).toEqual(['ok:Parámetros válidos.'])
  })
  it('acepta coma decimal ("0,5")', () => {
    expect(textos(f({ minimo: '0,5' }))).toEqual(['ok:Parámetros válidos.'])
  })
})

describe('hayCambios y aPayload (CP-06.3.5)', () => {
  it('el formulario recién cargado no tiene cambios', () => {
    expect(hayCambios(f(), guardados)).toBe(false)
  })
  it('escribir y volver al valor original no cuenta como cambio', () => {
    expect(hayCambios(f({ umbral: '1500' }), guardados)).toBe(true)
    expect(hayCambios(f({ umbral: '1000' }), guardados)).toBe(false)
  })
  it('"0,50" equivale a 0.5: sin cambios', () => {
    expect(hayCambios(f({ minimo: '0,50' }), guardados)).toBe(false)
  })
  it('aPayload redondea la alerta a entero', () => {
    expect(aPayload(f({ alertaDias: '29.6', umbral: '1500' }))).toEqual({
      fraccion: 0.25,
      minimo: 0.5,
      tarifa: 85,
      umbral: 1500,
      alerta_dias: 30,
    })
  })
})

describe('tablasDeReferencia', () => {
  it('son 4 tablas con las equivalencias esperadas', () => {
    const t = tablasDeReferencia()
    expect(t.map((x) => x.encabezados)).toEqual([
      ['Línea de servicio', 'Prefijo'],
      ['R/P en QuickBooks', 'Segmento'],
      ['Tipo', 'Significado'],
      ['Lista', 'Valores'],
    ])
    expect(t[0]?.filas).toHaveLength(6)
    expect(t[0]?.filas[0]).toEqual(['Managed IT Services for Business', 'MI'])
    expect(t[1]?.filas).toContainEqual(['Recurring', 'Recurrente (anual)'])
    expect(t[3]?.filas).toContainEqual(['Naturalezas', 'Directo · General · No operativo'])
  })
})
