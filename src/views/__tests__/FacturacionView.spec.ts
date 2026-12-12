import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { abrirFacturacion, datosDeFacturacion, desmontar, textosDeAcciones } from '@/__tests__/apoyo/montarFacturacion'
import { reiniciarSupabaseFalso, responderTabla } from '@/__tests__/apoyo/supabaseFalso'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeFacturacion()
})
afterEach(desmontar)

const filas = (w: VueWrapper): string[] => w.findAll('tbody tr').map((f) => f.text())

describe('Facturación: sin acciones de alta; solo se marca el pago', () => {
  it.each(['finanzas', 'gerencia', 'admin'])('el rol %s no ve "Nueva factura"', async (rol) => {
    const { w } = await abrirFacturacion('/facturacion', [rol])
    expect(textosDeAcciones()).not.toContain('Nueva factura')
    expect(w.text()).not.toContain('Nueva factura')
    expect(w.text()).toContain('Las facturas llegan por la carga de QuickBooks; solo se puede marcar si están pagadas.')
  })
})

describe('Facturación: listado (CP-01.5.1 a CP-01.5.4)', () => {
  it('muestra el año actual con sus columnas, sin estado ni costos, y el pie con el total', async () => {
    const { w } = await abrirFacturacion('/facturacion', ['finanzas'])
    const encabezados = w.findAll('thead th').map((t) => t.text())
    expect(encabezados).toEqual(['', 'Factura', 'Fecha', 'Cliente', 'Segmento', 'Origen', 'Líneas', 'Total', 'Pago'])
    expect(filas(w)).toHaveLength(4)
    expect(w.text()).toContain('4 facturas · 2 pendientes de pago · 2 pagadas')
    const pie = w.find('tfoot').text()
    expect(pie).toContain('Total')
    expect(pie).toContain('$5,000.00')
  })

  it('gerencia ve las mismas columnas sin la de selección', async () => {
    const { w } = await abrirFacturacion('/facturacion', ['gerencia'])
    expect(w.findAll('thead th').map((t) => t.text())).toEqual(['Factura', 'Fecha', 'Cliente', 'Segmento', 'Origen', 'Líneas', 'Total', 'Pago'])
    expect(w.find('tfoot').text()).toContain('$5,000.00')
  })

  it('la búsqueda sin tildes ni mayúsculas filtra y recalcula el pie', async () => {
    const { w } = await abrirFacturacion('/facturacion', ['finanzas'])
    await w.find('input[type=search]').setValue('BRICKELL')
    expect(filas(w)).toHaveLength(4)
    await w.find('input[type=search]').setValue('soporte')
    expect(filas(w)).toHaveLength(1)
    expect(w.find('tfoot').text()).toContain('$2,000.00')
  })

  it('sin coincidencias muestra el vacío con su sugerencia', async () => {
    const { w } = await abrirFacturacion('/facturacion', ['finanzas'])
    await w.find('input[type=search]').setValue('zzzz')
    expect(w.text()).toContain('No hay facturas con estos filtros')
  })

  it('pulsar una fila abre el detalle de esa factura', async () => {
    const { w, router } = await abrirFacturacion('/facturacion', ['finanzas'])
    await w.findAll('tbody tr').find((f) => f.text().includes('3889'))!.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.fullPath).toBe('/facturacion/3889')
  })

  it('un error de lectura se muestra traducido', async () => {
    responderTabla('v_facturas_listado', null, { code: '42501' })
    const { w } = await abrirFacturacion('/facturacion', ['finanzas'])
    expect(w.find('.itu-note--error').text()).toBe('No tienes permiso para esta acción.')
  })

  it('?anio=Todos preselecciona el año al montar', async () => {
    const { w } = await abrirFacturacion('/facturacion?anio=Todos', ['finanzas'])
    expect((w.find('.app-fsel select').element as HTMLSelectElement).value).toBe('Todos')
    expect(filas(w)).toHaveLength(4)
  })

  it('un año desconocido en la ruta se ignora', async () => {
    const { w } = await abrirFacturacion('/facturacion?anio=1999', ['finanzas'])
    expect((w.find('.app-fsel select').element as HTMLSelectElement).value).toBe('2026')
    expect(filas(w)).toHaveLength(4)
  })
})
