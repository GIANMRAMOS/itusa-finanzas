import { exigirFilas } from '@/servicios/escritura'
import { supabase } from '@/servicios/supabase'

/** Fila de tecnicos: el técnico con el costo hora registrado por Finanzas. */
export interface FilaTecnico {
  id: number
  codigo: string
  nombre: string
  puesto: string | null
  tipo: string
  /** Null en planilla hasta que Finanzas lo registre; 0 en subcontratados. */
  costo_hora: number | null
  /** Null para subcontratados. */
  horas_disponibles: number | null
  notas: string | null
  activo: boolean
  migrado: boolean
}

export interface DatosTecnico {
  nombre: string
  puesto: string | null
  tipo: string
  /** 0 para subcontratados. */
  costo_hora: number
  /** Null para subcontratados. */
  horas_disponibles: number | null
  notas: string | null
  activo: boolean
}

export async function listarTecnicos(): Promise<FilaTecnico[]> {
  const { data, error } = await supabase.from('tecnicos').select('*').order('codigo')
  if (error) throw error
  return (data ?? []) as FilaTecnico[]
}

export async function crearTecnico(datos: DatosTecnico): Promise<void> {
  const { error } = await supabase.from('tecnicos').insert(datos)
  if (error) throw error
}

export async function actualizarTecnico(id: number, datos: DatosTecnico): Promise<void> {
  const { data, error } = await supabase.from('tecnicos').update(datos).eq('id', id).select('id')
  if (error) throw error
  exigirFilas(data)
}
