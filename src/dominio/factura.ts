/*
 * Reglas de facturación (EP-01). TypeScript puro: valida el formulario en vivo con los textos del
 * prototipo, calcula totales en centavos, filtra el listado y decide qué se puede hacer con una
 * factura. La base de datos es la autoridad: aquí solo se adelanta el aviso al usuario.
 */
import { ESTADO_FACTURA, ORIGEN_FACTURA, SEGMENTO_FACTURA } from './catalogos'
import { formatoHoras, formatoMoneda, parsearNumero, redondear2 } from './dinero'
import { diasEntre, mesDeFecha, nombreMes } from './fechas'
import { mesCerrado, textoMesesAbiertos, type PeriodoMes } from './periodos'
import { normalizar } from './texto'
import { hayAdvertencias, hayErrores, puedeGuardar, type Hallazgo } from './validacion'

export interface FormLinea {
  servicio: string
  descripcion: string
  cantidad: string
  precio: string
  /** Ids de los tickets de horas que factura la línea (facturas prellenadas desde Horas). */
  tickets?: number[]
}

/** Excedente de una bolsa de horas que factura la factura (prellenada desde Horas). */
export interface ExcedenteFactura {
  contratoId: number
  contratoCodigo: string
  /** Mes del excedente: YYYY-MM. */
  mes: string
  /** Horas excedentes del mes al prellenar, para avisar si la línea factura otra cantidad. */
  horas: number
}

export interface FormFactura {
  num: string
  fecha: string
  clienteId: string
  /** Código del contrato (CTR-007) o del proyecto (PRY-1287); vacío si es a demanda. */
  referencia: string
  desde: string
  hasta: string
  lineas: FormLinea[]
  /** Solo en facturas de horas excedentes. */
  excedente?: ExcedenteFactura | null
}

/** Lo mínimo de una factura para sugerir número y detectar duplicados. */
export interface FacturaResumen {
  id: number
  num: number
  cliente_id: number
  fecha: string
  total: number
  estado: string
}

export interface ClienteFactura {
  id: number
  nombre: string
  estado: string
  unificado_en: number | null
}

export interface ContratoFactura {
  codigo: string
  cliente_id: number
  inicio: string
  fin: string | null
}

export interface ProyectoFactura {
  codigo: string
  cliente_id: number
  estado: string
  venta_presup: number | null
  facturado: number
}

export interface ServicioFactura {
  codigo: string
  nombre: string
  precio_ref: number | null
}

export interface ContextoFactura {
  hoy: string
  facturas: readonly FacturaResumen[]
  /** Id de la factura que se edita; null al crear (no se compara contra sí misma). */
  idEdicion: number | null
  clientes: readonly ClienteFactura[]
  contratos: readonly ContratoFactura[]
  proyectos: readonly ProyectoFactura[]
  servicios: readonly Pick<ServicioFactura, 'codigo'>[]
  periodos: readonly PeriodoMes[]
}

export interface ResultadoValidacionFactura {
  /** Con el resumen ('Lista para emitir.' …) al inicio cuando no hay errores. */
  hallazgos: Hallazgo[]
  errores: number
  advertencias: number
  total: number
  /** Número, fecha, cliente, referencia del mismo cliente y periodo no invertido. */
  datosBaseValidos: boolean
  /** Hay al menos una línea y todas tienen código, descripción, cantidad y precio válidos. */
  lineasValidas: boolean
  /** Datos base y líneas válidos: habilita «Guardar borrador» (decisión D13). */
  borradorValido: boolean
}

export const CHIPS_FACTURA = ['Todas', 'Emitida', 'Borrador', 'Anulada'] as const

export const ANIO_TODOS = 'Todos'

const MOTIVO_MINIMO = 5

type Ambito = 'base' | 'linea' | 'emision'

interface Item {
  hallazgo: Hallazgo
  ambito: Ambito
}

export const lineaVacia = (): FormLinea => ({ servicio: '', descripcion: '', cantidad: '1', precio: '' })

/** Formulario nuevo: fecha de hoy, número sugerido (si se conoce) y una línea vacía. */
export function formFacturaVacio(hoy: string, numero = ''): FormFactura {
  return { num: numero, fecha: hoy, clienteId: '', referencia: '', desde: '', hasta: '', lineas: [lineaVacia()] }
}

/** Máximo número existente + 1; 1 si no hay facturas. */
export function numeroSugerido(facturas: readonly Pick<FacturaResumen, 'num'>[]): number {
  return facturas.reduce((maximo, f) => Math.max(maximo, f.num), 0) + 1
}

