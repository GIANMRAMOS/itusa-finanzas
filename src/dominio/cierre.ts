/*
 * Reglas del cierre de periodo (EP-07). TypeScript puro: arma la lista de cierre de un mes con los
 * textos del prototipo, decide si se puede cerrar o reabrir y adelanta los avisos al usuario.
 * La base de datos es la autoridad: recalcula bloqueos y observaciones al cerrar.
 */
import { formatoPorcentaje } from './dinero'
import { mesDeFecha, nombreMes } from './fechas'

export const SUBTITULO_CIERRE =
  'Un mes cerrado no admite registros, cambios, anulaciones ni reversiones. Para cerrar no puede haber borradores ni egresos por aprobar; las observaciones se cierran con una justificación.'
export const TEXTO_INMUTABLE = 'Un mes cerrado no admite registros, cambios, anulaciones ni reversiones.'
export const AYUDA_BLOQUEOS = 'Resuelve los borradores, los egresos por aprobar y los meses anteriores abiertos.'
export const AYUDA_REAPERTURA = 'Mínimo 10 caracteres. Queda en la bitácora.'
export const MINIMO_TEXTO_CIERRE = 10

const TEXTO_MES_ANTERIOR = 'Hay un mes anterior abierto: ciérralo primero'
const ALERTA_POSTERIOR = 'Hay meses posteriores cerrados: reabre primero el más reciente.'
const ALERTA_EN_CURSO = 'El mes sigue en curso: se cierra cuando termine.'

/** Subconjunto de la fila de v_estado_cierre que usa el dominio. */
export interface MesCierre {
  /** 'YYYY-MM-01' */
  mes: string
  estado: 'abierto' | 'cerrado'
  en_curso: boolean
  /** 'YYYY-MM-DD' en America/New_York. */
  cerrado_el: string | null
  nota: string | null
  ingresos: number
  utilidad_operativa: number
  borradores_n: number
  borradores_monto: number
  pendientes_n: number
  pendientes_monto: number
  anterior_abierto: boolean
  /** 'YYYY-MM-01' del mes abierto más antiguo. */
  primer_abierto: string | null
  directos_sin_vinculo_n: number
  directos_sin_vinculo_monto: number
  horas_demanda_n: number
  horas_demanda_monto: number
  excedentes_n: number
  excedentes_monto: number
  posterior_cerrado: boolean
}

export type ClaveItemCierre =
  | 'borradores'
  | 'pendientes'
  | 'mes-anterior'
  | 'directos-sin-vinculo'
  | 'horas-demanda'
  | 'excedentes'

export type TipoItemCierre = 'Bloqueo' | 'Observación'

export interface ItemCierre {
  clave: ClaveItemCierre
  texto: string
  tipo: TipoItemCierre
  etiqueta: TipoItemCierre | 'Al día'
  conteo: number
  /** null cuando el ítem no tiene monto (el mes anterior abierto). */
  monto: number | null
  claseFila: 'rerr' | 'rwarn' | ''
}

/** Destino plano de navegación (compatible con RouteLocationRaw sin importar vue-router). */
export interface DestinoItem {
  name: string
  query?: Record<string, string>
  params?: Record<string, string>
}

export interface EstadoCierre {
  bloqueos: number
  observaciones: number
  exigeJustificacion: boolean
  etiquetaJustificacion: string
  faltan: number
  mensajeFaltan: string | null
  campoConError: boolean
  alertaBloqueos: string | null
  alertaEnCurso: string | null
  puedeCerrar: boolean
}

export interface EstadoReapertura {
  alertaPosterior: string | null
  puedeReabrir: boolean
}

export interface KpiMes {
  etiqueta: 'ingresos' | 'utilidad operativa' | 'bloqueos' | 'observaciones'
  valor: number
  nota?: string
}

/** '2026-10-01' → '2026-10' */
export function ymDe(mes: string): string {
  return mesDeFecha(mes)
}

/** '2026-10-01' → 'Oct 2026'; si no es un mes válido devuelve el texto recibido. */
export function etiquetaMes(mes: string): string {
  return nombreMes(ymDe(mes)) ?? mes
}

