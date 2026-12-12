import { exigirFilas } from '@/servicios/escritura'
import { supabase } from '@/servicios/supabase'

/** Fila de v_contratos. */
export interface FilaContrato {
  id: number
  codigo: string
  cliente_id: number
  servicio_codigo: string
  inicio: string
  fin: string | null
  fee: number
  horas_referenciales: number | null
  notas: string | null
  migrado: boolean
  cliente_efectivo_id: number
  cliente_nombre: string
  servicio_nombre: string
  valor_anual: number
  estado: string
  incompleto: boolean
}

export interface DatosContrato {
  cliente_id: number
  servicio_codigo: string
  inicio: string
  fin: string | null
  fee: number
  horas_referenciales: number | null
  notas: string | null
}

export async function listarContratos(): Promise<FilaContrato[]> {
  const { data, error } = await supabase.from('v_contratos').select('*').order('codigo')
  if (error) throw error
  return (data ?? []) as FilaContrato[]
}

export async function crearContrato(datos: DatosContrato): Promise<void> {
  const { error } = await supabase.from('contratos').insert(datos)
  if (error) throw error
}

export async function actualizarContrato(id: number, datos: DatosContrato): Promise<void> {
  const { data, error } = await supabase.from('contratos').update(datos).eq('id', id).select('id')
  if (error) throw error
  exigirFilas(data)
}
