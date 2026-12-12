import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { Router } from 'vue-router'
import App from '@/App.vue'
import { crearRouterDePrueba } from '@/__tests__/apoyo/enrutadorFalso'
import { datosDeFacturacion } from '@/__tests__/apoyo/montarFacturacion'
import {
  configurarUsuario,
  reiniciarSupabaseFalso,
  sesionGuardada,
  signOutLimpiaSesion,
  supabaseFalso,
} from '@/__tests__/apoyo/supabaseFalso'
import InicioView from '@/views/InicioView.vue'
import FacturaDetallePanel from '@/views/facturacion/FacturaDetallePanel.vue'
import { useSesionStore } from '@/stores/sesion'
import AppShell from '../AppShell.vue'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

let router: Router
let wrapper: VueWrapper | null = null

async function montar(ruta: string, roles: string[], nombre = 'Ana Pérez'): Promise<VueWrapper> {
  sesionGuardada('u-1')
  configurarUsuario({ nombre, roles })
  router = crearRouterDePrueba({ __shell: AppShell, inicio: InicioView, 'facturacion-detalle': FacturaDetallePanel })
  await router.push(ruta)
  await router.isReady()
  wrapper = mount(App, { global: { plugins: [router] }, attachTo: document.body })
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  // El panel de nueva factura carga estas tablas al montarse.
  datosDeFacturacion()
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ''
})

describe('barra superior (CP-11.1.1, Esc. 1)', () => {
  it('muestra el nombre y las iniciales del usuario, no "Tú"', async () => {
    const w = await montar('/', ['finanzas'], 'Ana Pérez')
    const barra = w.get('header.itu-topbar')
    expect(barra.get('.app-usuario').text()).toBe('Ana Pérez')
    expect(barra.get('.itu-avatar').text()).toBe('AP')
    expect(barra.get('.itu-avatar').attributes('aria-label')).toBe('Usuario: Ana Pérez')
    expect(barra.text()).not.toMatch(/\bT[úu]\b/i)
  })

  it('muestra la sección actual', async () => {
    const w = await montar('/maestros/clientes', ['admin'])
    expect(w.get('.itu-topbar__module').text()).toBe('Maestros')
  })

  it('Inicio se muestra dentro del shell con su título', async () => {
    const w = await montar('/', ['finanzas'], 'Ana Pérez')
    expect(w.get('h1').text()).toBe('Qué hay que hacer hoy')
  })
})

describe('menú lateral', () => {
  const etiquetas = (w: VueWrapper): string[] => w.findAll('.itu-navitem').map((b) => b.text())

  it('para un usuario sin admin: 3 secciones y 17 ítems, sin Usuarios', async () => {
    const w = await montar('/', ['finanzas'])
    expect(w.findAll('.itu-sidenav__section').map((s) => s.text())).toEqual(['Operación', 'Maestros', 'Control'])
    expect(etiquetas(w)).toEqual([
      'Inicio', 'Facturación', 'Egresos', 'Horas y tickets', 'Carga masiva',
      'Clientes', 'Servicios', 'Contratos', 'Proyectos', 'Personal', 'Categorías de gasto', 'Proveedores', 'Parámetros',
      'Cierre de periodo', 'Reportes', 'Bitácora', 'Ayuda',
    ])
    expect(etiquetas(w)).not.toContain('Usuarios')
  })

  it.each(['finanzas', 'operaciones', 'gerencia'])('el rol %s no ve Usuarios', async (rol) => {
    const w = await montar('/', [rol])
    expect(etiquetas(w)).toHaveLength(17)
    expect(etiquetas(w)).not.toContain('Usuarios')
  })

  it('consulta solo ve Inicio, Horas y tickets, Reportes y Ayuda', async () => {
    const w = await montar('/', ['consulta'])
    expect(etiquetas(w)).toEqual(['Inicio', 'Horas y tickets', 'Reportes', 'Ayuda'])
  })

  it('con admin: 18 ítems y Usuarios al final de Control', async () => {
    const w = await montar('/', ['admin'])
    expect(etiquetas(w)).toHaveLength(18)
    expect(etiquetas(w).at(-1)).toBe('Usuarios')
  })

  it('el ítem de la ruta actual queda marcado como página actual', async () => {
    const w = await montar('/egresos', ['finanzas'])
    const activos = w.findAll('.itu-navitem--on')
    expect(activos.map((a) => a.text())).toEqual(['Egresos'])
    expect(activos[0]?.attributes('aria-current')).toBe('page')
  })

  it('Inicio solo se marca en la ruta exacta', async () => {
    const w = await montar('/bitacora', ['finanzas'])
    expect(w.findAll('.itu-navitem--on').map((a) => a.text())).toEqual(['Bitácora'])
  })

  it('en el detalle de una factura, Facturación queda activa', async () => {
    const w = await montar('/facturacion/3884', ['finanzas'])
    expect(w.findAll('.itu-navitem--on').map((a) => a.text())).toEqual(['Facturación'])
  })

  it('el pie muestra las etiquetas de los roles del usuario', async () => {
    const w = await montar('/', ['finanzas'])
    expect(w.get('.app-side-foot').text()).toBe('Finanzas')
  })

  it('pulsar un ítem navega a su ruta', async () => {
    const w = await montar('/', ['finanzas'])
    const item = w.findAll('.itu-navitem').find((b) => b.text() === 'Egresos')
    await item?.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('egresos')
  })
})

