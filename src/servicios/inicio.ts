import { supabase } from '@/servicios/supabase'

/** Fila única de v_pendientes_inicio: los conteos de las tarjetas del Inicio y de las insignias del menú. */
export interface FilaPendientesInicio {
  /** Fecha de hoy en America/New_York: 'YYYY-MM-DD'. */
  hoy: string
  umbral: number
  egresos_por_aprobar_n: number
  borradores_n: number
  directos_sin_vinculo_n: number
  directos_sin_vinculo_monto: number
  horas_demanda_tickets: number
  horas_demanda_horas: number
  horas_demanda_monto: number
  contratos_atencion_n: number
  proyectos_sin_presupuesto_n: number
  tecnicos_sin_costo_n: number
  /** Primer día de cada mes abierto, ascendente: ['2026-10-01', …]. */
  meses_abiertos: string[]
}

/** Fila de v_resultado_mes: el resultado de un mes (los KPI del año se suman en el dominio). */
export interface FilaResultadoMes {
  /** Primer día del mes: 'YYYY-MM-01'. */
  mes: string
  ingresos: number
  costo_directo: number
  mano_obra: number
  utilidad_bruta: number
  utilidad_operativa: number
}

/** Los conteos pendientes; null si la vista no devuelve fila (usuario inactivo). */
export async function leerPendientesInicio(): Promise<FilaPendientesInicio | null> {
  const { data, error } = await supabase.from('v_pendientes_inicio').select('*').maybeSingle()
  if (error) throw error
  return (data ?? null) as FilaPendientesInicio | null
}

/** Resultado de todos los meses (unas dos docenas), del más antiguo al más reciente. */
export async function listarResultadoMeses(): Promise<FilaResultadoMes[]> {
  const { data, error } = await supabase
    .from('v_resultado_mes')
    .select('mes, ingresos, costo_directo, mano_obra, utilidad_bruta, utilidad_operativa')
    .order('mes')
  if (error) throw error
  return (data ?? []) as FilaResultadoMes[]
}
