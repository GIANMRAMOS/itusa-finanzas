import { supabase } from '@/servicios/supabase'

/** Fila de v_costo_hora: el técnico con su costo hora calculado en la base. */
export interface FilaTecnico {
  id: number
  codigo: string
  nombre: string
  puesto: string | null
  tipo: string
  pago: number
  cargas_pct: number
  otros: number
  horas_productivas: number | null
  notas: string | null
  activo: boolean
  migrado: boolean
  costo_hora: number | null
}

export interface DatosTecnico {
  nombre: string
  puesto: string | null
  tipo: string
  pago: number
  cargas_pct: number
  otros: number
  /** Null para subcontratados. */
  horas_productivas: number | null
  notas: string | null
  activo: boolean
}

export async function listarTecnicos(): Promise<FilaTecnico[]> {
  const { data, error } = await supabase.from('v_costo_hora').select('*').order('codigo')
  if (error) throw error
  return (data ?? []) as FilaTecnico[]
}

export async function crearTecnico(datos: DatosTecnico): Promise<void> {
  const { error } = await supabase.from('tecnicos').insert(datos)
  if (error) throw error
}

export async function actualizarTecnico(id: number, datos: DatosTecnico): Promise<void> {
  const { error } = await supabase.from('tecnicos').update(datos).eq('id', id)
  if (error) throw error
}
