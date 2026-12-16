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

/** Tope de líneas por acción; es el mismo de las RPC asignar_lineas_factura y quitar_lineas_factura. */
export const MAX_SELECCION_LINEAS = 1000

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

/**
 * Facturas de un cliente para elegir la que se reparte a un proyecto o contrato: rango de fechas (inclusive, vacío =
 * sin límite) y estado de pago; de la más reciente a la más antigua.
 */
export function filtrarFacturasCliente<T extends { num: number; fecha: string; cobrada_el: string | null }>(
  filas: readonly T[],
  desde: string,
  hasta: string,
  cobro: FiltroCobro = 'todas',
): T[] {
  return filas
    .filter((f) => !desde || f.fecha >= desde)
    .filter((f) => !hasta || f.fecha <= hasta)
    .filter((f) => cobro === 'todas' || (cobro === 'pagadas') === (f.cobrada_el !== null))
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.num - a.num)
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

/** Segmento del listado y del detalle; una factura repartida entre varios destinos se muestra como «Repartida». */
export function segmentoFactura(f: { segmento: string; destino?: string | null }): string {
  return f.destino === 'repartida' ? 'Repartida' : segmentoCorto(f.segmento)
}

/** Destino al que se asignan líneas: un proyecto o un contrato del cliente. */
export interface DestinoLineas {
  tipo: 'proyecto' | 'contrato'
  id: number
  codigo: string
}

/** Campos de v_factura_lineas que decide la asignación. */
export interface LineaAsignable {
  proyecto_id: number | null
  contrato_id: number | null
  mes_cerrado: boolean
}

/** 'libre' = sin destino, 'propia' = ya en este destino, 'ajena' = en otro destino, 'mes_cerrado' = no se puede cambiar. */
export type EstadoAsignacion = 'libre' | 'propia' | 'ajena' | 'mes_cerrado'

export function estadoAsignacion(linea: LineaAsignable, destino: Pick<DestinoLineas, 'tipo' | 'id'>): EstadoAsignacion {
  if (linea.mes_cerrado) return 'mes_cerrado'
  if (linea.proyecto_id === null && linea.contrato_id === null) return 'libre'
  const propio = destino.tipo === 'proyecto' ? linea.proyecto_id === destino.id : linea.contrato_id === destino.id
  return propio ? 'propia' : 'ajena'
}

/** Solo las líneas libres (para asignar) y las propias (para quitar) se pueden elegir. */
export const esSeleccionable = (estado: EstadoAsignacion): boolean => estado === 'libre' || estado === 'propia'

/** Reparte la selección: las libres se pueden asignar al destino y las propias se pueden quitar. */
export function dividirLineas<T extends LineaAsignable & { id: number }>(
  lineas: readonly T[],
  ids: ReadonlySet<number>,
  destino: Pick<DestinoLineas, 'tipo' | 'id'>,
): { asignables: T[]; quitables: T[] } {
  const elegidas = lineas.filter((l) => ids.has(l.id))
  return {
    asignables: elegidas.filter((l) => estadoAsignacion(l, destino) === 'libre'),
    quitables: elegidas.filter((l) => estadoAsignacion(l, destino) === 'propia'),
  }
}

/** Destino de una línea para pantalla: su código o «Sin asignar». */
export const textoDestino = (linea: { destino_codigo: string | null }): string => linea.destino_codigo ?? 'Sin asignar'

/** Texto de la columna «Destino» del panel de asignación: dónde está la línea frente al destino abierto. */
export function textoAsignacion(estado: EstadoAsignacion, linea: { destino_codigo: string | null }, destino: Pick<DestinoLineas, 'codigo'>): string {
  if (estado === 'propia') return `Asignada a ${destino.codigo}`
  if (estado === 'ajena') return `Asignada a ${linea.destino_codigo ?? 'otro destino'}`
  if (estado === 'mes_cerrado') return linea.destino_codigo ? `${linea.destino_codigo} · mes cerrado` : 'Mes cerrado'
  return 'Sin asignar'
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
