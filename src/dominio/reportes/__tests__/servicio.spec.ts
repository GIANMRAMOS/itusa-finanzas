import { describe, expect, it } from 'vitest'
import type { CategoriaMes, ServicioMes } from '../resumen'
import { egresosPorCategoria, identidadEgresos, notaSinCodigo, rentabilidadPorCodigo } from '../servicio'

function servicio(parcial: Partial<ServicioMes>): ServicioMes {
  return {
    mes: '2026-09-01',
    servicio_codigo: 'MI:HD:LA',
    servicio_nombre: 'Help Desk',
    linea: 'MI',
    ingresos: 0,
    mano_obra: 0,
    costo_directo: 0,
    horas_invertidas: 0,
    horas_cobrar: 0,
    tickets: 0,
    valor_tarifa: 0,
    ...parcial,
  }
}

function categoria(parcial: Partial<CategoriaMes>): CategoriaMes {
  return {
    mes: '2026-09-01',
    categoria: 'Tecnología',
    subcategoria: 'Software',
    naturaleza: 'general',
    grupo: null,
    monto: 0,
    registros: 1,
    ...parcial,
  }
}

describe('rentabilidadPorCodigo (CP-08.2.1)', () => {
  const servicios = [
    servicio({ mes: '2026-08-01', ingresos: 1000, mano_obra: 200, costo_directo: 100, horas_invertidas: 8 }),
    servicio({ mes: '2026-09-01', ingresos: 850, mano_obra: 216.4, costo_directo: 100, horas_invertidas: 4 }),
    servicio({ servicio_codigo: 'NC:CT:LA', servicio_nombre: 'Cableado', linea: 'NC', ingresos: 100, mano_obra: 300 }),
    servicio({ servicio_codigo: null, servicio_nombre: null, linea: null, costo_directo: 180 }),
  ]

  it('agrupa por código, ordena por código y excluye el código nulo', () => {
    const t = rentabilidadPorCodigo(servicios)
    expect(t.filas.map((f) => f.codigo)).toEqual(['MI:HD:LA', 'NC:CT:LA'])
    const mi = t.filas[0]!
    expect(mi.nombre).toBe('Help Desk')
    expect(mi.ingresos).toBe(1850)
    expect(mi.mano_obra).toBe(416.4)
    expect(mi.utilidad).toBe(1233.6)
    expect(mi.horas).toBe(12)
    expect(t.tamanoPagina).toBe(40)
  })

  it('muestra montos, margen y horas; la utilidad negativa lleva la clase neg', () => {
    const t = rentabilidadPorCodigo(servicios)
    const [mi, nc] = t.filas as [(typeof t.filas)[number], (typeof t.filas)[number]]
    const col = (clave: string) => t.columnas.find((c) => c.clave === clave)!
    expect(col('ingresos').valor(mi)).toBe('$1,850.00')
    expect(col('margen').valor(mi)).toBe('66.7%')
    expect(col('horas').valor(mi)).toBe('12.00')
    expect(col('ingreso_hora').valor(mi)).toBe('$154.17')
    expect(col('utilidad').clase?.(nc)).toBe('neg')
    expect(col('utilidad').clase?.(mi)).toBe('')
    expect(col('ingreso_hora').valor(nc)).toBe('—')
  })

  it('el pie suma las filas', () => {
    const t = rentabilidadPorCodigo(servicios)
    expect(t.pie?.csv[0]).toBe('Total')
    expect(t.pie?.csv[2]).toBe(1950)
    expect(t.pie?.pantalla[2]).toBe('$1,950.00')
  })
})

describe('notaSinCodigo', () => {
  it('suma los costos directos sin código', () => {
    const servicios = [servicio({ costo_directo: 500 }), servicio({ servicio_codigo: null, costo_directo: 100 }), servicio({ servicio_codigo: null, costo_directo: 80 })]
    expect(notaSinCodigo(servicios)).toBe(
      'Costos directos sin código de servicio (sin vínculo o vinculados solo a contrato o proyecto): $180.00.',
    )
  })
})

describe('egresosPorCategoria (CP-08.2.2)', () => {
  const categorias = [
    categoria({ categoria: 'Licencias', subcategoria: 'Licencias', naturaleza: 'directo', monto: 300 }),
    categoria({ categoria: 'Hardware', subcategoria: 'Hardware', naturaleza: 'directo', monto: 500 }),
    categoria({ categoria: 'Hardware', subcategoria: 'Hardware', naturaleza: 'directo', monto: 50, mes: '2026-08-01' }),
    categoria({ categoria: 'Hardware', subcategoria: 'Hardware', naturaleza: 'directo', monto: -30 }),
    categoria({ categoria: 'Gastos Administrativos', subcategoria: 'Renta', monto: 300 }),
    categoria({ categoria: 'Tecnología', subcategoria: 'Software', monto: 120 }),
    categoria({ categoria: 'Financiero', subcategoria: 'Intereses', naturaleza: 'no_operativo', monto: 50 }),
  ]

  it('agrupa por categoría, subcategoría y naturaleza; el total es la suma de todo', () => {
    const t = egresosPorCategoria(categorias)
    expect(t.filas).toHaveLength(5)
    const hardware = t.filas.find((f) => f.categoria === 'Hardware')!
    expect(hardware.monto).toBe(520)
    expect(hardware.naturalezaTexto).toBe('Directo')
    expect(t.pie?.csv[3]).toBe(1290)
    expect(t.tamanoPagina).toBe(0)
  })

  it('una subcategoría reclasificada aparece en dos filas, una por naturaleza', () => {
    const t = egresosPorCategoria([
      categoria({ naturaleza: 'general', monto: 40 }),
      categoria({ naturaleza: 'directo', monto: 120, mes: '2026-08-01' }),
    ])
    expect(t.filas.map((f) => f.naturaleza)).toEqual(['directo', 'general'])
  })

  it('porcentaje del egreso total', () => {
    const t = egresosPorCategoria(categorias)
    const licencias = t.filas.find((f) => f.categoria === 'Licencias')!
    expect(t.columnas.find((c) => c.clave === 'pct_egreso')!.valor(licencias)).toBe('23.3%')
  })
})

describe('identidadEgresos', () => {
  it('muestra la identidad con ✓', () => {
    const categorias = [
      categoria({ naturaleza: 'directo', monto: 1000 }),
      categoria({ naturaleza: 'general', monto: 400 }),
      categoria({ naturaleza: 'no_operativo', monto: 50 }),
    ]
    expect(identidadEgresos(categorias)).toBe(
      'Identidad: egresos $1,450.00 = directos $1,000.00 + generales $400.00 + no operativos $50.00 ✓',
    )
  })

  it('sin egresos todo es $0.00', () => {
    expect(identidadEgresos([])).toContain('egresos $0.00 = directos $0.00')
  })
})