/** Cuenta caracteres como char_length de Postgres (no unidades UTF-16), sin espacios en los bordes. */
export function largoTexto(texto: string): number {
  return Array.from(texto.trim()).length
}

/** Bloqueos del mes calculados desde la fila (la vista los entrega nulos en un mes cerrado). */
function contarBloqueos(fila: MesCierre): number {
  return fila.borradores_n + fila.pendientes_n + (fila.anterior_abierto ? 1 : 0)
}

/** Observaciones del mes calculadas desde la fila. */
function contarObservaciones(fila: MesCierre): number {
  return fila.directos_sin_vinculo_n + fila.horas_demanda_n + fila.excedentes_n
}

function armarItem(
  clave: ClaveItemCierre,
  texto: string,
  tipo: TipoItemCierre,
  conteo: number,
  monto: number | null,
): ItemCierre {
  const claseConAlerta = tipo === 'Bloqueo' ? 'rerr' : 'rwarn'
  return {
    clave,
    texto,
    tipo,
    etiqueta: conteo > 0 ? tipo : 'Al día',
    conteo,
    monto,
    claseFila: conteo > 0 ? claseConAlerta : '',
  }
}

/** Los 6 ítems de la lista de cierre, en el orden del prototipo (mstat). */
export function itemsCierre(fila: MesCierre): ItemCierre[] {
  return [
    armarItem('borradores', 'Facturas en borrador', 'Bloqueo', fila.borradores_n, fila.borradores_monto),
    armarItem('pendientes', 'Egresos pendientes de aprobación', 'Bloqueo', fila.pendientes_n, fila.pendientes_monto),
    armarItem('mes-anterior', TEXTO_MES_ANTERIOR, 'Bloqueo', fila.anterior_abierto ? 1 : 0, null),
    armarItem(
      'directos-sin-vinculo',
      'Costos directos sin vínculo',
      'Observación',
      fila.directos_sin_vinculo_n,
      fila.directos_sin_vinculo_monto,
    ),
    armarItem(
      'horas-demanda',
      'Horas a demanda sin facturar',
      'Observación',
      fila.horas_demanda_n,
      fila.horas_demanda_monto,
    ),
    armarItem(
      'excedentes',
      'Contratos con horas excedentes sin facturar',
      'Observación',
      fila.excedentes_n,
      fila.excedentes_monto,
    ),
  ]
}

/** Dónde se resuelve cada ítem ("ir a resolver"). */
export function destinoItem(clave: ClaveItemCierre, fila: MesCierre): DestinoItem {
  switch (clave) {
    case 'borradores':
      return { name: 'facturacion', query: { chip: 'Borrador', anio: 'Todos' } }
    case 'pendientes':
      return { name: 'egresos', query: { chip: 'Por aprobar' } }
    case 'mes-anterior':
      return fila.primer_abierto
        ? { name: 'cierre-mes', params: { ym: ymDe(fila.primer_abierto) } }
        : { name: 'cierre' }
    case 'directos-sin-vinculo':
      return { name: 'egresos', query: { chip: 'Directos sin vínculo en meses abiertos' } }
    case 'horas-demanda':
    case 'excedentes':
      return { name: 'horas' }
  }
}

/** Texto de una celda de conteo: '—' en un mes cerrado (valor nulo). */
export function celdaConteo(valor: number | null): string {
  return valor === null ? '—' : String(valor)
}

/** Clase de la celda de conteo: 'neg' para bloqueos, 'warnt' para observaciones, '' sin pendientes. */
export function claseConteo(columna: 'bloqueos' | 'observaciones', valor: number | null): 'neg' | 'warnt' | '' {
  if (valor === null || valor <= 0) return ''
  return columna === 'bloqueos' ? 'neg' : 'warnt'
}

/** '3 meses abiertos: Oct 2026, Nov 2026, Dic 2026' (cronológico). */
export function subtituloMeses(filas: readonly Pick<MesCierre, 'mes' | 'estado'>[]): string {
  const abiertos = filas
    .filter((f) => f.estado === 'abierto')
    .map((f) => f.mes)
    .sort()
    .map(etiquetaMes)
  if (abiertos.length === 0) return 'Todos los meses están cerrados'
  const palabra = abiertos.length === 1 ? 'mes abierto' : 'meses abiertos'
  return `${abiertos.length} ${palabra}: ${abiertos.join(', ')}`
}

