import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { Router } from 'vue-router'
import App from '@/App.vue'
import { crearRouterDePrueba } from '@/__tests__/apoyo/enrutadorFalso'
import {
  configurarUsuario,
  loginCorrecto,
  loginFallido,
  reiniciarSupabaseFalso,
  sesionGuardada,
  supabaseFalso,
} from '@/__tests__/apoyo/supabaseFalso'
import { MENSAJE_NO_HABILITADO } from '@/dominio/errores'
import { useSesionStore } from '@/stores/sesion'
import IngresarView from '../IngresarView.vue'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

let router: Router
let wrapper: VueWrapper | null = null

async function abrirIngreso(ruta = '/ingresar'): Promise<VueWrapper> {
  router = crearRouterDePrueba({ ingresar: IngresarView })
  await router.push(ruta)
  await router.isReady()
  wrapper = mount(App, { global: { plugins: [router] }, attachTo: document.body })
  await flushPromises()
  return wrapper
}

async function enviar(w: VueWrapper, correo: string, clave: string): Promise<void> {
  await w.get('#ingreso-correo').setValue(correo)
  await w.get('#ingreso-clave').setValue(clave)
  await w.get('form').trigger('submit')
  await flushPromises()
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

describe('pantalla de ingreso', () => {
  it('muestra el formulario con etiquetas asociadas y sin enlace de registro', async () => {
    const w = await abrirIngreso()
    expect(w.get('h1').text()).toBe('Ingresar')
    expect(w.get('label[for="ingreso-correo"]').text()).toContain('Correo')
    expect(w.get('label[for="ingreso-clave"]').text()).toContain('Contraseña')
    expect(w.get('#ingreso-correo').attributes('type')).toBe('email')
    expect(w.get('#ingreso-clave').attributes('type')).toBe('password')
    expect(w.text()).not.toMatch(/regist|crear cuenta/i)
    expect(w.find('[role="alert"]').exists()).toBe(false)
  })

  it('CP-11.1.2: credenciales erradas muestran el error genérico y vacían solo la contraseña', async () => {
    loginFallido()
    const w = await abrirIngreso()

    await enviar(w, 'ana@itusa.com', 'mala')

    expect(w.get('[role="alert"]').text()).toBe('Correo o contraseña incorrectos.')
    expect((w.get('#ingreso-clave').element as HTMLInputElement).value).toBe('')
    expect((w.get('#ingreso-correo').element as HTMLInputElement).value).toBe('ana@itusa.com')
    expect(document.activeElement).toBe(w.get('#ingreso-correo').element)
    expect(router.currentRoute.value.name).toBe('ingresar')
  })

  it('CP-11.1.2: el mensaje es el mismo si el correo no existe', async () => {
    const w = await abrirIngreso()
    loginFallido({ code: 'invalid_credentials', status: 400 })
    await enviar(w, 'ana@itusa.com', 'mala')
    const uno = w.get('[role="alert"]').text()
    loginFallido({ code: 'user_not_found', status: 400 })
    await enviar(w, 'nadie@itusa.com', 'mala')
    expect(w.get('[role="alert"]').text()).toBe(uno)
  })

  it('campos vacíos piden correo y contraseña sin llamar a Supabase', async () => {
    const w = await abrirIngreso()
    await w.get('form').trigger('submit')
    await flushPromises()
    expect(w.get('[role="alert"]').text()).toBe('Escribe tu correo y tu contraseña.')
    expect(supabaseFalso.auth.signInWithPassword).not.toHaveBeenCalled()
  })

  it('CP-11.1.1: ingreso correcto sin redirect lleva a Inicio', async () => {
    loginCorrecto()
    configurarUsuario({ roles: ['finanzas'] })
    const w = await abrirIngreso()
    await enviar(w, 'ana@itusa.com', 'clave')
    expect(router.currentRoute.value.name).toBe('inicio')
    expect(useSesionStore().nombre).toBe('Ana Pérez')
  })

  it('CP-11.1.4: ingreso correcto con ?redirect=/egresos aterriza en Egresos', async () => {
    loginCorrecto()
    configurarUsuario({ roles: ['finanzas'] })
    const w = await abrirIngreso('/ingresar?redirect=/egresos')
    await enviar(w, 'ana@itusa.com', 'clave')
    expect(router.currentRoute.value.fullPath).toBe('/egresos')
  })

  it('un redirect externo se ignora y aterriza en Inicio', async () => {
    loginCorrecto()
    configurarUsuario({ roles: ['finanzas'] })
    const w = await abrirIngreso('/ingresar?redirect=//evil.com')
    await enviar(w, 'ana@itusa.com', 'clave')
    expect(router.currentRoute.value.fullPath).toBe('/')
  })

  it('CP-11.1.3: usuario desactivado ve el aviso de no habilitado y no entra', async () => {
    loginCorrecto()
    configurarUsuario({ sinPerfil: true })
    const w = await abrirIngreso()
    await enviar(w, 'ana@itusa.com', 'clave')
    expect(w.get('[role="alert"]').text()).toBe(MENSAJE_NO_HABILITADO)
    expect(router.currentRoute.value.name).toBe('ingresar')
    expect(useSesionStore().autenticado).toBe(false)
  })

  it('un aviso pendiente se muestra al montar y se consume (no reaparece)', async () => {
    sesionGuardada()
    configurarUsuario({ activo: false })
    // Sesión guardada de un usuario inactivo: la guardia cierra y manda a /ingresar con aviso.
    const w = await abrirIngreso('/egresos')
    expect(router.currentRoute.value.name).toBe('ingresar')
    expect(w.get('[role="status"]').text()).toContain(MENSAJE_NO_HABILITADO)
    expect(useSesionStore().aviso).toBeNull()

    w.unmount()
    wrapper = mount(App, { global: { plugins: [router] }, attachTo: document.body })
    await flushPromises()
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
  })

  it('el botón se deshabilita mientras envía y no permite doble envío', async () => {
    let resolver: (v: unknown) => void = () => undefined
    supabaseFalso.auth.signInWithPassword.mockReturnValue(new Promise((r) => (resolver = r)))
    const w = await abrirIngreso()
    await w.get('#ingreso-correo').setValue('ana@itusa.com')
    await w.get('#ingreso-clave').setValue('clave')

    await w.get('form').trigger('submit')
    await w.get('form').trigger('submit')

    const boton = w.get('button[type="submit"]')
    expect(boton.attributes('disabled')).toBeDefined()
    expect(boton.classes()).toContain('itu-btn--loading')
    expect(supabaseFalso.auth.signInWithPassword).toHaveBeenCalledTimes(1)

    resolver({ data: { user: null }, error: { code: 'invalid_credentials', status: 400 } })
    await flushPromises()
    expect(w.get('button[type="submit"]').attributes('disabled')).toBeUndefined()
  })
})
