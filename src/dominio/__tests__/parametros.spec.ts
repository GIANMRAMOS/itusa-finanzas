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

const guardados: ValoresParametros = { umbral: 1000, alerta_dias: 30 }
const f = (c: Partial<FormParametros> = {}): FormParametros => ({ ...formDesdeValores(guardados), ...c })
const textos = (form: FormParametros) => validarParametros(form).map((h) => `${h.tipo}:${h.texto}`)

describe('validarParametros', () => {
  it('valores guardados son válidos: "Parámetros válidos."', () => {
    expect(textos(f())).toEqual(['ok:Parámetros válidos.'])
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
  it('acepta coma decimal en el umbral ("1500,50")', () => {
    expect(textos(f({ umbral: '1500,50' }))).toEqual(['ok:Parámetros válidos.'])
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
  it('"1000,00" equivale a 1000: sin cambios', () => {
    expect(hayCambios(f({ umbral: '1000,00' }), guardados)).toBe(false)
  })
  it('aPayload redondea la alerta a entero', () => {
    expect(aPayload(f({ alertaDias: '29.6', umbral: '1500' }))).toEqual({ umbral: 1500, alerta_dias: 30 })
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
