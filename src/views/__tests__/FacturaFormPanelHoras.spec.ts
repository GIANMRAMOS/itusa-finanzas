/**
 * Factura prellenada desde Horas: CP-03.3.2 (desde ?tickets=), CP-03.4.3 (desde ?excedente=), cliente de solo lectura,
 * "Guardar borrador" deshabilitado, tickets ya facturados y la compatibilidad con el formulario sin query.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { avisoActual, boton, clic, el, llamadas, panel, textoValidacion } from '@/__tests__/apoyo/interaccion'
import { abrirHoras, BOLSAS, datosDeHoras, desmontar, FILAS_TICKETS } from '@/__tests__/apoyo/montarHoras'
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

const TEXTO_BORRADOR = 'Una factura de horas se emite directamente: el borrador no conserva el vínculo con los tickets.'
const descripciones = (): string[] =>
  Array.from(document.querySelectorAll<HTMLInputElement>('input[aria-label^="Descripción de la línea"]')).map((i) => i.value)
const lecturas = (): string => Array.from(document.querySelectorAll('.app-ro')).map((e) => e.textContent ?? '').join(' | ')

/** El falso no filtra por `in`: la lista que sale de `ticketsPorId` es la tabla completa. */
const soloTickets = (ids: number[]) => responderTabla('v_tickets_listado', FILAS_TICKETS.filter((t) => ids.includes(t.id)))

describe('Desde ?tickets= (CP-03.3.2)', () => {
  it('prellena una línea por ticket con la nota y el cliente en solo lectura', async () => {
    await abrirHoras('/facturacion/nueva?tickets=11,12,13&volver=horas', ['analista'])
    expect(panel()).toContain('Prellenada con 3 tickets a demanda: al emitirla quedarán facturados.')
    expect(descripciones()).toEqual(['Ticket NJ-48201 — Impresora sin conexión', 'Ticket NJ-48202 — Cambio de toner', 'Ticket NJ-48203'])
    const cantidades = Array.from(document.querySelectorAll<HTMLInputElement>('input[aria-label^="Cantidad de la línea"]')).map((i) => i.value)
    expect(cantidades).toEqual(['1', '1.25', '2.25'])
    expect(document.querySelector('#fac-cliente')).toBeNull()
    expect(lecturas()).toContain('Wynwood Design')
    expect(lecturas()).toContain('Viene de los tickets')
    expect(el<HTMLInputElement>('#fac-num').value).toBe('3891')
    expect(el('.app-big').textContent).toContain('$292.50')
  })

  it('"Guardar borrador" queda deshabilitado con su explicación', async () => {
    await abrirHoras('/facturacion/nueva?tickets=11,12,13&volver=horas', ['analista'])
    expect(boton('Guardar borrador')?.disabled).toBe(true)
    expect(panel()).toContain(TEXTO_BORRADOR)
    expect(boton('Emitir factura')?.disabled).toBe(false)
  })

  it('quitar una línea quita sus tickets de lo que se emite', async () => {
    responderRpc('emitir_factura', 60)
    await abrirHoras('/facturacion/nueva?tickets=11,12,13&volver=horas', ['analista'])
    await clic('Quitar')
    expect(descripciones()).toEqual(['Ticket NJ-48202 — Cambio de toner', 'Ticket NJ-48203'])
    await clic('Emitir factura')
    const [, argumentos] = llamadas('emitir_factura')[0] as [string, { p_lineas: { tickets?: number[] }[] }]
    expect(argumentos.p_lineas.map((l) => l.tickets)).toEqual([[12], [13]])
  })

  it('emitir envía los tickets de cada línea, avisa y vuelve a Horas', async () => {
    responderRpc('emitir_factura', 60)
    const { router } = await abrirHoras('/facturacion/nueva?tickets=11,12,13&volver=horas', ['analista'])
    await clic('Emitir factura')
    const [, argumentos] = llamadas('emitir_factura')[0] as [string, Record<string, unknown>]
    expect(argumentos).toMatchObject({
      p_id: null,
      p_datos: { num: '3891', cliente_id: 3, contrato_id: null, proyecto_id: null },
      p_lineas: [
        { servicio_codigo: 'BI:PC:LA', cantidad: '1', precio: '65', tickets: [11] },
        { cantidad: '1.25', tickets: [12] },
        { cantidad: '2.25', tickets: [13] },
      ],
      p_advertencias: [],
    })
    expect((argumentos.p_datos as Record<string, unknown>).excedente).toBeUndefined()
    expect(avisoActual()).toBe('Factura 3891 emitida.')
    expect(router.currentRoute.value.name).toBe('horas')
  })

  it('Cerrar con volver=horas regresa a Horas', async () => {
    const { router } = await abrirHoras('/facturacion/nueva?tickets=11,12,13&volver=horas', ['analista'])
    await new DOMWrapper(el('.app-drawer button[aria-label="Cerrar"]')).trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('horas')
  })

  it('un ticket ya facturado por otro usuario al emitir muestra el error traducido', async () => {
    responderRpc('emitir_factura', null, { code: 'P0001', message: 'TICKET_YA_FACTURADO', details: 'NJ-48201' })
    const { router } = await abrirHoras('/facturacion/nueva?tickets=11,12,13&volver=horas', ['analista'])
    await clic('Emitir factura')
    expect(panel()).toContain('El ticket NJ-48201 ya está facturado.')
    expect(router.currentRoute.value.name).toBe('facturacion-nueva')
  })

  it('con tickets que ya no están pendientes muestra solo la nota, sin formulario', async () => {
    soloTickets([1])
    await abrirHoras('/facturacion/nueva?tickets=1&volver=horas', ['analista'])
    expect(panel()).toContain('Esos tickets ya no están pendientes de facturar.')
    expect(document.querySelector('#fac-num')).toBeNull()
    expect(boton('Emitir factura')).toBeUndefined()
  })

  it.each(['gerencia', 'aprobador', 'cierre', 'maestros', 'admin'])('el rol %s va a sin-permiso', async (rol) => {
    const { router } = await abrirHoras('/facturacion/nueva?tickets=11,12,13&volver=horas', [rol])
    expect(router.currentRoute.value.name).toBe('sin-permiso')
  })
})

