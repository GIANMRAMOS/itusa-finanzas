/*
 * Cliente de Supabase falso para las pruebas: nunca toca la red.
 * Uso en cada spec (el mock se iza, por eso la importación es dinámica):
 *   vi.mock('@/servicios/supabase', async () => ({
 *     supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
 *   }))
 * y en beforeEach: reiniciarSupabaseFalso().
 */
import { vi } from 'vitest'

export interface RespuestaTabla {
  data: unknown
  error: unknown
}

type CallbackAuth = (evento: string, sesion: { user: { id: string } } | null) => void

const respuestas: Record<string, RespuestaTabla> = {}
let callbackAuth: CallbackAuth | null = null

function crearConstructor(tabla: string) {
  const responder = (): Promise<RespuestaTabla> => {
    const respuesta = respuestas[tabla]
    if (!respuesta) return Promise.reject(new Error(`Sin respuesta configurada para la tabla ${tabla}`))
    return Promise.resolve(respuesta)
  }
  const constructor = {
    select: vi.fn(() => constructor),
    eq: vi.fn(() => constructor),
    maybeSingle: vi.fn(responder),
    // Permite hacer `await from(t).select().eq()`.
    then: (alResolver: (r: RespuestaTabla) => unknown, alRechazar?: (e: unknown) => unknown) =>
      responder().then(alResolver, alRechazar),
  }
  return constructor
}

export const supabaseFalso = {
  auth: {
    signInWithPassword: vi.fn(),
    signOut: vi.fn(),
    getSession: vi.fn(),
    onAuthStateChange: vi.fn(),
  },
  from: vi.fn((tabla: string) => crearConstructor(tabla)),
}

/** Deja el falso en estado limpio: sin sesión guardada, signOut ok y sin tablas configuradas. */
export function reiniciarSupabaseFalso(): void {
  for (const clave of Object.keys(respuestas)) delete respuestas[clave]
  callbackAuth = null
  supabaseFalso.auth.signInWithPassword.mockReset()
  supabaseFalso.auth.signOut.mockReset().mockResolvedValue({ error: null })
  supabaseFalso.auth.getSession.mockReset().mockResolvedValue({ data: { session: null } })
  supabaseFalso.auth.onAuthStateChange.mockReset().mockImplementation((cb: CallbackAuth) => {
    callbackAuth = cb
    return { data: { subscription: { unsubscribe: vi.fn() } } }
  })
  supabaseFalso.from.mockReset().mockImplementation((tabla: string) => crearConstructor(tabla))
}

export function responderTabla(tabla: 'perfiles' | 'usuario_roles', data: unknown, error: unknown = null): void {
  respuestas[tabla] = { data, error }
}

/** Configura un usuario con perfil y roles tal como los devolvería la BD. */
export function configurarUsuario(opciones: {
  nombre?: string
  activo?: boolean
  roles?: string[]
  sinPerfil?: boolean
}): void {
  const { nombre = 'Ana Pérez', activo = true, roles = ['analista'], sinPerfil = false } = opciones
  responderTabla('perfiles', sinPerfil ? null : { nombre, activo })
  responderTabla('usuario_roles', roles.map((rol) => ({ rol })))
}

export function loginCorrecto(id = 'u-1'): void {
  supabaseFalso.auth.signInWithPassword.mockResolvedValue({ data: { user: { id } }, error: null })
}

export function loginFallido(error: { code?: string; status?: number } = { code: 'invalid_credentials', status: 400 }): void {
  supabaseFalso.auth.signInWithPassword.mockResolvedValue({ data: { user: null }, error })
}

/** Simula una sesión ya guardada en el navegador. */
export function sesionGuardada(id = 'u-1'): void {
  supabaseFalso.auth.getSession.mockResolvedValue({ data: { session: { user: { id } } } })
}

/** Dispara el callback registrado con onAuthStateChange. */
export function dispararEventoAuth(evento: string, id: string | null): void {
  if (!callbackAuth) throw new Error('Nadie se suscribió a onAuthStateChange')
  callbackAuth(evento, id ? { user: { id } } : null)
}

/** Cierra la sesión remota falsa para que getSession ya no devuelva usuario tras signOut. */
export function signOutLimpiaSesion(): void {
  supabaseFalso.auth.signOut.mockImplementation(async () => {
    supabaseFalso.auth.getSession.mockResolvedValue({ data: { session: null } })
    return { error: null }
  })
}
