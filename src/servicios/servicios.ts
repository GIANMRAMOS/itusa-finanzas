import { exigirFilas } from '@/servicios/escritura'
import { supabase } from '@/servicios/supabase'

export interface FilaServicio {
  codigo: string
  linea: string
  tipo: string
  nombre: string
  unidad: string
  precio_ref: number | null
  notas: string | null
  activo: boolean
}

export interface DatosServicio {
  nombre: string
  unidad: string
  precio_ref: number
  notas: string | null
  /** Solo al editar: un servicio inactivo deja de ofrecerse en facturas, contratos y tickets. */
  activo?: boolean
}

export async function listarServicios(): Promise<FilaServicio[]> {
  const { data, error } = await supabase.from('servicios').select('*').order('codigo')
  if (error) throw error
  return (data ?? []) as FilaServicio[]
}

export async function crearServicio(codigo: string, datos: DatosServicio): Promise<void> {
  const { error } = await supabase.from('servicios').insert({ codigo, ...datos })
  if (error) throw error
}

/** El código no se edita: es la clave y lo referencian líneas de factura y contratos. */
export async function actualizarServicio(codigo: string, datos: DatosServicio): Promise<void> {
  const { data, error } = await supabase.from('servicios').update(datos).eq('codigo', codigo).select('codigo')
  if (error) throw error
  exigirFilas(data)
}
