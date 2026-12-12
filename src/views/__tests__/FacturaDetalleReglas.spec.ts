/**
 * Detalle de factura (solo lectura): sin alertas de situación ni acciones, líneas, estado vacío y permisos por rol.
 * Cubre HU-01.4 Esc. 1 y 2 en su versión de solo lectura y HU-11.3.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { reiniciarSupabaseFalso, responderTabla, supabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import { abrirFacturacion, datosDeFacturacion, desmontar, textosDeAcciones } from '@/__tests__/apoyo/montarFacturacion'
import { panel } from '@/__tests__/apoyo/interaccion'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeFacturacion()
})
afterEach(desmontar)

const alerta = (): Element | null => document.querySelector('.app-drawer .itu-note')
const celdas = (selector: string): string[] => Array.from(document.querySelectorAll(selector)).map((c) => c.textContent?.trim() ?? '')

describe('Sin alertas de situación ni acciones', () => {
  it.each([
    ['3884', 'histórica'],
    ['3888', 'de lote'],
    ['3870', 'de un mes cerrado'],
    ['3889', 'del sistema'],
  ])('la factura %s (%s) no muestra alertas ni botones de edición', async (num) => {
    await abrirFacturacion(`/facturacion/${num}`, ['finanzas'])
    expect(panel()).toContain(`Factura ${num}`)
    expect(alerta()).toBeNull()
    const acciones = textosDeAcciones()
    for (const texto of ['Anular factura', 'Editar y emitir', 'Eliminar borrador']) expect(acciones).not.toContain(texto)
  })

  it('el origen se muestra como etiqueta: Sistema, Histórico o el código del lote', async () => {
    await abrirFacturacion('/facturacion/3884', ['finanzas'])
    expect(panel()).toContain('Histórico')
  })
})

describe('Líneas de la factura (HU-01.4)', () => {
  it('el pie de la tabla de líneas muestra el total de la factura', async () => {
    await abrirFacturacion('/facturacion/3889', ['finanzas'])
    const pie = celdas('.app-drawer tfoot td')
    expect(pie).toContain('Total')
    expect(pie).toContain('$2,000.00')
  })

  it('cada línea muestra código, línea de servicio, tipo, descripción, cantidad, precio y subtotal', async () => {
    await abrirFacturacion('/facturacion/3889', ['finanzas'])
    const encabezados = celdas('.app-drawer thead th')
    expect(encabezados).toEqual(
      expect.arrayContaining(['N°', 'Código', 'Línea de servicio', 'Tipo', 'Descripción', 'Periodo de servicio', 'Cant.', 'Precio', 'Subtotal']),
    )
    expect(encabezados).not.toContain('Costo')
    expect(encabezados).not.toContain('Margen')
    expect(panel()).toContain('$1,500.00')
    expect(panel()).toContain('$500.00')
  })

  it('sin líneas el detalle muestra el estado vacío', async () => {
    responderTabla('v_factura_lineas', [])
    await abrirFacturacion('/facturacion/3889', ['finanzas'])
    expect(panel()).toContain('Sin líneas')
  })

  it('pide las líneas por el id de la factura abierta', async () => {
    await abrirFacturacion('/facturacion/3889', ['finanzas'])
    const constructor = supabaseFalso.from.mock.results[supabaseFalso.from.mock.calls.findIndex((c) => c[0] === 'v_factura_lineas')]
      ?.value as Record<string, ReturnType<typeof vi.fn>>
    expect(constructor.eq).toHaveBeenCalledWith('factura_id', 5)
  })
})

describe('Acceso por rol al detalle (HU-11.3)', () => {
  it.each(['finanzas', 'gerencia', 'admin'])('el rol %s ve el detalle con sus líneas', async (rol) => {
    await abrirFacturacion('/facturacion/3889', [rol])
    expect(panel()).toContain('Factura 3889')
    expect(panel()).toContain('Soporte mensual')
  })
})
