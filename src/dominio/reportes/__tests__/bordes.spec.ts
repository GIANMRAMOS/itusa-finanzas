/**
 * Bordes de EP-08: cifras que vienen de las vistas sin recalcular, año sin datos y CSV para Excel en inglés de
 * EE. UU. (D21). Las horas referenciales de contratos con vigencias parciales se prueban en contratos.spec.ts.
 */
import { describe, expect, it } from 'vitest'
import { rentabilidadPorContrato, type ContratoMaestro, type ContratoMes } from '../contratos'
import { celdaCsv, reporteACsv, tablaACsv } from '../csv'
import { armarPestana, type DatosReporte } from '../pestanas'
import { rangoDe } from '../periodo'
import type { TecnicoMaestro } from '../productividad'

const base: ContratoMaestro = { id: 1, codigo: 'K-001', cliente_nombre: 'Uno', inicio: '2025-01-01', fin: null, fee: 1000, horas_referenciales: 10 }

function mes(m: string, parcial: Partial<ContratoMes> = {}): ContratoMes {
  return {
    mes: `2026-${m}-01`, contrato_id: 1, contrato_codigo: 'K-001', facturado: 1000, horas_invertidas: 0, tickets: 0, mano_obra: 0,
    licencias: 0, otros_directos: 0, horas_referenciales: 10, ...parcial,
  }
}

describe('las cifras vienen de las vistas, sin recalcular con tarifas vigentes', () => {
  const r = rangoDe('2026', '01', '03')
  const tecnicos = (costo: number): TecnicoMaestro[] => [
    { id: 1, codigo: 'T01', nombre: 'Ana', puesto: null, tipo: 'planilla', horas_disponibles: 160, costo_hora: costo, activo: true },
  ]
  const datos = (costo: number): DatosReporte => ({
    servicios: [], categorias: [],
    contratosMes: [mes('01', { horas_invertidas: 10, mano_obra: 123.45 })],
    tecnicosMes: [{ mes: '2026-01-01', tecnico_id: 1, horas_invertidas: 10, tickets: 1, mano_obra: 123.45 }],
    clientesMes: [],
    contratos: [base],
    tecnicos: tecnicos(costo),
  })

  it('cambiar el costo hora vigente del maestro no cambia la mano de obra de contratos', () => {
    const a = armarPestana('contratos', datos(10), r)
    const b = armarPestana('contratos', datos(999), r)
    expect(tablaACsv(a.tablas[0]!)).toBe(tablaACsv(b.tablas[0]!))
    expect(a.tablas[0]!.filas[0]).toMatchObject({ mano_obra: 123.45 })
  })

  it('la mano de obra de la productividad por técnico es la de la vista', () => {
    const a = armarPestana('productividad', datos(10), r)
    const b = armarPestana('productividad', datos(999), r)
    // Todas las columnas menos "Capacidad no asignada" (la última), que es una estimación con el costo hora del maestro.
    const sinCapacidad = (t: string) => t.split('\r\n').map((l) => l.split(',').slice(0, -1).join(','))
    expect(sinCapacidad(tablaACsv(a.tablas[0]!))).toEqual(sinCapacidad(tablaACsv(b.tablas[0]!)))
    expect(sinCapacidad(tablaACsv(a.tablas[0]!))[2]).toContain('123.45')
  })
})

describe('año o rango sin datos', () => {
  const vacio: DatosReporte = {
    servicios: [], categorias: [], contratosMes: [], tecnicosMes: [], clientesMes: [], contratos: [], tecnicos: [],
  }
  const r = rangoDe('2024', '01', '12')

  it.each(['servicio', 'contratos', 'productividad'] as const)('%s se arma sin NaN ni Infinity y se exporta', (pestana) => {
    const armado = armarPestana(pestana, vacio, r)
    const csv = reporteACsv(armado.tablas)
    expect(csv).not.toMatch(/NaN|Infinity|undefined|null/)
    expect(armado.tablas.length).toBeGreaterThan(0)
    const texto = JSON.stringify(armado.notas)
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
    const csv = reporteACsv([armarPestana('contratos', { servicios: [], categorias: [], contratosMes: [], tecnicosMes: [], clientesMes: [], contratos: [base], tecnicos: [] }, rangoDe('2026', '01', '01')).tablas[0]!])
    expect(csv.charCodeAt(0)).not.toBe(0xfeff)
    expect(csv.includes('﻿')).toBe(false)
    expect(csv.endsWith('\r\n')).toBe(true)
  })
})
