/*
 * Reglas de contratos. El estado del listado lo calcula la vista v_contratos;
 * aquí solo se calcula para la vista previa del formulario.
 */
import { ESTADO_CONTRATO } from './catalogos'
import { formatoMoneda, parsearNumero } from './dinero'
import { diasEntre } from './fechas'
import { normalizar } from './texto'
import type { Hallazgo } from './validacion'

export interface FormContrato {
  clienteId: string
  servicio: string
  inicio: string
  fin: string
  fee: string
  horas: string
  extra: string
  notas: string
}

export interface PeriodoContrato {
  codigo: string
  inicio: string
  fin: string | null
}

export interface ContextoContrato {
  /** Ids de los clientes que se pueden elegir (más el actual al editar). */
  clientesActivos: readonly number[]
  codigosServicio: readonly string[]
  /** Contratos del mismo cliente, sin el que se edita. */
  contratosDelCliente: readonly PeriodoContrato[]
  migrado: boolean
}

export type EstadoContrato = 'vigente' | 'por_vencer' | 'vencido' | 'sin_fecha_fin'

/** Nota del detalle de un contrato migrado de QuickBooks (HU-10.1, CP-10.1.5). */
export const NOTA_CONTRATO_MIGRADO =
  'Contrato migrado: el fee se derivó de la facturación recurrente de QuickBooks, sin fecha fin ni bolsa de horas.'

export const CHIPS_CONTRATO = [
  'Todos',
  'Requieren atención',
  'Vigente',
  'Por vencer',
  'Vencido',
  'Sin fecha fin',
  'Incompletos',
] as const

export function formContratoVacio(): FormContrato {
  return { clienteId: '', servicio: '', inicio: '', fin: '', fee: '', horas: '', extra: '', notas: '' }
}

/** Estado según la fecha fin, el "hoy" del servidor y los días de alerta. */
export function estadoContrato(fin: string | null | undefined, hoy: string, alertaDias: number): EstadoContrato {
  if (!fin) return 'sin_fecha_fin'
  if (fin < hoy) return 'vencido'
  if (diasEntre(fin, hoy) <= alertaDias) return 'por_vencer'
  return 'vigente'
}

/** Dos periodos se superponen si ninguno termina antes de que empiece el otro. */
export function seSuperpone(existente: { inicio: string; fin: string | null }, nuevo: { inicio: string; fin: string }): boolean {
  return (!existente.fin || !nuevo.inicio || existente.fin >= nuevo.inicio) && (!nuevo.fin || existente.inicio <= nuevo.fin)
}

/** Hallazgos del formulario de contrato, sin el resumen final. */
export function validarContrato(form: FormContrato, contexto: ContextoContrato): Hallazgo[] {
  const hallazgos: Hallazgo[] = []
  const clienteId = Number(form.clienteId)

  if (!form.clienteId || !contexto.clientesActivos.includes(clienteId)) {
    hallazgos.push({ tipo: 'err', texto: 'Elige un cliente.' })
  }
  if (!contexto.codigosServicio.includes(form.servicio)) hallazgos.push({ tipo: 'err', texto: 'Elige el servicio base.' })
  if (!form.inicio) hallazgos.push({ tipo: 'err', texto: 'Indica la fecha de inicio.' })

  if (!form.fin) {
    hallazgos.push({ tipo: 'warn', texto: 'Sin fecha fin: el contrato no podrá marcarse como vencido.' })
  } else if (form.inicio && form.fin <= form.inicio) {
    hallazgos.push({
      tipo: contexto.migrado ? 'warn' : 'err',
      texto:
        `El fin (${form.fin}) debe ser posterior al inicio (${form.inicio}).` +
        (contexto.migrado ? ' Contrato migrado: solo advertencia.' : ''),
    })
  }

  if (!(parsearNumero(form.fee) > 0)) hallazgos.push({ tipo: 'err', texto: 'El fee mensual debe ser mayor que $0.' })
  if (form.horas && !(parsearNumero(form.horas) > 0)) {
    hallazgos.push({ tipo: 'err', texto: 'Las horas incluidas deben ser mayores que 0.' })
  }
  if (form.horas && !(parsearNumero(form.extra) > 0)) {
    hallazgos.push({ tipo: 'err', texto: 'Con horas incluidas, indica la tarifa por hora extra.' })
  }

  const superpuesto = contexto.contratosDelCliente.find((k) => seSuperpone(k, { inicio: form.inicio, fin: form.fin }))
  if (superpuesto) {
    hallazgos.push({
      tipo: 'warn',
      texto: `Se superpone con ${superpuesto.codigo} (${superpuesto.inicio} a ${superpuesto.fin ?? 'sin fin'}) del mismo cliente.`,
    })
  }
  return hallazgos
}

/** Ayuda del campo fee: 'Valor anual: $14,400.00'. */
export function textoValorAnual(fee: string): string {
  const valor = parsearNumero(fee)
  return `Valor anual: ${formatoMoneda(Number.isFinite(valor) ? valor * 12 : 0)}`
}

/** Etiqueta del estado calculado para la vista previa; '—' si aún no hay "hoy". */
export function etiquetaEstadoContrato(fin: string, hoy: string | null, alertaDias: number | null): string {
  if (hoy === null || alertaDias === null) return '—'
  return ESTADO_CONTRATO[estadoContrato(fin || null, hoy, alertaDias)] ?? '—'
}

interface ContratoFiltrable {
  codigo: string
  cliente_nombre: string
  estado: string
  incompleto: boolean
}

/** Filtra por chip y por búsqueda sobre código y cliente. */
export function filtrarContratos<T extends ContratoFiltrable>(filas: readonly T[], chip: string, busqueda: string): T[] {
  const q = normalizar(busqueda)
  return filas
    .filter((k) => {
      switch (chip) {
        case 'Todos':
          return true
        case 'Requieren atención':
          return k.estado !== 'vigente'
        case 'Incompletos':
          return k.incompleto
        default:
          return ESTADO_CONTRATO[k.estado] === chip
      }
    })
    .filter((k) => !q || normalizar(`${k.codigo} ${k.cliente_nombre}`).includes(q))
}

interface ClienteOpcion {
  id: number
  nombre: string
  estado: string
  unificado_en: number | null
}

/** Clientes activos y no unificados; si el actual no está, se antepone con su motivo entre paréntesis. */
export function opcionesCliente(
  clientes: readonly ClienteOpcion[],
  actual: string,
): Array<{ valor: string; texto: string }> {
  const lista = clientes
    .filter((c) => c.estado === 'activo' && !c.unificado_en)
    .sort((a, b) => a.nombre.localeCompare(b.nombre))
    .map((c) => ({ valor: String(c.id), texto: c.nombre }))
  const cliente = actual ? clientes.find((c) => String(c.id) === actual) : undefined
  if (cliente && !lista.some((o) => o.valor === actual)) {
    lista.unshift({ valor: actual, texto: `${cliente.nombre} (${cliente.unificado_en ? 'unificado' : cliente.estado})` })
  }
  return [{ valor: '', texto: 'Elige un cliente' }, ...lista]
}
