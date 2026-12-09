/**
 * Detalle de factura: CP-01.2.4, CP-01.3.1 a CP-01.3.6, CP-01.4.1, CP-01.4.2, CP-01.4.3 y permisos por rol.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { reiniciarSupabaseFalso, responderRpc, responderTabla, supabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import { abrirFacturacion, datosDeFacturacion, desmontar, FACTURAS, LINEAS, textosDeAcciones } from '@/__tests__/apoyo/montarFacturacion'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeFacturacion()
})
afterEach(desmontar)

const panel = (): string => document.querySelector('.app-drawer')?.textContent ?? ''
const boton = (texto: string): HTMLButtonElement | undefined =>
  Array.from(document.body.querySelectorAll('button')).find((b) => (b.textContent ?? '').trim() === texto)
const clic = async (texto: string) => {
  const b = boton(texto)
  if (!b) throw new Error(`No hay botón "${texto}"`)
  await new DOMWrapper(b).trigger('click')
  await flushPromises()
}
const avisoActual = () => document.body.querySelector('.app-toast')?.textContent?.trim() ?? ''
const celdas = (selector: string) => Array.from(document.querySelectorAll(selector))

describe('Detalle de una factura emitida del sistema', () => {
  it('los KPI cuadran con total, costo y mano de obra, y pinta líneas y egresos (CP-01.4.1)', async () => {
    await abrirFacturacion('/facturacion/3889', ['analista'])
    const kpis = Array.from(document.querySelectorAll('.itu-kpi')).map((k) => k.textContent)
    expect(kpis[0]).toContain('$2,000.00')
    expect(kpis[0]).toContain('1 líneas')
    expect(kpis[1]).toContain('$500.00')
    expect(kpis[1]).toContain('1 egresos')
    expect(kpis[2]).toContain('$100.00')
    expect(kpis[3]).toContain('$1,400.00')
    expect(panel()).toContain('Soporte mensual')
    expect(panel()).toContain('Cisco Systems')
    expect(panel()).toContain('3889-1')
  })

  it('una factura con tickets vinculados muestra la mano de obra distinta de $0 y el margen la descuenta (EP-03)', async () => {
    const conTickets = { ...FACTURAS[4]!, costo_directo: 0, mano_obra: 182.18, costo_vinculado: 182.18, margen: 1817.82, margen_pct: 0.9089 }
    responderTabla('v_facturas_listado', [conTickets])
    responderTabla('v_factura_lineas', [{ ...LINEAS[0]!, mano_obra: 182.18, costo_directo: 0, margen: 1317.82, tickets: 1 }])
    responderTabla('v_egresos', [])
    await abrirFacturacion('/facturacion/3889', ['analista'])
    const kpis = Array.from(document.querySelectorAll('.itu-kpi')).map((k) => k.textContent)
    expect(kpis[2]).toContain('$182.18')
    expect(kpis[3]).toContain('$1,817.82')
    expect(panel()).toContain('$1,317.82')
  })

  it('marca con la clase neg el margen negativo de una línea (CP-01.4.3)', async () => {
    await abrirFacturacion('/facturacion/3889', ['analista'])
    const negativas = celdas('.app-drawer td.neg').map((c) => c.textContent)
    expect(negativas.some((t) => t?.includes('-$100.00'))).toBe(true)
  })

  it('el proveedor del egreso vinculado es un enlace a su detalle (CP-01.4.2)', async () => {
    const { router } = await abrirFacturacion('/facturacion/3889', ['analista'])
    const enlace = celdas('.app-drawer a').find((a) => a.textContent?.includes('Cisco'))
    expect(enlace?.getAttribute('href')).toBe('/egresos/21')
    await new DOMWrapper(enlace as Element).trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('egresos-detalle')
    expect(router.currentRoute.value.params.id).toBe('21')
  })

  it('anular exige un motivo de 5 caracteres y luego llama a la RPC (CP-01.3.1 y CP-01.3.2)', async () => {
    responderRpc('anular_factura', null)
    const { router } = await abrirFacturacion('/facturacion/3870', ['analista'])
    expect(boton('Anular factura')).toBeUndefined()

    await router.push('/facturacion/3889')
    await flushPromises()
    await clic('Anular factura')
    expect(panel()).toContain('sus tickets vuelven a «sin facturar»')
    expect(boton('Confirmar anulación')?.disabled).toBe(true)
    await new DOMWrapper(document.querySelector('#fac-motivo')!).setValue('abc')
    expect(panel()).toContain('Mínimo 5 caracteres')
    expect(boton('Confirmar anulación')?.disabled).toBe(true)
    await new DOMWrapper(document.querySelector('#fac-motivo')!).setValue('Error de cliente')
    expect(boton('Confirmar anulación')?.disabled).toBe(false)
    await clic('Confirmar anulación')
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('anular_factura', { p_id: 5, p_motivo: 'Error de cliente' })
    expect(avisoActual()).toBe('Factura 3889 anulada.')
    expect(router.currentRoute.value.name).toBe('facturacion')
  })

  it('Cancelar cierra la sección de anulación sin llamar a la RPC', async () => {
    await abrirFacturacion('/facturacion/3889', ['analista'])
    await clic('Anular factura')
    await clic('Cancelar')
    expect(panel()).not.toContain('Confirmar anulación')
    expect(supabaseFalso.rpc).not.toHaveBeenCalledWith('anular_factura', expect.anything())
  })
})

describe('Situaciones sin acciones (CP-01.3.3 a CP-01.3.6)', () => {
  it('una factura histórica es de solo lectura', async () => {
    await abrirFacturacion('/facturacion/3884', ['analista'])
    expect(panel()).toContain('Registro migrado de QuickBooks: solo lectura.')
    expect(panel()).toContain('Para corregirlo, registra el ajuste en un mes abierto.')
    expect(boton('Anular factura')).toBeUndefined()
  })

  it('una factura de lote se corrige revirtiendo el lote', async () => {
    await abrirFacturacion('/facturacion/3888', ['analista'])
    expect(panel()).toContain('Importada de QuickBooks (L-001): se corrige en QuickBooks y se vuelve a importar.')
    expect(boton('Anular factura')).toBeUndefined()
  })

  it('un mes cerrado bloquea la modificación', async () => {
    await abrirFacturacion('/facturacion/3870', ['analista'])
    expect(panel()).toContain('Sep 2026 está cerrado: no se puede modificar.')
    expect(panel()).toContain('Reabre el mes desde Cierre de periodo si es imprescindible.')
    expect(boton('Anular factura')).toBeUndefined()
  })

  it('una emitida del sistema con egresos vinculados muestra el bloqueo', async () => {
    responderTabla('v_facturas_listado', FACTURAS.map((f) => (f.num === 3889 ? { ...f, egresos_vinculados: 2 } : f)))
    await abrirFacturacion('/facturacion/3889', ['analista'])
    expect(panel()).toContain('No se puede anular: tiene 2 egresos vinculados. Desvincúlalos primero.')
    expect(boton('Anular factura')).toBeUndefined()
  })

  it('una anulada muestra su motivo', async () => {
    await abrirFacturacion('/facturacion/3880', ['analista'])
    expect(panel()).toContain('Motivo de anulación')
    expect(panel()).toContain('Error de cliente')
  })
})

describe('Borrador', () => {
  it('ofrece Editar y emitir y Eliminar borrador; eliminar llama a la RPC y avisa (CP-01.2.4)', async () => {
    responderRpc('eliminar_borrador', null)
    const { router } = await abrirFacturacion('/facturacion/3890', ['analista'])
    const editar = Array.from(document.querySelectorAll('a')).find((a) => a.textContent?.trim() === 'Editar y emitir')
    expect(editar?.getAttribute('href')).toBe('/facturacion/3890/editar')
    await clic('Eliminar borrador')
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('eliminar_borrador', { p_id: 2 })
    expect(avisoActual()).toBe('Borrador 3890 eliminado.')
    expect(router.currentRoute.value.name).toBe('facturacion')
  })
})

describe('Permisos y casos límite', () => {
  it.each(['gerencia', 'aprobador', 'cierre', 'maestros', 'admin'])('el rol %s ve el detalle sin acciones', async (rol) => {
    await abrirFacturacion('/facturacion/3889', [rol])
    expect(panel()).toContain('Factura 3889')
    const acciones = textosDeAcciones()
    for (const texto of ['Anular factura', 'Editar y emitir', 'Eliminar borrador']) expect(acciones).not.toContain(texto)
  })

  it('el rol gerencia tampoco ve las acciones de un borrador', async () => {
    await abrirFacturacion('/facturacion/3890', ['gerencia'])
    expect(textosDeAcciones()).not.toContain('Editar y emitir')
    expect(textosDeAcciones()).not.toContain('Eliminar borrador')
  })

  it('un número inexistente muestra "La factura ya no existe"', async () => {
    await abrirFacturacion('/facturacion/9999', ['analista'])
    expect(panel()).toContain('La factura ya no existe')
  })
})
