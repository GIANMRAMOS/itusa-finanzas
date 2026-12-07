import { supabase } from '@/servicios/supabase'
import type { PeriodoMes } from '@/dominio/periodos'

/** Meses con su estado (tabla `periodos`); un mes sin fila está abierto. */
export async function listarPeriodos(): Promise<PeriodoMes[]> {
  const { data, error } = await supabase.from('periodos').select('mes, estado').order('mes')
  if (error) throw error
  return (data ?? []) as PeriodoMes[]
}
