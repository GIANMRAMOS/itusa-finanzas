import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { Router } from 'vue-router'
import {
  configurarUsuario,
  dispararEventoAuth,
  loginCorrecto,
  loginFallido,
  reiniciarSupabaseFalso,
  responderTabla,
  sesionGuardada,
  supabaseFalso,
} from '@/__tests__/apoyo/supabaseFalso'
import { MENSAJE_NO_HABILITADO } from '@/dominio/errores'
import { useSesionStore } from '../sesion'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

const tablasConsultadas = (): string[] => supabaseFalso.from.mock.calls.map((c) => c[0] as string)

function routerFalso(rutaPublica = false): Router {
  return {
    currentRoute: { value: { meta: { publica: rutaPublica } } },
    replace: vi.fn().mockResolvedValue(undefined),
  } as unknown as Router
}

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  vi.useRealTimers()
})

describe('ingresar', () => {
  it('CP-11.1.1: usuario activo con rol entra y expone nombre, iniciales y roles', async () => {
    loginCorrecto('u-1')
    configurarUsuario({ nombre: 'Ana Pérez', roles: ['analista'] })
    const sesion = useSesionStore()

    expect(await sesion.ingresar('ana@itusa.com', 'clave-larga-123')).toBeNull()

    expect(sesion.autenticado).toBe(true)
    expect(sesion.usuarioId).toBe('u-1')
    expect(sesion.nombre).toBe('Ana Pérez')
    expect(sesion.iniciales).toBe('AP')
    expect(sesion.roles).toEqual(['analista'])
    expect(supabaseFalso.auth.signInWithPassword).toHaveBeenCalledWith({
      email: 'ana@itusa.com',
      password: 'clave-larga-123',
    })
  })

  it('recorta espacios del correo y filtra roles desconocidos que devuelva la BD', async () => {
    loginCorrecto()
    configurarUsuario({ roles: ['aprobador', 'rol_raro'] })
    const sesion = useSesionStore()
    await sesion.ingresar('  ana@itusa.com  ', 'x')
    expect(supabaseFalso.auth.signInWithPassword).toHaveBeenCalledWith({ email: 'ana@itusa.com', password: 'x' })
    expect(sesion.roles).toEqual(['aprobador'])
  })

  it('CP-11.1.2: credenciales inválidas dan mensaje genérico, no entra y no consulta perfiles', async () => {
    loginFallido({ code: 'invalid_credentials', status: 400 })
    const sesion = useSesionStore()

    expect(await sesion.ingresar('ana@itusa.com', 'mala')).toBe('Correo o contraseña incorrectos.')

    expect(sesion.autenticado).toBe(false)
    expect(tablasConsultadas()).not.toContain('perfiles')
  })

  it('CP-11.1.2: correo inexistente y clave errada dan exactamente el mismo mensaje', async () => {
    const sesion = useSesionStore()
    loginFallido({ code: 'invalid_credentials', status: 400 })
    const porClave = await sesion.ingresar('ana@itusa.com', 'mala')
    loginFallido({ code: 'user_not_found', status: 400 })
    const porCorreo = await sesion.ingresar('nadie@itusa.com', 'mala')
    expect(porCorreo).toBe(porClave)
  })

  it('CP-11.1.3: perfil no visible (RLS) cierra la sesión una vez y avisa', async () => {
    loginCorrecto()
    configurarUsuario({ sinPerfil: true, roles: ['analista'] })
    const sesion = useSesionStore()

    expect(await sesion.ingresar('ana@itusa.com', 'x')).toBe(MENSAJE_NO_HABILITADO)

    expect(supabaseFalso.auth.signOut).toHaveBeenCalledTimes(1)
    expect(sesion.autenticado).toBe(false)
    expect(sesion.roles).toEqual([])
  })

  it('CP-11.1.3: perfil con activo = false se trata igual', async () => {
    loginCorrecto()
    configurarUsuario({ activo: false, roles: ['analista'] })
    const sesion = useSesionStore()

    expect(await sesion.ingresar('ana@itusa.com', 'x')).toBe(MENSAJE_NO_HABILITADO)

    expect(supabaseFalso.auth.signOut).toHaveBeenCalledTimes(1)
    expect(sesion.autenticado).toBe(false)
    expect(sesion.nombre).toBe('')
  })

  it('usuario activo sin roles se trata como desactivado', async () => {
    loginCorrecto()
    configurarUsuario({ roles: [] })
    const sesion = useSesionStore()

    expect(await sesion.ingresar('ana@itusa.com', 'x')).toBe(MENSAJE_NO_HABILITADO)

    expect(supabaseFalso.auth.signOut).toHaveBeenCalledTimes(1)
    expect(sesion.autenticado).toBe(false)
  })

  it('usuario cuyos roles son todos desconocidos queda sin roles y se rechaza', async () => {
    loginCorrecto()
    configurarUsuario({ roles: ['rol_raro'] })
    const sesion = useSesionStore()
    expect(await sesion.ingresar('a@b.c', 'x')).toBe(MENSAJE_NO_HABILITADO)
  })

  it.each([
    ['', 'clave'],
    ['   ', 'clave'],
    ['ana@itusa.com', ''],
    ['', ''],
  ])('campos vacíos (%j, %j) no llaman a Supabase', async (correo, clave) => {
    const sesion = useSesionStore()
    expect(await sesion.ingresar(correo, clave)).toBe('Escribe tu correo y tu contraseña.')
    expect(supabaseFalso.auth.signInWithPassword).not.toHaveBeenCalled()
  })

  it('error de red al leer perfiles cierra la sesión y devuelve el mensaje de conexión', async () => {
    loginCorrecto()
    responderTabla('perfiles', null, new TypeError('Failed to fetch'))
    responderTabla('usuario_roles', [{ rol: 'analista' }])
    const sesion = useSesionStore()

    const mensaje = await sesion.ingresar('ana@itusa.com', 'x')

    expect(mensaje).toBe('No se pudo conectar con el servidor. Revisa tu conexión.')
    expect(supabaseFalso.auth.signOut).toHaveBeenCalledTimes(1)
    expect(sesion.autenticado).toBe(false)
  })

  it('error de PostgREST al leer roles se traduce al español', async () => {
    loginCorrecto()
    responderTabla('perfiles', { nombre: 'Ana', activo: true })
    responderTabla('usuario_roles', null, { code: '42501', message: 'permission denied' })
    const sesion = useSesionStore()
    expect(await sesion.ingresar('a@b.c', 'x')).toBe('No tienes permiso para esta acción.')
    expect(sesion.autenticado).toBe(false)
  })

  it('rechazo del servicio de auth por límite de intentos', async () => {
    loginFallido({ code: 'over_request_rate_limit', status: 429 })
    const sesion = useSesionStore()
    expect(await sesion.ingresar('a@b.c', 'x')).toMatch(/Demasiados intentos/)
  })
})