describe('menú hamburguesa', () => {
  it('☰ alterna nav-open y aria-expanded', async () => {
    const w = await montar('/', ['finanzas'])
    const burger = w.get('.app-burger')
    expect(w.get('#app').classes()).not.toContain('nav-open')
    expect(burger.attributes('aria-expanded')).toBe('false')

    await burger.trigger('click')
    expect(w.get('#app').classes()).toContain('nav-open')
    expect(burger.attributes('aria-expanded')).toBe('true')
    expect(burger.attributes('aria-label')).toBe('Cerrar menú')

    await burger.trigger('click')
    expect(w.get('#app').classes()).not.toContain('nav-open')
  })

  it('Esc cierra el menú', async () => {
    const w = await montar('/', ['finanzas'])
    await w.get('.app-burger').trigger('click')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()
    expect(w.get('#app').classes()).not.toContain('nav-open')
  })

  it('otra tecla no lo cierra', async () => {
    const w = await montar('/', ['finanzas'])
    await w.get('.app-burger').trigger('click')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }))
    await flushPromises()
    expect(w.get('#app').classes()).toContain('nav-open')
  })

  it('tocar el fondo (scrim) lo cierra', async () => {
    const w = await montar('/', ['finanzas'])
    await w.get('.app-burger').trigger('click')
    await w.get('.app-navscrim').trigger('click')
    expect(w.get('#app').classes()).not.toContain('nav-open')
    expect(w.find('.app-navscrim').exists()).toBe(false)
  })

  it('navegar lo cierra', async () => {
    const w = await montar('/', ['finanzas'])
    await w.get('.app-burger').trigger('click')
    await router.push('/egresos')
    await flushPromises()
    expect(w.get('#app').classes()).not.toContain('nav-open')
  })

  it('al desmontar quita el listener de Esc', async () => {
    const quitar = vi.spyOn(document, 'removeEventListener')
    const w = await montar('/', ['finanzas'])
    w.unmount()
    wrapper = null
    expect(quitar).toHaveBeenCalledWith('keydown', expect.any(Function))
  })
})

describe('cerrar sesión (CP-11.1.4)', () => {
  it('llama a salir, limpia la sesión y navega a /ingresar', async () => {
    signOutLimpiaSesion()
    const w = await montar('/egresos', ['finanzas'])
    const sesion = useSesionStore()
    const salir = vi.spyOn(sesion, 'salir')

    const boton = w.findAll('button').find((b) => b.text() === 'Cerrar sesión')
    await boton?.trigger('click')
    await flushPromises()

    expect(salir).toHaveBeenCalledTimes(1)
    expect(supabaseFalso.auth.signOut).toHaveBeenCalledTimes(1)
    expect(sesion.autenticado).toBe(false)
    expect(router.currentRoute.value.name).toBe('ingresar')
  })
})

// jsdom no tiene la propiedad `inert`, así que Vue la escribe como atributo ("false" cuando no aplica).
// Un navegador real la asigna como propiedad booleana; aquí se interpreta el valor del atributo.
const esInerte = (el: Element | null): boolean => !!el && el.hasAttribute('inert') && el.getAttribute('inert') !== 'false'
const hayInerte = (): boolean => [...document.querySelectorAll('[inert]')].some(esInerte)

describe('panel lateral e inert', () => {
  it('con un panel abierto, la barra y el cuerpo quedan inert pero el panel no', async () => {
    await montar('/facturacion/3884', ['finanzas'])
    expect(esInerte(document.querySelector('header.itu-topbar'))).toBe(true)
    expect(esInerte(document.querySelector('.itu-app__body'))).toBe(true)

    const panel = document.querySelector('#paneles .app-drawer')
    expect(panel).not.toBeNull()
    expect([...document.querySelectorAll('[inert]')].some((el) => esInerte(el) && el.contains(panel))).toBe(false)
    expect(panel?.getAttribute('aria-label')).toContain('3884')
  })

  it('carga directa (F5) en la URL del panel: el panel se renderiza y recibe el foco', async () => {
    const aviso = vi.spyOn(console, 'warn')
    await montar('/facturacion/3884', ['finanzas'])
    const panel = document.querySelector('#paneles .app-drawer')
    expect(panel).not.toBeNull()
    expect(document.activeElement).toBe(panel)
    expect(aviso.mock.calls.flat().join(' ')).not.toContain('Teleport target')
  })

  it('abrir el panel desde el listado también funciona y el fondo queda inert', async () => {
    await montar('/facturacion', ['finanzas'])
    await router.push('/facturacion/3884')
    await flushPromises()
    expect(document.querySelector('#paneles .app-drawer')).not.toBeNull()
    expect(esInerte(document.querySelector('.itu-app__body'))).toBe(true)
  })

  it('sin panel, nada queda inert', async () => {
    await montar('/facturacion', ['finanzas'])
    expect(hayInerte()).toBe(false)
    expect(document.querySelector('#paneles .app-drawer')).toBeNull()
  })

  it('cerrar el panel con Esc vuelve al listado y quita el inert', async () => {
    await montar('/facturacion/3884', ['finanzas'])
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('facturacion')
    expect(hayInerte()).toBe(false)
  })
})

describe('un solo #app a la vez', () => {
  it('el shell renderiza un único elemento con id app', async () => {
    await montar('/', ['finanzas'])
    expect(document.querySelectorAll('#app')).toHaveLength(1)
  })
})
