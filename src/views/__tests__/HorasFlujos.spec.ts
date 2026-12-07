/**
 * Flujos completos Horas → factura → Horas con las vistas reales, el router y la guardia reales y Supabase falso:
 * CP-03.1.1 (registrar y verlo en el registro), CP-03.3.3 (facturar a demanda), CP-03.3.4 (anular) y CP-03.4.3 (excedente).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { avisoActual, clic, escribir, llamadas } from '@/__tests__/apoyo/interaccion'
import { A_DEMANDA, abrirHoras, BOLSAS, datosDeHoras, desmontar, FILAS_TICKETS } from '@/__tests__/apoyo/montarHoras'
import { reiniciarSupabaseFalso, responderRpc, responderTabla } from '@/__tests__/apoyo/supabaseFalso'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeHoras()
})
afterEach(desmontar)

const textoSeccion = (id: string): string => document.querySelector(id)?.textContent ?? ''
const filasSeccion = (id: string): string[] => Array.from(document.querySelectorAll(`${id} tbody tr`)).map((f) => f.textContent ?? '')

/** Los tickets de Wynwood ya facturados (en la factura 3886) y su cliente fuera de "A demanda". */
const WYNWOOD_FACTURADO = FILAS_TICKETS.map((t) =>
  [11, 12, 13].includes(t.id) ? { ...t, estado_facturacion: 'facturado', factura_estado: 'emitida', factura_num: 3886, linea_factura: '3886-1' } : t,
)

describe('Registrar horas y verlas en el registro (CP-03.1.1)', () => {
  it('el ticket nuevo aparece en el registro al volver a Horas', async () => {
    responderRpc('registrar_horas', 99)
    const { router } = await abrirHoras('/horas', ['analista'])
    expect(textoSeccion('#hor-registro')).not.toContain('NJ-48213')
    await router.push('/horas/nuevo')
    await flushPromises()
    await escribir('#hor-codigo', 'NJ-48213')
    await escribir('#hor-fecha', '2026-12-04')
    await escribir('#hor-tecnico', '1')
    await escribir('#hor-cliente', '1')
    await escribir('#hor-referencia', 'CTR-007')
    await escribir('#hor-servicio', 'MI:HD:LA')
    await escribir('#hor-horas', '5.25')
    const nuevo = { ...FILAS_TICKETS[0]!, id: 50, codigo: 'NJ-48213', fecha: '2026-12-04', horas: 5.25, horas_cobrar: 5.25, tarifa: 70, valor: 367.5, costo: 182.18, margen: 185.32 }
    responderTabla('v_tickets_listado', [nuevo, ...FILAS_TICKETS])
    await clic('Registrar horas')
    expect(router.currentRoute.value.name).toBe('horas')
    expect(avisoActual()).toBe('Horas registradas: 5.25 h a cobrar.')
    expect(textoSeccion('#hor-registro')).toContain('NJ-48213')
    expect(textoSeccion('#hor-registro')).toContain('$367.50')
  })
})

describe('Facturar horas a demanda (CP-03.3.3 y CP-03.3.4)', () => {
  it('clic en Wynwood → emitir → de vuelta en Horas, Wynwood ya no está pendiente y sus tickets dicen "sí"', async () => {
    responderRpc('emitir_factura', 60)
    const { w, router } = await abrirHoras('/horas', ['analista'])
    expect(filasSeccion('#hor-a-demanda')[0]).toContain('Wynwood Design')
    await w.findAll('#hor-a-demanda tbody tr')[0]!.find('button.app-lnk').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('facturacion-nueva')
    expect(document.querySelector('.app-drawer')?.textContent).toContain('Prellenada con 3 tickets a demanda')

    // Tras emitir, el servidor ya no ofrece a Wynwood y marca sus tickets como facturados.
    responderTabla('v_horas_a_demanda', A_DEMANDA.slice(1))
    responderTabla('v_tickets_listado', WYNWOOD_FACTURADO)
    await clic('Emitir factura')

    expect(router.currentRoute.value.name).toBe('horas')
    expect(llamadas('emitir_factura')).toHaveLength(1)
    expect(textoSeccion('#hor-a-demanda')).not.toContain('Wynwood')
    expect(filasSeccion('#hor-a-demanda')).toHaveLength(1)
    const ticket = filasSeccion('#hor-registro').find((f) => f.includes('NJ-48201'))
    expect(ticket).toContain('3886-1')
    expect(ticket).toContain('sí')
  })

  it('anular la factura → al volver a Horas, el cliente vuelve a la lista', async () => {
    responderTabla('v_horas_a_demanda', A_DEMANDA.slice(1))
    responderTabla('v_tickets_listado', WYNWOOD_FACTURADO)
    responderRpc('anular_factura', null)
    const { router } = await abrirHoras('/horas', ['analista'])
    expect(textoSeccion('#hor-a-demanda')).not.toContain('Wynwood')

    await router.push('/facturacion/3886')
    await flushPromises()
    await clic('Anular factura')
    await escribir('#fac-motivo', 'Error de cliente')
    // Al anular, la base libera los tickets (D10) y el cliente vuelve a pendientes.
    responderTabla('v_horas_a_demanda', A_DEMANDA)
    responderTabla('v_tickets_listado', FILAS_TICKETS)
    await clic('Confirmar anulación')
    await router.push('/horas')
    await flushPromises()

    expect(llamadas('anular_factura')).toHaveLength(1)
    expect(filasSeccion('#hor-a-demanda')[0]).toContain('Wynwood Design')
    expect(filasSeccion('#hor-registro').find((f) => f.includes('NJ-48201'))).toContain('no')
  })
})

describe('Facturar el excedente de una bolsa (CP-03.4.3)', () => {
  it('clic en CTR-007 Nov → emitir → la fila queda "facturado"', async () => {
    responderRpc('emitir_factura', 61)
    const { w, router } = await abrirHoras('/horas', ['analista'])
    expect(filasSeccion('#hor-bolsas')[0]).toContain('$245.00')
    await w.findAll('#hor-bolsas tbody tr')[0]!.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('facturacion-nueva')
    expect(document.querySelector('.app-drawer')?.textContent).toContain('Factura de horas excedentes de CTR-007.')

    responderTabla('v_bolsas_mes', [{ ...BOLSAS[0]!, facturado: true, factura_id: 8, factura_num: 3891 }, ...BOLSAS.slice(1)])
    await clic('Emitir factura')

    expect(router.currentRoute.value.name).toBe('horas')
    const [, argumentos] = llamadas('emitir_factura')[0] as [string, { p_datos: { excedente: unknown } }]
    expect(argumentos.p_datos.excedente).toEqual({ contrato_id: 1, mes: '2026-11' })
    expect(filasSeccion('#hor-bolsas')[0]).toContain('facturado')
    expect(filasSeccion('#hor-bolsas')[0]).not.toContain('$245.00')

    // Una vez facturada, la fila ya no abre otra factura.
    await w.findAll('#hor-bolsas tbody tr')[0]!.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('horas')
  })
})
