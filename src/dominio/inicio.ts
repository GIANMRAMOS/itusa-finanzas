/*
 * Reglas de la pantalla de Inicio (EP-09). TypeScript puro: arma las tarjetas de pendientes con los
 * textos del prototipo, las insignias del menú y los KPI del año en curso.
 * Cada conteo usa el mismo criterio que el listado al que lleva su tarjeta (CP-09.1.1).
 */
import { formatoHoras, formatoMoneda, formatoMonedaEntera, formatoPorcentaje, redondear2 } from './dinero'
import { etiquetaMes } from './cierre'

export const TITULO_INICIO = 'Qué hay que hacer hoy'
export const SUBTITULO_PENDIENTES = 'Lo amarillo bloquea o distorsiona el cierre del mes'
export const NOTA_KPI = 'Solo cuenta facturas emitidas y egresos aprobados.'

const NOTA_AL_DIA = 'Al día'

/** Subconjunto de la fila de v_pendientes_inicio que usa el dominio. */
export interface PendientesInicio {
  /** 'YYYY-MM-DD' (fecha de hoy según el servidor). */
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
  /** 'YYYY-MM-01' en orden ascendente. */
  meses_abiertos: readonly string[]
}

/** Subconjunto de la fila de v_resultado_mes que usa el dominio. */
export interface ResultadoMes {
  /** 'YYYY-MM-01' */
  mes: string
  ingresos: number
  costo_directo: number
  mano_obra: number
  utilidad_bruta: number
  utilidad_operativa: number
}

/** Destino plano de navegación (compatible con RouteLocationRaw sin importar vue-router). */
export interface DestinoRuta {
  name: string
  query?: Record<string, string>
}

export type ClaveTarjetaPendiente =
  | 'por_aprobar'
  | 'borradores'
  | 'sin_vinculo'
  | 'horas_demanda'
  | 'contratos'
  | 'proyectos'
  | 'tecnicos'
  | 'duplicados'

export interface TarjetaPendiente {
  clave: ClaveTarjetaPendiente
  titulo: string
  conteo: string
  nota: string
  clase: 'ok' | 'crit' | ''
  etiqueta: 'Al día' | 'Afecta el cierre' | null
  cta: 'Ver' | 'Resolver'
  destino: DestinoRuta
}

export interface KpiInicio {
  etiqueta: string
  valor: string
  nota: string
  clave?: boolean
}

/** Resultado de detectarDuplicados (cliente.ts) en su forma mínima. */
export interface DuplicadosClientes {
  pares: readonly unknown[]
  porId: ReadonlyMap<number, readonly unknown[]>
}

/** 'Hoy es 2026-12-05 · Meses abiertos: Oct 2026, Nov 2026, Dic 2026' */
export function subtituloInicio(hoy: string, mesesAbiertos: readonly string[]): string {
  const abiertos = [...mesesAbiertos].sort().map(etiquetaMes)
  const meses = abiertos.length === 0 ? 'Todos los meses están cerrados' : `Meses abiertos: ${abiertos.join(', ')}`
  return `Hoy es ${hoy} · ${meses}`
}

/** Clientes con al menos un parecido: coincide con las filas del chip "Posibles duplicados" (decisión GATE 1, opción B). */
export function contarDuplicados(duplicados: DuplicadosClientes): number {
  return duplicados.porId.size
}

function entero(n: number): string {
  return n.toLocaleString('en-US')
}

interface DefinicionTarjeta {
  clave: ClaveTarjetaPendiente
  titulo: string
  conteoNumerico: number
  /** Texto del conteo; por defecto el entero con miles. */
  conteoTexto?: string
  nota: string
  critica: boolean
  destino: DestinoRuta
}

function armarTarjeta(d: DefinicionTarjeta): TarjetaPendiente {
  const hayPendientes = d.conteoNumerico > 0
  return {
    clave: d.clave,
    titulo: d.titulo,
    conteo: hayPendientes ? (d.conteoTexto ?? entero(d.conteoNumerico)) : '0',
    nota: hayPendientes ? d.nota : NOTA_AL_DIA,
    clase: !hayPendientes ? 'ok' : d.critica ? 'crit' : '',
    etiqueta: !hayPendientes ? 'Al día' : d.critica ? 'Afecta el cierre' : null,
    cta: hayPendientes ? 'Resolver' : 'Ver',
    destino: d.destino,
  }
}

