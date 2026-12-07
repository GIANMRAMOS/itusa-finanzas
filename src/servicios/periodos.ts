import { supabase } from '@/servicios/supabase'
import type { PeriodoMes } from '@/dominio/periodos'

/**
 * Meses con su estado, leídos de `v_periodos`: la serie completa desde el primer mes con datos
 * hasta el mes en curso (un mes sin fila en `periodos` aparece como abierto).
 */
export async function listarPeriodos(): Promise<PeriodoMes[]> {
  const { data, error } = await supabase.from('v_periodos').select('mes, estado').order('mes')
  if (error) throw error
  return (data ?? []) as PeriodoMes[]
}
