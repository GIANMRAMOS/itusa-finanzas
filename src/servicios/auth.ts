import { supabase } from '@/servicios/supabase'
import { esRol, type Rol } from '@/dominio/roles'

export interface ErrorIngreso {
  code?: string
  status?: number
}

export type EventoAuth = 'SIGNED_IN' | 'SIGNED_OUT' | 'TOKEN_REFRESHED' | 'OTRO'

export async function iniciarSesion(
  correo: string,
  clave: string,
): Promise<{ usuarioId: string } | { error: ErrorIngreso }> {
  const { data, error } = await supabase.auth.signInWithPassword({ email: correo, password: clave })
  if (error) return { error: { code: error.code, status: error.status } }
  return { usuarioId: data.user.id }
}

/** El estado local se limpia igual aunque falle la llamada de red, por eso el error se ignora a propósito. */
export async function cerrarSesion(): Promise<void> {
  try {
    await supabase.auth.signOut()
  } catch {
    // Sin conexión: la sesión local ya quedó descartada por el cliente.
  }
}

export async function obtenerUsuarioActual(): Promise<string | null> {
  const { data } = await supabase.auth.getSession()
  return data.session?.user.id ?? null
}

/**
 * Devuelve null si no hay fila: por la RLS, un usuario desactivado
 * (o sin perfil) no puede leer ni su propia fila.
 */
export async function leerPerfil(id: string): Promise<{ nombre: string; activo: boolean } | null> {
  const { data, error } = await supabase
    .from('perfiles')
    .select('nombre, activo')
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  return data ? { nombre: data.nombre, activo: data.activo } : null
}

export async function leerRoles(id: string): Promise<Rol[]> {
  const { data, error } = await supabase.from('usuario_roles').select('rol').eq('usuario_id', id)
  if (error) throw error
  return (data ?? []).map((fila) => fila.rol).filter(esRol)
}

/** Devuelve la función para cancelar la suscripción. */
export function escucharAuth(
  callback: (evento: EventoAuth, usuarioId: string | null) => void,
): () => void {
  const { data } = supabase.auth.onAuthStateChange((evento, sesion) => {
    const conocido: EventoAuth =
      evento === 'SIGNED_IN' || evento === 'SIGNED_OUT' || evento === 'TOKEN_REFRESHED' ? evento : 'OTRO'
    callback(conocido, sesion?.user.id ?? null)
  })
  return () => data.subscription.unsubscribe()
}
