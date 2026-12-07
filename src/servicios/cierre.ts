import { supabase } from '@/servicios/supabase'

/** Fila de v_estado_cierre: un mes con su estado, su resultado y la lista de cierre ya calculada. */
export interface FilaMesCierre {
  /** Primer día del mes: 'YYYY-MM-01'. */
  mes: string
  estado: 'abierto' | 'cerrado'
  en_curso: boolean
  cerrado_en: string | null
  /** Fecha del cierre en America/New_York: 'YYYY-MM-DD'. */
  cerrado_el: string | null
  cerrado_por_nombre: string | null
  justificacion: string | null
  /** 'Sin observaciones', la justificación, 'Reabierto: …' o null. */
  nota: string | null
  ingresos: number
  utilidad_operativa: number
  borradores_n: number
  borradores_monto: number
  pendientes_n: number
  pendientes_monto: number
  anterior_abierto: boolean
  /** Primer mes abierto de la serie: 'YYYY-MM-01'. */
  primer_abierto: string | null
  directos_sin_vinculo_n: number
  directos_sin_vinculo_monto: number
  horas_demanda_n: number
  horas_demanda_monto: number
  excedentes_n: number
  excedentes_monto: number
  /** null si el mes está cerrado. */
  bloqueos: number | null
  /** null si el mes está cerrado. */
  observaciones: number | null
  posterior_cerrado: boolean
}

/** Todos los meses de la serie (unas dos docenas), del más reciente al más antiguo. */
export async function listarMesesCierre(): Promise<FilaMesCierre[]> {
  const { data, error } = await supabase.from('v_estado_cierre').select('*').order('mes', { ascending: false })
  if (error) throw error
  return (data ?? []) as FilaMesCierre[]
}

/** Cierra el mes `ym` ('YYYY-MM'). La justificación solo se exige si hay observaciones; la BD valida todo. */
export async function cerrarMes(ym: string, justificacion: string): Promise<void> {
  const { error } = await supabase.rpc('cerrar_mes', { p_mes: ym, p_justificacion: justificacion })
  if (error) throw error
}

/** Reabre el mes `ym` ('YYYY-MM') con un motivo que queda en la bitácora. */
export async function reabrirMes(ym: string, motivo: string): Promise<void> {
  const { error } = await supabase.rpc('reabrir_mes', { p_mes: ym, p_motivo: motivo })
  if (error) throw error
}
