/**
 * Pantalla Reportes: pestañas por ruta, filtro de periodo (CP-08.5.1), error de carga y permisos del botón CSV.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { abrirReportes, datosDeReportes, desmontar, esperarPestana } from '@/__tests__/apoyo/montarReportes'
import { reiniciarSupabaseFalso, responderTabla, supabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import { SUBTITULO_REPORTES } from '@/dominio/reportes/periodo'
import { useReportesStore } from '@/stores/reportes'
import { useSesionStore } from '@/stores/sesion'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeReportes()
})
afterEach(desmontar)

/** Cuántas veces se leyó una vista. */
const lecturas = (vista: string): number => supabaseFalso.from.mock.calls.filter((c) => c[0] === vista).length

/** Filtros `gte('mes', …)` con los que se leyó una vista. */
function desdeDeLectura(vista: string): string[] {
  return supabaseFalso.from.mock.results
    .filter((_, i) => supabaseFalso.from.mock.calls[i]![0] === vista)
    .map((r) => (r.value as { gte: { mock: { calls: unknown[][] } } }).gte.mock.calls[0]![1] as string)
}

const selectores = (w: Awaited<ReturnType<typeof abrirReportes>>['w']) => w.findAll('.itu-filters select')

async function elegir(select: ReturnType<ReturnType<typeof selectores>['at']>, valor: string): Promise<void> {
  await select!.setValue(valor)
  await flushPromises()
  await esperarPestana()
}

describe('Reportes: pestañas y ruta', () => {
  it('/reportes abre Por servicio con el título, el subtítulo del periodo por defecto y los 3 chips', async () => {
    const { w } = await abrirReportes('/reportes', ['gerencia'])
    expect(w.find('h1').text()).toBe('Reportes')
    expect(w.find('.itu-page-sub').text()).toBe(`${SUBTITULO_REPORTES} · Ene 2026 – Dic 2026`)
    expect(w.findAll('.itu-chip').map((c) => c.text())).toEqual(['Por servicio', 'Contratos', 'Productividad'])
    expect(w.find('.itu-chip--on').text()).toBe('Por servicio')
    expect(w.find('#rep-por-codigo').exists()).toBe(true)
  })

  it.each(['xyz', 'resumen', 'cuadre'])('/reportes/%s ya no existe: abre la primera pestaña (Por servicio)', async (tab) => {
    const { w, router } = await abrirReportes(`/reportes/${tab}`, ['gerencia'])
    expect(router.currentRoute.value.params.tab).toBe('servicio')
    expect(w.find('.itu-chip--on').text()).toBe('Por servicio')
    expect(w.find('#rep-resumen').exists()).toBe(false)
    expect(w.find('#rep-controles').exists()).toBe(false)
  })

  it('no hay buscador en la barra de filtros', async () => {
    const { w } = await abrirReportes('/reportes', ['gerencia'])
    expect(w.find('.app-search').exists()).toBe(false)
    expect(selectores(w)).toHaveLength(3)
  })

  it('al cambiar de chip cambia la ruta y solo se leen las vistas de esa pestaña', async () => {
    const { w, router } = await abrirReportes('/reportes', ['gerencia'])
    expect(lecturas('v_reporte_contratos_mes')).toBe(0)
    await w.findAll('.itu-chip')[1]!.trigger('click')
    await flushPromises()
    await esperarPestana()
    expect(router.currentRoute.value.params.tab).toBe('contratos')
    expect(w.find('#rep-por-contrato').exists()).toBe(true)
    expect(lecturas('v_reporte_contratos_mes')).toBe(1)
    expect(lecturas('v_reporte_tecnicos_mes')).toBe(0)
  })

  it('volver a una pestaña ya leída con el mismo rango no relee sus vistas', async () => {
    const { w } = await abrirReportes('/reportes', ['gerencia'])
    const antes = [lecturas('v_reporte_servicios_mes'), lecturas('v_reporte_categorias_mes')]
    await w.findAll('.itu-chip')[1]!.trigger('click')
    await flushPromises()
    await esperarPestana()
    await w.findAll('.itu-chip')[0]!.trigger('click')
    await flushPromises()
    await esperarPestana()
    expect(useReportesStore().estados.servicio).toBe('lista')
    expect([lecturas('v_reporte_servicios_mes'), lecturas('v_reporte_categorias_mes')]).toEqual(antes)
    expect(w.find('.itu-note--error').exists()).toBe(false)
    expect(w.findAll('#rep-por-codigo tbody tr').length).toBeGreaterThan(0)
    const boton = w.findAll('button').find((b) => b.text() === 'Descargar CSV')!
    expect(boton.attributes('disabled')).toBeUndefined()
  })

  it('abrir /reportes/contratos carga solo lo de esa pestaña', async () => {
    const { w } = await abrirReportes('/reportes/contratos', ['gerencia'])
    expect(w.find('.itu-chip--on').text()).toBe('Contratos')
    expect(lecturas('v_reporte_contratos_mes')).toBe(1)
    expect(lecturas('v_reporte_servicios_mes')).toBe(0)
  })
})

