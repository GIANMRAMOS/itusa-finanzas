import { describe, expect, it } from 'vitest'
import { filasPorContrato, rentabilidadPorContrato, type ContratoMaestro, type ContratoMes } from '../contratos'
import { rangoDe } from '../periodo'

const K1: ContratoMaestro = { id: 1, codigo: 'K-001', cliente_nombre: 'Cliente Uno', inicio: '2025-01-01', fin: null, fee: 1850, horas_referenciales: 10 }
const K2: ContratoMaestro = { id: 2, codigo: 'K-002', cliente_nombre: 'Cliente Dos', inicio: '2025-01-01', fin: null, fee: 500, horas_referenciales: null }

function mes(parcial: Partial<ContratoMes>): ContratoMes {
  return {
    mes: '2026-09-01',
    contrato_id: 1,
    contrato_codigo: 'K-001',
    facturado: 0,
    horas_invertidas: 0,
    tickets: 0,
    mano_obra: 0,
    licencias: 0,
    otros_directos: 0,
    horas_referenciales: 10,
    ...parcial,
  }
}

const R = rangoDe('2026', '08', '09')
const FILAS: ContratoMes[] = [
  mes({ mes: '2026-08-01', facturado: 1850, horas_invertidas: 12, tickets: 1, mano_obra: 416.4, licencias: 300 }),
  mes({ mes: '2026-09-01', facturado: 1850, horas_invertidas: 6, tickets: 2, mano_obra: 208.2 }),
  mes({ mes: '2026-09-01', contrato_id: 2, contrato_codigo: 'K-002', facturado: 500, horas_referenciales: null }),
]

describe('rentabilidadPorContrato con horas referenciales (CP-08.3.1)', () => {
  const tabla = rentabilidadPorContrato([K1, K2], FILAS, R)
  const k1 = tabla.filas[0]!
  const col = (clave: string) => tabla.columnas.find((c) => c.clave === clave)!

  it('horas referenciales = horas del contrato × meses del rango dentro de su vigencia', () => {
    expect(k1.referenciales).toBe(20)
    expect(k1.invertidas).toBe(18)
    expect(col('referenciales').valor(k1)).toBe('20.00')
  })

  it('no hay columnas de bolsa, consumo, excedentes ni por facturar', () => {
    const claves = tabla.columnas.map((c) => c.clave)
    for (const clave of ['incluidas', 'consumo', 'uso', 'excedente', 'por_facturar']) expect(claves).not.toContain(clave)
    expect(tabla.nota).toBeUndefined()
  })

  it('costos, utilidad y promedios', () => {
    expect(k1.facturado).toBe(3700)
    expect(k1.costo_total).toBe(924.6)
    expect(k1.utilidad).toBe(2775.4)
    expect(col('horas_ticket').valor(k1)).toBe('6.00')
    expect(col('costo_ticket').valor(k1)).toBe('$208.20')
  })
})

describe('contrato sin horas referenciales (CP-08.3.2)', () => {
  const tabla = rentabilidadPorContrato([K1, K2], FILAS, R)
  const k2 = tabla.filas[1]!
  const col = (clave: string) => tabla.columnas.find((c) => c.clave === clave)!

  it('— en horas referenciales y en los promedios por ticket sin tickets', () => {
    expect(k2.referenciales).toBeNull()
    expect(col('referenciales').valor(k2)).toBe('—')
    expect(col('horas_ticket').valor(k2)).toBe('—')
  })

  it('el CSV conserva — en la celda sin horas referenciales', () => {
    expect(col('referenciales').csv?.(k2)).toBe('—')
  })

  it('horas referenciales en 0 equivalen a sin horas', () => {
    const filas = filasPorContrato([{ ...K1, horas_referenciales: 0 }], [], R)
    expect(filas[0]!.referenciales).toBeNull()
  })
})

describe('qué contratos se muestran y vigencia', () => {
  it('un contrato que empieza a mitad del rango solo cuenta los meses de su vigencia (el día 10 cuenta ese mes completo)', () => {
    const tardio: ContratoMaestro = { ...K1, id: 3, codigo: 'K-003', inicio: '2026-09-10' }
    const filas = filasPorContrato([tardio], [], R)
    expect(filas[0]!.referenciales).toBe(10)
  })

  it('un contrato que termina a mitad del rango cuenta hasta el mes de su fin', () => {
    const corto: ContratoMaestro = { ...K1, id: 5, codigo: 'K-005', fin: '2026-08-15' }
    expect(filasPorContrato([corto], [], R)[0]!.referenciales).toBe(10)
  })

  it('en un rango de un mes toma solo ese mes; en 12 meses, × 12', () => {
    expect(filasPorContrato([K1], [], rangoDe('2026', '09', '09'))[0]!.referenciales).toBe(10)
    expect(filasPorContrato([K1], [], rangoDe('2026', '01', '12'))[0]!.referenciales).toBe(120)
  })

  it('las horas con decimales se redondean a 2 decimales', () => {
    const filas = filasPorContrato([{ ...K1, horas_referenciales: 7.333 }], [], rangoDe('2026', '01', '03'))
    expect(filas[0]!.referenciales).toBe(22)
  })

  it('un contrato fuera de vigencia y sin movimientos no aparece; con movimientos sí', () => {
    const vencido: ContratoMaestro = { ...K1, id: 4, codigo: 'K-004', fin: '2026-03-31' }
    expect(filasPorContrato([vencido], [], R)).toEqual([])
    const conMovimiento = filasPorContrato([vencido], [mes({ contrato_id: 4, mes: '2026-08-01', facturado: 100 })], R)
    expect(conMovimiento).toHaveLength(1)
    expect(conMovimiento[0]!.referenciales).toBe(0)
  })

  it('ignora filas fuera del rango', () => {
    const filas = filasPorContrato([K1], [mes({ mes: '2026-05-01', facturado: 999 })], R)
    expect(filas[0]!.facturado).toBe(0)
  })

  it('ordena por código', () => {
    expect(filasPorContrato([K2, K1], [], R).map((f) => f.codigo)).toEqual(['K-001', 'K-002'])
  })
})

describe('pie y paginación', () => {
  it('el pie suma las filas y pagina de a 25', () => {
    const tabla = rentabilidadPorContrato([K1, K2], FILAS, R)
    expect(tabla.tamanoPagina).toBe(25)
    expect(tabla.pie?.csv[0]).toBe('Total')
    expect(tabla.pie?.csv[3]).toBe(4200)
    expect(tabla.pie?.csv[4]).toBe(20)
    expect(tabla.pie?.pantalla).toHaveLength(tabla.columnas.length)
  })

  it('sin horas referenciales el pie muestra — en esa columna', () => {
    const tabla = rentabilidadPorContrato([K2], FILAS, R)
    expect(tabla.pie?.csv[4]).toBe('—')
  })
})
