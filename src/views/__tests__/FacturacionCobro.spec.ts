/**
 * Pago de facturas en Facturación (F11): colores y etiquetas por estado, selección y acciones masivas «Marcar como
 * pagada» y «Quitar pagada» (solo finanzas y admin), validación de la fecha y del motivo, mes cerrado y errores.
 * Datos de prueba: 3884 y 3870 (mes cerrado) pagadas; 3888 y 3889 pendientes de pago. Hoy del servidor: 2026-12-05.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { avisoActual, boton, clic, el, escribir, llamadas } from '@/__tests__/apoyo/interaccion'
import { abrirFacturacion, datosDeFacturacion, desmontar } from '@/__tests__/apoyo/montarFacturacion'
import { reiniciarSupabaseFalso, responderRpc } from '@/__tests__/apoyo/supabaseFalso'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeFacturacion()
})
afterEach(desmontar)

const fila = (w: VueWrapper, num: number) => w.findAll('tbody tr').find((f) => f.find('td[data-label="Factura"]').text() === String(num))!
const casilla = (num: number): HTMLInputElement => el<HTMLInputElement>(`input[aria-label="Seleccionar factura ${num}"]`)
const marcarCasilla = async (num: number): Promise<void> => {
  casilla(num).click()
  await flushPromises()
}
const textoBoton = (prefijo: string): string | undefined =>
  Array.from(document.body.querySelectorAll('button')).map((b) => (b.textContent ?? '').trim()).find((t) => t.startsWith(prefijo))

describe('colores y etiquetas de pago (para todos los roles)', () => {
  it.each(['finanzas', 'admin', 'gerencia', 'operaciones'])('el rol %s ve pagada en celeste y pendiente en amarillo, con su texto', async (rol) => {
    const { w } = await abrirFacturacion('/facturacion', [rol])
    expect(fila(w, 3884).classes()).toContain('rpagada')
    expect(fila(w, 3884).find('td[data-label="Pago"]').text()).toContain('Pagada')
    expect(fila(w, 3884).find('td[data-label="Pago"]').text()).toContain('el 2026-11-28')
    expect(fila(w, 3889).classes()).toContain('rporcobrar')
    expect(fila(w, 3889).find('td[data-label="Pago"]').text()).toBe('Pendiente de pago')
    expect(fila(w, 3884).classes()).not.toContain('rporcobrar')
  })

  it('el estado pagada usa la etiqueta celeste (info) y pendiente de pago la amarilla (warning)', async () => {
    const { w } = await abrirFacturacion('/facturacion', ['finanzas'])
    expect(fila(w, 3884).find('.itu-tag').classes()).toContain('itu-tag--info')
    expect(fila(w, 3889).find('.itu-tag').classes()).toContain('itu-tag--warning')
  })
})

describe('permisos: quién puede seleccionar y marcar', () => {
  it.each(['finanzas', 'admin'])('el rol %s ve casillas, «Seleccionar las N filtradas» y la barra al elegir', async (rol) => {
    const { w } = await abrirFacturacion('/facturacion', [rol])
    expect(w.findAll('tbody input[type=checkbox]')).toHaveLength(4)
    expect(textoBoton('Seleccionar las 4 filtradas')).toBeDefined()
    expect(textoBoton('Marcar como pagada')).toBeUndefined()
    await marcarCasilla(3889)
    expect(textoBoton('Marcar como pagada (1)')).toBeDefined()
    expect(textoBoton('Quitar pagada (0)')).toBeDefined()
  })

  it.each(['gerencia', 'operaciones'])('el rol %s ve colores y columna «Pago», pero no casillas ni botones de pago', async (rol) => {
    const { w } = await abrirFacturacion('/facturacion', [rol])
    expect(w.findAll('tbody input[type=checkbox]')).toHaveLength(0)
    expect(textoBoton('Seleccionar')).toBeUndefined()
    expect(textoBoton('Marcar como pagada')).toBeUndefined()
    expect(textoBoton('Quitar pagada')).toBeUndefined()
    expect(w.findAll('thead th').map((t) => t.text())).toContain('Pago')
  })

  it('pulsar la casilla no abre el detalle de la factura', async () => {
    const { router } = await abrirFacturacion('/facturacion', ['finanzas'])
    await marcarCasilla(3889)
    expect(router.currentRoute.value.fullPath).toBe('/facturacion')
    expect(casilla(3889).checked).toBe(true)
  })
})

describe('marcar como pagada', () => {
  it('flujo completo: elige 3888 y 3889, la fecha viene en hoy, confirma, llama a la RPC, avisa y limpia', async () => {
    responderRpc('marcar_facturas_cobradas', 2)
    await abrirFacturacion('/facturacion', ['finanzas'])
    await marcarCasilla(3888)
    await marcarCasilla(3889)
    expect(document.body.textContent).toContain('2 seleccionadas')
    await clic('Marcar como pagada (2)')
    expect((el('#cobro-fecha') as HTMLInputElement).value).toBe('2026-12-05')
    expect(document.body.textContent).toContain('Se marcarán 2 facturas como pagadas')
    expect(document.body.textContent).toContain('Se permite aunque el mes esté cerrado')
    await clic('Confirmar')
    expect(llamadas('marcar_facturas_cobradas')).toEqual([['marcar_facturas_cobradas', { p_ids: [5, 3], p_fecha: '2026-12-05' }]])
    expect(avisoActual()).toBe('2 facturas marcadas como pagadas.')
    expect(document.body.querySelector('#cobro-fecha')).toBeNull()
    expect(document.body.textContent).not.toContain('seleccionadas')
  })

  it('una sola factura da el aviso en singular', async () => {
    responderRpc('marcar_facturas_cobradas', 1)
    await abrirFacturacion('/facturacion', ['admin'])
    await marcarCasilla(3889)
    await clic('Marcar como pagada (1)')
    await clic('Confirmar')
    expect(avisoActual()).toBe('1 factura marcada como pagada.')
  })

  it('una fecha futura deja «Confirmar» desactivado y muestra el motivo', async () => {
    await abrirFacturacion('/facturacion', ['finanzas'])
    await marcarCasilla(3889)
    await clic('Marcar como pagada (1)')
    await escribir('#cobro-fecha', '2026-12-06')
    expect(document.body.textContent).toContain('La fecha de cobro no puede ser futura')
    expect(boton('Confirmar')!.disabled).toBe(true)
  })

  it('una fecha anterior a la de la factura nombra la factura y bloquea la confirmación', async () => {
    await abrirFacturacion('/facturacion', ['finanzas'])
    await marcarCasilla(3889)
    await clic('Marcar como pagada (1)')
    await escribir('#cobro-fecha', '2026-11-24')
    expect(document.body.textContent).toContain('La factura 3889 es del 2026-11-25: la fecha de cobro no puede ser anterior')
    expect(boton('Confirmar')!.disabled).toBe(true)
    expect(llamadas('marcar_facturas_cobradas')).toHaveLength(0)
  })

  it('una fecha vacía pide elegirla', async () => {
    await abrirFacturacion('/facturacion', ['finanzas'])
    await marcarCasilla(3889)
    await clic('Marcar como pagada (1)')
    await escribir('#cobro-fecha', '')
    expect(document.body.textContent).toContain('Elige la fecha de cobro')
    expect(boton('Confirmar')!.disabled).toBe(true)
  })

  it('un error del servidor se muestra traducido en la tarjeta y se conserva la selección', async () => {
    responderRpc('marcar_facturas_cobradas', null, { code: 'P0001', message: 'FACTURA_YA_COBRADA', details: '3889' })
    await abrirFacturacion('/facturacion', ['finanzas'])
    await marcarCasilla(3889)
    await clic('Marcar como pagada (1)')
    await clic('Confirmar')
    expect(document.body.querySelector('.itu-note--error')?.textContent).toContain('Facturas ya pagadas: 3889. Recarga la lista.')
    expect(document.body.querySelector('#cobro-fecha')).not.toBeNull()
    expect(casilla(3889).checked).toBe(true)
    expect(avisoActual()).toBe('')
  })

  it('Cancelar cierra la sección sin llamar a la base y conserva la selección', async () => {
    await abrirFacturacion('/facturacion', ['finanzas'])
    await marcarCasilla(3889)
    await clic('Marcar como pagada (1)')
    await clic('Cancelar')
    expect(document.body.querySelector('#cobro-fecha')).toBeNull()
    expect(llamadas('marcar_facturas_cobradas')).toHaveLength(0)
    expect(textoBoton('Marcar como pagada (1)')).toBeDefined()
  })
})

describe('selección mixta y quitar pagada', () => {
  it('con una pagada y una pendiente cada botón actúa solo sobre su subconjunto y lo dice', async () => {
    responderRpc('marcar_facturas_cobradas', 1)
    await abrirFacturacion('/facturacion', ['finanzas'])
    await marcarCasilla(3884)
    await marcarCasilla(3889)
    expect(textoBoton('Marcar como pagada (1)')).toBeDefined()
    expect(textoBoton('Quitar pagada (1)')).toBeDefined()
    expect(document.body.textContent).toContain('solo cambia las 1 pendientes de pago')
    await clic('Marcar como pagada (1)')
    expect(document.body.textContent).toContain('1 ya estaba pagada y no cambia')
    await clic('Confirmar')
    expect(llamadas('marcar_facturas_cobradas')[0]![1]).toEqual({ p_ids: [5], p_fecha: '2026-12-05' })
  })

  it('con solo pendientes seleccionadas, «Quitar pagada (0)» está desactivado', async () => {
    await abrirFacturacion('/facturacion', ['finanzas'])
    await marcarCasilla(3889)
    expect(boton('Quitar pagada (0)')!.disabled).toBe(true)
  })

  it('un motivo corto muestra «Mínimo 5 caracteres» y bloquea; uno válido llama a la RPC con p_motivo', async () => {
    responderRpc('quitar_cobro_facturas', 1)
    await abrirFacturacion('/facturacion', ['admin'])
    await marcarCasilla(3884)
    await clic('Quitar pagada (1)')
    await escribir('#cobro-motivo', 'abc')
    expect(document.body.textContent).toContain('Mínimo 5 caracteres')
    expect(boton('Confirmar quitar pagada')!.disabled).toBe(true)
    await escribir('#cobro-motivo', 'Pago rechazado por el banco')
    await clic('Confirmar quitar pagada')
    expect(llamadas('quitar_cobro_facturas')).toEqual([['quitar_cobro_facturas', { p_ids: [1], p_motivo: 'Pago rechazado por el banco' }]])
    expect(avisoActual()).toBe('1 factura vuelve a pendiente de pago.')
  })

  it('una factura de un mes cerrado (3870) permite quitar pagada', async () => {
    responderRpc('quitar_cobro_facturas', 1)
    await abrirFacturacion('/facturacion', ['finanzas'])
    await marcarCasilla(3870)
    expect(boton('Quitar pagada (1)')!.disabled).toBe(false)
    await clic('Quitar pagada (1)')
    await escribir('#cobro-motivo', 'Cobro registrado por error')
    await clic('Confirmar quitar pagada')
    expect(llamadas('quitar_cobro_facturas')[0]![1]).toEqual({ p_ids: [4], p_motivo: 'Cobro registrado por error' })
  })

  it('cambiar el filtro de pago limpia la selección', async () => {
    const { w } = await abrirFacturacion('/facturacion', ['finanzas'])
    await marcarCasilla(3889)
    expect(document.body.textContent).toContain('1 seleccionadas')
    await w.findAll('.app-fsel select')[1]!.setValue('pagadas')
    await flushPromises()
    expect(document.body.textContent).not.toContain('seleccionadas')
  })

  it('«Seleccionar las N filtradas» selecciona todas las visibles', async () => {
    await abrirFacturacion('/facturacion', ['finanzas'])
    await clic('Seleccionar las 4 filtradas')
    expect(document.body.textContent).toContain('4 seleccionadas')
    expect(textoBoton('Marcar como pagada (2)')).toBeDefined()
    expect(textoBoton('Quitar pagada (2)')).toBeDefined()
    await clic('Limpiar selección')
    expect(document.body.textContent).not.toContain('seleccionadas')
  })
})

describe('bordes adicionales de la vista de pago (F11)', () => {
  it('la fecha de cobro viene por defecto en el hoy del servidor y deja confirmar', async () => {
    await abrirFacturacion('/facturacion', ['finanzas'])
    await marcarCasilla(3889)
    await clic('Marcar como pagada (1)')
    const campo = el<HTMLInputElement>('#cobro-fecha')
    expect(campo.value).toBe('2026-12-05')
    expect(boton('Confirmar')!.disabled).toBe(false)
  })

  it('un motivo de solo espacios o de 4 letras no habilita; uno de exactamente 5 sí', async () => {
    responderRpc('quitar_cobro_facturas', 1)
    await abrirFacturacion('/facturacion', ['finanzas'])
    await marcarCasilla(3884)
    await clic('Quitar pagada (1)')
    expect(boton('Confirmar quitar pagada')!.disabled).toBe(true)
    await escribir('#cobro-motivo', '     ')
    expect(boton('Confirmar quitar pagada')!.disabled).toBe(true)
    await escribir('#cobro-motivo', 'abcd')
    expect(boton('Confirmar quitar pagada')!.disabled).toBe(true)
    await escribir('#cobro-motivo', 'abcde')
    expect(boton('Confirmar quitar pagada')!.disabled).toBe(false)
    expect(document.body.textContent).not.toContain('Mínimo 5 caracteres')
  })

  it('error del servidor al quitar: tarjeta traducida, motivo y selección conservados', async () => {
    responderRpc('quitar_cobro_facturas', null, { code: 'P0001', message: 'FACTURA_NO_COBRADA', details: '3884' })
    await abrirFacturacion('/facturacion', ['admin'])
    await marcarCasilla(3884)
    await clic('Quitar pagada (1)')
    await escribir('#cobro-motivo', 'Pago rechazado por el banco')
    await clic('Confirmar quitar pagada')
    expect(document.body.querySelector('.itu-note--error')).not.toBeNull()
    expect(document.body.querySelector('.itu-note--error')?.textContent).not.toContain('FACTURA_NO_COBRADA')
    expect(el<HTMLInputElement>('#cobro-motivo').value).toBe('Pago rechazado por el banco')
    expect(casilla(3884).checked).toBe(true)
    expect(avisoActual()).toBe('')
  })

  it('filtrar por «Pendientes de pago» deja solo filas rporcobrar y por «Pagadas» solo rpagada', async () => {
    const { w } = await abrirFacturacion('/facturacion', ['gerencia'])
    const select = w.findAll('.app-fsel select')[1]!
    await select.setValue('pendientes')
    await flushPromises()
    let filas = w.findAll('tbody tr')
    expect(filas.length).toBeGreaterThan(0)
    expect(filas.every((f) => f.classes().includes('rporcobrar'))).toBe(true)
    await select.setValue('pagadas')
    await flushPromises()
    filas = w.findAll('tbody tr')
    expect(filas.length).toBeGreaterThan(0)
    expect(filas.every((f) => f.classes().includes('rpagada'))).toBe(true)
  })
})
