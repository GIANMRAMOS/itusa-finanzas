import { numeroParaBd, textoONulo } from '@/dominio/texto'
import { leerTodasLasFilas } from '@/servicios/paginado'
import { supabase } from '@/servicios/supabase'

/** Fila de v_egresos_listado: un egreso con su categoría, vínculo, cliente y quién lo registró y aprobó. */
export interface FilaEgreso {
  id: number
  codigo: string
  fecha: string
  mes: string
  /** Nombre vigente del proveedor en el maestro. */
  proveedor: string
  proveedor_id: number
  proveedor_codigo: string
  proveedor_activo: boolean
  /** Texto con el que se registró el egreso (en lo migrado, el de QuickBooks). */
  proveedor_original: string
  descripcion: string | null
  monto: number
  devolucion: boolean
  subcategoria_id: number
  categoria: string
  subcategoria: string
  /** Concepto (nivel 3) opcional. */
  concepto_codigo: string | null
  concepto: string | null
  /** Naturaleza efectiva (la congelada en el cierre, si existe). */
  naturaleza: string
  grupo: string | null
  estado: string
  motivo_rechazo: string | null
  motivo_anulacion: string | null
  origen: string
  lote_id: number | null
  registrado_por: string | null
  aprobado_por: string | null
  aprobado_en: string | null
  anulado_en: string | null
  anulado_por: string | null
  creado_en: string
  metodo_pago: string | null
  qbo_ref: string | null
  qbo_clase: string | null
  qbo_aprobacion: string | null
  cliente_origen: string | null
  observacion: string | null
  directo_sin_vinculo: boolean
  cliente_id: number | null
  contrato_id: number | null
  proyecto_id: number | null
  contrato_codigo: string | null
  proyecto_codigo: string | null
  /** 'CTR-001', 'PRY-1001' o null si no tiene vínculo. */
  vinculo: string | null
  referencia: string | null
  segmento: string | null
  cliente_efectivo_id: number | null
  cliente_efectivo_nombre: string | null
  lote_codigo: string | null
  registrado_por_nombre: string | null
  aprobado_por_nombre: string | null
  anulado_por_nombre: string | null
  mes_cerrado: boolean
}

/** Datos base que recibe la RPC. El monto viaja como texto: la BD decide si es válido. */
export interface DatosEgresoRpc {
  fecha: string
  proveedor_id: number | null
  descripcion: string | null
  monto: string
  devolucion: boolean
  subcategoria_id: number | null
  categoria: string | null
  /** Concepto (nivel 3) opcional de la subcategoría elegida. */
  concepto_codigo?: string | null
}

export type VinculoEgresoRpc =
  | { modo: 'referencia'; cliente_id: number | null; contrato_id: number | null; proyecto_id: number | null }
  | { modo: 'ninguno' }

function prepararDatos({ concepto_codigo: conceptoCodigo, ...datos }: DatosEgresoRpc): DatosEgresoRpc {
  return {
    ...datos,
    descripcion: textoONulo(datos.descripcion),
    monto: numeroParaBd(datos.monto) ?? '',
    categoria: textoONulo(datos.categoria),
    ...(conceptoCodigo ? { concepto_codigo: conceptoCodigo } : {}),
  }
}

/** Todos los egresos, del más reciente al más antiguo; se leen por páginas porque el histórico pasa de 1,000 (H-E1). */
export function listarEgresos(): Promise<FilaEgreso[]> {
  return leerTodasLasFilas<FilaEgreso>((desde, hasta) =>
    supabase
      .from('v_egresos_listado')
      .select('*')
      .order('fecha', { ascending: false })
      .order('id', { ascending: false })
      .range(desde, hasta),
  )
}

/** Egresos vinculados a un proyecto o a un contrato, del más reciente al más antiguo (ficha de origen). */
export function listarEgresosDeOrigen(tipo: 'proyecto' | 'contrato', id: number): Promise<FilaEgreso[]> {
  const columna = tipo === 'proyecto' ? 'proyecto_id' : 'contrato_id'
  return leerTodasLasFilas<FilaEgreso>((desde, hasta) =>
    supabase
      .from('v_egresos_listado')
      .select('*')
      .eq(columna, id)
      .order('fecha', { ascending: false })
      .order('id', { ascending: false })
      .range(desde, hasta),
  )
}

/** Registra un egreso (queda aprobado o pendiente según el umbral). Devuelve su id. */
export async function registrarEgreso(
  datos: DatosEgresoRpc,
  vinculo: VinculoEgresoRpc,
  advertencias: readonly string[],
): Promise<number> {
  const { data, error } = await supabase.rpc('registrar_egreso', {
    p_datos: prepararDatos(datos),
    p_vinculo: vinculo,
    p_advertencias: [...advertencias],
  })
  if (error) throw error
  return data as number
}

export async function aprobarEgreso(id: number): Promise<void> {
  const { error } = await supabase.rpc('aprobar_egreso', { p_id: id })
  if (error) throw error
}

export async function rechazarEgreso(id: number, motivo: string): Promise<void> {
  const { error } = await supabase.rpc('rechazar_egreso', { p_id: id, p_motivo: motivo })
  if (error) throw error
}

/** Elimina un egreso pendiente del sistema en un mes abierto (borrado físico; queda en la bitácora). */
export async function eliminarEgreso(id: number): Promise<void> {
  const { error } = await supabase.rpc('eliminar_egreso', { p_id: id })
  if (error) throw error
}

/** Anula con motivo un egreso aprobado del sistema en un mes abierto; pierde su vínculo y deja de contar. */
export async function anularEgreso(id: number, motivo: string): Promise<void> {
  const { error } = await supabase.rpc('anular_egreso', { p_id: id, p_motivo: motivo })
  if (error) throw error
}

/** Vincula, cambia o quita (modo 'ninguno') el vínculo; también se permite en un mes cerrado (D11). */
export async function vincularEgreso(id: number, vinculo: VinculoEgresoRpc): Promise<void> {
  const { error } = await supabase.rpc('vincular_egreso', { p_id: id, p_vinculo: vinculo })
  if (error) throw error
}

/** Quita el vínculo del egreso: es `vincular_egreso` con modo 'ninguno'. */
export function quitarVinculoEgreso(id: number): Promise<void> {
  return vincularEgreso(id, { modo: 'ninguno' })
}
