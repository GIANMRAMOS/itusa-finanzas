/**
 * Detalle de factura (solo lectura): total, atributos, líneas y casos límite; sin acciones de anular ni de borrador.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { reiniciarSupabaseFalso, responderTabla, supabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import { abrirFacturacion, datosDeFacturacion, desmontar, textosDeAcciones } from '@/__tests__/apoyo/montarFacturacion'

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

describe('Detalle de una factura', () => {
  it('el KPI cuadra con el total y pinta atributos y líneas', async () => {
    await abrirFacturacion('/facturacion/3889', ['finanzas'])
    const kpis = Array.from(document.querySelectorAll('.itu-kpi')).map((k) => k.textContent)
    expect(kpis).toHaveLength(1)
    expect(kpis[0]).toContain('$2,000.00')
    expect(kpis[0]).toContain('1 líneas')
    expect(panel()).toContain('Brickell Dental Group')
    expect(panel()).toContain('Soporte mensual')
    expect(panel()).toContain('MI:MS:LA')
    expect(panel()).toContain('Horas extra')
  })

  it('no muestra costos, margen, egresos vinculados ni motivo de anulación', async () => {
    await abrirFacturacion('/facturacion/3889', ['finanzas'])
    for (const texto of ['Costo', 'Margen', 'Egresos', 'Motivo de anulación', 'Cisco']) {
      expect(panel()).not.toContain(texto)
    }
  })

  it('lee las líneas de la factura abierta', async () => {
    await abrirFacturacion('/facturacion/3889', ['finanzas'])
    expect(supabaseFalso.from).toHaveBeenCalledWith('v_factura_lineas')
  })

  it('el atributo «Pago» dice quién y cuándo la marcó, o que está pendiente de pago (solo lectura)', async () => {
    await abrirFacturacion('/facturacion/3884', ['finanzas'])
    expect(panel()).toContain('Pagada el 2026-11-28 · por Finanzas Demo')
    expect(document.querySelector('.app-drawer .itu-tag--info')?.textContent).toBe('Pagada')
    desmontar()
    datosDeFacturacion()
    await abrirFacturacion('/facturacion/3889', ['gerencia'])
    expect(panel()).toContain('Pendiente de pago')
    expect(document.querySelector('.app-drawer .itu-tag--warning')?.textContent).toBe('Pendiente de pago')
  })

  it('una factura de lote muestra su código de lote como origen', async () => {
    await abrirFacturacion('/facturacion/3888', ['finanzas'])
    expect(panel()).toContain('L-001')
  })
})

describe('Sin acciones de escritura', () => {
  it.each(['finanzas', 'gerencia', 'admin'])('el rol %s ve el detalle sin acciones', async (rol) => {
    await abrirFacturacion('/facturacion/3889', [rol])
    expect(panel()).toContain('Factura 3889')
    const acciones = textosDeAcciones()
    for (const texto of ['Anular factura', 'Editar y emitir', 'Eliminar borrador', 'Confirmar anulación']) {
      expect(acciones).not.toContain(texto)
    }
  })

  it('un número inexistente muestra "La factura ya no existe"', async () => {
    await abrirFacturacion('/facturacion/9999', ['finanzas'])
    expect(panel()).toContain('La factura ya no existe')
  })

  it('un error al leer las líneas se muestra traducido', async () => {
    responderTabla('v_factura_lineas', null, { code: '42501' })
    await abrirFacturacion('/facturacion/3889', ['finanzas'])
    expect(document.querySelector('.app-drawer .itu-note--error')?.textContent).toContain('No tienes permiso para esta acción.')
  })
})