/** Contrato → recurrente, proyecto → proyecto, sin referencia → a demanda. */
export function segmentoDeReferencia(referencia: string): 'recurrente' | 'proyecto' | 'a_demanda' {
  if (referencia.startsWith('CTR')) return 'recurrente'
  if (referencia.startsWith('PRY')) return 'proyecto'
  return 'a_demanda'
}

/** La factura cobra horas de Horas: alguna línea con tickets o un excedente de bolsa. */
export function esFacturaDeHoras(form: Pick<FormFactura, 'lineas' | 'excedente'>): boolean {
  return !!form.excedente || form.lineas.some((l) => (l.tickets?.length ?? 0) > 0)
}

/** Texto del formulario: 'Recurrente (anual)'. */
export const textoSegmento = (segmento: string): string => SEGMENTO_FACTURA[segmento] ?? segmento

/** Texto del listado y el detalle: 'Recurrente'. */
export function segmentoCorto(segmento: string): string {
  return segmento === 'recurrente' ? 'Recurrente' : textoSegmento(segmento)
}

/** Subtotal de una línea; null si la cantidad o el precio no son válidos. */
export function subtotalLinea(linea: Pick<FormLinea, 'cantidad' | 'precio'>): number | null {
  const cantidad = parsearNumero(linea.cantidad)
  const precio = parsearNumero(linea.precio)
  if (!(cantidad > 0) || !(precio >= 0)) return null
  return redondear2(cantidad * precio)
}

/** Total de la factura sumando centavos enteros (A6); las líneas inválidas no suman. */
export function totalFactura(lineas: readonly Pick<FormLinea, 'cantidad' | 'precio'>[]): number {
  const centavos = lineas.reduce((suma, l) => suma + Math.round((subtotalLinea(l) ?? 0) * 100), 0)
  return centavos / 100
}

/** Al elegir un servicio: precio de referencia y, si la descripción está vacía, su nombre. */
export function aplicarServicio(linea: FormLinea, servicio: ServicioFactura): FormLinea {
  return {
    ...linea,
    servicio: servicio.codigo,
    precio: servicio.precio_ref === null ? linea.precio : String(servicio.precio_ref),
    descripcion: linea.descripcion.trim() ? linea.descripcion : servicio.nombre,
  }
}

/** Fecha ISO real (YYYY-MM-DD): rechaza formatos distintos y días que no existen. */
export function esFechaIso(texto: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false
  const fecha = new Date(`${texto}T00:00:00Z`)
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === texto
}

/** Misma factura de otro número: mismo cliente, total igual y fecha a ±7 días; ignora anuladas y la propia. */
export function posibleDuplicado(
  facturas: readonly FacturaResumen[],
  consulta: { clienteId: number; fecha: string; total: number; idEdicion: number | null },
): FacturaResumen | undefined {
  if (!esFechaIso(consulta.fecha)) return undefined
  return facturas.find(
    (f) =>
      f.estado !== 'anulada' &&
      f.id !== consulta.idEdicion &&
      f.cliente_id === consulta.clienteId &&
      Math.abs(f.total - consulta.total) < 0.005 &&
      Math.abs(diasEntre(f.fecha, consulta.fecha)) <= 7,
  )
}

/** Antepone 'Lista para emitir.' o 'Sin errores. Revisa las advertencias antes de emitir.' si no hay errores. */
export function resumenFactura(hallazgos: Hallazgo[]): Hallazgo[] {
  if (hayErrores(hallazgos)) return hallazgos
  const texto = hayAdvertencias(hallazgos) ? 'Sin errores. Revisa las advertencias antes de emitir.' : 'Lista para emitir.'
  return [{ tipo: 'ok', texto }, ...hallazgos]
}

/** Texto bajo los botones cuando Emitir está deshabilitado; null si se puede emitir. */
export function textoAyudaEmitir(errores: number, advertencias: number, confirmado: boolean): string | null {
  if (errores > 0) return `Emitir está deshabilitado: corrige ${errores} ${errores === 1 ? 'error' : 'errores'}.`
  if (advertencias > 0 && !confirmado) return 'Marca «Revisé las advertencias…» para habilitar la emisión.'
  return null
}

/** Se puede emitir sin errores y, si hay advertencias, solo tras confirmarlas. */
export const puedeEmitir = (hallazgos: readonly Hallazgo[], confirmado: boolean): boolean =>
  puedeGuardar(hallazgos, confirmado)

