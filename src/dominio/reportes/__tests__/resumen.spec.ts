import { describe, expect, it } from 'vitest'
import type { TecnicoMaestro, TecnicoMes } from '../productividad'
import {
  capacidadNoAsignada,
  estadoResultados,
  kpisResumen,
  rentabilidadPorLinea,
  rentabilidadPorSegmento,
  tendenciaMensual,
  totalesRango,
  type CategoriaMes,
  type ResultadoRango,
  type SegmentoMes,
  type ServicioMes,
} from '../resumen'

function resultado(mes: string, parcial: Partial<ResultadoRango> = {}): ResultadoRango {
  return {
    mes,
    ingresos: 10000,
    costo_directo: 2000,
    mano_obra: 1000,
    generales: 3000,
    no_operativo: 500,
    utilidad_bruta: 7000,
    generales_netos: 2000,
    utilidad_operativa: 5000,
    resultado: 4500,
    ...parcial,
  }
}

const RESULTADOS = [resultado('2026-08-01'), resultado('2026-09-01', { ingresos: 5000, costo_directo: 1000, mano_obra: 500, generales: 1500, no_operativo: 0, utilidad_bruta: 3500, generales_netos: 1000, utilidad_operativa: 2500, resultado: 2500 })]

function categoria(categoria: string, monto: number, naturaleza: CategoriaMes['naturaleza'] = 'general'): CategoriaMes {
  return { mes: '2026-08-01', categoria, subcategoria: 'x', naturaleza, grupo: null, monto, registros: 1 }
}

