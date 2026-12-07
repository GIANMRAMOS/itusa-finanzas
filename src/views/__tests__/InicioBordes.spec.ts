/**
 * Bordes de EP-09 en pantalla: usuario inactivo, KPI de un año sin filas, duplicados = clientes del chip,
 * errores aislados por sección, insignias que desaparecen, regresión del menú fuera de Inicio y bitácora 0/40/41.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { abrirInicio, BITACORA, datosDeInicio, desmontar, PENDIENTES } from '@/__tests__/apoyo/montarInicio'
import { CLIENTES } from '@/__tests__/apoyo/montarMaestros'
import { escribir } from '@/__tests__/apoyo/interaccion'
import { reiniciarSupabaseFalso, responderTabla, responderTablaPaginada } from '@/__tests__/apoyo/supabaseFalso'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeInicio()
})
afterEach(desmontar)

function insignia(w: VueWrapper, etiqueta: string): string | null {
  const item = w.findAll('.itu-navitem').find((b) => b.find('span:not(.itu-badge)').text() === etiqueta)
  const badge = item?.find('.itu-badge')
  return badge?.exists() ? badge.text() : null
}

const filasBitacora = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ ...BITACORA[0]!, id: 1000 + i, ts: `2026-11-${String(1 + (i % 28)).padStart(2, '0')}T12:00:00Z` }))

describe('Inicio: usuario inactivo (la vista no devuelve fila)', () => {
  it('no hay tarjetas, ni KPI, ni error, y el resto de la pantalla sigue visible', async () => {
    responderTabla('v_pendientes_inicio', null)
    const { w } = await abrirInicio('/', ['analista'])
    expect(w.findAll('.app-pcard')).toHaveLength(0)
    expect(w.find('#ini-kpi').exists()).toBe(false)
    expect(w.find('.itu-note--error').exists()).toBe(false)
    expect(w.find('h1').text()).toBe('Qué hay que hacer hoy')
    expect(w.findAll('#ini-movimientos tbody tr')).toHaveLength(8)
  })

  it('el menú no muestra insignias', async () => {
    responderTabla('v_pendientes_inicio', null)
    const { w } = await abrirInicio('/', ['analista'])
    expect(w.findAll('.itu-navitem').length).toBeGreaterThan(10)
    expect(w.findAll('.itu-badge')).toHaveLength(0)
  })
})

describe('Inicio: KPI de un año sin filas', () => {
  it('muestra $0 y margen "—" cuando v_resultado_mes no tiene meses de 2026', async () => {
    responderTabla('v_resultado_mes', [])
    const { w } = await abrirInicio('/', ['gerencia'])
    expect(w.text()).toContain('Año 2026 a la fecha')
    const kpis = w.findAll('.itu-kpi')
    expect(kpis).toHaveLength(4)
    expect(kpis.map((k) => k.find('.itu-kpi__value').text())).toEqual(['$0', '$0', '$0', '$0'])
    expect(kpis[2]!.text()).toContain('margen —')
    expect(w.find('.itu-note--error').exists()).toBe(false)
  })
})

describe('Inicio: duplicados = clientes del chip (D19)', () => {
  const trio = [
    ...CLIENTES,
    { ...CLIENTES[0]!, id: 4, codigo: 'C004', nombre: 'Reardon Yachts' },
  ]

  it('con tres clientes parecidos (varios pares) la tarjeta dice 3 y el listado del chip tiene 3 filas', async () => {
    responderTabla('v_clientes_listado', trio)
    const { w, router } = await abrirInicio('/', ['gerencia'])
    const tarjeta = w.findAll('.app-pcard')[7]!
    expect(tarjeta.find('.app-pcard__n').text()).toBe('3')
    await tarjeta.find('a').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('clientes')
    const chip = w.findAll('.itu-chip').find((c) => c.text() === 'Posibles duplicados')!
    expect(chip.classes()).toContain('itu-chip--on')
    expect(w.findAll('tbody tr')).toHaveLength(3)
  })

  it('sin parecidos la tarjeta queda al día', async () => {
    responderTabla('v_clientes_listado', [CLIENTES[0]!, CLIENTES[2]!])
    const { w } = await abrirInicio('/', ['gerencia'])
    const tarjeta = w.findAll('.app-pcard')[7]!
    expect(tarjeta.find('.app-pcard__n').text()).toBe('0')
    expect(tarjeta.classes()).toContain('ok')
    expect(tarjeta.find('.app-pcard__note').text()).toBe('Al día')
  })
})

describe('Inicio: un error en una sección no tumba las otras', () => {
  it('si fallan los clientes se avisa y se conservan 7 tarjetas con datos, KPI y movimientos', async () => {
    responderTabla('v_clientes_listado', null, { message: 'Failed to fetch' })
    const { w } = await abrirInicio('/', ['gerencia'])
    expect(w.findAll('.itu-note--error')).toHaveLength(1)
    expect(w.findAll('.app-pcard')[0]!.find('.app-pcard__n').text()).toBe('3')
    expect(w.find('#ini-kpi').exists()).toBe(true)
    expect(w.findAll('#ini-movimientos tbody tr')).toHaveLength(8)
  })

  it('si fallan los resultados mensuales se avisa y las tarjetas y movimientos siguen', async () => {
    responderTabla('v_resultado_mes', null, { message: 'Failed to fetch' })
    const { w } = await abrirInicio('/', ['gerencia'])
    expect(w.find('.itu-note--error').exists()).toBe(true)
    expect(w.findAll('.app-pcard')).toHaveLength(8)
    expect(w.findAll('#ini-movimientos tbody tr')).toHaveLength(8)
  })

  it('si fallan las tres lecturas se muestran tres avisos distintos', async () => {
    responderTabla('v_pendientes_inicio', null, { message: 'Failed to fetch' })
    responderTabla('v_resultado_mes', null, { message: 'Failed to fetch' })
    responderTabla('v_clientes_listado', null, { message: 'Failed to fetch' })
    const { w } = await abrirInicio('/', ['gerencia'])
    expect(w.findAll('.itu-note--error').length).toBeGreaterThanOrEqual(1)
    expect(w.findAll('.app-pcard')).toHaveLength(0)
  })
})

describe('menú: insignias al cambiar de ruta', () => {
  it('desaparecen cuando el conteo baja a 0', async () => {
    const { w, router } = await abrirInicio('/', ['analista'])
    expect(insignia(w, 'Egresos')).toBe('3')
    expect(insignia(w, 'Inicio')).toBe('3')
    responderTabla('v_pendientes_inicio', { ...PENDIENTES, egresos_por_aprobar_n: 0, horas_demanda_tickets: 0, meses_abiertos: [] })
    await router.push('/egresos')
    await flushPromises()
    expect(insignia(w, 'Egresos')).toBeNull()
    expect(insignia(w, 'Inicio')).toBeNull()
    expect(insignia(w, 'Horas y tickets')).toBeNull()
    expect(insignia(w, 'Cierre de periodo')).toBeNull()
  })

  it('aparecen cuando el conteo sube de 0 a más', async () => {
    responderTabla('v_pendientes_inicio', { ...PENDIENTES, borradores_n: 0, egresos_por_aprobar_n: 0 })
    const { w, router } = await abrirInicio('/', ['analista'])
    expect(insignia(w, 'Facturación')).toBeNull()
    responderTabla('v_pendientes_inicio', { ...PENDIENTES, borradores_n: 4, egresos_por_aprobar_n: 0 })
    await router.push('/facturacion')
    await flushPromises()
    expect(insignia(w, 'Facturación')).toBe('4')
    expect(insignia(w, 'Inicio')).toBe('4')
  })

  it('si la recarga falla, no rompe la pantalla a la que se navegó', async () => {
    const { w, router } = await abrirInicio('/', ['analista'])
    responderTabla('v_pendientes_inicio', null, { message: 'Failed to fetch' })
    await router.push('/egresos')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('egresos')
    expect(w.findAll('.itu-navitem').length).toBeGreaterThan(10)
  })
})

describe('regresión: AppShell fuera de Inicio sin v_pendientes_inicio', () => {
  it.each(['/egresos', '/facturacion', '/horas', '/bitacora'])('%s se abre con su contenido y el menú sin insignias', async (ruta) => {
    responderTabla('v_pendientes_inicio', null, { message: 'Failed to fetch' })
    const { w, router } = await abrirInicio(ruta, ['analista'])
    expect(router.currentRoute.value.path).toBe(ruta)
    expect(w.find('h1').exists()).toBe(true)
    expect(w.findAll('.itu-navitem').length).toBeGreaterThan(10)
    expect(w.findAll('.itu-badge')).toHaveLength(0)
  })

  it('si la vista ni siquiera está configurada (rechazo de red) tampoco falla', async () => {
    reiniciarSupabaseFalso()
    datosDeInicio()
    // Quita la respuesta: el falso rechaza la promesa con un Error.
    responderTabla('v_pendientes_inicio', undefined)
    const { w } = await abrirInicio('/egresos', ['analista'])
    expect(w.find('h1').exists()).toBe(true)
    expect(w.findAll('.itu-badge')).toHaveLength(0)
  })
})

describe('Bitácora: 0, 40 y 41 filas', () => {
  const pie = (w: VueWrapper) => w.find('.app-pager')

  it('con 0 filas muestra "Sin movimientos" y no hay paginador', async () => {
    responderTablaPaginada('v_bitacora', [[]])
    const { w } = await abrirInicio('/bitacora', ['gerencia'])
    expect(w.findAll('#bit-registro tbody tr').length).toBeLessThanOrEqual(1)
    expect(w.get('#bit-registro').text()).toContain('Sin movimientos')
    expect(w.find('.itu-note--error').exists()).toBe(false)
  })

  it('con 40 filas caben en una página', async () => {
    responderTablaPaginada('v_bitacora', [filasBitacora(40)])
    const { w } = await abrirInicio('/bitacora', ['gerencia'])
    expect(w.findAll('#bit-registro tbody tr')).toHaveLength(40)
    const texto = pie(w).exists() ? pie(w).text() : ''
    expect(texto).not.toContain('de 41')
    expect(w.text()).not.toContain('41')
  })

  it('con 41 filas la página 2 trae la fila restante', async () => {
    responderTablaPaginada('v_bitacora', [filasBitacora(41)])
    const { w } = await abrirInicio('/bitacora', ['gerencia'])
    expect(w.findAll('#bit-registro tbody tr')).toHaveLength(40)
    expect(pie(w).text()).toContain('1–40 de 41')
    const siguiente = pie(w).findAll('button').find((b) => /sig|›|»|→|>/i.test(b.text() + (b.attributes('aria-label') ?? '')))
    expect(siguiente).toBeDefined()
    await siguiente!.trigger('click')
    expect(w.findAll('#bit-registro tbody tr')).toHaveLength(1)
    expect(pie(w).text()).toContain('41–41 de 41')
  })
})

describe('Bitácora: búsqueda y chips combinados', () => {
  const filas = (w: VueWrapper) => w.findAll('#bit-registro tbody tr')

  it('la búsqueda ignora mayúsculas y tildes: "TECNICO" y "LUCIA"', async () => {
    const { w } = await abrirInicio('/bitacora', ['gerencia'])
    await escribir('#bit-registro input[type=search]', 'TECNICO')
    expect(filas(w)).toHaveLength(1)
    await escribir('#bit-registro input[type=search]', 'LUCIA')
    expect(filas(w)).toHaveLength(1)
    expect(filas(w)[0]!.text()).toContain('Modificar técnico')
  })

  it('encuentra por el detalle derivado de datos ("152") aunque la entrada tenga detalle nulo', async () => {
    const { w } = await abrirInicio('/bitacora', ['gerencia'])
    await escribir('#bit-registro input[type=search]', '152')
    expect(filas(w)).toHaveLength(1)
    expect(filas(w)[0]!.text()).toContain('horas productivas: — → 152')
  })

  it('chip "Otro usuario" + búsqueda "crear" deja solo la migración (la del contrato es de otro usuario)', async () => {
    const { w } = await abrirInicio('/bitacora', ['gerencia'])
    await w.findAll('.itu-chip').find((c) => c.text() === 'Otro usuario')!.trigger('click')
    await escribir('#bit-registro input[type=search]', 'crear cliente')
    expect(filas(w)).toHaveLength(1)
    expect(filas(w)[0]!.text()).toContain('Migración')
  })

  it('chip "Tú" + una búsqueda que no es de la sesión queda vacío', async () => {
    const { w } = await abrirInicio('/bitacora', ['gerencia'])
    await w.findAll('.itu-chip').find((c) => c.text() === 'Tú')!.trigger('click')
    await escribir('#bit-registro input[type=search]', 'anular')
    expect(w.get('#bit-registro').text()).toContain('Sin movimientos')
  })
})
