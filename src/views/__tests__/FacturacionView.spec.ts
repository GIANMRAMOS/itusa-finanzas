import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import App from '@/App.vue'
import { crearRouterDePrueba } from '@/__tests__/apoyo/enrutadorFalso'
import { configurarUsuario, reiniciarSupabaseFalso, sesionGuardada } from '@/__tests__/apoyo/supabaseFalso'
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
