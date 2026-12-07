/**
 * Flujos completos de Facturación con las vistas reales, el router y la guardia reales y Supabase falso:
 * nueva → emitir → aparece en el listado; borrador → detalle → editar y emitir; detalle → anular → chip Anulada.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { reiniciarSupabaseFalso, responderRpc, responderTabla, supabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import { abrirFacturacion, datosDeFacturacion, desmontar, FACTURAS, LINEAS } from '@/__tests__/apoyo/montarFacturacion'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeFacturacion()
})
afterEach(desmontar)

const el = (selector: string): Element => {
  const e = document.body.querySelector(selector)
  if (!e) throw new Error(`No se encontró ${selector}`)
  return e
}
const escribir = async (selector: string, valor: string) => {
  await new DOMWrapper(el(selector)).setValue(valor)
}
const clic = async (texto: string) => {
  const b = Array.from(document.body.querySelectorAll('button')).find((x) => (x.textContent ?? '').trim() === texto)
  if (!b) throw new Error(`No hay botón "${texto}"`)
  await new DOMWrapper(b).trigger('click')
  await flushPromises()
}
const filasListado = (): string[] => Array.from(document.querySelectorAll('.app-grid tbody tr')).map((f) => f.textContent ?? '')

describe('Flujos de facturación', () => {
  it('nueva → emitir: la factura aparece en el listado como Emitida', async () => {
    const nueva = { ...FACTURAS[4], id: 50, num: 3891, fecha: '2026-12-05', total: 1850, descripciones: 'Servicio administrado' }
    responderRpc('emitir_factura', 50)
    const { router } = await abrirFacturacion('/facturacion', ['analista'])
    expect(filasListado().some((f) => f.includes('3891'))).toBe(false)

    await router.push('/facturacion/nueva')
    await flushPromises()
    await escribir('#fac-cliente', '1')
    await escribir('#fac-ref', 'CTR-007')
    await escribir('select[aria-label="Servicio de la línea 1"]', 'MI:MS:LA')
    // Tras emitir, el servidor ya devuelve la nueva factura en la lista.
    responderTabla('v_facturas_listado', [...FACTURAS, nueva])
    await clic('Emitir factura')

    expect(router.currentRoute.value.name).toBe('facturacion')
    const fila = filasListado().find((f) => f.includes('3891'))
    expect(fila).toContain('Emitida')
    expect(fila).toContain('$1,850.00')
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('emitir_factura', expect.objectContaining({ p_id: null }))
  })

  it('borrador → detalle → editar y emitir: se emite el mismo id', async () => {
    responderTabla('v_factura_lineas', [{ ...LINEAS[0], id: 31, factura_id: 2, precio: null, subtotal: null }])
    responderRpc('emitir_factura', 2)
    const { router } = await abrirFacturacion('/facturacion', ['analista'])
    await Array.from(document.querySelectorAll('.app-grid tbody tr')).find((f) => f.textContent?.includes('3890'))!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushPromises()
    expect(router.currentRoute.value.fullPath).toBe('/facturacion/3890')

    await new DOMWrapper(Array.from(document.querySelectorAll('a')).find((a) => a.textContent?.trim() === 'Editar y emitir')!).trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.fullPath).toBe('/facturacion/3890/editar')
    await escribir('input[aria-label="Precio de la línea 1"]', '500')
    await clic('Emitir factura')
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('emitir_factura', expect.objectContaining({ p_id: 2 }))
    expect(router.currentRoute.value.name).toBe('facturacion')
  })

  it('detalle → anular: la factura aparece en el chip Anulada con su motivo', async () => {
    responderRpc('anular_factura', null)
    const { w, router } = await abrirFacturacion('/facturacion/3889', ['analista'])
    await clic('Anular factura')
    await escribir('#fac-motivo', 'Error de cliente')
    responderTabla('v_facturas_listado', FACTURAS.map((f) => (f.num === 3889 ? { ...f, estado: 'anulada', motivo_anulacion: 'Error de cliente' } : f)))
    await clic('Confirmar anulación')
    expect(router.currentRoute.value.name).toBe('facturacion')

    await w.findAll('.itu-chip').find((c) => c.text() === 'Anulada')!.trigger('click')
    const anuladas = filasListado()
    expect(anuladas).toHaveLength(2)
    expect(anuladas.some((f) => f.includes('3889'))).toBe(true)
  })
})