describe('Reportes: periodo (CP-08.5.1)', () => {
  it('elegir Jul–Sep pide las vistas con 2026-07-01 y 2026-09-01 y actualiza el subtítulo', async () => {
    const { w } = await abrirReportes('/reportes/contratos', ['gerencia'])
    const [, desde, hasta] = selectores(w)
    await elegir(hasta, '09')
    await elegir(desde, '07')
    expect(w.find('.itu-page-sub').text()).toMatch(/Jul 2026 – Sep 2026$/)
    const filtrosDesde = desdeDeLectura('v_reporte_contratos_mes')
    expect(filtrosDesde[filtrosDesde.length - 1]).toBe('2026-07-01')
    const llamadas = supabaseFalso.from.mock.results
      .filter((_, i) => supabaseFalso.from.mock.calls[i]![0] === 'v_reporte_contratos_mes')
      .map((r) => (r.value as { lte: { mock: { calls: unknown[][] } } }).lte.mock.calls[0]![1])
    expect(llamadas[llamadas.length - 1]).toBe('2026-09-01')
    // Las cifras cambian: Oct 2026 queda fuera del rango (sin horas invertidas) y las horas referenciales son 10 × 3 meses.
    const primera = w.find('#rep-por-contrato tbody tr').text()
    expect(primera).toContain('30.00')
    expect(primera).not.toContain('12.00')
  })

  it('Esc. 1: al pasar a otra pestaña se mantiene el rango', async () => {
    const { w } = await abrirReportes('/reportes', ['gerencia'])
    await elegir(selectores(w)[2], '03')
    await w.findAll('.itu-chip')[2]!.trigger('click')
    await flushPromises()
    await esperarPestana()
    expect(w.find('.itu-page-sub').text()).toMatch(/Ene 2026 – Mar 2026$/)
    expect((selectores(w)[2]!.element as HTMLSelectElement).value).toBe('03')
    expect(desdeDeLectura('v_reporte_tecnicos_mes').pop()).toBe('2026-01-01')
  })

  it('rango invertido: "Mes desde" en Nov con "Mes hasta" en Mar mueve "Mes hasta" a Nov', async () => {
    const { w } = await abrirReportes('/reportes', ['gerencia'])
    await elegir(selectores(w)[2], '03')
    await elegir(selectores(w)[1], '11')
    expect((selectores(w)[2]!.element as HTMLSelectElement).value).toBe('11')
    expect(w.find('.itu-page-sub').text()).toMatch(/Nov 2026 – Nov 2026$/)
  })

  it.each(['servicio', 'contratos', 'productividad'])('año sin datos (2025) en %s: sin NaN ni Infinity y el rango se mantiene', async (pestana) => {
    const { w } = await abrirReportes(`/reportes/${pestana}`, ['gerencia'])
    await elegir(selectores(w)[0], '2025')
    expect(w.find('.itu-page-sub').text()).toMatch(/Ene 2025 – Dic 2025$/)
    expect(w.text()).not.toMatch(/NaN|Infinity|undefined/)
    expect(w.find('.itu-note--error').exists()).toBe(false)
    expect(useReportesStore().estado).toBe('lista')
  })

  it('los años del selector salen de los periodos y de hoy', async () => {
    const { w } = await abrirReportes('/reportes', ['gerencia'])
    expect(selectores(w)[0]!.findAll('option').map((o) => o.text())).toEqual(['2026', '2025'])
  })
})

