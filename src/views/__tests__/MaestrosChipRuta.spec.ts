/**
 * Las tarjetas de Inicio abren Clientes, Contratos y Proyectos con ?chip=...: si el chip es válido se aplica;
 * si no existe, se ignora y queda "Todos".
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { VueWrapper } from '@vue/test-utils'
import { reiniciarSupabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import { abrirMaestro, datosDeMaestros, desmontarMaestro } from '@/__tests__/apoyo/montarMaestros'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeMaestros()
})
afterEach(desmontarMaestro)

const chip = (w: VueWrapper, texto: string) => w.findAll('.itu-chip').find((c) => c.text() === texto)!

const LISTADOS: Array<[string, string, string]> = [
  ['Clientes', '/maestros/clientes', 'Posibles duplicados'],
  ['Contratos', '/maestros/contratos', 'Requieren atención'],
  ['Proyectos', '/maestros/proyectos', 'Sin presupuesto'],
]

describe('listados de maestros: ?chip= de la ruta', () => {
  it.each(LISTADOS)('%s: un chip válido se aplica al montar', async (_nombre, ruta, texto) => {
    const { w } = await abrirMaestro(`${ruta}?chip=${texto}`, ['finanzas'])
    expect(chip(w, texto).classes()).toContain('itu-chip--on')
    expect(chip(w, 'Todos').classes()).not.toContain('itu-chip--on')
  })

  it.each(LISTADOS)('%s: un chip desconocido se ignora', async (_nombre, ruta) => {
    const { w } = await abrirMaestro(`${ruta}?chip=Inexistente`, ['finanzas'])
    expect(chip(w, 'Todos').classes()).toContain('itu-chip--on')
  })
})
