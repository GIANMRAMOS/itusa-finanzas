/**
 * CP-09.1.4: las insignias del menú salen de v_pendientes_inicio, se ocultan en 0, se recargan al navegar
 * y un fallo de lectura no rompe el menú.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { abrirInicio, datosDeInicio, desmontar, PENDIENTES } from '@/__tests__/apoyo/montarInicio'
import { reiniciarSupabaseFalso, responderTabla, supabaseFalso } from '@/__tests__/apoyo/supabaseFalso'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeInicio()
})
afterEach(desmontar)

/** Insignia visible de un ítem del menú por su etiqueta, o null si no tiene. */
function insignia(w: VueWrapper, etiqueta: string): string | null {
  const item = w.findAll('.itu-navitem').find((b) => b.find('span:not(.itu-badge)').text() === etiqueta)
  const badge = item?.find('.itu-badge')
  return badge?.exists() ? badge.text() : null
}

describe('menú: insignias de pendientes (CP-09.1.4)', () => {
  it('muestra los valores de la fila en Inicio, Facturación, Egresos, Horas y Cierre', async () => {
    responderTabla('v_pendientes_inicio', { ...PENDIENTES, borradores_n: 2 })
    const { w } = await abrirInicio('/', ['analista'])
    expect(insignia(w, 'Inicio')).toBe('5')
    expect(insignia(w, 'Facturación')).toBe('2')
    expect(insignia(w, 'Egresos')).toBe('3')
    expect(insignia(w, 'Horas y tickets')).toBe('3')
    expect(insignia(w, 'Cierre de periodo')).toBe('3')
  })

  it('no muestra insignia donde el conteo es 0 ni en Carga masiva', async () => {
    const { w } = await abrirInicio('/', ['analista'])
    expect(insignia(w, 'Facturación')).toBeNull()
    expect(insignia(w, 'Carga masiva')).toBeNull()
    expect(insignia(w, 'Clientes')).toBeNull()
  })

  it('la insignia tiene aria-label con la cantidad', async () => {
    const { w } = await abrirInicio('/', ['analista'])
    const egresos = w.findAll('.itu-navitem').find((b) => b.text().startsWith('Egresos'))!
    expect(egresos.get('.itu-badge').attributes('aria-label')).toBe('3 pendientes')
  })

  it('se recargan al cambiar de pantalla', async () => {
    const { w, router } = await abrirInicio('/', ['analista'])
    expect(insignia(w, 'Egresos')).toBe('3')
    responderTabla('v_pendientes_inicio', { ...PENDIENTES, egresos_por_aprobar_n: 1 })
    await router.push('/egresos')
    await flushPromises()
    expect(insignia(w, 'Egresos')).toBe('1')
  })

  it('sin respuesta de pendientes el menú se muestra sin insignias', async () => {
    responderTabla('v_pendientes_inicio', null, { message: 'Failed to fetch' })
    const { w } = await abrirInicio('/', ['analista'])
    expect(w.findAll('.itu-navitem').length).toBeGreaterThan(10)
    expect(w.findAll('.itu-badge')).toHaveLength(0)
  })

  it('el menú y el Inicio comparten una sola lectura al montar', async () => {
    await abrirInicio('/', ['analista'])
    const lecturas = supabaseFalso.from.mock.calls.filter((c) => c[0] === 'v_pendientes_inicio')
    expect(lecturas).toHaveLength(1)
  })
})
