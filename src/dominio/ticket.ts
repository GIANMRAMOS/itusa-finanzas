/*
 * Reglas de horas y tickets (EP-03). TypeScript puro: valida el registro de un ticket en vivo con los
 * textos del prototipo, calcula las horas a cobrar, el valor y el costo, mide el consumo de la bolsa
 * de un contrato, filtra el registro y prellena la factura de horas. La base de datos es la autoridad:
 * aquí solo se adelanta el aviso al usuario.
 */
import { FACTURADO_TICKET } from './catalogos'
import { formatoHoras, formatoMoneda, parsearNumero, redondear2 } from './dinero'
import type { FacturaBuscada } from './egreso'
import { esFechaIso, formFacturaVacio, type FormFactura } from './factura'
import { mesDeFecha, nombreMes, ultimoDiaMes } from './fechas'
import { mesCerrado, type PeriodoMes } from './periodos'
import { normalizar } from './texto'
import { hayErrores, type Hallazgo } from './validacion'

export { formatoHoras }

export interface FormTicket {
  codigo: string
  fecha: string
  tecnicoId: string
  clienteId: string
  /** Código del contrato (CTR-007) o del proyecto (PRY-1287); vacío si es a demanda. */
  referencia: string
  servicio: string
  /** Línea de factura que cubre el ticket: '3886-1'; vacío si no se vincula. */
  lineaFactura: string
  horas: string
  ajuste: string
  descripcion: string
}

/** Lo mínimo de un ticket ya registrado para detectar duplicados, la jornada y el consumo de la bolsa. */
export interface TicketResumen {
  codigo: string
  fecha: string
  tecnico_id: number
  contrato_id: number | null
  horas: number
}

export interface TecnicoTicket {
  id: number
  nombre: string
  tipo: string
  costo_hora: number | null
}

export interface ClienteTicket {
  id: number
  nombre: string
  unificado_en: number | null
}

export interface ContratoTicket {
  id: number
  codigo: string
  cliente_id: number
  inicio: string
  fin: string | null
  horas_incluidas: number | null
  tarifa_extra: number | null
}

export interface ProyectoTicket {
  codigo: string
  cliente_id: number
  estado: string
}

export interface ParametrosHoras {
  fraccion: number
  minimo: number
  tarifa: number
}

export interface ContextoTicket {
  hoy: string
  periodos: readonly PeriodoMes[]
  tickets: readonly TicketResumen[]
  tecnicos: readonly TecnicoTicket[]
  clientes: readonly ClienteTicket[]
  contratos: readonly ContratoTicket[]
  proyectos: readonly ProyectoTicket[]
  servicios: readonly { codigo: string }[]
  parametros: ParametrosHoras
  /** Resultado de la última búsqueda de la factura de la línea; null si aún no se ha buscado ninguna. */
  factura: FacturaBuscada | null
}

export interface CalculoTicket {
  horasCobrar: number
  tarifa: number
  valor: number
  /** Null si el técnico es subcontratado (su costo llega por egresos) o no tiene costo hora. */
  costoHora: number | null
  costo: number
  margen: number
  subcontratado: boolean
}

export interface ConsumoBolsa {
  previas: number
  total: number
  excedente: number
  monto: number
  /** Porcentaje (0 a 100) de la barra ya consumido por otros tickets del mes. */
  anchoPrevio: number
  /** Porcentaje (0 a 100) de la barra que añade este ticket. */
  anchoNuevo: number
  texto: string
}

export interface ResultadoValidacionTicket {
  /** Con el resumen ('Listo para registrar.') al inicio cuando no hay errores. */
  hallazgos: Hallazgo[]
  errores: number
  advertencias: number
  calculo: CalculoTicket
  /** Consumo de la bolsa del contrato elegido; null si no hay contrato con bolsa. */
  bolsa: ConsumoBolsa | null
}

/** Ticket del registro (fila de v_tickets_listado) con lo que usa el prellenado de la factura. */
export interface TicketPrellenable {
  id: number
  codigo: string
  descripcion: string | null
  servicio_codigo: string | null
  horas_cobrar: number
  tarifa: number
  cliente_efectivo_id: number
  contrato_id: number | null
  proyecto_id: number | null
  estado_facturacion: string
}

/** Fila de v_bolsas_mes con lo que usa el prellenado de la factura del excedente. */
export interface BolsaMes {
  contrato_id: number
  contrato_codigo: string
  cliente_id: number
  servicio_codigo: string
  /** Mes de la bolsa: YYYY-MM (o YYYY-MM-01). */
  mes: string
  excedente: number
  tarifa: number
  facturado: boolean
}

