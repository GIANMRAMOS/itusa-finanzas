import { exigirFilas } from '@/servicios/escritura'
import { supabase } from '@/servicios/supabase'

/** Fila de v_categorias: la subcategoría con su uso y el impacto de reclasificarla (D6). */
export interface FilaCategoria {
  id: number
  categoria: string
  subcategoria: string
  naturaleza: string
  grupo: string | null
  activo: boolean
  registros: number
  monto_aprobado: number
  abiertos_n: number
  abiertos_monto: number
  abiertos_vinculados: number
}

export interface DatosSubcategoria {
  categoria: string
  subcategoria: string
  naturaleza: string
  /** Null si la naturaleza no es directo. */
  grupo: string | null
  activo: boolean
}

export async function listarCategorias(): Promise<FilaCategoria[]> {
  const { data, error } = await supabase
    .from('v_categorias')
    .select('*')
    .order('categoria')
    .order('subcategoria')
  if (error) throw error
  return (data ?? []) as FilaCategoria[]
}

export async function crearSubcategoria(datos: DatosSubcategoria): Promise<void> {
  const { error } = await supabase.from('categorias_gasto').insert(datos)
  if (error) throw error
}

export async function actualizarSubcategoria(id: number, datos: DatosSubcategoria): Promise<void> {
  const { data, error } = await supabase.from('categorias_gasto').update(datos).eq('id', id).select('id')
  if (error) throw error
  exigirFilas(data)
}
