// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  interpretarReferencia,
  mapearAprobacion,
  mapearCargasPct,
  mapearEstadoProyecto,
  mapearGrupo,
  mapearNaturaleza,
  mapearSegmento,
  mapearTipoTecnico,
  notaServicioRemapeado,
  PATRON_CODIGO_SERVICIO,
  remapearCodigoServicio,
  resolverLinea,
} from '../mapeos.ts'

describe('resolverLinea · redondeo por fila y descuentos', () => {
  it('carga tal cual cuando cantidad × precio da el subtotal', () => {
    expect(resolverLinea(3, 33.33, 99.99)).toEqual({ cantidad: 3, precio: 33.33, subtotal: 99.99, descripcionExtra: null, signoNormalizado: false })
  })

  it('redondea mitad hacia afuera del cero por fila: 1.005 → 1.01 y -1.005 → -1.01', () => {
    expect(resolverLinea(1, 1.005, 1.005)).toMatchObject({ cantidad: 1, precio: 1.01, subtotal: 1.01 })
    expect(resolverLinea(1, -1.005, -1.005)).toMatchObject({ cantidad: 1, precio: -1.01, subtotal: -1.01 })
  })

  it('3 × 33.3333 se carga como 1 × 100.00 con [QB: …]', () => {
    expect(resolverLinea(3, 33.3333, 100)).toEqual({
      cantidad: 1,
      precio: 100,
      subtotal: 100,
      descripcionExtra: '[QB: 3 × 33.3333]',
      signoNormalizado: false,
    })
  })

  it('un subtotal que no es cantidad × precio también va como 1 × subtotal', () => {
    expect(resolverLinea(2, 10, 21)).toMatchObject({ cantidad: 1, precio: 21, descripcionExtra: '[QB: 2 × 10]' })
  })

  it('un descuento (precio negativo) se carga con cantidad positiva y precio negativo (D30)', () => {
    expect(resolverLinea(1, -50, -50)).toMatchObject({ cantidad: 1, precio: -50, subtotal: -50, signoNormalizado: false })
  })

  it('cantidad negativa se invierte junto con el precio y no produce -0', () => {
    expect(resolverLinea(-2, 25, -50)).toMatchObject({ cantidad: 2, precio: -25, subtotal: -50, signoNormalizado: true })
    const cero = resolverLinea(-1, 0, 0)!
    expect(Object.is(cero.precio, 0)).toBe(true)
  })

  it('cantidad 0 no se puede cargar', () => {
    expect(resolverLinea(0, 10, 0)).toBeNull()
  })
})

describe('servicios remapeados (D29)', () => {
  it('IN:NSu:LA y IN:NSu:LI pasan a IN:NU:LA e IN:NU:LI; el resto no cambia', () => {
    expect(remapearCodigoServicio('IN:NSu:LA')).toBe('IN:NU:LA')
    expect(remapearCodigoServicio('IN:NSu:LI')).toBe('IN:NU:LI')
    expect(remapearCodigoServicio('MI:HD:LA')).toBe('MI:HD:LA')
    expect(notaServicioRemapeado('IN:NSu:LA')).toBe('Código en QuickBooks: IN:NSu:LA')
  })

  it('el código original no cumple el formato de la base y el nuevo sí', () => {
    expect(PATRON_CODIGO_SERVICIO.test('IN:NSu:LA')).toBe(false)
    expect(PATRON_CODIGO_SERVICIO.test('IN:NU:LA')).toBe(true)
  })
})

describe('interpretarReferencia', () => {
  it('CTR-nnn → contrato con ese id; PRY-n → proyecto con id n − 1000', () => {
    expect(interpretarReferencia(' ctr-003 ')).toEqual({ tipo: 'contrato', id: 3, codigo: 'CTR-003' })
    expect(interpretarReferencia('PRY-1005')).toEqual({ tipo: 'proyecto', id: 5, codigo: 'PRY-1005' })
  })

  it('PRY-0999, PRY-1000, CTR-000 y formas raras son inválidas', () => {
    for (const t of ['PRY-0999', 'PRY-1000', 'CTR-000', 'XYZ-1', '', 'CTR-1A']) {
      expect(interpretarReferencia(t).tipo).toBe('invalida')
    }
  })
})

describe('mapeos de vocabulario', () => {
  it('segmento, naturaleza, grupo y estado ignoran mayúsculas y tildes; lo desconocido es null', () => {
    expect(mapearSegmento('Recurrente (anual)')).toBe('recurrente')
    expect(mapearSegmento('A demanda')).toBe('a_demanda')
    expect(mapearSegmento('otro')).toBeNull()
    expect(mapearSegmento(null)).toBeNull()
    expect(mapearNaturaleza('No operativo')).toBe('no_operativo')
    expect(mapearGrupo('Técnicos y subcontratistas')).toBe('tecnicos_subcontratistas')
    expect(mapearEstadoProyecto('En curso')).toBe('en_curso')
    expect(mapearEstadoProyecto('?')).toBeNull()
  })

  it('tipo de técnico: solo «Planilla» es planilla', () => {
    expect(mapearTipoTecnico('Planilla')).toBe('planilla')
    expect(mapearTipoTecnico('Pago por trabajo')).toBe('subcontratado')
    expect(mapearTipoTecnico(null)).toBe('subcontratado')
  })

  it('cargas: fracción ≤ 1 se vuelve porcentaje; mayor a 1 queda igual; nulo es 0', () => {
    expect(mapearCargasPct(0.2175)).toBe(21.75)
    expect(mapearCargasPct(1)).toBe(100)
    expect(mapearCargasPct(21.75)).toBe(21.75)
    expect(mapearCargasPct(null)).toBe(0)
  })

  it('aprobación: solo «NOT approved» (sin importar mayúsculas) pide D14; el resto es aprobado con texto original', () => {
    expect(mapearAprobacion('NOT approved')).toMatchObject({ clase: 'd14', original: 'NOT approved' })
    expect(mapearAprobacion('not  APPROVED').clase).toBe('d14')
    expect(mapearAprobacion('Approved').clase).toBe('aprobado')
    expect(mapearAprobacion('José')).toEqual({ clase: 'aprobado', original: 'José', clave: 'José' })
    expect(mapearAprobacion(null)).toEqual({ clase: 'aprobado', original: '', clave: '(vacío)' })
    expect(mapearAprobacion('   ').clave).toBe('(vacío)')
  })
})