/**
 * Valida el formulario. Cada hallazgo se clasifica: los de datos base y de líneas bloquean también
 * el borrador; los que solo aplican a la emisión (referencia vencida, proyecto cerrado, periodo
 * incompleto, total en cero) bloquean solo «Emitir».
 */
export function validarFactura(form: FormFactura, contexto: ContextoFactura): ResultadoValidacionFactura {
  const items: Item[] = []
  const agregar = (tipo: Hallazgo['tipo'], texto: string, ambito: Ambito = 'emision'): void => {
    items.push({ hallazgo: { tipo, texto }, ambito })
  }
  const clienteId = Number(form.clienteId)
  const fechaValida = esFechaIso(form.fecha)

  const num = form.num.trim()
  // La base acepta de 1 a 9 dígitos (columna integer).
  if (!/^\d{1,9}$/.test(num) || !(Number(num) > 0)) {
    agregar('err', 'El número de factura debe ser un entero.', 'base')
  } else if (contexto.facturas.some((f) => f.num === Number(num) && f.id !== contexto.idEdicion)) {
    agregar('err', `La factura ${num} ya existe.`, 'base')
  }

  if (!fechaValida) {
    agregar('err', 'Fecha inválida.', 'base')
  } else if (mesCerrado(form.fecha, contexto.periodos)) {
    const mes = nombreMes(mesDeFecha(form.fecha)) ?? mesDeFecha(form.fecha)
    agregar('err', `${mes} está cerrado: la fecha debe caer en un mes abierto (${textoMesesAbiertos(contexto.periodos)}).`, 'base')
  } else if (form.fecha > contexto.hoy) {
    agregar('err', 'La fecha no puede ser futura.', 'base')
  }

  const cliente = form.clienteId ? contexto.clientes.find((c) => c.id === clienteId) : undefined
  if (!cliente) {
    agregar('err', 'Elige un cliente.', 'base')
  } else if (cliente.unificado_en !== null) {
    const destino = contexto.clientes.find((c) => c.id === cliente.unificado_en)
    agregar('err', `${cliente.nombre} fue unificado en ${destino?.nombre ?? 'otro cliente'}: factura al cliente destino.`, 'base')
  } else if (cliente.estado !== 'activo') {
    agregar('err', `${cliente.nombre} está inactivo.`, 'base')
  }

  const referencia = form.referencia
  if (referencia.startsWith('CTR')) {
    const contrato = contexto.contratos.find((k) => k.codigo === referencia)
    if (!contrato || contrato.cliente_id !== clienteId) {
      agregar('err', `El contrato ${referencia} no es de este cliente.`, 'base')
    } else {
      if (fechaValida && contrato.inicio > form.fecha) {
        agregar('err', `El contrato ${referencia} aún no inicia (${contrato.inicio}).`)
      } else if (fechaValida && contrato.fin && contrato.fin < form.fecha) {
        agregar('err', `El contrato ${referencia} venció el ${contrato.fin}.`)
      }
      if (!contrato.fin) agregar('warn', `El contrato ${referencia} no tiene fecha fin.`)
      if (!form.desde && !form.hasta) agregar('info', 'Factura de contrato sin periodo de servicio.')
      if (form.lineas.some((l) => l.servicio.endsWith(':HW'))) {
        agregar('info', 'La factura de contrato incluye hardware: se reportará dentro del segmento Recurrente.')
      }
    }
  } else if (referencia) {
    const proyecto = contexto.proyectos.find((p) => p.codigo === referencia)
    if (!proyecto || proyecto.cliente_id !== clienteId) {
      agregar('err', `El proyecto ${referencia} no es de este cliente.`, 'base')
    } else if (proyecto.estado === 'cerrado') {
      agregar('err', `El proyecto ${referencia} está cerrado.`)
    } else if (proyecto.estado === 'suspendido') {
      agregar('warn', `El proyecto ${referencia} está suspendido.`)
    }
  }

  if (!!form.desde !== !!form.hasta) {
    agregar('err', 'Periodo de servicio: indica ambas fechas o ninguna.')
  } else if (form.desde && form.hasta < form.desde) {
    agregar('err', `Periodo de servicio: el fin (${form.hasta}) es anterior al inicio (${form.desde}).`, 'base')
  }

  if (form.lineas.length === 0) agregar('err', 'Agrega al menos una línea.', 'linea')
  const codigos = new Set(contexto.servicios.map((s) => s.codigo))
  form.lineas.forEach((linea, i) => {
    const prefijo = `Línea ${i + 1}: `
    if (!codigos.has(linea.servicio)) {
      agregar('err', prefijo + (linea.servicio ? `el código ${linea.servicio} no existe.` : 'elige un código de servicio.'), 'linea')
    }
    if (!linea.descripcion.trim()) agregar('err', `${prefijo}falta la descripción.`, 'linea')
    if (!(parsearNumero(linea.cantidad) > 0)) agregar('err', `${prefijo}la cantidad debe ser mayor que 0.`, 'linea')
    if (!(parsearNumero(linea.precio) >= 0)) agregar('err', `${prefijo}el precio debe ser ≥ $0.`, 'linea')
  })

  const total = totalFactura(form.lineas)
  if (form.lineas.length > 0 && total <= 0) agregar('err', 'El total debe ser mayor que $0.')

  const excedente = form.excedente
  if (excedente) {
    if (referencia !== excedente.contratoCodigo) {
      agregar('err', `La factura del excedente debe ir al contrato ${excedente.contratoCodigo}.`)
    }
    if (excedente.mes === mesDeFecha(contexto.hoy)) {
      const mes = nombreMes(excedente.mes) ?? excedente.mes
      agregar('warn', `${mes} sigue en curso: el excedente puede crecer después de facturarlo.`)
    }
    const cantidad = parsearNumero(form.lineas[0]?.cantidad)
    if (cantidad > 0 && Math.abs(cantidad - excedente.horas) >= 0.005) {
      agregar('warn', `La línea 1 factura ${formatoHoras(cantidad)} h y el excedente es de ${formatoHoras(excedente.horas)} h.`)
    }
  }

  const proyectoPresupuestado = referencia.startsWith('PRY')
    ? contexto.proyectos.find((p) => p.codigo === referencia)
    : undefined
  if (proyectoPresupuestado?.venta_presup) {
    const llegaA = proyectoPresupuestado.facturado + total
    if (llegaA > proyectoPresupuestado.venta_presup) {
      agregar(
        'warn',
        `Con esta factura el proyecto llega a ${formatoMoneda(llegaA)}, sobre su venta presupuestada de ${formatoMoneda(proyectoPresupuestado.venta_presup)}.`,
      )
    }
  }

  const duplicada = total > 0 && cliente
    ? posibleDuplicado(contexto.facturas, { clienteId, fecha: form.fecha, total, idEdicion: contexto.idEdicion })
    : undefined
  if (duplicada) {
    agregar('warn', `Posible duplicado: la factura ${duplicada.num} del ${duplicada.fecha} tiene el mismo cliente y total.`)
  }

  const hallazgosSueltos = items.map((i) => i.hallazgo)
  const sinErrorDe = (ambito: Ambito): boolean => !items.some((i) => i.ambito === ambito && i.hallazgo.tipo === 'err')
  const datosBaseValidos = sinErrorDe('base')
  const lineasValidas = sinErrorDe('linea')
  return {
    hallazgos: resumenFactura(hallazgosSueltos),
    errores: hallazgosSueltos.filter((h) => h.tipo === 'err').length,
    advertencias: hallazgosSueltos.filter((h) => h.tipo === 'warn').length,
    total,
    datosBaseValidos,
    lineasValidas,
    // Un borrador no conserva los tickets ni el excedente: una factura de horas se emite directamente.
    borradorValido: datosBaseValidos && lineasValidas && !esFacturaDeHoras(form),
  }
}

