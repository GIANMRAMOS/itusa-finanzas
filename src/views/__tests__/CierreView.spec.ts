/**
 * Pantalla Cierre de periodo: subtítulo, lista de meses en orden descendente, filas abiertas resaltadas,
 * conteos de meses cerrados y apertura del panel (CP-07.1.1) y error de carga.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { abrirCierre, datosDeCierre, desmontar } from '@/__tests__/apoyo/montarCierre'
import { reiniciarSupabaseFalso, responderTabla } from '@/__tests__/apoyo/supabaseFalso'
import { SUBTITULO_CIERRE } from '@/dominio/cierre'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeCierre()
})
afterEach(desmontar)

describe('Cierre de periodo: lista de meses (CP-07.1.1)', () => {
  it('muestra el subtítulo y la lista de meses abiertos en orden cronológico', async () => {
    const { w } = await abrirCierre('/cierre', ['analista'])
    expect(w.text()).toContain(SUBTITULO_CIERRE)
    expect(w.text()).toContain('3 meses abiertos: Oct 2026, Nov 2026, Dic 2026')
  })

  it('lista los meses del más reciente al más antiguo con su estado', async () => {
    const { w } = await abrirCierre('/cierre', ['analista'])
    const filas = w.findAll('#cie-meses tbody tr')
    expect(filas.map((f) => f.text().slice(0, 8))).toEqual(['Dic 2026', 'Nov 2026', 'Oct 2026', 'Sep 2026', 'Ago 2026'])
    expect(filas[0]!.text()).toContain('Abierto')
    expect(filas[3]!.text()).toContain('Cerrado')
  })

  it('resalta con hl las filas abiertas y no las cerradas', async () => {
    const { w } = await abrirCierre('/cierre', ['analista'])
    const filas = w.findAll('#cie-meses tbody tr')
    expect(filas.map((f) => f.classes().includes('hl'))).toEqual([true, true, true, false, false])
  })

  it('un mes abierto muestra sus conteos con color y uno cerrado muestra "—"', async () => {
    const { w } = await abrirCierre('/cierre', ['analista'])
    const nov = w.findAll('#cie-meses tbody tr')[1]!
    expect(nov.find('td.neg').text()).toBe('5')
    expect(nov.find('td.warnt').text()).toBe('4')
    expect(nov.text()).toContain('$7,200.00')
    const sep = w.findAll('#cie-meses tbody tr')[3]!
    expect(sep.text()).toContain('—')
    expect(sep.find('td.neg').exists()).toBe(false)
    expect(sep.text()).toContain('Migración QuickBooks')
  })

  it('un clic en el mes abre su panel', async () => {
    const { w, router } = await abrirCierre('/cierre', ['analista'])
    await w.findAll('#cie-meses tbody tr')[1]!.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('cierre-mes')
    expect(router.currentRoute.value.params.ym).toBe('2026-11')
  })

  it('si la carga falla muestra el error y no rompe la pantalla', async () => {
    responderTabla('v_estado_cierre', null, { code: 'PGRST301', message: 'JWT expired' })
    const { w } = await abrirCierre('/cierre', ['analista'])
    expect(w.find('.itu-note--error[role="alert"]').exists()).toBe(true)
    expect(w.text()).toContain('Cierre de periodo')
  })
})