function servicio(parcial: Partial<ServicioMes>): ServicioMes {
  return {
    mes: '2026-08-01',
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

describe('totalesRango y kpisResumen', () => {
  const t = totalesRango(RESULTADOS)

  it('suma los meses', () => {
    expect(t).toEqual({ ing: 15000, dir: 3000, mo: 1500, gen: 4500, noop: 500, ub: 10500, gn: 3000, uo: 7500, res: 7000 })
  })

  it('un rango vacío da ceros', () => {
    expect(totalesRango([]).ing).toBe(0)
  })

  it('las 5 tarjetas con los textos del prototipo (CP-08.1.1)', () => {
    const kpis = kpisResumen(t)
    expect(kpis.map((k) => k.etiqueta)).toEqual([
      'ingresos',
      'utilidad bruta',
      'gastos generales netos',
      'utilidad operativa',
      'resultado final',
    ])
    expect(kpis.map((k) => k.valor)).toEqual(['$15,000', '$10,500', '$3,000', '$7,500', '$7,000'])
    expect(kpis.map((k) => k.nota)).toEqual([
      'facturas emitidas',
      'margen 70.0%',
      '20.0% del ingreso',
      'margen 50.0%',
      'después de $500 no operativos',
    ])
    expect(kpis.find((k) => k.clave)?.etiqueta).toBe('utilidad operativa')
  })

  it('sin ingresos los márgenes son —, sin NaN', () => {
    const kpis = kpisResumen(totalesRango([]))
    expect(kpis[1]!.nota).toBe('margen —')
    expect(JSON.stringify(kpis)).not.toMatch(/NaN|Infinity/)
  })
})

describe('estadoResultados (CP-08.1.1 y CP-08.1.2)', () => {
  const t = totalesRango(RESULTADOS)
  const categorias = [
    categoria('Gastos Administrativos', 1200),
    categoria('Tecnología', 2400),
    categoria('Tecnología', 900),
    categoria('Licencias', 3000, 'directo'),
    categoria('Financiero', 500, 'no_operativo'),
  ]
  const tabla = estadoResultados(t, categorias)

  it('filas en el orden del prototipo con sus clases', () => {
    expect(tabla.filas.map((f) => [f.concepto, f.clase])).toEqual([
      ['Ingresos', 'bold'],
      ['− Costos directos', ''],
      ['− Mano de obra', ''],
      ['= Utilidad bruta', 'bold'],
      ['− Tecnología', 'ind'],
      ['− Gastos Administrativos', 'ind'],
      ['+ Planilla reclasificada a mano de obra', 'ind'],
      ['= Gastos generales netos', 'bold'],
      ['= UTILIDAD OPERATIVA', 'key bold'],
      ['− Partidas no operativas', ''],
      ['= Resultado', 'bold'],
      ['Control: egresos sin naturaleza (debe ser $0)', 'ctl'],
    ])
    expect(tabla.claseFila?.(tabla.filas[8]!)).toBe('key bold')
  })

  it('los conceptos que restan van en negativo y cada fila trae su % del ingreso', () => {
    const monto = (c: string) => tabla.filas.find((f) => f.concepto === c)!
    expect(monto('− Costos directos').monto).toBe(-3000)
    expect(monto('− Costos directos').porcentaje).toBe('-20.0%')
    expect(monto('Ingresos').porcentaje).toBe('100.0%')
    expect(monto('= UTILIDAD OPERATIVA').porcentaje).toBe('50.0%')
  })

  it('mano de obra y planilla reclasificada son iguales con signo opuesto; los generales netos = generales − mo', () => {
    const monto = (c: string) => tabla.filas.find((f) => f.concepto === c)!.monto
    expect(monto('− Mano de obra')).toBe(-monto('+ Planilla reclasificada a mano de obra'))
    expect(monto('= Gastos generales netos')).toBe(t.gen - t.mo)
  })

  it('la cascada cuadra: UB = ing − dir − mo; UO = UB − GN; Resultado = UO − no operativos', () => {
    expect(t.ub).toBe(t.ing - t.dir - t.mo)
    expect(t.uo).toBe(t.ub - t.gn)
    expect(t.res).toBe(t.uo - t.noop)
  })

  it('la fila de control dice Cuadra cuando los egresos aprobados = directos + generales + no operativos', () => {
    const cuadra = estadoResultados(t, [
      categoria('Licencias', 3000, 'directo'),
      categoria('Tecnología', 4500),
      categoria('Financiero', 500, 'no_operativo'),
    ])
    const control = cuadra.filas.at(-1)!
    expect(control.monto).toBe(0)
    expect(control.porcentaje).toBe('Cuadra')
    expect(control.esControl).toBe(true)
  })

  it('la fila de control dice Diferencia cuando no cuadra', () => {
    const desfasada = estadoResultados(t, [categoria('Licencias', 2000, 'directo')])
    const control = desfasada.filas.at(-1)!
    expect(control.monto).toBe(-6000)
    expect(control.porcentaje).toBe('Diferencia')
  })

  it('tabla sin paginar, con clase stmt y sin orden', () => {
    expect(tabla.clase).toBe('stmt')
    expect(tabla.sinOrden).toBe(true)
    expect(tabla.tamanoPagina).toBe(0)
    expect(tabla.columnas.map((c) => c.etiqueta)).toEqual(['Concepto', 'Monto', '% del ingreso'])
  })
})

describe('rentabilidadPorLinea (CP-08.1.3)', () => {
  const t = { ...totalesRango([]), ing: 3290, mo: 416.4, dir: 850, ub: 2023.6 }
  const servicios = [
    servicio({ ingresos: 1850, mano_obra: 416.4, costo_directo: 200, horas_invertidas: 12, horas_cobrar: 12 }),
    servicio({ servicio_codigo: 'BI:OS:LA', linea: 'BI', ingresos: 300, horas_invertidas: 2.1, horas_cobrar: 2.25 }),
    servicio({ servicio_codigo: 'IN:AP:HW', linea: 'IN', ingresos: 640, costo_directo: 470 }),
    servicio({ mes: '2026-09-01', servicio_codigo: 'IN:AP:HW', linea: 'IN', ingresos: 500 }),
    servicio({ servicio_codigo: null, servicio_nombre: null, linea: null, costo_directo: 180 }),
  ]
  const tabla = rentabilidadPorLinea(servicios, t)

  it('siempre las 6 líneas más "Sin línea asignada"', () => {
    expect(tabla.filas.map((f) => f.nombre)).toEqual([
      'Managed IT',
      'Business IT Support',
      'Network Cabling',
      'IT Networking',
      'Cloud IT',
      'Apps Development',
      'Sin línea asignada',
    ])
  })

  it('los ingresos de las filas suman el total y el costo directo sin código cae en "Sin línea asignada"', () => {
    expect(tabla.filas.reduce((s, f) => s + f.ingresos, 0)).toBe(3290)
    const sin = tabla.filas.at(-1)!
    expect(sin.costo_directo).toBe(180)
    expect(sin.ingresos).toBe(0)
    expect(tabla.filas.find((f) => f.clave === 'IN')!.ingresos).toBe(1140)
  })

  it('columnas de la HU y valores', () => {
    const mi = tabla.filas[0]!
    const col = (clave: string) => tabla.columnas.find((c) => c.clave === clave)!
    expect(tabla.columnas.map((c) => c.etiqueta)).toEqual([
      'Línea de servicio',
      'Ingresos',
      'Mano de obra',
      'Costos directos',
      'Costo total',
      'Utilidad bruta',
      'Margen',
      '% ingreso',
      'Horas invertidas',
      'Horas a cobrar',
      'Ingreso por hora',
      'Costo por hora',
    ])
    expect(col('utilidad').valor(mi)).toBe('$1,233.60')
    expect(col('margen').valor(mi)).toBe('66.7%')
    expect(col('pct_ingreso').valor(mi)).toBe('56.2%')
    expect(col('ingreso_hora').valor(mi)).toBe('$154.17')
    expect(col('costo_hora').valor(mi)).toBe('$51.37')
    expect(col('ingreso_hora').valor(tabla.filas[2]!)).toBe('—')
  })

  it('el pie usa los totales del rango', () => {
    expect(tabla.pie?.pantalla[0]).toBe('Total')
    expect(tabla.pie?.csv[1]).toBe(3290)
    expect(tabla.pie?.csv[8]).toBe(14.1)
  })

  it('una línea con pérdida lleva neg', () => {
    const nc = rentabilidadPorLinea([servicio({ servicio_codigo: 'NC:CT:LA', linea: 'NC', mano_obra: 300 })], t).filas[2]!
    const tabla2 = rentabilidadPorLinea([], t)
    expect(tabla2.columnas.find((c) => c.clave === 'utilidad')!.clase?.(nc)).toBe('neg')
  })
})

describe('rentabilidadPorSegmento', () => {
  const t = { ...totalesRango([]), ing: 2790, mo: 416.4, dir: 850, ub: 1523.6 }
  const segmentos: SegmentoMes[] = [
    { mes: '2026-08-01', segmento: 'recurrente', ingresos: 1850, mano_obra: 416.4, costo_directo: 300, horas_invertidas: 12, horas_cobrar: 12, tickets: 1 },
    { mes: '2026-08-01', segmento: 'a_demanda', ingresos: 940, mano_obra: 0, costo_directo: 470, horas_invertidas: 2.1, horas_cobrar: 2.25, tickets: 2 },
    { mes: '2026-08-01', segmento: null, ingresos: 0, mano_obra: 0, costo_directo: 80, horas_invertidas: 0, horas_cobrar: 0, tickets: 0 },
  ]
  const tabla = rentabilidadPorSegmento(segmentos, t)

  it('Recurrente, Proyecto, A demanda y Sin segmento, siempre', () => {
    expect(tabla.filas.map((f) => f.nombre)).toEqual(['Recurrente (anual)', 'Proyecto', 'A demanda', 'Sin segmento'])
    expect(tabla.filas[3]!.costo_directo).toBe(80)
    expect(tabla.filas[1]!.ingresos).toBe(0)
  })
})

describe('tendenciaMensual (HU-08.1 Esc. 4)', () => {
  const segmentos: SegmentoMes[] = [
    { mes: '2026-08-01', segmento: 'recurrente', ingresos: 6000, mano_obra: 0, costo_directo: 0, horas_invertidas: 10, horas_cobrar: 10, tickets: 1 },
    { mes: '2026-08-01', segmento: 'a_demanda', ingresos: 4000, mano_obra: 0, costo_directo: 0, horas_invertidas: 5, horas_cobrar: 5, tickets: 1 },
    { mes: '2026-09-01', segmento: 'proyecto', ingresos: 5000, mano_obra: 0, costo_directo: 0, horas_invertidas: 4, horas_cobrar: 4, tickets: 1 },
  ]
  const tabla = tendenciaMensual([RESULTADOS[1]!, RESULTADOS[0]!], segmentos)

  it('una fila por mes, ordenadas, con el ingreso por segmento y las horas', () => {
    expect(tabla.filas.map((f) => f.mes)).toEqual(['2026-08-01', '2026-09-01'])
    expect(tabla.filas[0]).toMatchObject({ recurrente: 6000, proyecto: 0, a_demanda: 4000, horas: 15 })
    expect(tabla.filas[1]).toMatchObject({ proyecto: 5000, horas: 4 })
    expect(tabla.columnas[0]!.valor(tabla.filas[0]!)).toBe('Ago 2026')
  })

  it('pie con los totales y sin orden', () => {
    expect(tabla.sinOrden).toBe(true)
    expect(tabla.pie?.csv).toEqual(['Total', 6000, 5000, 4000, 15000, 1500, 3000, 10500, '70.0%', 3000, 7500, '50.0%', 19])
  })

  it('sin meses queda vacía', () => {
    expect(tendenciaMensual([], []).filas).toEqual([])
  })
})

describe('capacidadNoAsignada', () => {
  const tecnicos: TecnicoMaestro[] = [
    { id: 1, codigo: 'T01', nombre: 'Ana', puesto: null, tipo: 'planilla', horas_productivas: 160, costo_hora: 30, activo: true },
    { id: 2, codigo: 'T02', nombre: 'Luis', puesto: null, tipo: 'subcontratado', horas_productivas: null, costo_hora: null, activo: true },
    { id: 3, codigo: 'T03', nombre: 'Eva', puesto: null, tipo: 'planilla', horas_productivas: null, costo_hora: null, activo: true },
  ]
  const horas: TecnicoMes[] = [
    { mes: '2026-12-01', tecnico_id: 1, horas_invertidas: 60, horas_cobrar: 60, tickets: 3, mano_obra: 1800, valor_tarifa: 3900 },
    { mes: '2026-12-01', tecnico_id: 2, horas_invertidas: 500, horas_cobrar: 500, tickets: 3, mano_obra: 0, valor_tarifa: 0 },
  ]

  it('(horas productivas × meses − invertidas) × costo hora, solo de planilla con horas productivas', () => {
    const k = capacidadNoAsignada(tecnicos, horas, 1)
    expect(k.valor).toBe('$3,000')
    expect(k.etiqueta).toBe('indicador · no se resta')
    expect(k.nota).toContain('1 mes')
  })

  it('nunca es negativa', () => {
    expect(capacidadNoAsignada(tecnicos, [{ ...horas[0]!, horas_invertidas: 400 }], 1).valor).toBe('$0')
  })
})
