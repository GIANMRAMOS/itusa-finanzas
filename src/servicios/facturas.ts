import { leerTodasLasFilas } from '@/servicios/paginado'
import { supabase } from '@/servicios/supabase'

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