/** Campos de v_facturas_listado que usan el filtro, los totales y la ficha. */
export interface FacturaListada {
  id: number
  num: number
  fecha: string
  estado: string
  origen: string
  lote_codigo: string | null
  cliente_efectivo_nombre: string
  descripciones: string | null
  total: number
  costo_vinculado: number
  mes_cerrado: boolean
  egresos_vinculados: number
}

/** Años del selector: los de los datos y el actual, del más reciente al más antiguo, más 'Todos'. */
export function opcionesAnio(filas: readonly Pick<FacturaListada, 'fecha'>[], anioActual: string): string[] {
  const anios = new Set<string>([anioActual, ...filas.map((f) => f.fecha.slice(0, 4))])
  return [...[...anios].sort((a, b) => b.localeCompare(a)), ANIO_TODOS]
}

/** Filtra por año, chip de estado y búsqueda (número, cliente y descripción de línea); número descendente. */
export function filtrarFacturas<T extends FacturaListada>(
  filas: readonly T[],
  anio: string,
  chip: string,
  busqueda: string,
): T[] {
  const q = normalizar(busqueda)
  return filas
    .filter((f) => anio === ANIO_TODOS || f.fecha.startsWith(anio))
    .filter((f) => chip === 'Todas' || ESTADO_FACTURA[f.estado] === chip)
    .filter((f) => !q || normalizar(`${f.num} ${f.cliente_efectivo_nombre} ${f.descripciones ?? ''}`).includes(q))
    .sort((a, b) => b.num - a.num)
}

