import { leerTodasLasFilas } from '@/servicios/paginado'
import { supabase } from '@/servicios/supabase'

/** Fila de v_cuadre_migracion: un control del Excel v3 contra lo que hay en el sistema (EP-10). */
export interface FilaCuadre {
  orden: number
  grupo: 'facturas' | 'egresos' | 'maestros' | 'cierre' | 'fuente'
  clave: string
  descripcion: string
  tipo: 'conteo' | 'monto'
  valor_fuente: number
  valor_sistema: number | null
  diferencia: number | null
  estado: 'cuadra' | 'diferencia' | 'informativo'
  bloqueante: boolean
  nota: string | null
}

/** Fila de v_movimientos_origen: facturas y egresos de un origen (histórico, sistema o un lote). */
export interface FilaOrigen {
  origen: 'historico' | 'sistema' | 'carga'
  lote_id: number | null
  lote_codigo: string | null
  facturas_n: number
  facturas_emitidas_n: number
  facturado_emitido: number
  egresos_n: number
  egresos_aprobado_monto: number
  egresos_rechazado_n: number
}

/** Egreso migrado que venía «NOT approved» en QuickBooks, con la decisión que se tomó (D14). */
export interface FilaNotApproved {
  codigo: string
  fecha: string
  proveedor: string
  categoria: string
  subcategoria: string
  monto: number
  estado: string
  motivo_rechazo: string | null
}

/** Controles del cuadre, en el orden de la migración. Sin filas si la migración aún no se ejecutó. */
export async function listarCuadre(): Promise<FilaCuadre[]> {
  const { data, error } = await supabase.from('v_cuadre_migracion').select('*').order('orden')
  if (error) throw error
  return (data ?? []) as FilaCuadre[]
}

/** Movimientos por origen (una fila por origen y lote). */
export async function listarMovimientosOrigen(): Promise<FilaOrigen[]> {
  const { data, error } = await supabase.from('v_movimientos_origen').select('*')
  if (error) throw error
  return (data ?? []) as FilaOrigen[]
}

/** Los egresos históricos «NOT approved» (sin distinguir mayúsculas), con su estado decidido. Se leen por páginas. */
export function listarNotApproved(): Promise<FilaNotApproved[]> {
  return leerTodasLasFilas<FilaNotApproved>((desde, hasta) =>
    supabase
      .from('v_egresos_listado')
      .select('codigo, fecha, proveedor, categoria, subcategoria, monto, estado, motivo_rechazo')
      .eq('origen', 'historico')
      .ilike('qbo_aprobacion', 'not approved')
      .order('fecha')
      .order('id')
      .range(desde, hasta),
  )
}
