/**
 * Pantalla Inicio: tarjetas de pendientes (HU-09.1 Esc. 1 y 2), KPI del año y últimos movimientos (Esc. 4),
 * accesos rápidos por permiso, error de carga y enlace a la bitácora.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { abrirInicio, datosDeInicio, desmontar, PENDIENTES, PENDIENTES_AL_DIA, textosDeAcciones } from '@/__tests__/apoyo/montarInicio'
import { reiniciarSupabaseFalso, responderTabla, supabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import { SUBTITULO_PENDIENTES, TITULO_INICIO } from '@/dominio/inicio'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeInicio()
})
afterEach(desmontar)

const TITULOS = [
  'Egresos por aprobar', 'Costos directos sin vínculo en meses abiertos',
  'Contratos vencidos, por vencer o sin fin', 'Proyectos en curso sin presupuesto', 'Técnicos sin costo hora', 'Clientes posiblemente duplicados',
]

describe('Inicio: encabezado y pendientes', () => {
  it('muestra el título, el subtítulo con meses abiertos y el de la sección', async () => {
    const { w } = await abrirInicio('/', ['gerencia'])
    expect(w.find('h1').text()).toBe(TITULO_INICIO)
    expect(w.text()).toContain('Hoy es 2026-12-05 · Meses abiertos: Oct 2026, Nov 2026, Dic 2026')
    expect(w.text()).toContain(SUBTITULO_PENDIENTES)
  })

  it('muestra las 6 tarjetas en el orden del prototipo', async () => {
    const { w } = await abrirInicio('/', ['gerencia'])
    expect(w.findAll('.app-pcard__l').map((t) => t.text())).toEqual(TITULOS)
  })

  it('Esc. 1: con 3 egresos por aprobar la tarjeta es crítica, dice "Afecta el cierre" y ofrece "Resolver"', async () => {
    const { w } = await abrirInicio('/', ['gerencia'])
    const tarjeta = w.findAll('.app-pcard')[0]!
    expect(tarjeta.find('.app-pcard__n').text()).toBe('3')
    expect(tarjeta.classes()).toContain('crit')
    expect(tarjeta.text()).toContain('Afecta el cierre')
    expect(tarjeta.text()).toContain('Desde $1,000 requieren aprobación')
    expect(tarjeta.find('a').text()).toContain('Resolver')
  })

  it('Esc. 2: con 0 egresos por aprobar la tarjeta queda "Al día" con "Ver"', async () => {
    responderTabla('v_pendientes_inicio', { ...PENDIENTES, egresos_por_aprobar_n: 0 })
    const { w } = await abrirInicio('/', ['gerencia'])
    const tarjeta = w.findAll('.app-pcard')[0]!
    expect(tarjeta.find('.app-pcard__n').text()).toBe('0')
    expect(tarjeta.classes()).toContain('ok')
    expect(tarjeta.find('.app-pcard__note').text()).toBe('Al día')
    expect(tarjeta.find('a').text()).toContain('Ver')
  })

  it('la tarjeta de duplicados cuenta clientes con parecidos (Reardon Yacht y Reardon Yatch)', async () => {
    const { w } = await abrirInicio('/', ['gerencia'])
    expect(w.findAll('.app-pcard')[5]!.find('.app-pcard__n').text()).toBe('2')
  })

  it('con todo al día, las 6 tarjetas dicen "Al día" y ninguna "Afecta el cierre"', async () => {
    responderTabla('v_pendientes_inicio', PENDIENTES_AL_DIA)
    responderTabla('v_clientes_listado', [])
    const { w } = await abrirInicio('/', ['gerencia'])
    expect(w.findAll('.app-pcard.ok')).toHaveLength(6)
    expect(w.text()).not.toContain('Afecta el cierre')
    expect(w.text()).toContain('Todos los meses están cerrados')
  })
})

describe('Inicio: KPI del año y movimientos (Esc. 4)', () => {
  it('suma solo los meses del año en curso', async () => {
    const { w } = await abrirInicio('/', ['gerencia'])
    expect(w.text()).toContain('Año 2026 a la fecha')
    const kpis = w.findAll('.itu-kpi')
    expect(kpis).toHaveLength(4)
    expect(kpis[0]!.find('.itu-kpi__value').text()).toBe('$12,500')
    expect(kpis[1]!.find('.itu-kpi__value').text()).toBe('$4,500')
    expect(kpis[1]!.text()).toContain('$3,000 directos · $1,500 mano de obra')
    expect(kpis[2]!.find('.itu-kpi__value').text()).toBe('$8,000')
    expect(kpis[3]!.find('.itu-kpi__value').text()).toBe('$7,800')
    expect(w.text()).toContain('Solo cuenta facturas emitidas y egresos aprobados.')
  })

  it('lista las 8 entradas más recientes con sus 5 columnas', async () => {
    const { w } = await abrirInicio('/', ['gerencia'])
    const tabla = w.get('#ini-movimientos')
    expect(tabla.findAll('thead th').map((t) => t.text())).toEqual(['Fecha y hora', 'Usuario', 'Acción', 'Registro', 'Detalle'])
    const filas = tabla.findAll('tbody tr')
    expect(filas).toHaveLength(8)
    expect(filas[0]!.text()).toContain('2026-12-05 10:00')
    expect(filas[0]!.text()).toContain('Tú')
    expect(filas[0]!.text()).toContain('Emitir factura')
    expect(filas[0]!.text()).toContain('Factura 3886')
    expect(filas[0]!.text()).toContain('Brickell Dental Group · $1,300.00')
  })

  it('"Ver bitácora" lleva a la bitácora', async () => {
    const { w, router } = await abrirInicio('/', ['gerencia'])
    const enlace = w.findAll('#ini-movimientos a').find((a) => a.text() === 'Ver bitácora')!
    await enlace.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('bitacora')
  })
})

describe('Inicio: últimos movimientos según bitacora.ver (QA-FUN-03)', () => {
  it('consulta no ve la sección «Últimos movimientos» ni el enlace a la bitácora, y no se pide v_bitacora', async () => {
    const { w } = await abrirInicio('/', ['consulta'])
    expect(w.find('#ini-movimientos').exists()).toBe(false)
    expect(w.text()).not.toContain('Últimos movimientos')
    expect(w.text()).not.toContain('Ver bitácora')
    expect(supabaseFalso.from).not.toHaveBeenCalledWith('v_bitacora')
  })

  it('consulta sigue viendo las tarjetas de pendientes y los KPI del año', async () => {
    const { w } = await abrirInicio('/', ['consulta'])
    expect(w.findAll('.app-pcard')).toHaveLength(6)
    expect(w.findAll('.itu-kpi')).toHaveLength(4)
    expect(w.get('#ini-kpi').text()).toContain('Año 2026 a la fecha')
    expect(w.findAll('.itu-kpi')[0]!.find('.itu-kpi__value').text()).toBe('$12,500')
  })

  it.each(['admin', 'finanzas', 'operaciones', 'gerencia'])('%s sí ve los 8 movimientos y pide v_bitacora', async (rol) => {
    const { w } = await abrirInicio('/', [rol])
    expect(w.findAll('#ini-movimientos tbody tr')).toHaveLength(8)
    expect(supabaseFalso.from).toHaveBeenCalledWith('v_bitacora')
  })
})

describe('Inicio: accesos rápidos por permiso', () => {
  it('finanzas ve los accesos a registrar un egreso y a la carga masiva', async () => {
    await abrirInicio('/', ['finanzas'])
    const textos = textosDeAcciones()
    for (const t of ['Registrar egreso', 'Carga masiva']) expect(textos).toContain(t)
  })

  it.each(['operaciones', 'gerencia', 'consulta'])('%s ve Inicio sin accesos rápidos', async (rol) => {
    const { w } = await abrirInicio('/', [rol])
    expect(w.findAll('.app-pcard')).toHaveLength(6)
    expect(textosDeAcciones()).not.toContain('Registrar egreso')
    expect(w.get('.app-head').text()).not.toContain('Carga masiva')
  })

  it('Inicio ya no ofrece "Nueva factura" ni "Registrar horas"', async () => {
    await abrirInicio('/', ['finanzas'])
    const textos = textosDeAcciones()
    for (const t of ['Nueva factura', 'Registrar horas']) expect(textos).not.toContain(t)
  })
})

describe('Inicio: errores de carga', () => {
  it('si fallan los pendientes muestra el error y sigue mostrando los movimientos', async () => {
    responderTabla('v_pendientes_inicio', null, { message: 'Failed to fetch' })
    const { w } = await abrirInicio('/', ['gerencia'])
    expect(w.find('.itu-note--error').exists()).toBe(true)
    expect(w.findAll('#ini-movimientos tbody tr')).toHaveLength(8)
    expect(w.findAll('.app-pcard')).toHaveLength(0)
  })

  it('si fallan los movimientos muestra el error y conserva las tarjetas', async () => {
    responderTabla('v_bitacora', null, { message: 'Failed to fetch' })
    const { w } = await abrirInicio('/', ['gerencia'])
    expect(w.find('.itu-note--error').exists()).toBe(true)
    expect(w.findAll('.app-pcard')).toHaveLength(6)
  })
})