export interface FacturaPrellenada {
  /** Null si ya no hay nada que facturar. */
  form: FormFactura | null
  nota: string
}

const HORAS_MAXIMO = 12
const JORNADA_MAXIMA = 16
const AJUSTE_LIMITE = 1000
const PATRON_LINEA = /^(\d{1,9})-(\d{1,4})$/

/** Formulario nuevo: fecha de hoy y el resto vacío. */
export function formTicketVacio(hoy: string): FormTicket {
  return {
    codigo: '',
    fecha: hoy,
    tecnicoId: '',
    clienteId: '',
    referencia: '',
    servicio: '',
    lineaFactura: '',
    horas: '',
    ajuste: '',
    descripcion: '',
  }
}

/** Una referencia PRY es un proyecto; sin referencia o con contrato, el ticket viene de NinjaOne. */
export function origenDeReferencia(referencia: string): 'proyecto' | 'ninjaone' {
  return referencia.startsWith('PRY') ? 'proyecto' : 'ninjaone'
}

/** Ajuste escrito como número ≥ 0 y menor que 1,000; null si está vacío; NaN si es inválido. */
function leerAjuste(ajuste: string | number | null): number | null {
  if (ajuste === null || String(ajuste).trim() === '') return null
  const valor = parsearNumero(ajuste)
  return Number.isNaN(valor) || valor < 0 || valor >= AJUSTE_LIMITE ? NaN : redondear2(valor)
}

/**
 * Horas a cobrar: el ajuste manual (sin redondeo) o, si no hay, el mayor entre el mínimo y las horas
 * redondeadas hacia arriba a la fracción. Se calcula en centésimas enteras para evitar ruido de flotante.
 */
export function horasACobrar(
  horas: number,
  ajuste: string | number | null,
  parametros: Pick<ParametrosHoras, 'fraccion' | 'minimo'>,
): number {
  const manual = leerAjuste(ajuste)
  if (manual !== null && !Number.isNaN(manual)) return manual
  const centesimasHoras = Math.round(horas * 100)
  const centesimasFraccion = Math.round(parametros.fraccion * 100)
  const centesimasMinimo = Math.round(parametros.minimo * 100)
  const redondeadas = Math.ceil(centesimasHoras / centesimasFraccion - 1e-9) * centesimasFraccion
  return Math.max(centesimasMinimo, redondeadas) / 100
}

/** Tarifa por hora: la tarifa extra del contrato si la tiene; si no, la estándar. */
export function tarifaTicket(contrato: Pick<ContratoTicket, 'tarifa_extra'> | null, tarifaEstandar: number): number {
  return contrato?.tarifa_extra ?? tarifaEstandar
}

function contratoDeReferencia(referencia: string, contratos: readonly ContratoTicket[]): ContratoTicket | null {
  return referencia.startsWith('CTR') ? (contratos.find((c) => c.codigo === referencia) ?? null) : null
}

/** Horas invertidas del formulario; 0 si no son un número positivo (como el prototipo). */
function horasInvertidas(texto: string): number {
  const valor = parsearNumero(texto)
  return valor > 0 ? redondear2(valor) : 0
}

/** Horas a cobrar, tarifa, valor, costo y margen del ticket que se está escribiendo. */
export function calcularTicket(
  form: FormTicket,
  contexto: Pick<ContextoTicket, 'tecnicos' | 'contratos' | 'parametros'>,
): CalculoTicket {
  const horas = horasInvertidas(form.horas)
  const tecnico = contexto.tecnicos.find((t) => t.id === Number(form.tecnicoId))
  const subcontratado = tecnico?.tipo === 'subcontratado'
  const costoHora = subcontratado ? null : (tecnico?.costo_hora ?? null)
  const contrato = contratoDeReferencia(form.referencia, contexto.contratos)
  const horasCobrar = horasACobrar(horas, form.ajuste, contexto.parametros)
  const tarifa = tarifaTicket(contrato, contexto.parametros.tarifa)
  const valor = redondear2(horasCobrar * tarifa)
  const costo = redondear2(horas * (costoHora ?? 0))
  return { horasCobrar, tarifa, valor, costoHora, costo, margen: redondear2(valor - costo), subcontratado }
}

/** 'vía egresos' para el subcontratado; si no, el costo hora en dólares. */
export function textoCostoHoraTicket(fila: { subcontratado: boolean; costo_hora: number | null }): string {
  return fila.subcontratado ? 'vía egresos' : formatoMoneda(fila.costo_hora)
}

