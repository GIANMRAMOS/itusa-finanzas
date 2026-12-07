import { supabase } from '@/servicios/supabase'
import { leerTodasLasFilas } from '@/servicios/paginado'

/** Fila de v_bitacora: una entrada de la bitácora con el usuario y el registro ya legibles. */
export interface FilaBitacora {
  id: number
  ts: string
  /** Fecha y hora en America/New_York: 'YYYY-MM-DD HH:mm'. */
  fecha_hora: string
  usuario_id: string | null
  usuario_nombre: string | null
  origen: 'app' | 'migracion'
  accion: string
  entidad: string
  registro: string
  registro_texto: string
  detalle: string | null
  datos: Record<string, unknown> | null
}

/** Toda la bitácora, paginada y ordenada por `id` (clave única); el orden de pantalla lo da el dominio. */
export function listarBitacora(): Promise<FilaBitacora[]> {
  return leerTodasLasFilas<FilaBitacora>((desde, hasta) =>
    supabase.from('v_bitacora').select('*').order('id').range(desde, hasta),
  )
}

/** Las `n` entradas más recientes (por `ts` y, a igual `ts`, por `id`). */
export async function ultimosMovimientos(n = 8): Promise<FilaBitacora[]> {
  const { data, error } = await supabase
    .from('v_bitacora')
    .select('*')
    .order('ts', { ascending: false })
    .order('id', { ascending: false })
    .limit(n)
  if (error) throw error
  return (data ?? []) as FilaBitacora[]
}
