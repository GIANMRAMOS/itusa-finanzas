import { supabase } from '@/servicios/supabase'

export interface FilaParametros {
  fraccion: number
  minimo: number
  tarifa: number
  umbral: number
  alerta_dias: number
  migrado_hasta: string | null
  actualizado_en: string
}

export interface CambiosParametros {
  fraccion: number
  minimo: number
  tarifa: number
  umbral: number
  alerta_dias: number
}

export async function leerParametros(): Promise<FilaParametros> {
  const { data, error } = await supabase.from('parametros').select('*').eq('id', 1).single()
  if (error) throw error
  return data as FilaParametros
}

export async function guardarParametros(cambios: CambiosParametros): Promise<void> {
  const { error } = await supabase
    .from('parametros')
    .update({ ...cambios, actualizado_en: new Date().toISOString() })
    .eq('id', 1)
  if (error) throw error
}

/** "Hoy" según el servidor (A7); la pantalla nunca usa la fecha del navegador. */
export async function fechaHoy(): Promise<string> {
  const { data, error } = await supabase.rpc('fecha_hoy')
  if (error) throw error
  return data as string
}