describe('Desde ?excedente= (CP-03.4.3)', () => {
  it('prellena el contrato, el periodo y la línea de horas excedentes con el cliente y el contrato en solo lectura', async () => {
    await abrirHoras('/facturacion/nueva?excedente=1:2026-11&volver=horas', ['analista'])
    expect(panel()).toContain('Factura de horas excedentes de CTR-007.')
    expect(descripciones()).toEqual(['Horas excedentes — Nov 2026 (3.50 h × $70.00)'])
    expect(el<HTMLInputElement>('#fac-desde').value).toBe('2026-11-01')
    expect(el<HTMLInputElement>('#fac-hasta').value).toBe('2026-11-30')
    expect(document.querySelector('#fac-cliente')).toBeNull()
    expect(document.querySelector('#fac-ref')).toBeNull()
    expect(lecturas()).toContain('Brickell Dental Group')
    expect(lecturas()).toContain('CTR-007')
    expect(lecturas()).toContain('Viene del contrato')
    expect(el('.app-big').textContent).toContain('$245.00')
    expect(boton('Guardar borrador')?.disabled).toBe(true)
  })

  it('emitir envía el excedente con el contrato y el mes', async () => {
    responderRpc('emitir_factura', 61)
    const { router } = await abrirHoras('/facturacion/nueva?excedente=1:2026-11&volver=horas', ['analista'])
    await clic('Emitir factura')
    const [, argumentos] = llamadas('emitir_factura')[0] as [string, { p_datos: Record<string, unknown>; p_lineas: Record<string, unknown>[] }]
    expect(argumentos.p_datos).toMatchObject({
      cliente_id: 1, contrato_id: 1, desde: '2026-11-01', hasta: '2026-11-30', excedente: { contrato_id: 1, mes: '2026-11' },
    })
    expect(argumentos.p_lineas[0]!.tickets).toBeUndefined()
    expect(router.currentRoute.value.name).toBe('horas')
  })

  it('el excedente del mes en curso avisa que puede crecer', async () => {
    responderTabla('v_bolsas_mes', [{ ...BOLSAS[0]!, mes: '2026-12-01' }])
    await abrirHoras('/facturacion/nueva?excedente=1:2026-12&volver=horas', ['analista'])
    expect(textoValidacion()).toContain('Dic 2026 sigue en curso: el excedente puede crecer después de facturarlo.')
  })

  it('cambiar la cantidad de la línea avisa que no coincide con el excedente', async () => {
    await abrirHoras('/facturacion/nueva?excedente=1:2026-11&volver=horas', ['analista'])
    await new DOMWrapper(el('input[aria-label="Cantidad de la línea 1"]')).setValue('2')
    expect(textoValidacion()).toContain('La línea 1 factura 2.00 h y el excedente es de 3.50 h.')
  })

  it('un excedente ya facturado o sin horas muestra solo la nota', async () => {
    await abrirHoras('/facturacion/nueva?excedente=1:2026-09&volver=horas', ['analista'])
    expect(panel()).toContain('Ese mes no tiene horas excedentes por facturar.')
    expect(document.querySelector('#fac-num')).toBeNull()
  })
})

describe('Sin query: igual que antes', () => {
  it('no hay nota, el cliente es editable y el borrador se puede guardar', async () => {
    const { router } = await abrirHoras('/facturacion/nueva', ['analista'])
    expect(document.querySelector('.itu-note[role="status"]')).toBeNull()
    expect(document.querySelector('#fac-cliente')).not.toBeNull()
    expect(document.querySelector('#fac-ref')).not.toBeNull()
    expect(panel()).not.toContain(TEXTO_BORRADOR)
    await new DOMWrapper(el('#fac-cliente')).setValue('1')
    await new DOMWrapper(el('#fac-ref')).setValue('CTR-007')
    await new DOMWrapper(el('select[aria-label="Servicio de la línea 1"]')).setValue('MI:MS:LA')
    await flushPromises()
    expect(boton('Guardar borrador')?.disabled).toBe(false)
    responderRpc('emitir_factura', 62)
    await clic('Emitir factura')
    expect(router.currentRoute.value.name).toBe('facturacion')
    const [, argumentos] = llamadas('emitir_factura')[0] as [string, { p_datos: Record<string, unknown> }]
    expect(argumentos.p_datos).not.toHaveProperty('excedente')
  })
})
