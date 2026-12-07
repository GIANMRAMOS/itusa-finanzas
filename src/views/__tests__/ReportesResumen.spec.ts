/**
 * Reportes, pestaña Resumen: tarjetas KPI y estado de resultados (CP-08.1.1 y CP-08.1.2), rentabilidad por línea y
 * segmento (CP-08.1.3), alerta de 2025 (CP-08.1.4), tendencia mensual (Esc. 4) y nota de la fuente incompleta.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { abrirReportes, datosDeReportes, desmontar, esperarPestana } from '@/__tests__/apoyo/montarReportes'
import { reiniciarSupabaseFalso, responderTabla, responderTablaPaginada } from '@/__tests__/apoyo/supabaseFalso'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeReportes()
})
afterEach(desmontar)

/** '$10,000.00' → 10000; '-$200.00' → -200. */
const monto = (texto: string): number => Number(texto.replace(/[$,]/g, ''))

type Montada = Awaited<ReturnType<typeof abrirReportes>>['w']
const celdas = (w: Montada, selector: string): string[][] =>
  w.findAll(`${selector} tbody tr`).map((tr) => tr.findAll('td').map((td) => td.text()))

describe('Resumen: tarjetas KPI (CP-08.1.1)', () => {
  it('muestra las 5 tarjetas con sus cifras y márgenes', async () => {
    const { w } = await abrirReportes('/reportes', ['gerencia'])
    const tarjetas = w.findAll('#rep-resumen .itu-kpi').map((k) => [k.find('.itu-kpi__label').text(), k.find('.itu-kpi__value').text(), k.find('.itu-kpi__ref').text()])
    expect(tarjetas).toEqual([
      ['ingresos', '$10,000', 'facturas emitidas'],
      ['utilidad bruta', '$7,000', 'margen 70.0%'],
      ['gastos generales netos', '$500', '5.0% del ingreso'],
      ['utilidad operativa', '$6,500', 'margen 65.0%'],
      ['resultado final', '$6,000', 'después de $500 no operativos'],
    ])
    expect(w.find('#rep-resumen h2').text()).toBe('Resumen Ene 2026 – Dic 2026')
  })
})

describe('Resumen: estado de resultados (CP-08.1.1 y CP-08.1.2)', () => {
  it('muestra la cascada en el orden del prototipo con su % del ingreso', async () => {
    const { w } = await abrirReportes('/reportes', ['gerencia'])
    expect(celdas(w, '#rep-estado-resultados')).toEqual([
      ['Ingresos', '$10,000.00', '100.0%'],
      ['− Costos directos', '-$2,000.00', '-20.0%'],
      ['− Mano de obra', '-$1,000.00', '-10.0%'],
      ['= Utilidad bruta', '$7,000.00', '70.0%'],
      ['− Gastos Administrativos', '-$900.00', '-9.0%'],
      ['− Tecnología', '-$600.00', '-6.0%'],
      ['+ Planilla reclasificada a mano de obra', '$1,000.00', '10.0%'],
      ['= Gastos generales netos', '$500.00', '5.0%'],
      ['= UTILIDAD OPERATIVA', '$6,500.00', '65.0%'],
      ['− Partidas no operativas', '-$500.00', '-5.0%'],
      ['= Resultado', '$6,000.00', '60.0%'],
      ['Control: egresos sin naturaleza (debe ser $0)', '$0.00', 'Cuadra'],
    ])
  })

  it('aplica las clases de fila del prototipo y no ordena por encabezado', async () => {
    const { w } = await abrirReportes('/reportes', ['gerencia'])
    const clases = w.findAll('#rep-estado-resultados tbody tr').map((tr) => tr.classes())
    expect(clases[0]).toContain('bold')
    expect(clases[4]).toContain('ind')
    expect(clases[8]).toEqual(expect.arrayContaining(['key', 'bold']))
    expect(clases[11]).toContain('ctl')
    expect(w.find('#rep-estado-resultados table').classes()).toContain('stmt')
    expect(w.find('#rep-estado-resultados thead button').exists()).toBe(false)
  })

  it('CP-08.1.2: la mano de obra y la planilla reclasificada son iguales con signo opuesto', async () => {
    const { w } = await abrirReportes('/reportes', ['gerencia'])
    const filas = celdas(w, '#rep-estado-resultados')
    const manoObra = monto(filas[2]![1]!)
    const planilla = monto(filas[6]![1]!)
    expect(manoObra).toBe(-planilla)
  })

  it('la fila de control "Cuadra" es una etiqueta verde', async () => {
    const { w } = await abrirReportes('/reportes', ['gerencia'])
    expect(w.find('#rep-estado-resultados tr.ctl .itu-tag').classes()).toContain('itu-tag--success')
  })
})

