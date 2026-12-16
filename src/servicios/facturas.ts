import { leerTodasLasFilas } from '@/servicios/paginado'
import { supabase } from '@/servicios/supabase'
import type { DestinoLineas } from '@/dominio/factura'

/** Fila de v_facturas_listado: una factura con su cliente, referencia y total ya calculados. */
export interface FilaFactura {
  id: number
  num: number
  fecha: string
  mes: string
  cliente_id: number
  contrato_id: number | null
  proyecto_id: number | null
  segmento: string
  desde: string | null
  hasta: string | null
  estado: string
  origen: string
  lote_id: number | null
  registrado_por: string | null
  creado_en: string
  emitida_en: string | null
  cliente_nombre: string
  cliente_efectivo_id: number
  cliente_efectivo_nombre: string
  contrato_codigo: string | null
  proyecto_codigo: string | null
  referencia: string | null
  lote_codigo: string | null
  total: number
  n_lineas: number
  descripciones: string | null
  mes_cerrado: boolean
  /** Fecha de cobro; null = pendiente de pago. */
  cobrada_el: string | null
  cobrada: boolean
  cobro_registrado_en: string | null
  cobro_registrado_por_nombre: string | null
  /** Código del destino común de las líneas, 'repartida' si van a destinos distintos o solo algunas están asignadas; null si ninguna. */
  destino: string | null
}

/** Fila de v_factura_lineas. */
export interface FilaLinea {
  id: number
  factura_id: number
  n: number
  servicio_codigo: string | null
  linea: string | null
  tipo: string | null
  linea_nombre_corto: string | null
  descripcion: string
  cantidad: number | null
  precio: number | null
  subtotal: number | null
  cliente_id: number
  num: number
  fecha: string
  mes: string
  estado: string
  mes_cerrado: boolean
  contrato_id: number | null
  proyecto_id: number | null
  destino_codigo: string | null
}

/** Todas las facturas: el histórico pasa de 1,000 filas, así que se lee por páginas (H-E1). */
export function listarFacturas(): Promise<FilaFactura[]> {
  return leerTodasLasFilas<FilaFactura>((desde, hasta) =>
    supabase.from('v_facturas_listado').select('*').order('num', { ascending: false }).range(desde, hasta),
  )
}

export async function listarLineas(facturaId: number): Promise<FilaLinea[]> {
  const { data, error } = await supabase
    .from('v_factura_lineas')
    .select('*')
    .eq('factura_id', facturaId)
    .order('n')
  if (error) throw error
  return (data ?? []) as FilaLinea[]
}

/** Líneas de factura asignadas a un proyecto o contrato (su facturado), de la factura más nueva a la más antigua. */
export function listarLineasDeOrigen(tipo: 'proyecto' | 'contrato', id: number): Promise<FilaLinea[]> {
  const columna = tipo === 'proyecto' ? 'proyecto_id' : 'contrato_id'
  return leerTodasLasFilas<FilaLinea>((desde, hasta) =>
    supabase
      .from('v_factura_lineas')
      .select('*')
      .eq(columna, id)
      .order('num', { ascending: false })
      .order('n')
      .range(desde, hasta),
  )
}

/** Marca como pagadas las facturas con una misma fecha de cobro (todo o nada). Devuelve cuántas marcó. */
export async function marcarFacturasPagadas(ids: readonly number[], fecha: string): Promise<number> {
  const { data, error } = await supabase.rpc('marcar_facturas_cobradas', { p_ids: [...ids], p_fecha: fecha })
  if (error) throw error
  return data as number
}

/** Quita la marca de pagada (todo o nada); el motivo queda en la bitácora. Devuelve cuántas quitó. */
export async function quitarPagoFacturas(ids: readonly number[], motivo: string): Promise<number> {
  const { data, error } = await supabase.rpc('quitar_cobro_facturas', { p_ids: [...ids], p_motivo: motivo })
  if (error) throw error
  return data as number
}

/** Líneas emitidas de un cliente en meses abiertos (las únicas que se pueden asignar), de la factura más nueva a la más antigua. */
/** Facturas emitidas de un cliente (todas las fechas), para elegir la que se reparte a un proyecto o contrato. */
export function listarFacturasCliente(clienteId: number): Promise<FilaFactura[]> {
  return leerTodasLasFilas<FilaFactura>((desde, hasta) =>
    supabase
      .from('v_facturas_listado')
      .select('*')
      .eq('cliente_id', clienteId)
      .order('num', { ascending: false })
      .range(desde, hasta),
  )
}

/** Asigna las líneas a un proyecto o contrato (todo o nada). Devuelve cuántas cambió. */
export async function asignarLineas(ids: readonly number[], destino: Pick<DestinoLineas, 'tipo' | 'id'>): Promise<number> {
  const { data, error } = await supabase.rpc('asignar_lineas_factura', {
    p_ids: [...ids],
    p_proyecto_id: destino.tipo === 'proyecto' ? destino.id : null,
    p_contrato_id: destino.tipo === 'contrato' ? destino.id : null,
  })
  if (error) throw error
  return data as number
}

/** Quita el destino de las líneas (todo o nada); el motivo queda en la bitácora. Devuelve cuántas quitó. */
export async function quitarLineas(ids: readonly number[], motivo: string): Promise<number> {
  const { data, error } = await supabase.rpc('quitar_lineas_factura', { p_ids: [...ids], p_motivo: motivo })
  if (error) throw error
  return data as number
}
