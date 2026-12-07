/**
 * Cuadre de migración (EP-10, HU-10.2): controles, movimientos por origen y «NOT approved».
 */
import { describe, expect, it } from 'vitest'
import { reporteACsv } from '../csv'
import {
  notaNotApproved,
  notApprovedExcluidos,
  resumenCuadre,
  tablaControles,
  tablaNotApproved,
  tablaOrigenes,
  vacioCuadre,
  type ControlCuadre,
  type NotApprovedCuadre,
  type OrigenCuadre,
} from '../cuadre'

const control = (extra: Partial<ControlCuadre>): ControlCuadre => ({
  orden: 1, grupo: 'facturas', clave: 'facturas_n', descripcion: 'Facturas', tipo: 'conteo',
  valor_fuente: 1189, valor_sistema: 1189, diferencia: 0, estado: 'cuadra', ...extra,
})

const origen = (extra: Partial<OrigenCuadre>): OrigenCuadre => ({
  origen: 'historico', lote_codigo: null, facturas_n: 10, facturas_emitidas_n: 8, facturado_emitido: 1000.1,
  egresos_n: 20, egresos_aprobado_monto: 500.2, egresos_rechazado_n: 2, ...extra,
})

const noAprobado = (extra: Partial<NotApprovedCuadre>): NotApprovedCuadre => ({
  codigo: 'E-00001', fecha: '2025-02-03', proveedor: 'Proveedor', subcategoria: 'Hardware', monto: 100, estado: 'aprobado', ...extra,
})

describe('tablaControles', () => {
  it('ordena por grupo y por orden; conteos sin decimales y montos con centavos', () => {
    const t = tablaControles([
      control({ orden: 1, grupo: 'maestros', clave: 'clientes_n', descripcion: 'Clientes', valor_fuente: 100, valor_sistema: 100 }),
      control({ orden: 5, grupo: 'facturas', clave: 'facturado_total', descripcion: 'Facturado', tipo: 'monto', valor_fuente: 1673913.02, valor_sistema: 1673913.02 }),
      control({ orden: 2, grupo: 'facturas' }),
    ])
    expect(t.filas.map((f) => f.clave)).toEqual(['facturas_n', 'facturado_total', 'clientes_n'])
    expect(t.columnas.map((c) => c.etiqueta)).toEqual(['Control', 'Excel v3', 'Sistema', 'Diferencia', 'Estado'])
    const fuente = t.columnas[1]!
    expect(fuente.valor(t.filas[0]!)).toBe('1,189')
    expect(fuente.valor(t.filas[1]!)).toBe('$1,673,913.02')
  })

  it('textos de estado y diferencia; un control informativo sin valor del sistema muestra «—»', () => {
    const t = tablaControles([
      control({ clave: 'a', estado: 'diferencia', valor_sistema: 98, diferencia: -2, valor_fuente: 100 }),
      control({ clave: 'b', orden: 2, estado: 'informativo', valor_sistema: null, diferencia: null }),
      control({ clave: 'c', orden: 3 }),
    ])
    const [, , sistema, diferencia, estado] = t.columnas
    expect(t.filas.map((f) => estado!.valor(f))).toEqual(['Diferencia', 'Informativo', 'Cuadra'])
    expect(sistema!.valor(t.filas[1]!)).toBe('—')
    expect(diferencia!.valor(t.filas[1]!)).toBe('—')
    expect(diferencia!.valor(t.filas[0]!)).toBe('-2')
    expect(diferencia!.clase!(t.filas[0]!)).toBe('neg')
    expect(diferencia!.clase!(t.filas[2]!)).toBe('')
  })

  it('sin controles muestra que la migración aún no se ejecutó', () => {
    expect(tablaControles([]).vacio.titulo).toBe(vacioCuadre)
  })
})

describe('tablaOrigenes', () => {
  it('muestra Histórico, Sistema y el código del lote, con total', () => {
    const t = tablaOrigenes([
      origen({}),
      origen({ origen: 'sistema', facturas_n: 1, facturas_emitidas_n: 1, facturado_emitido: 50, egresos_n: 1, egresos_aprobado_monto: 10, egresos_rechazado_n: 0 }),
      origen({ origen: 'carga', lote_codigo: 'L-001' }),
    ])
    expect(t.filas.map((f) => t.columnas[0]!.valor(f))).toEqual(['Histórico', 'Sistema', 'L-001'])
    expect(t.pie?.pantalla).toEqual(['Total', '21', '17', '$2,050.20', '41', '$1,010.40', '4'])
  })
})

describe('tablaNotApproved', () => {
  it('pie con el total, lo aprobado y lo rechazado', () => {
    const t = tablaNotApproved([
      noAprobado({ monto: 120.5 }),
      noAprobado({ codigo: 'E-00002', monto: 80, estado: 'rechazado' }),
    ])
    expect(t.columnas.map((c) => c.etiqueta)).toEqual(['ID', 'Fecha', 'Proveedor', 'Subcategoría', 'Monto', 'Estado decidido'])
    expect(t.pie?.pantalla[0]).toBe('Total (2)')
    expect(t.pie?.pantalla[4]).toBe('$200.50')
    expect(t.pie?.pantalla[5]).toBe('Aprobado $120.50 · Rechazado $80.00')
    expect(t.filas.map((f) => t.columnas[5]!.valor(f))).toEqual(['Aprobado', 'Rechazado'])
  })

  it('sin filas queda vacío con su texto', () => {
    expect(tablaNotApproved([]).vacio.titulo).toBe('No hay egresos «NOT approved» migrados')
  })
})

describe('notas y resumen', () => {
  it('nota de los NOT approved, con o sin excluidos por rango', () => {
    expect(notaNotApproved(0)).toBe('Los rechazados no suman al resultado.')
    expect(notaNotApproved(6)).toBe(
      'Los rechazados no suman al resultado. 6 egresos «NOT approved» de oct–dic 2024 quedaron fuera por rango.',
    )
    expect(notaNotApproved(1)).toContain('1 egreso «NOT approved» de oct–dic 2024 quedó fuera por rango.')
  })

  it('toma los excluidos del control informativo y 0 si no viene', () => {
    expect(notApprovedExcluidos([{ clave: 'not_approved_excluidos_n', valor_fuente: 6 }])).toBe(6)
    expect(notApprovedExcluidos([])).toBe(0)
  })

  it('resumen de controles', () => {
    expect(resumenCuadre([])).toBe(vacioCuadre)
    expect(resumenCuadre([{ estado: 'cuadra' }, { estado: 'informativo' }])).toBe('Todos los controles cuadran')
    expect(resumenCuadre([{ estado: 'diferencia' }])).toBe('1 control con diferencia')
    expect(resumenCuadre([{ estado: 'diferencia' }, { estado: 'diferencia' }, { estado: 'cuadra' }])).toBe('2 controles con diferencia')
  })

  it('el CSV exporta los números sin formato y «—» sin valor', () => {
    const csv = reporteACsv([
      tablaControles([control({ tipo: 'monto', valor_fuente: 10.5, valor_sistema: null, diferencia: null, estado: 'informativo' })]),
    ])
    expect(csv).toContain('Facturas,10.5,—,—,Informativo')
  })
})