/** Horas invertidas por el técnico en la fecha, sumando los tickets ya registrados. */
export function horasDelDia(tickets: readonly TicketResumen[], tecnicoId: number, fecha: string): number {
  const centesimas = tickets
    .filter((t) => t.tecnico_id === tecnicoId && t.fecha === fecha)
    .reduce((suma, t) => suma + Math.round(t.horas * 100), 0)
  return centesimas / 100
}

/**
 * Consumo de la bolsa del contrato en el mes (YYYY-MM): suma las horas invertidas (no las a cobrar)
 * de los tickets del contrato en ese mes. Un mes no compensa a otro.
 */
export function consumoBolsa(
  tickets: readonly TicketResumen[],
  contrato: Pick<ContratoTicket, 'id' | 'horas_incluidas' | 'tarifa_extra'>,
  mes: string,
  horasNuevas: number,
  tarifaEstandar: number,
): ConsumoBolsa {
  const incluidas = contrato.horas_incluidas ?? 0
  const previas =
    tickets
      .filter((t) => t.contrato_id === contrato.id && mesDeFecha(t.fecha) === mes)
      .reduce((suma, t) => suma + Math.round(t.horas * 100), 0) / 100
  const total = redondear2(previas + horasNuevas)
  const excedente = Math.max(0, redondear2(total - incluidas))
  const tarifa = tarifaTicket(contrato, tarifaEstandar)
  const monto = redondear2(excedente * tarifa)
  const porcentaje = (horas: number): number => (incluidas > 0 ? (horas / incluidas) * 100 : 0)
  const anchoPrevio = Math.min(100, porcentaje(previas))
  const anchoNuevo = Math.min(100 - anchoPrevio, porcentaje(horasNuevas))
  let texto = `${formatoHoras(previas)} de ${formatoHoras(incluidas)} h consumidas en ${nombreMes(mes) ?? mes}; con este ticket ${formatoHoras(total)} h`
  if (excedente > 0) {
    texto += `; ${formatoHoras(excedente)} h excedentes × ${formatoMoneda(tarifa)} = ${formatoMoneda(monto)} por facturar`
  }
  return {
    previas,
    total,
    excedente,
    monto,
    anchoPrevio: Math.round(anchoPrevio * 10) / 10,
    anchoNuevo: Math.round(anchoNuevo * 10) / 10,
    texto,
  }
}

/** Cliente efectivo: el destino si el cliente fue unificado en otro. */
function clienteEfectivo(cliente: ClienteTicket, clientes: readonly ClienteTicket[]): ClienteTicket {
  return clientes.find((c) => c.id === cliente.unificado_en) ?? cliente
}

/**
 * Valida el formulario en el orden y con los textos de dr_horas del prototipo. El contrato vencido o
 * no iniciado se compara con la fecha del ticket (no con "hoy"), igual que la base de datos.
 */
