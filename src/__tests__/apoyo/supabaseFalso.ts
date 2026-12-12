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
const respuestasRpc: Record<string, RespuestaTabla> = {}
const respuestasEscritura: Record<string, RespuestaTabla> = {}
const escrituras: Record<string, EscrituraRegistrada> = {}
const paginasPorTabla: Record<string, unknown[][]> = {}
let callbackAuth: CallbackAuth | null = null

/** Última escritura (insert o update) hecha contra una tabla, para verificar el payload. */
export interface EscrituraRegistrada {
  tipo: 'insert' | 'update' | 'delete'
  payload: unknown
  filtros: Array<[string, unknown]>
}

function crearConstructor(tabla: string) {
  // Con `range`, una tabla configurada por páginas responde la que corresponde al rango pedido.
  let pagina: number | null = null
  let escribio = false
  const responder = (): Promise<RespuestaTabla> => {
    if (escribio) {
      // Escritura: lo configurado con responderEscritura; si no, el error de la lectura; si no, 1 fila afectada.
      const propiaRespuesta = respuestasEscritura[tabla]
      if (propiaRespuesta) return Promise.resolve(propiaRespuesta)
      const lectura = respuestas[tabla]
      if (lectura && lectura.error) return Promise.resolve(lectura)
      return Promise.resolve({ data: [{ id: 1 }], error: null })
    }
    const paginas = paginasPorTabla[tabla]
    if (paginas && pagina !== null) return Promise.resolve({ data: paginas[pagina] ?? [], error: null })
    const respuesta = respuestas[tabla]
    if (!respuesta) return Promise.reject(new Error(`Sin respuesta configurada para la tabla ${tabla}`))
    return Promise.resolve(respuesta)
  }
  // Los filtros se anotan solo en la escritura de ESTE constructor (una lectura posterior no los mezcla).
  let propia: EscrituraRegistrada | undefined
  const registrar = (tipo: 'insert' | 'update' | 'delete', payload: unknown) => {
    propia = { tipo, payload, filtros: [] }
    escribio = true
    escrituras[tabla] = propia
    return constructor
  }
  const filtrar = (columna: string, valor: unknown) => {
    propia?.filtros.push([columna, valor])
    return constructor
  }
  const constructor = {
    select: vi.fn(() => constructor),
    eq: vi.fn((columna: string, valor: unknown) => filtrar(columna, valor)),
    neq: vi.fn(() => constructor),
    ilike: vi.fn(() => constructor),
    gte: vi.fn(() => constructor),
    lte: vi.fn(() => constructor),
    in: vi.fn(() => constructor),
    order: vi.fn(() => constructor),
    limit: vi.fn(() => constructor),
    // Las páginas miden 1,000 filas (el max_rows de PostgREST): el rango [1000, 1999] es la página 1.
    range: vi.fn((desde: number) => {
      pagina = Math.floor(desde / 1000)
      return constructor
    }),
    insert: vi.fn((payload: unknown) => registrar('insert', payload)),
    update: vi.fn((payload: unknown) => registrar('update', payload)),
    delete: vi.fn(() => registrar('delete', null)),
    single: vi.fn(responder),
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
  rpc: vi.fn((nombre: string, _argumentos?: unknown) => {
    const respuesta = respuestasRpc[nombre]
    if (!respuesta) return Promise.reject(new Error(`Sin respuesta configurada para la RPC ${nombre}`))
    return Promise.resolve(respuesta)
  }),
}

/** Deja el falso en estado limpio: sin sesión guardada, signOut ok y sin tablas configuradas. */
export function reiniciarSupabaseFalso(): void {
  for (const clave of Object.keys(respuestas)) delete respuestas[clave]
  for (const clave of Object.keys(respuestasRpc)) delete respuestasRpc[clave]
  for (const clave of Object.keys(escrituras)) delete escrituras[clave]
  for (const clave of Object.keys(respuestasEscritura)) delete respuestasEscritura[clave]
  for (const clave of Object.keys(paginasPorTabla)) delete paginasPorTabla[clave]
  callbackAuth = null
  supabaseFalso.auth.signInWithPassword.mockReset()
  supabaseFalso.auth.signOut.mockReset().mockResolvedValue({ error: null })
  supabaseFalso.auth.getSession.mockReset().mockResolvedValue({ data: { session: null } })
  supabaseFalso.auth.onAuthStateChange.mockReset().mockImplementation((cb: CallbackAuth) => {
    callbackAuth = cb
    return { data: { subscription: { unsubscribe: vi.fn() } } }
  })
  supabaseFalso.from.mockReset().mockImplementation((tabla: string) => crearConstructor(tabla))
  supabaseFalso.rpc.mockClear()
}

export function responderTabla(tabla: string, data: unknown, error: unknown = null): void {
  respuestas[tabla] = { data, error }
}

/** Configura lo que devuelve un insert/update sobre la tabla (p. ej. `[]` simula 0 filas afectadas por RLS). */
export function responderEscritura(tabla: string, data: unknown, error: unknown = null): void {
  respuestasEscritura[tabla] = { data, error }
}

/** Configura las páginas (de 1,000 filas) que devuelve una tabla leída con `range`. */
export function responderTablaPaginada(tabla: string, paginas: unknown[][]): void {
  paginasPorTabla[tabla] = paginas
}

/** Configura lo que devuelve `supabase.rpc(nombre, …)`. */
export function responderRpc(nombre: string, data: unknown, error: unknown = null): void {
  respuestasRpc[nombre] = { data, error }
}

/** Última escritura (insert/update) hecha contra la tabla; undefined si no hubo. */
export function ultimaEscritura(tabla: string): EscrituraRegistrada | undefined {
  return escrituras[tabla]
}

/** Configura un usuario con perfil y roles tal como los devolvería la BD. */
export function configurarUsuario(opciones: {
  nombre?: string
  activo?: boolean
  roles?: string[]
  sinPerfil?: boolean
}): void {
  const { nombre = 'Ana Pérez', activo = true, roles = ['finanzas'], sinPerfil = false } = opciones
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
