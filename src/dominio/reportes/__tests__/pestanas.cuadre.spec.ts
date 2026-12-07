/** armarPestana('cuadre'): tablas y notas según haya o no migración y diferencias. */
import { describe, expect, it } from 'vitest'
import { reporteACsv } from '../csv'
import { vacioCuadre, type ControlCuadre } from '../cuadre'
import { armarPestana, type DatosReporte } from '../pestanas'
import { rangoDe } from '../periodo'

const control = (extra: Partial<ControlCuadre>): ControlCuadre => ({
  orden: 1, grupo: 'facturas', clave: 'facturas_n', descripcion: 'Facturas', tipo: 'conteo',
  valor_fuente: 3, valor_sistema: 3, diferencia: 0, estado: 'cuadra', ...extra,
})

const datos = (cuadre: DatosReporte['cuadre']): DatosReporte => ({
  resultados: [], servicios: [], segmentos: [], categorias: [], contratosMes: [], tecnicosMes: [], clientesMes: [],
  contratos: [], tecnicos: [], cuadre,
})
const rango = rangoDe('2026', '01', '03')

describe('armarPestana · cuadre', () => {
  it('vacía: solo el aviso de que no se ejecutó, sin la nota de NOT approved, y las tres tablas sin filas', () => {
    const p = armarPestana('cuadre', datos({ controles: [], origenes: [], notApproved: [] }), rango)
    expect(p.notas).toEqual([vacioCuadre])
    expect(p.tablas.map((t) => t.id)).toEqual(['controles', 'origenes', 'not-approved'])
    expect(p.tablas.every((t) => t.filas.length === 0)).toBe(true)
  })

  it('todo cuadra: resumen «Todos los controles cuadran» y la nota de NOT approved sin excluidos', () => {
    const p = armarPestana('cuadre', datos({ controles: [control({}), control({ orden: 2, clave: 'x', estado: 'informativo' })], origenes: [], notApproved: [] }), rango)
    expect(p.notas).toEqual(['Todos los controles cuadran', 'Los rechazados no suman al resultado.'])
  })

  it('con diferencia: la cuenta aparece en el resumen y los excluidos por rango, en la nota', () => {
    const controles = [
      control({ estado: 'diferencia', valor_sistema: 2, diferencia: -1 }),
      control({ orden: 2, grupo: 'fuente', clave: 'not_approved_excluidos_n', valor_fuente: 6, valor_sistema: null, diferencia: null, estado: 'informativo' }),
    ]
    const p = armarPestana('cuadre', datos({ controles, origenes: [], notApproved: [] }), rango)
    expect(p.notas[0]).toBe('1 control con diferencia')
    expect(p.notas[1]).toContain('6 egresos «NOT approved» de oct–dic 2024 quedaron fuera por rango.')
  })

  it('el CSV del cuadre lleva las tres tablas', () => {
    const p = armarPestana('cuadre', datos({ controles: [control({})], origenes: [], notApproved: [] }), rango)
    const csv = reporteACsv(p.tablas)
    expect(csv).toContain('Controles contra el Excel v3')
    expect(csv).toContain('Movimientos por origen')
    expect(csv).toContain('NOT approved')
  })
})
