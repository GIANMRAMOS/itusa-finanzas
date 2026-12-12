import { leerTodasLasFilas } from '@/servicios/paginado'
import { exigirFilas } from '@/servicios/escritura'
import { supabase } from '@/servicios/supabase'

/** Fila de v_proveedores: el proveedor con su conteo de egresos. */
export interface FilaProveedor {
  id: number
  codigo: string
  nombre: string
  nombre_norm: string
  activo: boolean
  migrado: boolean
  creado_en: string
  egresos_n: number
  ultimo_egreso: string | null
}

/** El código lo genera la base y no se envía. */
export interface DatosProveedor {
  nombre: string
  activo?: boolean
}

/** Todos los proveedores por orden alfabético; se leen por páginas porque el histórico puede pasar de 1,000. */
export function listarProveedores(): Promise<FilaProveedor[]> {
  return leerTodasLasFilas<FilaProveedor>((desde, hasta) =>
    supabase.from('v_proveedores').select('*').order('nombre').order('id').range(desde, hasta),
  )
}

export async function crearProveedor(datos: Pick<DatosProveedor, 'nombre'>): Promise<void> {
  const { error } = await supabase.from('proveedores').insert({ nombre: datos.nombre })
  if (error) throw error
}

export async function actualizarProveedor(id: number, datos: Required<DatosProveedor>): Promise<void> {
  const { data, error } = await supabase
    .from('proveedores')
    .update({ nombre: datos.nombre, activo: datos.activo })
    .eq('id', id)
    .select('id')
  if (error) throw error
  exigirFilas(data)
}
