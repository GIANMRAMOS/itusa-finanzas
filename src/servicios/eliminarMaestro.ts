import type { TipoMaestro, UsoMaestro } from '@/dominio/usoMaestro'
import { supabase } from '@/servicios/supabase'

export type { TipoMaestro, UsoMaestro }

/** Referencias del maestro y si se puede eliminar (`uso_maestro`). La clave es el id, o el código en servicios. */
export async function usoMaestro(tipo: TipoMaestro, clave: string | number): Promise<UsoMaestro> {
  const { data, error } = await supabase.rpc('uso_maestro', { p_tipo: tipo, p_clave: String(clave) })
  if (error) throw error
  return data as UsoMaestro
}

/** Elimina el maestro si no tiene uso (`eliminar_maestro`); la base repite todas las comprobaciones. */
export async function eliminarMaestro(tipo: TipoMaestro, clave: string | number): Promise<void> {
  const { error } = await supabase.rpc('eliminar_maestro', { p_tipo: tipo, p_clave: String(clave) })
  if (error) throw error
}