describe('salir (CP-11.1.4)', () => {
  it('llama a signOut y limpia usuario, nombre y roles', async () => {
    loginCorrecto()
    configurarUsuario({ nombre: 'Ana Pérez', roles: ['analista', 'aprobador'] })
    const sesion = useSesionStore()
    await sesion.ingresar('a@b.c', 'x')
    expect(sesion.autenticado).toBe(true)

    await sesion.salir()

    expect(supabaseFalso.auth.signOut).toHaveBeenCalledTimes(1)
    expect(sesion.usuarioId).toBeNull()
    expect(sesion.nombre).toBe('')
    expect(sesion.roles).toEqual([])
    expect(sesion.autenticado).toBe(false)
  })

  it('limpia el estado local aunque signOut falle por red', async () => {
    loginCorrecto()
    configurarUsuario({})
    const sesion = useSesionStore()
    await sesion.ingresar('a@b.c', 'x')
    supabaseFalso.auth.signOut.mockRejectedValue(new TypeError('Failed to fetch'))

    await expect(sesion.salir()).resolves.toBeUndefined()

    expect(sesion.autenticado).toBe(false)
  })
})

describe('inicializar', () => {
  it('es idempotente: dos llamadas seguidas consultan getSession una sola vez', async () => {
    const sesion = useSesionStore()
    await Promise.all([sesion.inicializar(), sesion.inicializar()])
    await sesion.inicializar()
    expect(supabaseFalso.auth.getSession).toHaveBeenCalledTimes(1)
    expect(sesion.estado).toBe('lista')
  })

  it('sin sesión guardada queda lista y no autenticada', async () => {
    const sesion = useSesionStore()
    await sesion.inicializar()
    expect(sesion.autenticado).toBe(false)
    expect(tablasConsultadas()).toEqual([])
  })

  it('con sesión guardada de un usuario habilitado restaura nombre y roles', async () => {
    sesionGuardada('u-7')
    configurarUsuario({ nombre: 'Luis Gómez', roles: ['gerencia'] })
    const sesion = useSesionStore()
    await sesion.inicializar()
    expect(sesion.usuarioId).toBe('u-7')
    expect(sesion.nombre).toBe('Luis Gómez')
    expect(sesion.roles).toEqual(['gerencia'])
  })

  it('con sesión guardada de un usuario ahora inactivo cierra la sesión y deja el aviso', async () => {
    sesionGuardada()
    configurarUsuario({ sinPerfil: true })
    const sesion = useSesionStore()

    await sesion.inicializar()

    expect(supabaseFalso.auth.signOut).toHaveBeenCalledTimes(1)
    expect(sesion.autenticado).toBe(false)
    expect(sesion.aviso).toBe(MENSAJE_NO_HABILITADO)
    expect(sesion.estado).toBe('lista')
  })

  it('si getSession falla igual queda lista (no se queda cargando)', async () => {
    supabaseFalso.auth.getSession.mockRejectedValue(new TypeError('Failed to fetch'))
    const sesion = useSesionStore()
    await sesion.inicializar()
    expect(sesion.estado).toBe('lista')
    expect(sesion.autenticado).toBe(false)
  })
})

