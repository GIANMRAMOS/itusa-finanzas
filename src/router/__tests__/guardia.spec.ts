import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { Router } from 'vue-router'
import { crearRouterDePrueba } from '@/__tests__/apoyo/enrutadorFalso'
import {
  configurarUsuario,
  reiniciarSupabaseFalso,
  sesionGuardada,
  signOutLimpiaSesion,
} from '@/__tests__/apoyo/supabaseFalso'
import { MENSAJE_NO_HABILITADO } from '@/dominio/errores'
import { useSesionStore } from '@/stores/sesion'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

let router: Router

/** Deja una sesión guardada con esos roles y crea el router con las rutas reales. */
function conSesion(roles: string[]): void {
  sesionGuardada('u-1')
  configurarUsuario({ roles })
}

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  router = crearRouterDePrueba()
})

describe('guardia sin sesión', () => {
  it('CP-11.1.4: una URL interna pide iniciar sesión y recuerda la ruta de regreso', async () => {
    await router.push('/egresos')
    expect(router.currentRoute.value.name).toBe('ingresar')
    expect(router.currentRoute.value.query.redirect).toBe('/egresos')
  })

  it('conserva query y ruta anidada en la ruta de regreso', async () => {
    await router.push('/reportes/ventas?mes=2026-09')
    expect(router.currentRoute.value.query.redirect).toBe('/reportes/ventas?mes=2026-09')
  })

  it('la raíz va a /ingresar sin redirect', async () => {
    await router.push('/')
    expect(router.currentRoute.value.name).toBe('ingresar')
    expect(router.currentRoute.value.query.redirect).toBeUndefined()
  })

  it('/ingresar se permite', async () => {
    await router.push('/ingresar')
    expect(router.currentRoute.value.fullPath).toBe('/ingresar')
  })

  it('una ruta inexistente también exige ingresar (no filtra qué existe)', async () => {
    await router.push('/no-existe')
    expect(router.currentRoute.value.name).toBe('ingresar')
  })
})

describe('guardia con sesión', () => {
  it('analista entra a una ruta sin roles requeridos', async () => {
    conSesion(['analista'])
    await router.push('/egresos')
    expect(router.currentRoute.value.name).toBe('egresos')
  })

  it('con sesión, /ingresar redirige a la ruta de regreso', async () => {
    conSesion(['analista'])
    await router.push('/ingresar?redirect=/egresos')
    expect(router.currentRoute.value.fullPath).toBe('/egresos')
  })

  it('con sesión, /ingresar sin redirect va a Inicio', async () => {
    conSesion(['analista'])
    await router.push('/ingresar')
    expect(router.currentRoute.value.name).toBe('inicio')
  })

  it.each(['//evil.com', 'https://evil.com', '/\\evil.com'])(
    'ruta de regreso externa %s se rechaza y va a Inicio',
    async (redirect) => {
      conSesion(['analista'])
      await router.push({ name: 'ingresar', query: { redirect } })
      expect(router.currentRoute.value.fullPath).toBe('/')
    },
  )

  it('CP-11.3.1: gerencia no entra a /facturacion/nueva (se evalúa la ruta hija)', async () => {
    conSesion(['gerencia'])
    await router.push('/facturacion/nueva')
    expect(router.currentRoute.value.name).toBe('sin-permiso')
  })

  it('gerencia sí ve /facturacion (el listado)', async () => {
    conSesion(['gerencia'])
    await router.push('/facturacion')
    expect(router.currentRoute.value.name).toBe('facturacion')
  })

  it('analista entra a /facturacion/nueva', async () => {
    conSesion(['analista'])
    await router.push('/facturacion/nueva')
    expect(router.currentRoute.value.name).toBe('facturacion-nueva')
  })

  it('analista + admin puede entrar a la ruta de analista (varios roles)', async () => {
    conSesion(['admin', 'analista'])
    await router.push('/facturacion/nueva')
    expect(router.currentRoute.value.name).toBe('facturacion-nueva')
  })

  it('analista no entra a /admin/usuarios', async () => {
    conSesion(['analista'])
    await router.push('/admin/usuarios')
    expect(router.currentRoute.value.name).toBe('sin-permiso')
  })

  it('admin entra a /admin/usuarios', async () => {
    conSesion(['admin'])
    await router.push('/admin/usuarios')
    expect(router.currentRoute.value.name).toBe('usuarios')
  })

  it('/sin-permiso es accesible con sesión', async () => {
    conSesion(['gerencia'])
    await router.push('/sin-permiso')
    expect(router.currentRoute.value.name).toBe('sin-permiso')
  })
})

describe('guardia con usuario no habilitado', () => {
  it('sesión persistida de un usuario desactivado: cualquier ruta interna termina en /ingresar con aviso', async () => {
    sesionGuardada('u-1')
    configurarUsuario({ sinPerfil: true })

    await router.push('/egresos')

    expect(router.currentRoute.value.name).toBe('ingresar')
    expect(useSesionStore().consumirAviso()).toBe(MENSAJE_NO_HABILITADO)
  })

  it('usuario sin roles termina en /ingresar', async () => {
    sesionGuardada('u-1')
    configurarUsuario({ roles: [] })
    await router.push('/')
    expect(router.currentRoute.value.name).toBe('ingresar')
  })
})

describe('guardia tras cerrar sesión', () => {
  it('CP-11.1.4: después de salir, una URL interna vuelve a /ingresar con ruta de regreso', async () => {
    signOutLimpiaSesion()
    conSesion(['analista'])
    await router.push('/egresos')
    expect(router.currentRoute.value.name).toBe('egresos')

    await useSesionStore().salir()
    await router.push('/bitacora')

    expect(router.currentRoute.value.name).toBe('ingresar')
    expect(router.currentRoute.value.query.redirect).toBe('/bitacora')
  })
})

describe('guardia de los paneles de maestros', () => {
  it('/maestros/clientes/nuevo con rol gerencia va a sin-permiso', async () => {
    conSesion(['gerencia'])
    await router.push('/maestros/clientes/nuevo')
    expect(router.currentRoute.value.name).toBe('sin-permiso')
  })

  it('/maestros/clientes/nuevo con rol maestros se permite', async () => {
    conSesion(['maestros'])
    await router.push('/maestros/clientes/nuevo')
    expect(router.currentRoute.value.name).toBe('clientes-nuevo')
  })

  it('/maestros/clientes/7/editar con rol analista va a sin-permiso', async () => {
    conSesion(['analista'])
    await router.push('/maestros/clientes/7/editar')
    expect(router.currentRoute.value.name).toBe('sin-permiso')
  })

  it('el detalle de un servicio con rol analista se permite (solo lectura)', async () => {
    conSesion(['analista'])
    await router.push('/maestros/servicios/MI:MS:LA')
    expect(router.currentRoute.value.name).toBe('servicios-detalle')
    expect(router.currentRoute.value.params.codigo).toBe('MI:MS:LA')
  })
})
