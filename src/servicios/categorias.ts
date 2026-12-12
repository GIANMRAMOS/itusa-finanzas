import { exigirFilas } from '@/servicios/escritura'
import { supabase } from '@/servicios/supabase'

/** Fila de v_categorias: la combinación categoría-subcategoría con su uso y el impacto de reclasificarla (D6). */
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
  categoria_codigo: string
  subcategoria_codigo: string
  /** Conceptos activos de la combinación (nivel 3). */
  conceptos_n: number
}

/** Nivel 1 (categoría), 2 (subcategoría) o 3 (concepto) del maestro de gastos. */
export interface FilaNivelGasto {
  codigo: string
  nombre: string
  activo: boolean
}

export type TablaNivelGasto = 'gasto_categorias' | 'gasto_subcategorias' | 'gasto_conceptos'

/** Concepto válido de una combinación (fila de categoria_gasto_conceptos con el nombre del concepto). */
export interface ConceptoCombinacion {
  categoria_gasto_id: number
  concepto_codigo: string
  activo: boolean
  nombre: string
  concepto_activo: boolean
}

export interface DatosSubcategoriaNueva {
  categoria_codigo: string
  subcategoria_codigo: string
  naturaleza: string
  /** Null si la naturaleza no es directo. */
  grupo: string | null
  activo: boolean
}

/** Al editar solo cambia lo que clasifica: los textos salen del maestro de niveles. */
export interface DatosSubcategoriaEditada {
  naturaleza: string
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

async function listarNivel(tabla: TablaNivelGasto): Promise<FilaNivelGasto[]> {
  const { data, error } = await supabase.from(tabla).select('*').order('codigo')
  if (error) throw error
  return (data ?? []) as FilaNivelGasto[]
}

export const listarCategoriasGasto = (): Promise<FilaNivelGasto[]> => listarNivel('gasto_categorias')
export const listarSubcategoriasGasto = (): Promise<FilaNivelGasto[]> => listarNivel('gasto_subcategorias')
export const listarConceptosGasto = (): Promise<FilaNivelGasto[]> => listarNivel('gasto_conceptos')

/** Todos los conceptos de todas las combinaciones (unos 300): los usa el panel de subcategoría y el formulario de egreso. */
export async function listarConceptosCombinaciones(): Promise<ConceptoCombinacion[]> {
  const { data, error } = await supabase
    .from('categoria_gasto_conceptos')
    .select('categoria_gasto_id, concepto_codigo, activo, gasto_conceptos(nombre, activo)')
  if (error) throw error
  const filas = (data ?? []) as unknown as Array<{
    categoria_gasto_id: number
    concepto_codigo: string
    activo: boolean
    gasto_conceptos: { nombre: string; activo: boolean } | null
  }>
  return filas.map((f) => ({
    categoria_gasto_id: f.categoria_gasto_id,
    concepto_codigo: f.concepto_codigo,
    activo: f.activo,
    nombre: f.gasto_conceptos?.nombre ?? f.concepto_codigo,
    concepto_activo: f.gasto_conceptos?.activo ?? true,
  }))
}

/** Alta en un nivel del maestro (el código no se edita después). */
export async function crearNivelGasto(tabla: TablaNivelGasto, codigo: string, nombre: string): Promise<void> {
  const { error } = await supabase.from(tabla).insert({ codigo, nombre })
  if (error) throw error
}

/** Renombra o activa/desactiva un nivel; afecta a todas sus combinaciones. */
export async function actualizarNivelGasto(
  tabla: TablaNivelGasto,
  codigo: string,
  datos: { nombre: string; activo: boolean },
): Promise<void> {
  const { data, error } = await supabase.from(tabla).update(datos).eq('codigo', codigo).select('codigo')
  if (error) throw error
  exigirFilas(data)
}

export async function crearSubcategoria(datos: DatosSubcategoriaNueva): Promise<void> {
  const { error } = await supabase.from('categorias_gasto').insert(datos)
  if (error) throw error
}

export async function actualizarSubcategoria(id: number, datos: DatosSubcategoriaEditada): Promise<void> {
  const { data, error } = await supabase.from('categorias_gasto').update(datos).eq('id', id).select('id')
  if (error) throw error
  exigirFilas(data)
}

/** Agrega un concepto (existente en el maestro) a una combinación. */
export async function agregarConcepto(categoriaGastoId: number, conceptoCodigo: string): Promise<void> {
  const { error } = await supabase
    .from('categoria_gasto_conceptos')
    .insert({ categoria_gasto_id: categoriaGastoId, concepto_codigo: conceptoCodigo })
  if (error) throw error
}

export async function cambiarEstadoConcepto(categoriaGastoId: number, conceptoCodigo: string, activo: boolean): Promise<void> {
  const { data, error } = await supabase
    .from('categoria_gasto_conceptos')
    .update({ activo })
    .eq('categoria_gasto_id', categoriaGastoId)
    .eq('concepto_codigo', conceptoCodigo)
    .select('concepto_codigo')
  if (error) throw error
  exigirFilas(data)
}

/** Quita el concepto de la combinación; la base lo impide si algún egreso lo usa (FK_EN_USO). */
export async function quitarConcepto(categoriaGastoId: number, conceptoCodigo: string): Promise<void> {
  const { error } = await supabase
    .from('categoria_gasto_conceptos')
    .delete()
    .eq('categoria_gasto_id', categoriaGastoId)
    .eq('concepto_codigo', conceptoCodigo)
  if (error) throw error
}
