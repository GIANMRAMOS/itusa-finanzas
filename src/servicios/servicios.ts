import { exigirFilas } from '@/servicios/escritura'
import { supabase } from '@/servicios/supabase'

export interface FilaServicio {
  codigo: string
  linea: string
  tipo: string
  /** Segmento central del código (nivel 2): NSu, BM… */
  subservicio: string
  nombre: string
  unidad: string
  precio_ref: number | null
  notas: string | null
  activo: boolean
}

/** Subservicio (nivel 2): la clave es (línea, código). */
export interface FilaSubservicio {
  linea: string
  codigo: string
  nombre: string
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

export interface DatosSubservicio {
  nombre: string
  /** Solo al editar. */
  activo?: boolean
}

export async function listarServicios(): Promise<FilaServicio[]> {
  const { data, error } = await supabase.from('servicios').select('*').order('codigo')
  if (error) throw error
  return (data ?? []) as FilaServicio[]
}

export async function listarSubservicios(): Promise<FilaSubservicio[]> {
  const { data, error } = await supabase.from('subservicios').select('*').order('linea').order('codigo')
  if (error) throw error
  return (data ?? []) as FilaSubservicio[]
}

export async function crearServicio(codigo: string, datos: DatosServicio): Promise<void> {
  const { error } = await supabase.from('servicios').insert({ codigo, ...datos })
  if (error) throw error
}

export async function crearSubservicio(linea: string, codigo: string, nombre: string): Promise<void> {
  const { error } = await supabase.from('subservicios').insert({ linea, codigo, nombre })
  if (error) throw error
}

/** El código no se edita: es la clave y lo referencian líneas de factura y contratos. */
export async function actualizarServicio(codigo: string, datos: DatosServicio): Promise<void> {
  const { data, error } = await supabase.from('servicios').update(datos).eq('codigo', codigo).select('codigo')
  if (error) throw error
  exigirFilas(data)
}

/** Solo el nombre y el estado: la clave (línea, código) no se edita. */
export async function actualizarSubservicio(linea: string, codigo: string, datos: DatosSubservicio): Promise<void> {
  const { data, error } = await supabase.from('subservicios').update(datos).eq('linea', linea).eq('codigo', codigo).select('codigo')
  if (error) throw error
  exigirFilas(data)
}
