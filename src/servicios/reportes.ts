import { supabase } from '@/servicios/supabase'
import { leerTodasLasFilas } from '@/servicios/paginado'

/** Rango de meses inclusivo: ambos extremos son el primer día del mes ('YYYY-MM-01'). */
export interface RangoMeses {
  desde: string
  hasta: string
}

/** Fila de v_resultado_mes con todas sus columnas: el estado de resultados de un mes. */
export interface FilaResultadoRango {
  mes: string
  ingresos: number
  costo_directo: number
  mano_obra: number
  generales: number
  no_operativo: number
  utilidad_bruta: number
  generales_netos: number
  utilidad_operativa: number
  resultado: number
}

/** Fila de v_reporte_servicios_mes: un mes y un código de servicio (nulo = costos directos sin línea). */
export interface FilaServicioMes {
  mes: string
  servicio_codigo: string | null
  servicio_nombre: string | null
  linea: string | null
  ingresos: number
  mano_obra: number
  costo_directo: number
  horas_invertidas: number
  horas_cobrar: number
  tickets: number
  valor_tarifa: number
}

/** Fila de v_reporte_segmentos_mes: un mes y un segmento (nulo = sin segmento). */
export interface FilaSegmentoMes {
  mes: string
  segmento: 'recurrente' | 'proyecto' | 'a_demanda' | null
  ingresos: number
  mano_obra: number
  costo_directo: number
  horas_invertidas: number
  horas_cobrar: number
  tickets: number
}

/** Fila de v_reporte_categorias_mes: egresos aprobados por mes, categoría, subcategoría y naturaleza efectiva. */
export interface FilaCategoriaMes {
  mes: string
  categoria: string
  subcategoria: string
  naturaleza: 'directo' | 'general' | 'no_operativo'
  grupo: string | null
  monto: number
  registros: number
}

/** Fila de v_reporte_contratos_mes: un mes y un contrato, con la bolsa de horas de ese mes. */
export interface FilaContratoMes {
  mes: string
  contrato_id: number
  contrato_codigo: string
  facturado: number
  horas_invertidas: number
  tickets: number
  mano_obra: number
  licencias: number
  otros_directos: number
  /** Nulo si el contrato no tiene bolsa de horas. */
  horas_incluidas: number | null
  /** mín(consumidas, incluidas) del mes; nulo si el contrato no tiene bolsa. */
  consumo_bolsa: number | null
  excedente_horas: number
  excedente_monto: number
  excedente_por_facturar: number
  /** El mes cae entre el inicio y el fin del contrato. */
  en_vigencia: boolean
}

/** Fila de v_reporte_tecnicos_mes: un mes y un técnico. */
export interface FilaTecnicoMes {
  mes: string
  tecnico_id: number
  horas_invertidas: number
  horas_cobrar: number
  tickets: number
  mano_obra: number
  valor_tarifa: number
}

/** Fila de v_reporte_clientes_mes: un mes y un cliente efectivo (H1). */
export interface FilaClienteMes {
  mes: string
  cliente_efectivo_id: number
  cliente_efectivo_nombre: string
  cliente_tipo: string | null
  ingresos: number
  costo_directo: number
  mano_obra: number
  horas: number
  tickets: number
}

/** Resultado de todos los meses del rango (a lo sumo 12), del más antiguo al más reciente. */
export async function listarResultadoRango(rango: RangoMeses): Promise<FilaResultadoRango[]> {
  const { data, error } = await supabase
    .from('v_resultado_mes')
    .select('*')
    .gte('mes', rango.desde)
    .lte('mes', rango.hasta)
    .order('mes')
  if (error) throw error
  return (data ?? []) as FilaResultadoRango[]
}

/** Servicios por mes del rango. El orden (mes, código) es único y mantiene estables las páginas. */
export function listarServiciosMes(rango: RangoMeses): Promise<FilaServicioMes[]> {
  return leerTodasLasFilas<FilaServicioMes>((desde, hasta) =>
    supabase
      .from('v_reporte_servicios_mes')
      .select('*')
      .gte('mes', rango.desde)
      .lte('mes', rango.hasta)
      .order('mes')
      .order('servicio_codigo', { nullsFirst: true })
      .range(desde, hasta),
  )
}

/** Segmentos por mes del rango (a lo sumo 48 filas al año). */
export async function listarSegmentosMes(rango: RangoMeses): Promise<FilaSegmentoMes[]> {
  const { data, error } = await supabase
    .from('v_reporte_segmentos_mes')
    .select('*')
    .gte('mes', rango.desde)
    .lte('mes', rango.hasta)
    .order('mes')
    .order('segmento', { nullsFirst: true })
  if (error) throw error
  return (data ?? []) as FilaSegmentoMes[]
}

/** Egresos por categoría, subcategoría y naturaleza en cada mes del rango. */
export function listarCategoriasMes(rango: RangoMeses): Promise<FilaCategoriaMes[]> {
  return leerTodasLasFilas<FilaCategoriaMes>((desde, hasta) =>
    supabase
      .from('v_reporte_categorias_mes')
      .select('*')
      .gte('mes', rango.desde)
      .lte('mes', rango.hasta)
      .order('mes')
      .order('subcategoria')
      .order('naturaleza')
      .range(desde, hasta),
  )
}

/** Contratos por mes del rango. */
export function listarContratosMes(rango: RangoMeses): Promise<FilaContratoMes[]> {
  return leerTodasLasFilas<FilaContratoMes>((desde, hasta) =>
    supabase
      .from('v_reporte_contratos_mes')
      .select('*')
      .gte('mes', rango.desde)
      .lte('mes', rango.hasta)
      .order('mes')
      .order('contrato_id')
      .range(desde, hasta),
  )
}

/** Técnicos por mes del rango. */
export function listarTecnicosMes(rango: RangoMeses): Promise<FilaTecnicoMes[]> {
  return leerTodasLasFilas<FilaTecnicoMes>((desde, hasta) =>
    supabase
      .from('v_reporte_tecnicos_mes')
      .select('*')
      .gte('mes', rango.desde)
      .lte('mes', rango.hasta)
      .order('mes')
      .order('tecnico_id')
      .range(desde, hasta),
  )
}

/** Clientes efectivos por mes del rango. */
export function listarClientesMes(rango: RangoMeses): Promise<FilaClienteMes[]> {
  return leerTodasLasFilas<FilaClienteMes>((desde, hasta) =>
    supabase
      .from('v_reporte_clientes_mes')
      .select('*')
      .gte('mes', rango.desde)
      .lte('mes', rango.hasta)
      .order('mes')
      .order('cliente_efectivo_id')
      .range(desde, hasta),
  )
}