/** Las 8 tarjetas de pendientes en el orden del prototipo; `duplicados` ya viene contado (contarDuplicados). */
export function tarjetasPendientes(p: PendientesInicio, duplicados: number): TarjetaPendiente[] {
  const tickets = p.horas_demanda_tickets
  const palabraTickets = tickets === 1 ? 'ticket' : 'tickets'
  return [
    armarTarjeta({
      clave: 'por_aprobar',
      titulo: 'Egresos por aprobar',
      conteoNumerico: p.egresos_por_aprobar_n,
      nota: `Desde ${formatoMonedaEntera(p.umbral)} requieren aprobación`,
      critica: true,
      destino: { name: 'egresos', query: { chip: 'Por aprobar' } },
    }),
    armarTarjeta({
      clave: 'borradores',
      titulo: 'Facturas en borrador',
      conteoNumerico: p.borradores_n,
      nota: 'No cuentan en el resultado hasta emitirse',
      critica: true,
      destino: { name: 'facturacion', query: { chip: 'Borrador', anio: 'Todos' } },
    }),
    armarTarjeta({
      clave: 'sin_vinculo',
      titulo: 'Costos directos sin vínculo en meses abiertos',
      conteoNumerico: p.directos_sin_vinculo_n,
      nota: `${formatoMoneda(p.directos_sin_vinculo_monto)} sin factura asociada`,
      critica: true,
      destino: { name: 'egresos', query: { chip: 'Directos sin vínculo en meses abiertos' } },
    }),
    armarTarjeta({
      clave: 'horas_demanda',
      titulo: 'Horas a demanda sin facturar',
      conteoNumerico: tickets,
      conteoTexto: `${formatoHoras(p.horas_demanda_horas)} h`,
      nota: `${tickets} ${palabraTickets} · ${formatoMoneda(p.horas_demanda_monto)} por facturar`,
      critica: true,
      destino: { name: 'horas' },
    }),
    armarTarjeta({
      clave: 'contratos',
      titulo: 'Contratos vencidos, por vencer o sin fin',
      conteoNumerico: p.contratos_atencion_n,
      nota: 'Completa fechas de fin y bolsas de horas',
      critica: false,
      destino: { name: 'contratos', query: { chip: 'Requieren atención' } },
    }),
    armarTarjeta({
      clave: 'proyectos',
      titulo: 'Proyectos en curso sin presupuesto',
      conteoNumerico: p.proyectos_sin_presupuesto_n,
      nota: 'Sin venta presupuestada no hay control de desvío',
      critica: false,
      destino: { name: 'proyectos', query: { chip: 'Sin presupuesto' } },
    }),
    armarTarjeta({
      clave: 'tecnicos',
      titulo: 'Técnicos sin costo hora',
      conteoNumerico: p.tecnicos_sin_costo_n,
      nota: 'Faltan horas productivas en Personal',
      critica: false,
      destino: { name: 'personal' },
    }),
    armarTarjeta({
      clave: 'duplicados',
      titulo: 'Clientes posiblemente duplicados',
      conteoNumerico: duplicados,
      nota: 'Revisa y unifica para no partir el historial',
      critica: false,
      destino: { name: 'clientes', query: { chip: 'Posibles duplicados' } },
    }),
  ]
}

/** Insignias del menú por clave de ruta; con 0 no se muestran (lo decide el menú). Sin datos: ninguna. */
export function insigniasMenu(p: PendientesInicio | null): Record<string, number> {
  if (!p) return {}
  return {
    inicio: p.egresos_por_aprobar_n + p.borradores_n,
    facturacion: p.borradores_n,
    egresos: p.egresos_por_aprobar_n,
    horas: p.horas_demanda_tickets,
    cierre: p.meses_abiertos.length,
  }
}

/** '2026-12-05' → '2026' */
export function anioDe(hoy: string): string {
  return hoy.slice(0, 4)
}

/** '2026' → 'Año 2026 a la fecha' */
export function tituloKpi(anio: string): string {
  return `Año ${anio} a la fecha`
}

/** Los 4 KPI del año: suma los meses de `anio` (abiertos y cerrados) de v_resultado_mes. */
export function kpisAnio(filas: readonly ResultadoMes[], anio: string): KpiInicio[] {
  const delAnio = filas.filter((f) => f.mes.slice(0, 4) === anio)
  const sumar = (campo: Exclude<keyof ResultadoMes, 'mes'>): number =>
    redondear2(delAnio.reduce((total, f) => total + f[campo], 0))
  const ingresos = sumar('ingresos')
  const directos = sumar('costo_directo')
  const manoObra = sumar('mano_obra')
  const utilidadBruta = sumar('utilidad_bruta')
  const utilidadOperativa = sumar('utilidad_operativa')
  return [
    { etiqueta: 'ingresos', valor: formatoMonedaEntera(ingresos), nota: 'facturas emitidas', clave: true },
    {
      etiqueta: 'costos directos + mano de obra',
      valor: formatoMonedaEntera(redondear2(directos + manoObra)),
      nota: `${formatoMonedaEntera(directos)} directos · ${formatoMonedaEntera(manoObra)} mano de obra`,
    },
    {
      etiqueta: 'utilidad bruta',
      valor: formatoMonedaEntera(utilidadBruta),
      nota: `margen ${formatoPorcentaje(utilidadBruta, ingresos)}`,
    },
    {
      etiqueta: 'utilidad operativa',
      valor: formatoMonedaEntera(utilidadOperativa),
      nota: `margen ${formatoPorcentaje(utilidadOperativa, ingresos)}`,
    },
  ]
}