export function validarTicket(form: FormTicket, contexto: ContextoTicket): ResultadoValidacionTicket {
  const hallazgos: Hallazgo[] = []
  const err = (texto: string): void => {
    hallazgos.push({ tipo: 'err', texto })
  }
  const warn = (texto: string): void => {
    hallazgos.push({ tipo: 'warn', texto })
  }

  const codigo = form.codigo.trim()
  if (!codigo) {
    err('Indica el número de ticket.')
  } else if (contexto.tickets.some((t) => t.codigo.trim().toLowerCase() === codigo.toLowerCase())) {
    err(`El ticket ${codigo} ya está registrado.`)
  }

  const fechaValida = esFechaIso(form.fecha)
  if (!fechaValida) {
    err('Fecha inválida.')
  } else if (mesCerrado(form.fecha, contexto.periodos)) {
    err(`El mes de ${form.fecha} está cerrado.`)
  } else if (form.fecha > contexto.hoy) {
    err('La fecha no puede ser futura.')
  }

  const tecnico = form.tecnicoId ? contexto.tecnicos.find((t) => t.id === Number(form.tecnicoId)) : undefined
  if (!tecnico) {
    err('Elige un técnico.')
  } else if (tecnico.tipo === 'subcontratado') {
    hallazgos.push({ tipo: 'info', texto: `${tecnico.nombre} es subcontratado: su costo se registra por sus pagos en egresos.` })
  } else if (tecnico.costo_hora === null) {
    err(`Falta el costo hora de ${tecnico.nombre}: completa sus horas productivas en Personal.`)
  }

  const cliente = form.clienteId ? contexto.clientes.find((c) => c.id === Number(form.clienteId)) : undefined
  if (!cliente) err('Elige un cliente.')

  const referencia = form.referencia
  const contrato = contratoDeReferencia(referencia, contexto.contratos)
  if (referencia.startsWith('CTR')) {
    if (!contrato || contrato.cliente_id !== cliente?.id) {
      err(`La referencia ${referencia} no es de este cliente.`)
    } else if (fechaValida && contrato.inicio > form.fecha) {
      err(`El contrato ${referencia} aún no inicia (${contrato.inicio}).`)
    } else if (fechaValida && contrato.fin && contrato.fin < form.fecha) {
      err(`El contrato ${referencia} está vencido.`)
    }
  } else if (referencia) {
    const proyecto = contexto.proyectos.find((p) => p.codigo === referencia)
    if (!proyecto || proyecto.cliente_id !== cliente?.id) {
      err(`La referencia ${referencia} no es de este cliente.`)
    } else if (proyecto.estado !== 'en_curso') {
      err(`El proyecto ${referencia} no está en curso.`)
    }
  }

  if (!contexto.servicios.some((s) => s.codigo === form.servicio)) {
    err(form.servicio ? `El código de servicio ${form.servicio} no existe.` : 'Elige un código de servicio.')
  }

  const horasLeidas = parsearNumero(form.horas)
  const horas = Number.isNaN(horasLeidas) ? NaN : redondear2(horasLeidas)
  if (!(horas > 0)) {
    err('Las horas deben ser mayores que 0.')
  } else if (horas > HORAS_MAXIMO) {
    err('Máximo 12 h por ticket.')
  }
  if (Number.isNaN(leerAjuste(form.ajuste))) err('El ajuste debe ser un número mayor o igual a 0.')

  if (tecnico && horas > 0 && fechaValida) {
    const delDia = redondear2(horasDelDia(contexto.tickets, tecnico.id, form.fecha) + horas)
    if (delDia > JORNADA_MAXIMA) warn(`${tecnico.nombre} pasaría de 16 h el ${form.fecha} (${formatoHoras(delDia)} h).`)
  }

  const linea = form.lineaFactura.trim()
  if (linea) {
    const partes = PATRON_LINEA.exec(linea)
    if (!partes) {
      err('Escribe la línea como número de factura y línea (ej. 3883-1).')
    } else if (contexto.factura && contexto.factura.buscada === partes[1]) {
      const { fila, lineas } = contexto.factura
      if (!fila) {
        err(`La línea de factura ${linea} no existe.`)
      } else if (fila.estado !== 'emitida') {
        err(`La factura de la línea ${linea} no está emitida.`)
      } else if (!lineas.some((l) => l.n === Number(partes[2]))) {
        err(`La línea de factura ${linea} no existe.`)
      } else if (cliente && fila.cliente_efectivo_nombre !== clienteEfectivo(cliente, contexto.clientes).nombre) {
        err(`La línea ${linea} es de otro cliente.`)
      } else if ((fila.referencia ?? '') !== referencia) {
        warn(`La línea ${linea} es de otra referencia (${fila.referencia ?? 'a demanda'}).`)
      }
    }
  }

  const errores = hallazgos.filter((h) => h.tipo === 'err').length
  const advertencias = hallazgos.filter((h) => h.tipo === 'warn').length
  const bolsa =
    contrato?.horas_incluidas && fechaValida
      ? consumoBolsa(contexto.tickets, contrato, mesDeFecha(form.fecha), horas > 0 ? horas : 0, contexto.parametros.tarifa)
      : null
  return {
    hallazgos: hayErrores(hallazgos) ? hallazgos : [{ tipo: 'ok', texto: 'Listo para registrar.' }, ...hallazgos],
    errores,
    advertencias,
    calculo: calcularTicket(form, contexto),
    bolsa,
  }
}

/** 'sí', 'no' o 'bolsa' para la columna Facturado del registro. */
export const textoFacturado = (estado: string): string => FACTURADO_TICKET[estado] ?? estado

interface TicketFiltrable {
  codigo: string
  fecha: string
  descripcion: string | null
  cliente_efectivo_nombre: string
  tecnico_nombre: string
}

/** Filtra por ticket, descripción, cliente efectivo o técnico (sin tildes ni mayúsculas); fecha descendente. */
export function filtrarTickets<T extends TicketFiltrable>(filas: readonly T[], busqueda: string): T[] {
  const q = normalizar(busqueda)
  return filas
    .filter(
      (f) =>
        !q ||
        normalizar(`${f.codigo} ${f.descripcion ?? ''} ${f.cliente_efectivo_nombre} ${f.tecnico_nombre}`).includes(q),
    )
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || a.codigo.localeCompare(b.codigo))
}

