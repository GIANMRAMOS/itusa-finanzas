/** Integración: el modal del buscador de servicio dentro del panel de nueva factura. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { reiniciarSupabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import { abrirFacturacion, datosDeFacturacion, desmontar } from '@/__tests__/apoyo/montarFacturacion'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeFacturacion()
})
afterEach(desmontar)

const lupa = () => document.body.querySelector<HTMLButtonElement>('button[aria-label="Buscar servicio de la línea 1"]')!
const dialogo = () => document.body.querySelector('.app-modal')
const drawer = () => document.body.querySelector('.app-drawer')

describe('Buscador de servicio en la nueva factura', () => {
  it('Escape con el modal abierto no cierra el modal ni el panel; la ruta sigue en el formulario', async () => {
    const { router } = await abrirFacturacion('/facturacion/nueva', ['analista'])
    lupa().click()
    await flushPromises()
    expect(dialogo()).not.toBeNull()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await flushPromises()
    expect(dialogo()).not.toBeNull()
    expect(drawer()).not.toBeNull()
    expect(router.currentRoute.value.path).toBe('/facturacion/nueva')
  })

  it('elegir un servicio desde el modal lo aplica a la línea y recalcula el total', async () => {
    await abrirFacturacion('/facturacion/nueva', ['analista'])
    lupa().click()
    await flushPromises()
    document.body.querySelector<HTMLButtonElement>('.app-modal button[aria-label^="Elegir MI:MS:LA "]')!.click()
    await flushPromises()
    expect(dialogo()).toBeNull()
    expect(document.body.querySelector<HTMLSelectElement>('select[aria-label="Servicio de la línea 1"]')!.value).toBe('MI:MS:LA')
    expect(document.body.querySelector('.app-big')!.textContent).toContain('$1,850.00')
  })

  it('con el modal cerrado por la X, Escape vuelve a cerrar el panel', async () => {
    const { router } = await abrirFacturacion('/facturacion/nueva', ['analista'])
    lupa().click()
    await flushPromises()
    document.body.querySelector<HTMLButtonElement>('.app-modal button[aria-label="Cerrar"]')!.click()
    await flushPromises()
    expect(dialogo()).toBeNull()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await flushPromises()
    expect(router.currentRoute.value.path).not.toBe('/facturacion/nueva')
  })
})
