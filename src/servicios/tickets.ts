import { leerTodasLasFilas } from '@/servicios/paginado'
import { supabase } from '@/servicios/supabase'

/** Fila de v_tickets_listado: un ticket con su técnico, cliente, referencia y costo ya calculados. */
export interface FilaTicket {
  id: number
  codigo: string
  fecha: string
  mes: string
  origen: string
  tecnico_id: number
  cliente_id: number
  contrato_id: number | null
  proyecto_id: number | null
  servicio_codigo: string
  horas: number
  descripcion: string | null
  lote_id: number | null
  tipo_tecnico: string
  costo_hora: number | null
  costo: number
  subcontratado: boolean
  segmento: string
  linea_servicio: string
  linea_nombre_corto: string | null
  tecnico_codigo: string
  tecnico_nombre: string
  tecnico_puesto: string | null
  cliente_nombre: string
  cliente_efectivo_id: number
  cliente_efectivo_nombre: string
  contrato_codigo: string | null
  proyecto_codigo: string | null
  referencia: string | null
  lote_codigo: string | null
  registrado_por_nombre: string | null
  creado_en: string
  mes_cerrado: boolean
}

/** Todos los tickets: el registro pasa de 1,000 filas, así que se lee por páginas (H-E1). */
export function listarTickets(): Promise<FilaTicket[]> {
  return leerTodasLasFilas<FilaTicket>((desde, hasta) =>
    supabase
      .from('v_tickets_listado')
      .select('*')
      .order('fecha', { ascending: false })
      .order('codigo')
      .range(desde, hasta),
  )
}
