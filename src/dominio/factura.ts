/*
 * Reglas de facturación (EP-01), solo lectura: filtra el listado, calcula sus totales y da los textos
 * de segmento y origen. Las facturas llegan por la carga de QuickBooks; aquí no se registran ni se editan.
 * TypeScript puro: sin Vue ni Supabase.
 */
import { ORIGEN_FACTURA, SEGMENTO_FACTURA } from './catalogos'
import { redondear2 } from './dinero'
import { normalizar } from './texto'

export const ANIO_TODOS = 'Todos'

/** Texto del detalle: 'Recurrente (anual)'. */
export const textoSegmento = (segmento: string): string => SEGMENTO_FACTURA[segmento] ?? segmento

/** Texto del listado y el detalle: 'Recurrente'. */
export function segmentoCorto(segmento: string): string {
  return segmento === 'recurrente' ? 'Recurrente' : textoSegmento(segmento)
}

/** Campos de v_facturas_listado que usan el filtro, los totales y la ficha. */
export interface FacturaListada {
  id: number
  num: number
  fecha: string
  origen: string
  lote_codigo: string | null
  cliente_efectivo_nombre: string
  descripciones: string | null
  total: number
}

/** Años del selector: los de los datos y el actual, del más reciente al más antiguo, más 'Todos'. */
export function opcionesAnio(filas: readonly Pick<FacturaListada, 'fecha'>[], anioActual: string): string[] {
  const anios = new Set<string>([anioActual, ...filas.map((f) => f.fecha.slice(0, 4))])
  return [...[...anios].sort((a, b) => b.localeCompare(a)), ANIO_TODOS]
}

/** Filtra por año y búsqueda (número, cliente y descripción de línea); número descendente. */
export function filtrarFacturas<T extends FacturaListada>(filas: readonly T[], anio: string, busqueda: string): T[] {
  const q = normalizar(busqueda)
  return filas
    .filter((f) => anio === ANIO_TODOS || f.fecha.startsWith(anio))
    .filter((f) => !q || normalizar(`${f.num} ${f.cliente_efectivo_nombre} ${f.descripciones ?? ''}`).includes(q))
    .sort((a, b) => b.num - a.num)
}

/** Totales del listado filtrado. */
export function totalesListado(filas: readonly FacturaListada[]): { n: number; total: number } {
  return { n: filas.length, total: redondear2(filas.reduce((suma, f) => suma + f.total, 0)) }
}

/** Título y sugerencia del listado sin resultados. */
export function vacioListado(): { titulo: string; sugerencia: string } {
  return {
    titulo: 'No hay facturas con estos filtros',
    sugerencia: 'Prueba con otro año o limpia la búsqueda.',
  }
}

/** Origen para pantalla: 'Sistema', 'Histórico' o el código del lote (L-001). */
export function textoOrigen(origen: string, loteCodigo: string | null): string {
  if (origen === 'carga' && loteCodigo) return loteCodigo
  return ORIGEN_FACTURA[origen] ?? origen
}
