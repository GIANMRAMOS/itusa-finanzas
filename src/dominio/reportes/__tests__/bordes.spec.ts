/**
 * Bordes de EP-08: D20 (horas incluidas y consumo) con vigencias parciales y rangos de 1 y 12 meses, cifras que
 * vienen de las vistas sin recalcular, año sin datos y CSV para Excel en inglés de EE. UU. (D21).
 */
import { describe, expect, it } from 'vitest'
import { rentabilidadPorContrato, type ContratoMaestro, type ContratoMes } from '../contratos'
import { celdaCsv, reporteACsv, tablaACsv } from '../csv'
import { armarPestana, type DatosReporte } from '../pestanas'
import { rangoDe } from '../periodo'
import type { TecnicoMaestro } from '../productividad'

const base: ContratoMaestro = { id: 1, codigo: 'K-001', cliente_nombre: 'Uno', inicio: '2025-01-01', fin: null, fee: 1000, horas_incluidas: 10 }

function mes(m: string, parcial: Partial<ContratoMes> = {}): ContratoMes {
  return {
    mes: `2026-${m}-01`, contrato_id: 1, contrato_codigo: 'K-001', facturado: 1000, horas_invertidas: 0, tickets: 0, mano_obra: 0,
    licencias: 0, otros_directos: 0, horas_incluidas: 10, consumo_bolsa: 0, excedente_horas: 0, excedente_monto: 0,
    excedente_por_facturar: 0, ...parcial,
  }
}

const fila = (c: ContratoMaestro, filas: ContratoMes[], desde: string, hasta: string) =>
  rentabilidadPorContrato([c], filas, rangoDe('2026', desde, hasta)).filas[0]!

describe('D20: horas incluidas según vigencia y tamaño del rango', () => {
  it('rango de 1 mes: incluidas = horas del contrato; rango de 12 meses: × 12', () => {
    expect(fila(base, [], '05', '05').incluidas).toBe(10)
    expect(fila(base, [], '01', '12').incluidas).toBe(120)
  })

  it('contrato que empieza a mitad del rango (día 20 cuenta ese mes completo)', () => {
    expect(fila({ ...base, inicio: '2026-10-20' }, [], '01', '12').incluidas).toBe(30)
  })

  it('contrato que termina a mitad del rango: cuenta hasta el mes de su fin', () => {
    expect(fila({ ...base, fin: '2026-04-30' }, [], '01', '12').incluidas).toBe(40)
  })

  it('contrato que empieza y termina dentro del rango', () => {
    expect(fila({ ...base, inicio: '2026-03-01', fin: '2026-05-31' }, [], '01', '12').incluidas).toBe(30)
  })

  it('contrato sin fin vigente en todo el rango', () => {
    expect(fila({ ...base, fin: null, inicio: '2020-01-01' }, [], '06', '08').incluidas).toBe(30)
  })

  it('horas incluidas con decimales se redondean a 2 decimales', () => {
    expect(fila({ ...base, horas_incluidas: 7.333 }, [], '01', '03').incluidas).toBe(22)
  })

  it('contrato sin bolsa (nulo o 0): incluidas y consumo nulos aunque la vista traiga consumo', () => {
    for (const horas of [null, 0]) {
      const f = fila({ ...base, horas_incluidas: horas }, [mes('02', { horas_invertidas: 5, consumo_bolsa: 5 })], '01', '03')
      expect(f.incluidas).toBeNull()
      expect(f.consumo).toBeNull()
      expect(f.invertidas).toBe(5)
    }
  })
})

describe('D20: consumo + excedente = horas invertidas', () => {
  const filas = [
    mes('01', { horas_invertidas: 14, consumo_bolsa: 10, excedente_horas: 4, excedente_por_facturar: 280 }),
    mes('02', { horas_invertidas: 3, consumo_bolsa: 3 }),
    mes('03', { horas_invertidas: 25.5, consumo_bolsa: 10, excedente_horas: 15.5, excedente_por_facturar: 1085 }),
  ]

  it('un mes con holgura no compensa otro con exceso, y la suma cuadra', () => {
    const f = fila(base, filas, '01', '03')
    expect(f.consumo).toBe(23)
    expect(f.excedente_horas).toBe(19.5)
    expect(f.consumo! + f.excedente_horas).toBe(f.invertidas)
    expect(f.por_facturar).toBe(1365)
    expect(f.incluidas).toBe(30)
  })

  it('el consumo nunca supera las horas incluidas del rango', () => {
    const f = fila(base, filas, '01', '03')
    expect(f.consumo!).toBeLessThanOrEqual(f.incluidas!)
  })

  it('el mismo contrato en un rango de 1 mes solo toma ese mes', () => {
    const f = fila(base, filas, '03', '03')
    expect([f.incluidas, f.consumo, f.excedente_horas, f.invertidas]).toEqual([10, 10, 15.5, 25.5])
  })
})

