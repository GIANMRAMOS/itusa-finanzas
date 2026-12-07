import { leerTodasLasFilas } from '@/servicios/paginado'
import { numeroParaBd, textoONulo } from '@/servicios/facturas'
import { supabase } from '@/servicios/supabase'

/** Fila de v_tickets_listado: un ticket con su técnico, cliente, referencia, factura y valores ya calculados. */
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
  ajuste: number | null
  descripcion: string | null
  factura_linea_id: number | null
  lote_id: number | null
  en_bolsa: boolean
  tipo_tecnico: string
  horas_cobrar: number
  tarifa: number
  costo_hora: number | null
  valor: number
  costo: number
  estado_facturacion: string
  margen: number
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
  factura_id: number | null
  factura_num: number | null
  linea_n: number | null
  linea_factura: string | null
  factura_estado: string | null
  lote_codigo: string | null
  registrado_por_nombre: string | null
  creado_en: string
  mes_cerrado: boolean
}

/** Fila de v_horas_a_demanda: los tickets a demanda sin facturar de un cliente. */
export interface FilaADemanda {
  cliente_efectivo_id: number
  cliente_efectivo_nombre: string
  tickets: number
  horas_cobrar: number
  monto: number
  ticket_ids: number[]
}

/** Fila de v_bolsas_mes: el consumo de la bolsa de un contrato en un mes. */
export interface FilaBolsa {
  contrato_id: number
  contrato_codigo: string
  cliente_id: number
  cliente_efectivo_id: number
  cliente_efectivo_nombre: string
  servicio_codigo: string
  mes: string
  incluidas: number
  consumidas: number
  tickets: number
  mano_obra: number
  excedente: number
  tarifa: number
  monto: number
  facturado: boolean
  factura_id: number | null
  factura_num: number | null
  mes_cerrado: boolean
}

/** Datos del ticket que recibe la RPC. Las horas y el ajuste viajan como texto: la BD los convierte y valida. */
export interface DatosTicketRpc {
  codigo: string
  fecha: string
  tecnico_id: number | null
  cliente_id: number | null
  contrato_id: number | null
  proyecto_id: number | null
  servicio_codigo: string | null
  horas: string
  ajuste: string | null
  descripcion: string | null
  /** Línea de factura que cubre el ticket: '3886-1' o null. */
  linea_factura: string | null
}

function prepararDatos(datos: DatosTicketRpc): DatosTicketRpc {
  return {
    ...datos,
    codigo: datos.codigo.trim(),
    servicio_codigo: textoONulo(datos.servicio_codigo),
    horas: numeroParaBd(datos.horas) ?? '',
    ajuste: numeroParaBd(datos.ajuste),
    descripcion: textoONulo(datos.descripcion),
    linea_factura: textoONulo(datos.linea_factura)?.trim() ?? null,
  }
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

/** Los tickets con esos ids; sin ids no consulta. */
export async function ticketsPorId(ids: readonly number[]): Promise<FilaTicket[]> {
  if (ids.length === 0) return []
  const { data, error } = await supabase.from('v_tickets_listado').select('*').in('id', [...ids])
  if (error) throw error
  return (data ?? []) as FilaTicket[]
}

export async function listarADemanda(): Promise<FilaADemanda[]> {
  const { data, error } = await supabase.from('v_horas_a_demanda').select('*').order('cliente_efectivo_nombre')
  if (error) throw error
  return (data ?? []) as FilaADemanda[]
}

export async function listarBolsas(): Promise<FilaBolsa[]> {
  const { data, error } = await supabase
    .from('v_bolsas_mes')
    .select('*')
    .order('mes', { ascending: false })
    .order('contrato_codigo')
  if (error) throw error
  return (data ?? []) as FilaBolsa[]
}

/** Registra el ticket. Las advertencias confirmadas quedan en la bitácora. Devuelve el id del ticket. */
export async function registrarHoras(datos: DatosTicketRpc, advertencias: readonly string[]): Promise<number> {
  const { data, error } = await supabase.rpc('registrar_horas', {
    p_datos: prepararDatos(datos),
    p_advertencias: [...advertencias],
  })
  if (error) throw error
  return data as number
}