describe('Resumen: rentabilidad por línea y segmento (CP-08.1.3)', () => {
  it('lista las 6 líneas más "Sin línea asignada" y el pie coincide con la tarjeta de ingresos', async () => {
    const { w } = await abrirReportes('/reportes', ['gerencia'])
    const filas = celdas(w, '#rep-por-linea')
    expect(filas).toHaveLength(7)
    expect(filas.map((f) => f[0])).toEqual([
      'Managed IT', 'Business IT Support', 'Network Cabling', 'IT Networking', 'Cloud IT', 'Apps Development', 'Sin línea asignada',
    ])
    const pie = w.findAll('#rep-por-linea tfoot td').map((td) => td.text())
    const kpiIngresos = monto(w.find('#rep-resumen .itu-kpi__value').text())
    expect(monto(pie[1]!)).toBe(kpiIngresos)
    expect(filas.reduce((suma, f) => suma + monto(f[1]!), 0)).toBe(kpiIngresos)
  })

  it('Esc. 2: el costo directo sin código cae en "Sin línea asignada" y en "Sin segmento"', async () => {
    const { w } = await abrirReportes('/reportes', ['gerencia'])
    const sinLinea = celdas(w, '#rep-por-linea')[6]!
    expect(sinLinea[3]).toBe('$800.00')
    const segmentos = celdas(w, '#rep-por-segmento')
    expect(segmentos.map((f) => f[0])).toEqual(['Recurrente (anual)', 'Proyecto', 'A demanda', 'Sin segmento'])
    expect(segmentos[3]![3]).toBe('$800.00')
  })

  it('una utilidad negativa lleva la clase neg', async () => {
    const { w } = await abrirReportes('/reportes', ['gerencia'])
    const cableado = w.findAll('#rep-por-linea tbody tr')[2]!
    expect(cableado.findAll('td')[5]!.classes()).toContain('neg')
  })
})

describe('Resumen: capacidad no asignada y tendencia mensual', () => {
  it('muestra la tarjeta de capacidad como indicador', async () => {
    const { w } = await abrirReportes('/reportes', ['gerencia'])
    const tarjeta = w.find('#rep-capacidad')
    expect(tarjeta.find('.itu-kpi__label').text()).toBe('indicador · no se resta')
    expect(tarjeta.find('.itu-kpi__ref').text()).toContain('12 meses')
  })

  it('Esc. 4: la tendencia tiene una fila por mes con el pie de totales', async () => {
    const { w } = await abrirReportes('/reportes', ['gerencia'])
    const filas = celdas(w, '#rep-tendencia-mensual')
    expect(filas).toHaveLength(10)
    expect(filas[0]![0]).toBe('Ene 2026')
    expect(filas[9]![0]).toBe('Oct 2026')
    const pie = w.findAll('#rep-tendencia-mensual tfoot td').map((td) => td.text())
    expect(pie[0]).toBe('Total')
    expect(pie[4]).toBe('$10,000')
  })
})

describe('Resumen: avisos del periodo', () => {
  it('CP-08.1.4: con 2025 se ve la alerta de "IT Services" y con 2026 no', async () => {
    const { w } = await abrirReportes('/reportes', ['gerencia'])
    expect(w.text()).not.toContain('IT Services')
    await w.findAll('.itu-filters select')[0]!.setValue('2025')
    await flushPromises()
    await esperarPestana()
    expect(w.find('.itu-note--warning').text()).toContain('En 2025 casi todo figura como «IT Services» (A demanda).')
    expect(w.find('.itu-note--warning').text()).toContain('La clasificación por segmento solo es comparable desde 2026.')
  })

  it('la alerta de 2025 es solo del Resumen', async () => {
    const { w } = await abrirReportes('/reportes/servicio', ['gerencia'])
    await w.findAll('.itu-filters select')[0]!.setValue('2025')
    await flushPromises()
    await esperarPestana()
    expect(w.find('.itu-note--warning').exists()).toBe(false)
  })

  it('con un rango que llega a Oct 2026 avisa que viene incompleto y sin él no', async () => {
    const { w } = await abrirReportes('/reportes', ['gerencia'])
    expect(w.text()).toContain('Octubre 2026 viene incompleto en la fuente de QuickBooks.')
    await w.findAll('.itu-filters select')[2]!.setValue('09')
    await flushPromises()
    await esperarPestana()
    expect(w.text()).not.toContain('Octubre 2026 viene incompleto')
  })
})

describe('Resumen: rango sin datos', () => {
  it('con un rango sin movimientos los KPI quedan en $0 y los márgenes en "—", sin NaN ni Infinity', async () => {
    responderTabla('v_resultado_mes', [])
    responderTabla('v_reporte_segmentos_mes', [])
    for (const vista of ['v_reporte_servicios_mes', 'v_reporte_categorias_mes', 'v_reporte_tecnicos_mes']) responderTablaPaginada(vista, [[]])
    const { w } = await abrirReportes('/reportes', ['gerencia'])
    const tarjetas = w.findAll('#rep-resumen .itu-kpi').map((k) => k.find('.itu-kpi__value').text())
    expect(tarjetas).toEqual(['$0', '$0', '$0', '$0', '$0'])
    expect(w.find('#rep-resumen .itu-kpi__ref').text()).toBe('facturas emitidas')
    expect(w.findAll('#rep-resumen .itu-kpi__ref')[1]!.text()).toBe('margen —')
    expect(w.find('#rep-tendencia-mensual').text()).toContain('Sin meses en el periodo')
    expect(w.text()).not.toContain('NaN')
    expect(w.text()).not.toContain('Infinity')
  })
})
