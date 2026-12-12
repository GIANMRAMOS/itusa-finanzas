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
  it('finanzas entra a una ruta sin roles requeridos', async () => {
    conSesion(['finanzas'])
    await router.push('/egresos')
    expect(router.currentRoute.value.name).toBe('egresos')
  })

  it('con sesión, /ingresar redirige a la ruta de regreso', async () => {
    conSesion(['finanzas'])
    await router.push('/ingresar?redirect=/egresos')
    expect(router.currentRoute.value.fullPath).toBe('/egresos')
  })

  it('con sesión, /ingresar sin redirect va a Inicio', async () => {
    conSesion(['finanzas'])
    await router.push('/ingresar')
    expect(router.currentRoute.value.name).toBe('inicio')
  })

  it.each(['//evil.com', 'https://evil.com', '/\\evil.com'])(
    'ruta de regreso externa %s se rechaza y va a Inicio',
    async (redirect) => {
      conSesion(['finanzas'])
      await router.push({ name: 'ingresar', query: { redirect } })
      expect(router.currentRoute.value.fullPath).toBe('/')
    },
  )

  it('CP-11.3.1: gerencia no entra a /egresos/nuevo (se evalúa la ruta hija)', async () => {
    conSesion(['gerencia'])
    await router.push('/egresos/nuevo')
    expect(router.currentRoute.value.name).toBe('sin-permiso')
  })

  it('gerencia sí ve /facturacion (el listado)', async () => {
    conSesion(['gerencia'])
    await router.push('/facturacion')
    expect(router.currentRoute.value.name).toBe('facturacion')
  })

  it('finanzas entra a /egresos/nuevo', async () => {
    conSesion(['finanzas'])
    await router.push('/egresos/nuevo')
    expect(router.currentRoute.value.name).toBe('egresos-nuevo')
  })

  it('admin + finanzas puede entrar a la ruta de finanzas (varios roles)', async () => {
    conSesion(['admin', 'finanzas'])
    await router.push('/egresos/nuevo')
    expect(router.currentRoute.value.name).toBe('egresos-nuevo')
  })

  it('finanzas no entra a /admin/usuarios', async () => {
    conSesion(['finanzas'])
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
    conSesion(['finanzas'])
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

  it('/maestros/clientes/nuevo con rol admin se permite', async () => {
    conSesion(['admin'])
    await router.push('/maestros/clientes/nuevo')
    expect(router.currentRoute.value.name).toBe('clientes-nuevo')
  })

  it('/maestros/clientes/7/editar con rol finanzas va a sin-permiso', async () => {
    conSesion(['finanzas'])
    await router.push('/maestros/clientes/7/editar')
    expect(router.currentRoute.value.name).toBe('sin-permiso')
  })

  it('el detalle de un servicio con rol finanzas se permite (solo lectura)', async () => {
    conSesion(['finanzas'])
    await router.push('/maestros/servicios/MI:MS:LA')
    expect(router.currentRoute.value.name).toBe('servicios-detalle')
    expect(router.currentRoute.value.params.codigo).toBe('MI:MS:LA')
  })
})

describe('guardia por rol: consulta y operaciones (X9)', () => {
  it.each(['/', '/horas', '/reportes', '/ayuda'])('consulta entra a %s', async (ruta) => {
    conSesion(['consulta'])
    await router.push(ruta)
    expect(router.currentRoute.value.name).not.toBe('sin-permiso')
  })

  it.each(['/facturacion', '/egresos', '/carga', '/maestros/clientes', '/maestros/parametros', '/cierre', '/bitacora'])(
    'consulta es enviado a sin-permiso en %s',
    async (ruta) => {
      conSesion(['consulta'])
      await router.push(ruta)
      expect(router.currentRoute.value.name).toBe('sin-permiso')
    },
  )

  it('operaciones entra a /maestros/contratos/nuevo y no a /maestros/clientes/nuevo', async () => {
    conSesion(['operaciones'])
    await router.push('/maestros/contratos/nuevo')
    expect(router.currentRoute.value.name).toBe('contratos-nuevo')
    await router.push('/maestros/clientes/nuevo')
    expect(router.currentRoute.value.name).toBe('sin-permiso')
  })

  it('finanzas entra a /maestros/personal/nuevo; gerencia no', async () => {
    conSesion(['finanzas'])
    await router.push('/maestros/personal/nuevo')
    expect(router.currentRoute.value.name).toBe('personal-nuevo')
    setActivePinia(createPinia())
    reiniciarSupabaseFalso()
    router = crearRouterDePrueba()
    conSesion(['gerencia'])
    await router.push('/maestros/personal/nuevo')
    expect(router.currentRoute.value.name).toBe('sin-permiso')
  })
})

describe('guardia: rutas retiradas (X1, X4)', () => {
  const retiradas = ['facturacion-nueva', 'facturacion-editar', 'horas-nuevo']

  it.each(['admin', 'finanzas', 'operaciones', 'gerencia'])(
    '%s no llega a /facturacion/:id/editar ni a /horas/nuevo: caen en no-encontrada',
    async (rol) => {
      conSesion([rol])
      for (const ruta of ['/facturacion/12/editar', '/horas/nuevo']) {
        await router.push(ruta)
        expect(router.currentRoute.value.name, ruta).toBe('no-encontrada')
      }
    },
  )

  it('/facturacion/nueva solo resuelve al detalle de solo lectura (num = "nueva"), nunca a un formulario', async () => {
    conSesion(['finanzas'])
    await router.push('/facturacion/nueva')
    const actual = router.currentRoute.value
    expect(retiradas).not.toContain(actual.name)
    expect(actual.name).toBe('facturacion-detalle')
    expect(actual.params.num).toBe('nueva')
    expect(actual.meta.panel).toBe(true)
  })

  it('consulta no ve Facturación ni su detalle, ni las rutas retiradas abren algo con sesión consulta', async () => {
    conSesion(['consulta'])
    await router.push('/facturacion/12')
    expect(router.currentRoute.value.name).toBe('sin-permiso')
    await router.push('/facturacion/12/editar')
    expect(retiradas).not.toContain(router.currentRoute.value.name)
    expect(router.currentRoute.value.name).not.toBe('facturacion-detalle')
  })

  it.each(['/egresos/nuevo', '/carga/lotes/3', '/maestros/clientes/1', '/bitacora', '/cierre', '/admin/usuarios'])(
    'consulta es enviado a sin-permiso también en %s',
    async (ruta) => {
      conSesion(['consulta'])
      await router.push(ruta)
      expect(router.currentRoute.value.name).toBe('sin-permiso')
    },
  )
})
