import { describe, expect, it } from 'vitest'
import { filasPorContrato, NOTA_EXCEDENTES, rentabilidadPorContrato, type ContratoMaestro, type ContratoMes } from '../contratos'
import { rangoDe } from '../periodo'

const K1: ContratoMaestro = { id: 1, codigo: 'K-001', cliente_nombre: 'Cliente Uno', inicio: '2025-01-01', fin: null, fee: 1850, horas_incluidas: 10 }
const K2: ContratoMaestro = { id: 2, codigo: 'K-002', cliente_nombre: 'Cliente Dos', inicio: '2025-01-01', fin: null, fee: 500, horas_incluidas: null }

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
    horas_incluidas: 10,
    consumo_bolsa: 0,
    excedente_horas: 0,
    excedente_monto: 0,
    excedente_por_facturar: 0,
    ...parcial,
  }
}

const R = rangoDe('2026', '08', '09')
const FILAS: ContratoMes[] = [
  mes({ mes: '2026-08-01', facturado: 1850, horas_invertidas: 12, tickets: 1, mano_obra: 416.4, licencias: 300, consumo_bolsa: 10, excedente_horas: 2, excedente_monto: 140, excedente_por_facturar: 140 }),
  mes({ mes: '2026-09-01', facturado: 1850, horas_invertidas: 6, tickets: 2, mano_obra: 208.2, consumo_bolsa: 6 }),
  mes({ mes: '2026-09-01', contrato_id: 2, contrato_codigo: 'K-002', facturado: 500, horas_incluidas: null, consumo_bolsa: null }),
]

describe('rentabilidadPorContrato con bolsa (CP-08.3.1, GATE 1 opción B)', () => {
  const tabla = rentabilidadPorContrato([K1, K2], FILAS, R)
  const k1 = tabla.filas[0]!
  const col = (clave: string) => tabla.columnas.find((c) => c.clave === clave)!

  it('horas incluidas = horas del contrato × meses del rango; consumo = suma mensual de mín(consumidas, incluidas)', () => {
    expect(k1.incluidas).toBe(20)
    expect(k1.invertidas).toBe(18)
    expect(k1.consumo).toBe(16)
  })

  it('consumo + excedentes = horas invertidas, y el excedente es la suma mensual', () => {
    expect(k1.consumo! + k1.excedente_horas).toBe(k1.invertidas)
    expect(k1.excedente_horas).toBe(2)
    expect(k1.por_facturar).toBe(140)
  })

  it('costos, utilidad y promedios', () => {
    expect(k1.facturado).toBe(3700)
    expect(k1.costo_total).toBe(924.6)
    expect(k1.utilidad).toBe(2775.4)
    expect(col('uso').valor(k1)).toBe('90.0%')
    expect(col('horas_ticket').valor(k1)).toBe('6.00')
    expect(col('costo_ticket').valor(k1)).toBe('$208.20')
    expect(col('excedente').clase?.(k1)).toBe('neg')
    expect(col('por_facturar').valor(k1)).toBe('$140.00')
  })

  it('nota de excedentes mes a mes', () => {
    expect(tabla.nota).toBe(NOTA_EXCEDENTES)
  })
})

describe('contrato sin bolsa (CP-08.3.2)', () => {
  const tabla = rentabilidadPorContrato([K1, K2], FILAS, R)
  const k2 = tabla.filas[1]!
  const col = (clave: string) => tabla.columnas.find((c) => c.clave === clave)!

  it('— en horas incluidas, consumo y % uso, y sin excedentes', () => {
    expect(col('incluidas').valor(k2)).toBe('—')
    expect(col('consumo').valor(k2)).toBe('—')
    expect(col('uso').valor(k2)).toBe('—')
    expect(col('excedente').valor(k2)).toBe('0.00')
    expect(col('por_facturar').valor(k2)).toBe('—')
    expect(col('excedente').clase?.(k2)).toBe('')
    expect(col('horas_ticket').valor(k2)).toBe('—')
  })

  it('el CSV conserva — en las celdas sin bolsa', () => {
    expect(col('incluidas').csv?.(k2)).toBe('—')
    expect(col('consumo').csv?.(k2)).toBe('—')
  })
})

describe('qué contratos se muestran y vigencia', () => {
  it('un contrato que empieza a mitad del rango solo cuenta los meses de su vigencia', () => {
    const tardio: ContratoMaestro = { ...K1, id: 3, codigo: 'K-003', inicio: '2026-09-10' }
    const filas = filasPorContrato([tardio], [], R)
    expect(filas[0]!.incluidas).toBe(10)
  })

  it('un contrato fuera de vigencia y sin movimientos no aparece; con movimientos sí', () => {
    const vencido: ContratoMaestro = { ...K1, id: 4, codigo: 'K-004', fin: '2026-03-31' }
    expect(filasPorContrato([vencido], [], R)).toEqual([])
    const conMovimiento = filasPorContrato([vencido], [mes({ contrato_id: 4, mes: '2026-08-01', facturado: 100 })], R)
    expect(conMovimiento).toHaveLength(1)
    expect(conMovimiento[0]!.incluidas).toBe(0)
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

  it('sin bolsas el pie muestra — en las horas incluidas', () => {
    const tabla = rentabilidadPorContrato([K2], FILAS, R)
    expect(tabla.pie?.csv[4]).toBe('—')
    expect(tabla.pie?.csv[6]).toBe('—')
  })
})