describe('las cifras vienen de las vistas, sin recalcular con tarifas vigentes', () => {
  const r = rangoDe('2026', '01', '03')
  const tecnicos = (costo: number): TecnicoMaestro[] => [
    { id: 1, codigo: 'T01', nombre: 'Ana', puesto: null, tipo: 'planilla', horas_productivas: 160, costo_hora: costo, activo: true },
  ]
  const datos = (costo: number): DatosReporte => ({
    resultados: [
      { mes: '2026-01-01', ingresos: 1000, costo_directo: 200, mano_obra: 100, generales: 150, no_operativo: 50, utilidad_bruta: 700, generales_netos: 50, utilidad_operativa: 650, resultado: 600 },
    ],
    servicios: [], segmentos: [], categorias: [], cuadre: { controles: [], origenes: [], notApproved: [] },
    contratosMes: [mes('01', { horas_invertidas: 10, consumo_bolsa: 10, mano_obra: 123.45 })],
    tecnicosMes: [{ mes: '2026-01-01', tecnico_id: 1, horas_invertidas: 10, horas_cobrar: 10, tickets: 1, mano_obra: 123.45, valor_tarifa: 650 }],
    clientesMes: [],
    contratos: [base],
    tecnicos: tecnicos(costo),
  })

  it('cambiar el costo hora vigente del maestro no cambia mano de obra de contratos ni del estado de resultados', () => {
    const a = armarPestana('contratos', datos(10), r)
    const b = armarPestana('contratos', datos(999), r)
    expect(tablaACsv(a.tablas[0]!)).toBe(tablaACsv(b.tablas[0]!))
    expect(a.tablas[0]!.filas[0]).toMatchObject({ mano_obra: 123.45 })
    const ra = armarPestana('resumen', datos(10), r)
    const rb = armarPestana('resumen', datos(999), r)
    // Solo la capacidad no asignada usa el costo hora del maestro (es una estimación, no una cifra cerrada).
    expect(ra.tablas.map(tablaACsv)).toEqual(rb.tablas.map(tablaACsv))
    expect(ra.kpis).toEqual(rb.kpis)
  })

  it('la mano de obra de la productividad por técnico es la de la vista', () => {
    const a = armarPestana('productividad', datos(10), r)
    const b = armarPestana('productividad', datos(999), r)
    // Todas las columnas menos "Capacidad no asignada" (la última), que es una estimación con el costo hora del maestro.
    const sinCapacidad = (t: string) => t.split('\r\n').map((l) => l.split(',').slice(0, -1).join(','))
    expect(sinCapacidad(tablaACsv(a.tablas[0]!))).toEqual(sinCapacidad(tablaACsv(b.tablas[0]!)))
    expect(sinCapacidad(tablaACsv(a.tablas[0]!))[2]).toContain('123.45,650')
  })
})

describe('año o rango sin datos', () => {
  const vacio: DatosReporte = {
    resultados: [], servicios: [], segmentos: [], categorias: [], contratosMes: [], tecnicosMes: [], clientesMes: [], contratos: [], tecnicos: [],
    cuadre: { controles: [], origenes: [], notApproved: [] },
  }
  const r = rangoDe('2024', '01', '12')

  it.each(['resumen', 'servicio', 'contratos', 'productividad', 'cuadre'] as const)('%s se arma sin NaN ni Infinity y se exporta', (pestana) => {
    const armado = armarPestana(pestana, vacio, r)
    const csv = reporteACsv(armado.tablas)
    expect(csv).not.toMatch(/NaN|Infinity|undefined|null/)
    expect(armado.tablas.length).toBeGreaterThan(0)
    const texto = JSON.stringify([armado.kpis, armado.capacidad, armado.notas])
    expect(texto).not.toMatch(/NaN|Infinity/)
  })

  it('con datos de otros años el rango pedido los ignora', () => {
    const f = rentabilidadPorContrato([base], [mes('05', { facturado: 5000, horas_invertidas: 9 })], rangoDe('2025', '01', '12')).filas[0]!
    expect([f.facturado, f.invertidas]).toEqual([0, 0])
  })
})

describe('CSV para Excel en inglés de EE. UU. (D21)', () => {
  it('números con punto decimal, sin símbolo ni separador de miles', () => {
    expect(celdaCsv(1234567.891)).toBe('1234567.89')
    expect(celdaCsv(-1234567.5)).toBe('-1234567.5')
    expect(celdaCsv(0)).toBe('0')
    expect(celdaCsv(-0.001)).toBe('0')
    expect(celdaCsv(1000)).not.toMatch(/[,$ ]/)
  })

  it('el texto con comas, comillas y saltos de línea queda en una sola celda al releerlo', () => {
    expect(celdaCsv('a,b')).toBe('"a,b"')
    expect(celdaCsv('dice "hola"')).toBe('"dice ""hola"""')
    expect(celdaCsv('l1\r\nl2')).toBe('"l1\r\nl2"')
  })

  it('anti-fórmula: "=", "+" y "@" al inicio llevan un espacio; en medio del texto no', () => {
    expect(celdaCsv('=SUMA(A1)')).toBe('" =SUMA(A1)"')
    expect(celdaCsv('+1')).toBe('" +1"')
    expect(celdaCsv('@cmd')).toBe('" @cmd"')
    expect(celdaCsv('a=b')).toBe('a=b')
  })

  it('el CSV no trae BOM (lo agrega la descarga una sola vez) y termina en CRLF', () => {
    const csv = reporteACsv([armarPestana('contratos', { ...({} as DatosReporte), contratos: [base], contratosMes: [], resultados: [], servicios: [], segmentos: [], categorias: [], tecnicosMes: [], clientesMes: [], tecnicos: [] }, rangoDe('2026', '01', '01')).tablas[0]!])
    expect(csv.charCodeAt(0)).not.toBe(0xfeff)
    expect(csv.includes('﻿')).toBe(false)
    expect(csv.endsWith('\r\n')).toBe(true)
  })
})
