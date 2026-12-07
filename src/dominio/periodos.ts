/*
 * Periodos contables (meses abiertos y cerrados). Un mes sin fila en `periodos` está abierto,
 * igual que en la base de datos (`interno.mes_cerrado`).
 */
import { mesDeFecha, nombreMes } from './fechas'

/** Fila de la tabla `periodos`: `mes` llega como fecha del día 1 (YYYY-MM-01). */
export interface PeriodoMes {
  mes: string
  estado: 'abierto' | 'cerrado'
}

/** La fecha cae en un mes cerrado. Sin fila para el mes, se considera abierto. */
export function mesCerrado(fecha: string, periodos: readonly PeriodoMes[]): boolean {
  const mes = mesDeFecha(fecha)
  return periodos.some((p) => mesDeFecha(p.mes) === mes && p.estado === 'cerrado')
}

/** 'Oct 2026, Nov 2026, Dic 2026': los meses abiertos en orden cronológico. */
export function textoMesesAbiertos(periodos: readonly PeriodoMes[]): string {
  return periodos
    .filter((p) => p.estado === 'abierto')
    .map((p) => mesDeFecha(p.mes))
    .sort()
    .map((mes) => nombreMes(mes))
    .filter((nombre): nombre is string => nombre !== null)
    .join(', ')
}