/** Totales del listado filtrado: solo las emitidas cuentan como ingreso. */
export function totalesListado(filas: readonly FacturaListada[]): {
  n: number
  emitidas: number
  total: number
  costo: number
  margen: number
} {
  const emitidas = filas.filter((f) => f.estado === 'emitida')
  const total = redondear2(emitidas.reduce((suma, f) => suma + f.total, 0))
  const costo = redondear2(emitidas.reduce((suma, f) => suma + f.costo_vinculado, 0))
  return { n: filas.length, emitidas: emitidas.length, total, costo, margen: redondear2(total - costo) }
}

/** Título y sugerencia del listado sin resultados. */
export function vacioListado(chip: string): { titulo: string; sugerencia: string } {
  return {
    titulo: 'No hay facturas con estos filtros',
    sugerencia:
      chip === 'Anulada'
        ? 'El histórico de QuickBooks no trae facturas anuladas. Las anulaciones del sistema aparecerán aquí con su motivo.'
        : 'Prueba con otro año, otro estado o limpia la búsqueda.',
  }
}

/** Origen para pantalla: 'Sistema', 'Histórico' o el código del lote (L-001). */
export function textoOrigen(origen: string, loteCodigo: string | null): string {
  if (origen === 'carga' && loteCodigo) return loteCodigo
  return ORIGEN_FACTURA[origen] ?? origen
}

export type AccionFactura = 'editar' | 'eliminar' | 'anular'

export interface SituacionFactura {
  alerta: { tipo: 'info' | 'err'; texto: string; detalle: string | null } | null
  acciones: AccionFactura[]
}

/** Qué se puede hacer con la factura abierta, en el orden de prioridad del prototipo. */
export function situacionDetalle(
  fila: Pick<FacturaListada, 'fecha' | 'estado' | 'origen' | 'lote_codigo' | 'mes_cerrado' | 'egresos_vinculados'>,
): SituacionFactura {
  if (fila.origen === 'historico') {
    return {
      alerta: {
        tipo: 'info',
        texto: 'Registro migrado de QuickBooks: solo lectura.',
        detalle: 'Para corregirlo, registra el ajuste en un mes abierto.',
      },
      acciones: [],
    }
  }
  if (fila.mes_cerrado) {
    const mes = nombreMes(mesDeFecha(fila.fecha)) ?? mesDeFecha(fila.fecha)
    return {
      alerta: {
        tipo: 'err',
        texto: `${mes} está cerrado: no se puede modificar.`,
        detalle: 'Reabre el mes desde Cierre de periodo si es imprescindible.',
      },
      acciones: [],
    }
  }
  if (fila.origen === 'carga') {
    return {
      alerta: {
        tipo: 'info',
        texto: `Importada de QuickBooks (${textoOrigen(fila.origen, fila.lote_codigo)}): se corrige en QuickBooks y se vuelve a importar.`,
        detalle: null,
      },
      acciones: [],
    }
  }
  if (fila.estado === 'borrador') return { alerta: null, acciones: ['editar', 'eliminar'] }
  if (fila.estado === 'emitida') {
    if (fila.egresos_vinculados > 0) {
      return {
        alerta: {
          tipo: 'err',
          texto: `No se puede anular: tiene ${fila.egresos_vinculados} egresos vinculados. Desvincúlalos primero.`,
          detalle: null,
        },
        acciones: [],
      }
    }
    return { alerta: null, acciones: ['anular'] }
  }
  return { alerta: null, acciones: [] }
}

/** El motivo de anulación exige 5 caracteres; el error solo aparece si ya se escribió algo. */
export function validarMotivo(motivo: string): { valido: boolean; error: string | null } {
  const largo = motivo.trim().length
  if (largo >= MOTIVO_MINIMO) return { valido: true, error: null }
  return { valido: false, error: largo > 0 ? 'Mínimo 5 caracteres' : null }
}
