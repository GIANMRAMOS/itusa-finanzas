import { describe, expect, it } from 'vitest'
import {
  ANIO_TODOS,
  filtrarFacturas,
  opcionesAnio,
  segmentoCorto,
  textoOrigen,
  textoSegmento,
  totalesListado,
  vacioListado,
  type FacturaListada,
} from '../factura'

const fila = (extra: Partial<FacturaListada> = {}): FacturaListada => ({
  id: 1,
  num: 3884,
  fecha: '2026-11-20',
  origen: 'historico',
  lote_codigo: null,
  cliente_efectivo_nombre: 'Brickell Dental Group',
  descripciones: 'Servicio administrado',
  total: 1000,
  ...extra,
})

describe('textos de segmento y origen', () => {
  it('textoSegmento y segmentoCorto (detalle "Recurrente (anual)", listado "Recurrente")', () => {
    expect(textoSegmento('recurrente')).toBe('Recurrente (anual)')
    expect(segmentoCorto('recurrente')).toBe('Recurrente')
    expect(segmentoCorto('a_demanda')).toBe('A demanda')
  })

  it('textoOrigen: sistema, histórico y código del lote', () => {
    expect(textoOrigen('sistema', null)).toBe('Sistema')
    expect(textoOrigen('historico', null)).toBe('Histórico')
    expect(textoOrigen('carga', 'L-001')).toBe('L-001')
    expect(textoOrigen('carga', null)).toBe('Carga')
  })
})

describe('listado', () => {
  const filas = [
    fila({ id: 1, num: 3884 }),
    fila({ id: 2, num: 3890, total: 500 }),
    fila({ id: 3, num: 3700, cliente_efectivo_nombre: 'Doral Logistics', descripciones: 'Cableado de oficina', fecha: '2025-12-01' }),
    fila({ id: 4, num: 3895, cliente_efectivo_nombre: 'Doral Logistics' }),
  ]

  it('CP-01.5.1: año + búsqueda y orden por número descendente', () => {
    expect(filtrarFacturas(filas, '2026', '').map((f) => f.num)).toEqual([3895, 3890, 3884])
    expect(filtrarFacturas(filas, '2026', 'Brickell').map((f) => f.num)).toEqual([3890, 3884])
    expect(filtrarFacturas(filas, ANIO_TODOS, '')).toHaveLength(4)
  })

  it('CP-01.5.1: los totales suman todas las filas del listado', () => {
    expect(totalesListado(filas)).toEqual({ n: 4, total: 3500 })
    expect(totalesListado([])).toEqual({ n: 0, total: 0 })
  })

  it('suma sin error de flotante (0.1 + 0.2)', () => {
    expect(totalesListado([fila({ total: 0.1 }), fila({ id: 2, total: 0.2 })]).total).toBe(0.3)
  })

  it('CP-01.5.2: la búsqueda ignora mayúsculas y tildes, y mira número, cliente y descripción', () => {
    expect(filtrarFacturas(filas, ANIO_TODOS, 'BRICKELL')).toEqual(filtrarFacturas(filas, ANIO_TODOS, 'brickell'))
    expect(filtrarFacturas(filas, ANIO_TODOS, '3700').map((f) => f.num)).toEqual([3700])
    expect(filtrarFacturas(filas, ANIO_TODOS, 'cableádo').map((f) => f.num)).toEqual([3700])
  })

  it('CP-01.5.3: sin coincidencias, vacío con la sugerencia', () => {
    expect(filtrarFacturas(filas, ANIO_TODOS, 'zzzz')).toEqual([])
    expect(vacioListado()).toEqual({
      titulo: 'No hay facturas con estos filtros',
      sugerencia: 'Prueba con otro año o limpia la búsqueda.',
    })
  })

  it('filtrar no modifica la lista original', () => {
    const original = [fila({ id: 1, num: 1 }), fila({ id: 2, num: 3 }), fila({ id: 3, num: 2 })]
    const copia = original.map((f) => f.num)
    expect(filtrarFacturas(original, '2026', '').map((f) => f.num)).toEqual([3, 2, 1])
    expect(original.map((f) => f.num)).toEqual(copia)
  })

  it('opcionesAnio deriva los años de los datos e incluye el actual y «Todos»', () => {
    expect(opcionesAnio(filas, '2026')).toEqual(['2026', '2025', 'Todos'])
    expect(opcionesAnio([], '2026')).toEqual(['2026', 'Todos'])
  })
})
