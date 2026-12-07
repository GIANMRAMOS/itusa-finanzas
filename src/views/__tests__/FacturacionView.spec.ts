import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import App from '@/App.vue'
import { crearRouterDePrueba } from '@/__tests__/apoyo/enrutadorFalso'
import { abrirFacturacion as abrirListado, datosDeFacturacion, desmontar } from '@/__tests__/apoyo/montarFacturacion'
import { configurarUsuario, reiniciarSupabaseFalso, responderTabla, sesionGuardada } from '@/__tests__/apoyo/supabaseFalso'
import AppShell from '@/components/layout/AppShell.vue'
import FacturacionView from '../facturacion/FacturacionView.vue'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

let wrapper: VueWrapper | null = null

async function abrirFacturacion(roles: string[]): Promise<VueWrapper> {
  sesionGuardada()
  configurarUsuario({ roles })
  const router = crearRouterDePrueba({ __shell: AppShell, facturacion: FacturacionView })
  await router.push('/facturacion')
  await router.isReady()
  wrapper = mount(App, { global: { plugins: [router] }, attachTo: document.body })
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ''
})

const botonNuevaFactura = (w: VueWrapper) => w.findAll('a').find((a) => a.text() === 'Nueva factura')

describe('Facturación: botón "Nueva factura" según rol (HU-11.3 Esc. 1, CP-11.3.1)', () => {
  it('analista lo ve y apunta al panel', async () => {
    const w = await abrirFacturacion(['analista'])
    expect(botonNuevaFactura(w)?.attributes('href')).toBe('/facturacion/nueva')
  })

  it.each(['gerencia', 'aprobador', 'cierre', 'maestros', 'admin'])('el rol %s no lo ve (no se renderiza)', async (rol) => {
    const w = await abrirFacturacion([rol])
    expect(botonNuevaFactura(w)).toBeUndefined()
    expect(w.text()).not.toContain('Nueva factura')
  })

  it('analista + gerencia (varios roles) lo ve', async () => {
    const w = await abrirFacturacion(['gerencia', 'analista'])
    expect(botonNuevaFactura(w)).toBeDefined()
  })
})

describe('Facturación: listado (CP-01.5.1 a CP-01.5.4)', () => {
  beforeEach(() => {
    datosDeFacturacion()
  })
  afterEach(desmontar)

  const filas = (w: VueWrapper): string[] => w.findAll('tbody tr').map((f) => f.text())

  it('muestra el año actual con sus columnas, "—" en el margen de lo no emitido y el pie con lo emitido', async () => {
    const { w } = await abrirListado('/facturacion', ['analista'])
    const encabezados = w.findAll('thead th').map((t) => t.text())
    expect(encabezados).toEqual(['Factura', 'Fecha', 'Cliente', 'Segmento', 'Estado', 'Origen', 'Líneas', 'Total', 'Costo vinculado', 'Margen', 'Margen %'])
    expect(filas(w)).toHaveLength(6)
    const borrador = filas(w).find((f) => f.includes('3890'))!
    expect(borrador).toContain('—')
    expect(w.text()).toContain('6 facturas · 4 emitidas')
    const pie = w.find('tfoot').text()
    expect(pie).toContain('Total emitido')
    expect(pie).toContain('$5,000.00')
    expect(pie).toContain('$1,300.00')
    expect(pie).toContain('$3,700.00')
  })

  it('el chip Emitida y la búsqueda sin tildes ni mayúsculas filtran y recalculan el pie', async () => {
    const { w } = await abrirListado('/facturacion', ['analista'])
    await w.findAll('.itu-chip').find((c) => c.text() === 'Emitida')!.trigger('click')
    expect(filas(w)).toHaveLength(4)
    await w.find('input[type=search]').setValue('BRICKELL')
    expect(filas(w)).toHaveLength(4)
    await w.find('input[type=search]').setValue('soporte')
    expect(filas(w)).toHaveLength(1)
    expect(w.find('tfoot').text()).toContain('$2,000.00')
  })

  it('sin coincidencias muestra el vacío con su sugerencia; el chip Anulada lista las anulaciones', async () => {
    const { w } = await abrirListado('/facturacion', ['analista'])
    await w.find('input[type=search]').setValue('zzzz')
    expect(w.text()).toContain('No hay facturas con estos filtros')
    expect(w.text()).toContain('Prueba con otro año, otro estado o limpia la búsqueda.')
    await w.find('input[type=search]').setValue('')
    await w.findAll('.itu-chip').find((c) => c.text() === 'Anulada')!.trigger('click')
    expect(filas(w)).toHaveLength(1)
    expect(filas(w)[0]).toContain('3880')
  })

  it('pulsar una fila abre el detalle de esa factura', async () => {
    const { w, router } = await abrirListado('/facturacion', ['analista'])
    await w.findAll('tbody tr').find((f) => f.text().includes('3889'))!.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.fullPath).toBe('/facturacion/3889')
  })

  it('un error de lectura se muestra traducido', async () => {
    responderTabla('v_facturas_listado', null, { code: '42501' })
    const { w } = await abrirListado('/facturacion', ['analista'])
    expect(w.find('.itu-note--error').text()).toBe('No tienes permiso para esta acción.')
  })

  it('?chip=Borrador&anio=Todos preselecciona el chip y el año al montar', async () => {
    const { w } = await abrirListado('/facturacion?chip=Borrador&anio=Todos', ['analista'])
    expect(w.findAll('.itu-chip').find((c) => c.text() === 'Borrador')!.classes()).toContain('itu-chip--on')
    expect((w.find('.app-fsel select').element as HTMLSelectElement).value).toBe('Todos')
    expect(filas(w)).toHaveLength(1)
    expect(filas(w)[0]).toContain('3890')
  })

  it('un chip o un año desconocidos en la ruta se ignoran', async () => {
    const { w } = await abrirListado('/facturacion?chip=Otro&anio=1999', ['analista'])
    expect(w.findAll('.itu-chip').find((c) => c.text() === 'Todas')!.classes()).toContain('itu-chip--on')
    expect((w.find('.app-fsel select').element as HTMLSelectElement).value).toBe('2026')
    expect(filas(w)).toHaveLength(6)
  })
})