/** Estado del formulario de cierre: bloqueos, justificación exigida y si el botón se habilita. */
export function estadoCierre(
  fila: MesCierre,
  justificacion: string,
  opciones: { enCursoBloquea: boolean },
): EstadoCierre {
  const bloqueos = contarBloqueos(fila)
  const observaciones = contarObservaciones(fila)
  const exigeJustificacion = observaciones > 0
  const largo = largoTexto(justificacion)
  const faltan = exigeJustificacion ? Math.max(0, MINIMO_TEXTO_CIERRE - largo) : 0
  const alertaEnCurso = opciones.enCursoBloquea && fila.en_curso ? ALERTA_EN_CURSO : null
  return {
    bloqueos,
    observaciones,
    exigeJustificacion,
    etiquetaJustificacion: exigeJustificacion
      ? `Justificación de observaciones (mínimo ${MINIMO_TEXTO_CIERRE} caracteres)`
      : 'Justificación de observaciones',
    faltan,
    mensajeFaltan: faltan > 0 ? `Faltan ${faltan} caracteres` : null,
    campoConError: faltan > 0 && largo > 0,
    alertaBloqueos: bloqueos > 0 ? `No se puede cerrar: hay ${bloqueos} bloqueos.` : null,
    alertaEnCurso,
    puedeCerrar: fila.estado === 'abierto' && bloqueos === 0 && faltan === 0 && alertaEnCurso === null,
  }
}

/** Estado del formulario de reapertura: solo el mes cerrado más reciente se puede reabrir. */
export function estadoReapertura(fila: MesCierre, motivo: string): EstadoReapertura {
  return {
    alertaPosterior: fila.posterior_cerrado ? ALERTA_POSTERIOR : null,
    puedeReabrir:
      fila.estado === 'cerrado' && largoTexto(motivo) >= MINIMO_TEXTO_CIERRE && !fila.posterior_cerrado,
  }
}

/** 'Sep 2026 está cerrado desde 2026-10-31.' (la nota del mes va en una segunda línea). */
export function alertaCerrado(fila: MesCierre): string {
  const mes = etiquetaMes(fila.mes)
  return fila.cerrado_el ? `${mes} está cerrado desde ${fila.cerrado_el}.` : `${mes} está cerrado.`
}

/** Tarjetas del resumen del mes; en un mes cerrado solo ingresos y utilidad operativa. */
export function kpisMes(fila: MesCierre): KpiMes[] {
  const ingresos: KpiMes = { etiqueta: 'ingresos', valor: fila.ingresos }
  if (fila.estado === 'cerrado') {
    return [ingresos, { etiqueta: 'utilidad operativa', valor: fila.utilidad_operativa }]
  }
  const bloqueos = contarBloqueos(fila)
  const observaciones = contarObservaciones(fila)
  return [
    ingresos,
    {
      etiqueta: 'utilidad operativa',
      valor: fila.utilidad_operativa,
      nota: `margen ${formatoPorcentaje(fila.utilidad_operativa, fila.ingresos)}`,
    },
    { etiqueta: 'bloqueos', valor: bloqueos, nota: bloqueos > 0 ? 'impiden cerrar' : 'ninguno' },
    { etiqueta: 'observaciones', valor: observaciones, nota: observaciones > 0 ? 'requieren justificación' : 'ninguna' },
  ]
}

/** Píldoras del encabezado del panel. */
export function pildorasMes(fila: MesCierre): string[] {
  if (fila.estado === 'cerrado') return ['Cerrado']
  return ['Abierto', contarBloqueos(fila) > 0 ? 'Bloqueo' : 'Sin bloqueos']
}

/** 'Oct 2026 cerrado.' */
export function avisoCierre(fila: Pick<MesCierre, 'mes'>): string {
  return `${etiquetaMes(fila.mes)} cerrado.`
}

/** 'Sep 2026 reabierto.' */
export function avisoReapertura(fila: Pick<MesCierre, 'mes'>): string {
  return `${etiquetaMes(fila.mes)} reabierto.`
}