/** Totales del registro filtrado: horas invertidas y a cobrar, valor, costo y margen. */
export function totalesTickets(
  filas: readonly { horas: number; horas_cobrar: number; valor: number; costo: number }[],
): { horas: number; horasCobrar: number; valor: number; costo: number; margen: number } {
  const sumar = (campo: 'horas' | 'horas_cobrar' | 'valor' | 'costo'): number =>
    redondear2(filas.reduce((suma, f) => suma + f[campo], 0))
  const valor = sumar('valor')
  const costo = sumar('costo')
  return { horas: sumar('horas'), horasCobrar: sumar('horas_cobrar'), valor, costo, margen: redondear2(valor - costo) }
}

/** Totales de "A demanda sin facturar": tickets, horas a cobrar y monto. */
export function totalesADemanda(
  filas: readonly { tickets: number; horas_cobrar: number; monto: number }[],
): { tickets: number; horasCobrar: number; monto: number } {
  return {
    tickets: filas.reduce((suma, f) => suma + f.tickets, 0),
    horasCobrar: redondear2(filas.reduce((suma, f) => suma + f.horas_cobrar, 0)),
    monto: redondear2(filas.reduce((suma, f) => suma + f.monto, 0)),
  }
}

/** Una fila de bolsa con excedente sin facturar se puede facturar; el resto no hace nada. */
export function accionBolsa(fila: Pick<BolsaMes, 'excedente' | 'facturado'>): 'facturar' | null {
  return fila.excedente > 0 && !fila.facturado ? 'facturar' : null
}

/** Subtítulo de la pantalla: la regla de redondeo y la tarifa estándar. */
export function subtituloHoras(parametros: ParametrosHoras): string {
  return `Horas a cobrar = máx(${formatoHoras(parametros.minimo)} h; horas redondeadas hacia arriba a ${formatoHoras(parametros.fraccion)} h). Tarifa estándar ${formatoMoneda(parametros.tarifa)}/h.`
}

/**
 * Factura con una línea por ticket a demanda sin facturar. Los tickets con referencia, ya facturados o
 * de otro cliente que el primero no se incluyen (la base los rechazaría).
 */
export function facturaDesdeTickets(
  tickets: readonly TicketPrellenable[],
  hoy: string,
  numero = '',
): FacturaPrellenada {
  const pendientes = tickets.filter(
    (t) => t.contrato_id === null && t.proyecto_id === null && t.estado_facturacion === 'sin_facturar',
  )
  const clienteId = pendientes[0]?.cliente_efectivo_id
  if (clienteId === undefined) return { form: null, nota: 'Esos tickets ya no están pendientes de facturar.' }
  const elegidos = pendientes.filter((t) => t.cliente_efectivo_id === clienteId)
  const form = formFacturaVacio(hoy, numero)
  form.clienteId = String(clienteId)
  form.lineas = elegidos.map((t) => ({
    servicio: t.servicio_codigo ?? '',
    descripcion: t.descripcion?.trim() ? `Ticket ${t.codigo} — ${t.descripcion}` : `Ticket ${t.codigo}`,
    cantidad: String(t.horas_cobrar),
    precio: String(t.tarifa),
    tickets: [t.id],
  }))
  return { form, nota: `Prellenada con ${elegidos.length} tickets a demanda: al emitirla quedarán facturados.` }
}

/** Factura de las horas excedentes de una bolsa en un mes; sin form si no hay excedente o ya se facturó. */
export function facturaDesdeExcedente(bolsa: BolsaMes, hoy: string, numero = ''): FacturaPrellenada {
  const mes = mesDeFecha(bolsa.mes)
  const hasta = ultimoDiaMes(mes)
  if (accionBolsa(bolsa) === null || hasta === null) {
    return { form: null, nota: 'Ese mes no tiene horas excedentes por facturar.' }
  }
  const form = formFacturaVacio(hoy, numero)
  form.clienteId = String(bolsa.cliente_id)
  form.referencia = bolsa.contrato_codigo
  form.desde = `${mes}-01`
  form.hasta = hasta
  form.lineas = [
    {
      servicio: bolsa.servicio_codigo,
      descripcion: `Horas excedentes — ${nombreMes(mes)} (${formatoHoras(bolsa.excedente)} h × ${formatoMoneda(bolsa.tarifa)})`,
      cantidad: String(bolsa.excedente),
      precio: String(bolsa.tarifa),
    },
  ]
  form.excedente = { contratoId: bolsa.contrato_id, contratoCodigo: bolsa.contrato_codigo, mes, horas: bolsa.excedente }
  return { form, nota: `Factura de horas excedentes de ${bolsa.contrato_codigo}.` }
}
