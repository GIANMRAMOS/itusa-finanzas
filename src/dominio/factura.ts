/*
 * Reglas de facturación (EP-01): filtra el listado, calcula sus totales y da los textos de segmento, origen y pago.
 * Las facturas llegan por la carga de QuickBooks; aquí no se registran ni se editan. La única edición permitida es
 * marcarlas como pagadas (o quitar la marca), que en la base se llama «cobro» (F11).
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
  /** Fecha de cobro ('AAAA-MM-DD'); null = pendiente de pago. */
  cobrada_el: string | null
}

export type EstadoCobro = 'pagada' | 'pendiente'

/** Texto en pantalla de cada estado de pago. */
export const ETIQUETA_COBRO: Readonly<Record<EstadoCobro, string>> = {
  pagada: 'Pagada',
  pendiente: 'Pendiente de pago',
}

export type FiltroCobro = 'todas' | 'pendientes' | 'pagadas'

/** Opciones del filtro «Pago» del listado. */
export const FILTRO_COBRO: readonly { valor: FiltroCobro; texto: string }[] = [
  { valor: 'todas', texto: 'Todas' },
  { valor: 'pendientes', texto: 'Pendientes de pago' },
  { valor: 'pagadas', texto: 'Pagadas' },
]

/** Tope de facturas por acción masiva; es el mismo de las RPC marcar_facturas_cobradas y quitar_cobro_facturas. */
export const MAX_SELECCION_COBRO = 1000

export const estadoCobro = (f: Pick<FacturaListada, 'cobrada_el'>): EstadoCobro => (f.cobrada_el ? 'pagada' : 'pendiente')

/** Clase de fila: amarillo tenue si está pendiente de pago, celeste tenue si está pagada. */
export const claseFilaCobro = (f: Pick<FacturaListada, 'cobrada_el'>): 'rpagada' | 'rporcobrar' =>
  estadoCobro(f) === 'pagada' ? 'rpagada' : 'rporcobrar'

/** 'Pagada el 2026-11-28' o 'Pendiente de pago'. */
export const textoCobro = (f: Pick<FacturaListada, 'cobrada_el'>): string =>
  f.cobrada_el ? `${ETIQUETA_COBRO.pagada} el ${f.cobrada_el}` : ETIQUETA_COBRO.pendiente

/** Años del selector: los de los datos y el actual, del más reciente al más antiguo, más 'Todos'. */
export function opcionesAnio(filas: readonly Pick<FacturaListada, 'fecha'>[], anioActual: string): string[] {
  const anios = new Set<string>([anioActual, ...filas.map((f) => f.fecha.slice(0, 4))])
  return [...[...anios].sort((a, b) => b.localeCompare(a)), ANIO_TODOS]
}

/** Filtra por año, pago y búsqueda (número, cliente y descripción de línea); número descendente. */
export function filtrarFacturas<T extends FacturaListada>(
  filas: readonly T[],
  anio: string,
  busqueda: string,
  cobro: FiltroCobro = 'todas',
): T[] {
  const q = normalizar(busqueda)
  return filas
    .filter((f) => anio === ANIO_TODOS || f.fecha.startsWith(anio))
    .filter((f) => cobro === 'todas' || estadoCobro(f) === (cobro === 'pagadas' ? 'pagada' : 'pendiente'))
    .filter((f) => !q || normalizar(`${f.num} ${f.cliente_efectivo_nombre} ${f.descripciones ?? ''}`).includes(q))
    .sort((a, b) => b.num - a.num)
}

/** Totales del listado filtrado: cuántas facturas, cuántas pendientes de pago y cuántas pagadas, y el monto. */
export function totalesListado(
  filas: readonly FacturaListada[],
): { n: number; total: number; pendientes: number; pagadas: number } {
  const pagadas = filas.filter((f) => estadoCobro(f) === 'pagada').length
  return {
    n: filas.length,
    total: redondear2(filas.reduce((suma, f) => suma + f.total, 0)),
    pendientes: filas.length - pagadas,
    pagadas,
  }
}

/** Reparte la selección: las pendientes se pueden marcar como pagadas y las pagadas se pueden quitar. */
export function dividirSeleccion<T extends FacturaListada>(
  filas: readonly T[],
  ids: ReadonlySet<number>,
): { marcables: T[]; quitables: T[] } {
  const elegidas = filas.filter((f) => ids.has(f.id))
  return {
    marcables: elegidas.filter((f) => estadoCobro(f) === 'pendiente'),
    quitables: elegidas.filter((f) => estadoCobro(f) === 'pagada'),
  }
}

/**
 * Valida la fecha de cobro de una acción masiva: obligatoria, no futura y no anterior a la fecha de ninguna de las
 * facturas (la base rechaza todo si una no cumple). `hoy` es el del servidor.
 */
export function validarFechaCobro(
  fecha: string,
  hoy: string,
  facturas: readonly Pick<FacturaListada, 'num' | 'fecha'>[],
): { valido: boolean; error: string | null } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return { valido: false, error: 'Elige la fecha de cobro' }
  if (fecha > hoy) return { valido: false, error: 'La fecha de cobro no puede ser futura' }
  const posteriores = facturas.filter((f) => f.fecha > fecha)
  const [primera] = posteriores
  if (primera && posteriores.length === 1) {
    return { valido: false, error: `La factura ${primera.num} es del ${primera.fecha}: la fecha de cobro no puede ser anterior` }
  }
  if (primera) {
    const numeros = posteriores.map((f) => f.num).join(', ')
    return { valido: false, error: `Las facturas ${numeros} son más recientes: la fecha de cobro no puede ser anterior` }
  }
  return { valido: true, error: null }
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
