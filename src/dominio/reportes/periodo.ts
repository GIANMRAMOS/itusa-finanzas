/*
 * Periodo, pestañas y textos fijos de Reportes (EP-08). TypeScript puro.
 * El periodo siempre está dentro de un año (Año + Mes desde + Mes hasta), como el prototipo.
 */
import { etiquetaMes } from '../cierre'

export const PESTANAS = [
  ['resumen', 'Resumen'],
  ['servicio', 'Por servicio'],
  ['contratos', 'Contratos'],
  ['productividad', 'Productividad'],
  ['cuadre', 'Cuadre de migración'],
] as const

export type Pestana = (typeof PESTANAS)[number][0]

export function esPestana(valor: unknown): valor is Pestana {
  return PESTANAS.some(([clave]) => clave === valor)
}

/** El cuadre de migración compara el histórico completo: no usa el filtro de periodo (D-5). */
export function usaPeriodo(pestana: Pestana): boolean {
  return pestana !== 'cuadre'
}

export const MESES_OPCIONES: readonly { valor: string; texto: string }[] = [
  { valor: '01', texto: 'Ene' },
  { valor: '02', texto: 'Feb' },
  { valor: '03', texto: 'Mar' },
  { valor: '04', texto: 'Abr' },
  { valor: '05', texto: 'May' },
  { valor: '06', texto: 'Jun' },
  { valor: '07', texto: 'Jul' },
  { valor: '08', texto: 'Ago' },
  { valor: '09', texto: 'Sep' },
  { valor: '10', texto: 'Oct' },
  { valor: '11', texto: 'Nov' },
  { valor: '12', texto: 'Dic' },
]

export const SUBTITULO_REPORTES =
  'Salen de lo registrado: facturas emitidas por fecha de factura y egresos aprobados por fecha de pago'

/** Mes de la fuente de QuickBooks que viene incompleto (dato de la migración; se puede quitar sin tocar nada más). */
export const MES_FUENTE_INCOMPLETA = '2026-10'

const NOTA_FUENTE = 'Octubre 2026 viene incompleto en la fuente de QuickBooks.'

/** Periodo elegido en los filtros: año y meses 'MM'. */
export interface PeriodoReporte {
  anio: string
  desde: string
  hasta: string
}

/** Rango listo para consultar: fechas 'YYYY-MM-01' inclusivas, 'YYYY-MM' y cantidad de meses. */
export interface RangoReporte {
  desde: string
  hasta: string
  ym1: string
  ym2: string
  meses: number
}

/** Mes final por defecto de un año: el mes en curso si es el año de hoy; '12' si es otro año. */
export function mesHastaPorDefecto(anio: string, hoy: string): string {
  return anio === hoy.slice(0, 4) ? hoy.slice(5, 7) : '12'
}

/** Año de hoy, de Ene al mes en curso. `hoy` es 'YYYY-MM-DD' del servidor (A7). */
export function periodoInicial(hoy: string): PeriodoReporte {
  const anio = hoy.slice(0, 4)
  return { anio, desde: '01', hasta: mesHastaPorDefecto(anio, hoy) }
}

/** Años de v_periodos (de 'YYYY-MM-01'), del más reciente al más antiguo; siempre incluye el de hoy. */
export function aniosDisponibles(meses: readonly string[], hoy: string): string[] {
  const anios = new Set(meses.map((m) => m.slice(0, 4)))
  anios.add(hoy.slice(0, 4))
  return [...anios].sort().reverse()
}

/** Si "desde" queda después de "hasta", el otro selector se mueve al mismo mes: nunca hay rango vacío. */
export function ajustarRango(desde: string, hasta: string, cambiado: 'desde' | 'hasta'): { desde: string; hasta: string } {
  if (desde <= hasta) return { desde, hasta }
  return cambiado === 'desde' ? { desde, hasta: desde } : { desde: hasta, hasta }
}

/** rangoDe('2026', '01', '10') → desde '2026-01-01', hasta '2026-10-01', meses 10. */
export function rangoDe(anio: string, desde: string, hasta: string): RangoReporte {
  return {
    desde: `${anio}-${desde}-01`,
    hasta: `${anio}-${hasta}-01`,
    ym1: `${anio}-${desde}`,
    ym2: `${anio}-${hasta}`,
    meses: Number(hasta) - Number(desde) + 1,
  }
}

/** 'Ene 2026 – Oct 2026' */
export function textoPeriodo(r: RangoReporte): string {
  return `${etiquetaMes(r.desde)} – ${etiquetaMes(r.hasta)}`
}

export function subtituloReportes(r: RangoReporte): string {
  return `${SUBTITULO_REPORTES} · ${textoPeriodo(r)}`
}

export interface AvisoReporte {
  titulo: string
  detalle: string
}

/** Alerta de 2025: solo en el Resumen (HU-08.1 Esc. 3). */
export function aviso2025(anio: string, pestana: Pestana): AvisoReporte | null {
  if (anio !== '2025' || pestana !== 'resumen') return null
  return {
    titulo: 'En 2025 casi todo figura como «IT Services» (A demanda).',
    detalle: 'La clasificación por segmento solo es comparable desde 2026.',
  }
}

/** Nota de la fuente incompleta cuando el rango llega al mes marcado. */
export function notaFuente(r: RangoReporte): string | null {
  return r.ym1 <= MES_FUENTE_INCOMPLETA && r.ym2 >= MES_FUENTE_INCOMPLETA ? NOTA_FUENTE : null
}

/** 'reporte_resumen_2026-01_2026-10.csv'; el cuadre no lleva rango: 'reporte_cuadre.csv'. */
export function nombreArchivoCsv(pestana: Pestana, r: RangoReporte): string {
  if (!usaPeriodo(pestana)) return `reporte_${pestana}.csv`
  return `reporte_${pestana}_${r.ym1}_${r.ym2}.csv`
}

export function avisoCsv(nombre: string): string {
  return `CSV generado: ${nombre}`
}

function indiceMes(ym: string): number {
  return Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1
}

/**
 * Meses del rango en que el contrato está vigente (decisión GATE 1, opción B).
 * Un mes cuenta si el contrato ya empezó en él o antes y no terminó antes de él.
 * `inicio` y `fin` son fechas 'YYYY-MM-DD'; `fin` nulo = sin fecha de fin.
 */
export function mesesDeVigencia(inicio: string, fin: string | null, r: RangoReporte): number {
  const primero = Math.max(indiceMes(r.ym1), indiceMes(inicio.slice(0, 7)))
  const ultimo = fin === null ? indiceMes(r.ym2) : Math.min(indiceMes(r.ym2), indiceMes(fin.slice(0, 7)))
  return Math.max(0, ultimo - primero + 1)
}