describe('aviso', () => {
  it('consumirAviso lo devuelve una vez y luego null', async () => {
    sesionGuardada()
    configurarUsuario({ activo: false })
    const sesion = useSesionStore()
    await sesion.inicializar()
    expect(sesion.consumirAviso()).toBe(MENSAJE_NO_HABILITADO)
    expect(sesion.consumirAviso()).toBeNull()
  })

  it('limpiar no borra el aviso', async () => {
    sesionGuardada()
    configurarUsuario({ activo: false })
    const sesion = useSesionStore()
    await sesion.inicializar()
    sesion.limpiar()
    expect(sesion.aviso).toBe(MENSAJE_NO_HABILITADO)
  })
})

describe('permisos derivados del store', () => {
  it('puede y tieneRol reflejan los roles cargados', async () => {
    loginCorrecto()
    configurarUsuario({ roles: ['analista', 'aprobador'] })
    const sesion = useSesionStore()
    await sesion.ingresar('a@b.c', 'x')
    expect(sesion.tieneRol('aprobador')).toBe(true)
    expect(sesion.tieneRol('admin')).toBe(false)
    expect(sesion.puede('egreso.aprobar')).toBe(true)
    expect(sesion.puede('mes.reabrir')).toBe(false)
  })
})

describe('escucharCambios', () => {
  it('SIGNED_OUT limpia el store y manda a ingresar si la ruta es privada', async () => {
    loginCorrecto()
    configurarUsuario({})
    const sesion = useSesionStore()
    await sesion.ingresar('a@b.c', 'x')
    const router = routerFalso(false)
    sesion.escucharCambios(router)

    dispararEventoAuth('SIGNED_OUT', null)

    expect(sesion.autenticado).toBe(false)
    expect(router.replace).toHaveBeenCalledWith({ name: 'ingresar' })
  })

  it('SIGNED_OUT en una ruta pública no redirige', () => {
    const sesion = useSesionStore()
    const router = routerFalso(true)
    sesion.escucharCambios(router)
    dispararEventoAuth('SIGNED_OUT', null)
    expect(router.replace).not.toHaveBeenCalled()
  })

  it('TOKEN_REFRESHED con el perfil ya inexistente fuerza el cierre y redirige', async () => {
    vi.useFakeTimers()
    loginCorrecto('u-1')
    configurarUsuario({})
    const sesion = useSesionStore()
    await sesion.ingresar('a@b.c', 'x')
    const router = routerFalso()
    sesion.escucharCambios(router)
    configurarUsuario({ sinPerfil: true })

    dispararEventoAuth('TOKEN_REFRESHED', 'u-1')
    await vi.runAllTimersAsync()

    expect(supabaseFalso.auth.signOut).toHaveBeenCalledTimes(1)
    expect(sesion.autenticado).toBe(false)
    expect(sesion.aviso).toBe(MENSAJE_NO_HABILITADO)
    expect(router.replace).toHaveBeenCalledWith({ name: 'ingresar' })
  })

  it('TOKEN_REFRESHED con el usuario habilitado no redirige y refresca los roles', async () => {
    vi.useFakeTimers()
    loginCorrecto('u-1')
    configurarUsuario({ roles: ['analista'] })
    const sesion = useSesionStore()
    await sesion.ingresar('a@b.c', 'x')
    const router = routerFalso()
    sesion.escucharCambios(router)
    configurarUsuario({ roles: ['analista', 'cierre'] })

    dispararEventoAuth('TOKEN_REFRESHED', 'u-1')
    await vi.runAllTimersAsync()

    expect(router.replace).not.toHaveBeenCalled()
    expect(sesion.roles).toEqual(['analista', 'cierre'])
  })

  it('SIGNED_IN del mismo usuario ya cargado no vuelve a consultar la BD', async () => {
    vi.useFakeTimers()
    loginCorrecto('u-1')
    configurarUsuario({})
    const sesion = useSesionStore()
    await sesion.ingresar('a@b.c', 'x')
    const router = routerFalso()
    sesion.escucharCambios(router)
    supabaseFalso.from.mockClear()

    dispararEventoAuth('SIGNED_IN', 'u-1')
    await vi.runAllTimersAsync()

    expect(supabaseFalso.from).not.toHaveBeenCalled()
  })

  it('SIGNED_IN de otro usuario (otra pestaña) verifica al nuevo usuario', async () => {
    vi.useFakeTimers()
    configurarUsuario({ nombre: 'Otra Persona', roles: ['gerencia'] })
    const sesion = useSesionStore()
    const router = routerFalso()
    sesion.escucharCambios(router)

    dispararEventoAuth('SIGNED_IN', 'u-9')
    await vi.runAllTimersAsync()

    expect(sesion.usuarioId).toBe('u-9')
    expect(sesion.nombre).toBe('Otra Persona')
  })

  it('el trabajo del callback se difiere: nada se consulta dentro del callback síncrono', () => {
    vi.useFakeTimers()
    const sesion = useSesionStore()
    sesion.escucharCambios(routerFalso())
    dispararEventoAuth('TOKEN_REFRESHED', 'u-1')
    expect(supabaseFalso.from).not.toHaveBeenCalled()
  })

  it('eventos desconocidos (OTRO) se ignoran', async () => {
    vi.useFakeTimers()
    const sesion = useSesionStore()
    const router = routerFalso()
    sesion.escucharCambios(router)
    dispararEventoAuth('PASSWORD_RECOVERY', 'u-1')
    await vi.runAllTimersAsync()
    expect(supabaseFalso.from).not.toHaveBeenCalled()
    expect(router.replace).not.toHaveBeenCalled()
  })
})
