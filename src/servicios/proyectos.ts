import { exigirFilas } from '@/servicios/escritura'
import { supabase } from '@/servicios/supabase'

/** Fila de v_proyectos (costos reales y desvío ya calculados en la base). */
export interface FilaProyecto {
  id: number
  codigo: string
  cliente_id: number
  nombre: string
  inicio: string
  fin: string | null
  venta_presup: number | null
  costo_presup: number | null
  estado: string
  migrado: boolean
  cliente_efectivo_id: number
  cliente_nombre: string
  facturado: number
  n_facturas: number
  horas: number
  mano_obra: number
  licencias: number
  hardware_materiales: number
  tecnicos_subcontratistas: number
  otros_directos: number
  pendientes: number
  costo_total: number
  utilidad: number
  margen: number | null
  desvio_costo: number | null
  avance_venta: number | null
  sobrecosto: boolean
}

export interface DatosProyecto {
  cliente_id: number
  nombre: string
  inicio: string
  fin: string | null
  venta_presup: number | null
  costo_presup: number | null
  estado: string
}

export async function listarProyectos(): Promise<FilaProyecto[]> {
  const { data, error } = await supabase.from('v_proyectos').select('*').order('codigo', { ascending: false })
  if (error) throw error
  return (data ?? []) as FilaProyecto[]
}

export async function crearProyecto(datos: DatosProyecto): Promise<void> {
  const { error } = await supabase.from('proyectos').insert(datos)
  if (error) throw error
}

export async function actualizarProyecto(id: number, datos: DatosProyecto): Promise<void> {
  const { data, error } = await supabase.from('proyectos').update(datos).eq('id', id).select('id')
  if (error) throw error
  exigirFilas(data)
}