describe('Reportes: error de carga', () => {
  it('un error de red se muestra en una nota y los filtros y pestañas siguen usables', async () => {
    responderTabla('tecnicos', null, { message: 'Failed to fetch' })
    const { w } = await abrirReportes('/reportes/productividad', ['gerencia'])
    expect(w.find('.itu-note--error').text()).toContain('No se pudo conectar con el servidor')
    expect(w.findAll('.itu-chip')).toHaveLength(3)
    await w.findAll('.itu-chip')[1]!.trigger('click')
    await flushPromises()
    await esperarPestana()
    expect(w.find('.itu-note--error').exists()).toBe(false)
    expect(w.find('#rep-por-contrato').exists()).toBe(true)
  })
})

describe('Reportes: permisos del botón de CSV', () => {
  it.each(['finanzas', 'admin', 'gerencia'])('el rol %s ve "Descargar CSV"', async (rol) => {
    const { w } = await abrirReportes('/reportes', [rol])
    expect(w.findAll('button').some((b) => b.text() === 'Descargar CSV')).toBe(true)
  })

  it('sin el permiso reportes.descargar el botón no se dibuja pero sí los reportes', async () => {
    const sesion = useSesionStore()
    const puede = sesion.puede.bind(sesion)
    vi.spyOn(sesion, 'puede').mockImplementation((accion) => accion !== 'reportes.descargar' && puede(accion))
    const { w } = await abrirReportes('/reportes', ['gerencia'])
    expect(w.findAll('button').some((b) => b.text() === 'Descargar CSV')).toBe(false)
    expect(w.find('#rep-por-codigo').exists()).toBe(true)
  })
})

describe('Reportes: pestañas según reportes.financieros (P9)', () => {
  it('consulta solo ve el chip Productividad y entra directo a esa pestaña', async () => {
    const { w } = await abrirReportes('/reportes', ['consulta'])
    expect(w.findAll('.itu-chip').map((c) => c.text())).toEqual(['Productividad'])
    expect(w.find('.itu-chip--on').text()).toBe('Productividad')
    expect(w.find('#rep-por-codigo').exists()).toBe(false)
    expect(w.find('#rep-por-contrato').exists()).toBe(false)
  })

  it.each(['servicio', 'contratos'])('consulta en /reportes/%s es enviado a Productividad y no lee sus vistas', async (tab) => {
    const { w, router } = await abrirReportes(`/reportes/${tab}`, ['consulta'])
    expect(router.currentRoute.value.params.tab).toBe('productividad')
    expect(w.find('.itu-chip--on').text()).toBe('Productividad')
    expect(lecturas('v_reporte_servicios_mes')).toBe(0)
    expect(lecturas('v_reporte_contratos_mes')).toBe(0)
  })

  it.each(['admin', 'finanzas', 'operaciones', 'gerencia'])('el rol %s ve las 3 pestañas', async (rol) => {
    const { w } = await abrirReportes('/reportes', [rol])
    expect(w.findAll('.itu-chip').map((c) => c.text())).toEqual(['Por servicio', 'Contratos', 'Productividad'])
  })

  it('consulta junto con gerencia suma las pestañas financieras', async () => {
    const { w } = await abrirReportes('/reportes', ['consulta', 'gerencia'])
    expect(w.findAll('.itu-chip')).toHaveLength(3)
  })
})
