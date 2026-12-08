/*
 * Reglas de egresos (EP-02). TypeScript puro: valida el formulario en vivo con los textos del
 * prototipo, calcula el monto y el estado de aprobación, filtra el listado y decide qué se puede
 * hacer con un egreso. La base de datos es la autoridad: aquí solo se adelanta el aviso al usuario.
 */
import { GRUPO, NATURALEZA, TIPOS_SERVICIO, TIPO_DE_GRUPO } from './catalogos'
import { formatoMoneda, formatoMonedaEntera, parsearNumero, redondear2 } from './dinero'
import { diasEntre, mesDeFecha, nombreMes } from './fechas'
import { esFechaIso, segmentoCorto } from './factura'
import { mesCerrado, type PeriodoMes } from './periodos'
import { normalizar } from './texto'
import { hayAdvertencias, hayErrores, type Hallazgo } from './validacion'

export type ModoVinculo = 'factura' | 'referencia' | 'ninguno'

export interface FormEgreso {
  fecha: string
  monto: string
  devolucion: boolean
  /** Id del proveedor elegido del maestro; vacío = sin elegir. */
  proveedorId: string
  /** Lo que el usuario escribió en el selector de proveedor (puede no haber elegido aún). */
  proveedorTexto: string
  descripcion: string
  categoria: string
  subcategoriaId: string
  modo: ModoVinculo
  facturaNum: string
  /** Número de línea dentro de la factura ('2'); vacío = la propuesta por el grupo. */
  lineaN: string
  clienteId: string
  /** Código del contrato (CTR-007) o del proyecto (PRY-1287); vacío si no se eligió. */
  referencia: string
}

/** Subcategoría de gasto (fila de v_categorias) tal como la necesita el formulario. */
export interface CategoriaEgreso {
  id: number
  categoria: string
  subcategoria: string
  naturaleza: string
  grupo: string | null
  activo: boolean
}

/** Lo mínimo de un egreso para detectar duplicados. */
export interface EgresoResumen {
  codigo: string
  fecha: string
  proveedor: string
  proveedor_id: number
  monto: number
  estado: string
}

/** Factura que se puede elegir como vínculo (fila de v_facturas_listado). */
export interface FacturaVinculable {
  id: number
  num: number
  fecha: string
  estado: string
  segmento: string
  referencia: string | null
  total: number
  cliente_efectivo_nombre: string
}

/** Línea de factura que se puede elegir como vínculo (fila de v_factura_lineas). */
export interface LineaVinculable {
  id: number
  n: number
  servicio_codigo: string | null
  subtotal: number | null
  margen: number
}

export interface FacturaBuscada {
  /** Número que se buscó, tal como se escribió (sin espacios). */
  buscada: string
  fila: FacturaVinculable | null
  lineas: readonly LineaVinculable[]
}

export interface ContextoEgreso {
  hoy: string
  periodos: readonly PeriodoMes[]
  categorias: readonly CategoriaEgreso[]
  egresos: readonly EgresoResumen[]
  umbral: number
  /** Proveedores del maestro (activos o no): sirven para detectar uno desactivado o que ya no existe. */
  proveedores: readonly { id: number; activo: boolean }[]
  contratos: readonly { codigo: string; cliente_id: number }[]
  proyectos: readonly { codigo: string; cliente_id: number }[]
  /** Resultado de la última búsqueda de factura; null si aún no se ha buscado ninguna. */
  factura: FacturaBuscada | null
}

export interface ResultadoValidacionEgreso {
  /** Con el resumen ('Listo para registrar.' …) al inicio cuando no hay errores. */
  hallazgos: Hallazgo[]
  errores: number
  advertencias: number
  /** Monto con signo (la devolución es negativa); null si el texto no es un número. */
  monto: number | null
  subcategoria: CategoriaEgreso | null
  lineaElegida: LineaVinculable | null
  /** El monto llega al umbral: el egreso necesita aprobación. */
  pendiente: boolean
}

export const CHIPS_EGRESO = ['Todos', 'Por aprobar', 'Rechazados', 'Anulados', 'Directos sin vínculo en meses abiertos'] as const

export const NATURALEZAS_FILTRO = ['Todas', 'Directo', 'General', 'No operativo'] as const

const CHIP_POR_APROBAR = 'Por aprobar'
const CHIP_RECHAZADOS = 'Rechazados'
const CHIP_ANULADOS = 'Anulados'
const CHIP_SIN_VINCULO = 'Directos sin vínculo en meses abiertos'

/** Margen de días en que dos egresos iguales se consideran un posible duplicado. */
const DIAS_DUPLICADO = 3

/** Formulario nuevo: fecha de hoy y vínculo a factura (el modo por defecto del prototipo). */
export function formEgresoVacio(hoy: string): FormEgreso {
  return {
    fecha: hoy,
    monto: '',
    devolucion: false,
    proveedorId: '',
    proveedorTexto: '',
    descripcion: '',
    categoria: '',
    subcategoriaId: '',
    modo: 'factura',
    facturaNum: '',
    lineaN: '',
    clienteId: '',
    referencia: '',
  }
}

/** Monto con signo y en centavos: con devolución es -|m|; null si el texto no es un número. */
export function montoEfectivo(form: Pick<FormEgreso, 'monto' | 'devolucion'>): number | null {
  const valor = parsearNumero(form.monto)
  if (Number.isNaN(valor)) return null
  return redondear2(form.devolucion ? -Math.abs(valor) : valor)
}

/** Desde el umbral (≥) el egreso requiere aprobación; se compara el valor absoluto. */
export const quedaPendiente = (monto: number, umbral: number): boolean => Math.abs(monto) >= umbral

/** Tipo de línea de factura ('LI', 'HW', 'LA') que corresponde al grupo del costo; null si no tiene. */
export function tipoDeGrupo(grupo: string | null | undefined): string | null {
  return (grupo ? TIPO_DE_GRUPO[grupo] : undefined) ?? null
}

const tipoDeLinea = (linea: Pick<LineaVinculable, 'servicio_codigo'>): string => (linea.servicio_codigo ?? '').slice(-2)

/** Entre las líneas del tipo del grupo, la de mayor margen; si no hay ninguna, la primera. */
export function lineaPropuesta<T extends LineaVinculable>(lineas: readonly T[], grupo: string | null | undefined): T | null {
  const tipo = tipoDeGrupo(grupo)
  const delTipo = tipo ? lineas.filter((l) => tipoDeLinea(l) === tipo) : []
  const mejor = delTipo.reduce<T | null>((actual, l) => (actual === null || l.margen > actual.margen ? l : actual), null)
  return mejor ?? lineas[0] ?? null
}

/** Mismo proveedor del maestro (por id) y monto con signo, a ±3 días; ignora los rechazados y los anulados. */
export function posibleDuplicado<T extends EgresoResumen>(
  egresos: readonly T[],
  consulta: { proveedorId: number; monto: number; fecha: string },
): T | undefined {
  return egresos.find(
    (e) =>
      e.estado !== 'rechazado' &&
      e.estado !== 'anulado' &&
      e.proveedor_id === consulta.proveedorId &&
      Math.abs(e.monto - consulta.monto) < 0.005 &&
      Math.abs(diasEntre(e.fecha, consulta.fecha)) <= DIAS_DUPLICADO,
  )
}

/** Antepone 'Listo para registrar.' o 'Sin errores. Revisa las advertencias.' si no hay errores. */
export function resumenEgreso(hallazgos: Hallazgo[]): Hallazgo[] {
  if (hayErrores(hallazgos)) return hallazgos
  const texto = hayAdvertencias(hallazgos) ? 'Sin errores. Revisa las advertencias.' : 'Listo para registrar.'
  return [{ tipo: 'ok', texto }, ...hallazgos]
}

/** Campo «Resumen de la factura» del vínculo: cliente · fecha · segmento [referencia] · total. */
export function resumenFactura(fila: FacturaVinculable): string {
  const segmento = segmentoCorto(fila.segmento) + (fila.referencia ? ` ${fila.referencia}` : '')
  return `${fila.cliente_efectivo_nombre} · ${fila.fecha} · ${segmento} · ${formatoMoneda(fila.total)}`
}

/** Valida el vínculo a una factura emitida y devuelve la línea elegida (la indicada o la propuesta). */
function validarVinculoFactura(
  form: FormEgreso,
  subcategoria: CategoriaEgreso,
  monto: number | null,
  factura: FacturaBuscada | null,
  agregar: (tipo: Hallazgo['tipo'], texto: string) => void,
): LineaVinculable | null {
  const numero = form.facturaNum.trim()
  const fila = factura && factura.buscada === numero ? factura.fila : null
  if (!fila) {
    agregar('err', `La factura ${numero || '(vacía)'} no existe.`)
    return null
  }
  if (fila.estado !== 'emitida') {
    agregar('err', `La factura ${fila.num} no está emitida.`)
    return null
  }
  const lineas = factura?.lineas ?? []
  const propuesta = form.lineaN ? null : lineaPropuesta(lineas, subcategoria.grupo)
  const linea = form.lineaN ? lineas.find((l) => String(l.n) === form.lineaN) : propuesta
  if (!linea) {
    agregar('err', form.lineaN ? `La línea ${fila.num}-${form.lineaN} no existe en la factura ${fila.num}.` : `La factura ${fila.num} no tiene líneas.`)
    return null
  }
  const idLinea = `${fila.num}-${linea.n}`
  const tipoEsperado = tipoDeGrupo(subcategoria.grupo)
  if (tipoEsperado && tipoDeLinea(linea) !== tipoEsperado) {
    const tipo = TIPOS_SERVICIO[tipoDeLinea(linea)] ?? tipoDeLinea(linea)
    const grupo = GRUPO[subcategoria.grupo ?? ''] ?? subcategoria.grupo
    agregar('warn', `La línea ${idLinea} es de tipo ${tipo} y el costo es de ${grupo}.`)
  }
  const margen = redondear2(linea.margen - (monto ?? 0))
  if (margen < 0) agregar('warn', `La línea ${idLinea} quedaría con margen negativo (${formatoMoneda(margen)}).`)
  return linea
}

/** Valida el vínculo a un contrato o proyecto del cliente elegido. */
function validarVinculoReferencia(
  form: FormEgreso,
  contexto: ContextoEgreso,
  agregar: (tipo: Hallazgo['tipo'], texto: string) => void,
): void {
  if (!form.clienteId) agregar('err', 'Elige el cliente del vínculo.')
  if (!form.referencia) {
    agregar('err', 'Elige el contrato o proyecto.')
    return
  }
  const candidatos = form.referencia.startsWith('CTR') ? contexto.contratos : contexto.proyectos
  const referencia = candidatos.find((r) => r.codigo === form.referencia)
  if (!referencia || referencia.cliente_id !== Number(form.clienteId)) {
    agregar('err', `La referencia ${form.referencia} no es de ese cliente.`)
  }
}

/** Valida el formulario con los textos de `vExp` del prototipo, en su mismo orden. */
export function validarEgreso(form: FormEgreso, contexto: ContextoEgreso): ResultadoValidacionEgreso {
  const hallazgosSueltos: Hallazgo[] = []
  const agregar = (tipo: Hallazgo['tipo'], texto: string): void => {
    hallazgosSueltos.push({ tipo, texto })
  }
  const monto = montoEfectivo(form)
  const fechaValida = esFechaIso(form.fecha)

  if (!fechaValida) {
    agregar('err', 'Fecha de pago inválida.')
  } else if (mesCerrado(form.fecha, contexto.periodos)) {
    const mes = nombreMes(mesDeFecha(form.fecha)) ?? mesDeFecha(form.fecha)
    agregar('err', `${mes} está cerrado: no admite registros.`)
  } else if (form.fecha > contexto.hoy) {
    agregar('err', 'La fecha de pago no puede ser futura.')
  }

  const proveedorId = form.proveedorId ? Number(form.proveedorId) : null
  if (proveedorId === null) {
    agregar('err', 'Elige un proveedor de la lista.')
  } else if (!contexto.proveedores.some((p) => p.id === proveedorId && p.activo)) {
    agregar('err', 'El proveedor está desactivado: elige otro.')
  }

  const valorEscrito = parsearNumero(form.monto)
  if (Number.isNaN(valorEscrito) || valorEscrito === 0) {
    agregar('err', 'El monto debe ser distinto de $0.')
  } else if (valorEscrito < 0 && !form.devolucion) {
    agregar('err', 'Un monto negativo solo es válido si marcas «Es una devolución».')
  }

  const elegida = form.subcategoriaId
    ? contexto.categorias.find((c) => String(c.id) === form.subcategoriaId)
    : undefined
  let subcategoria: CategoriaEgreso | null = null
  if (!elegida) {
    agregar('err', 'Elige una subcategoría.')
  } else if (elegida.categoria !== form.categoria) {
    agregar('err', `La subcategoría ${elegida.subcategoria} no pertenece a ${form.categoria}.`)
  } else {
    subcategoria = elegida
  }

  let lineaElegida: LineaVinculable | null = null
  if (subcategoria?.naturaleza === 'directo') {
    if (form.modo === 'factura') {
      lineaElegida = validarVinculoFactura(form, subcategoria, monto, contexto.factura, agregar)
    } else if (form.modo === 'referencia') {
      validarVinculoReferencia(form, contexto, agregar)
    } else {
      agregar('warn', 'Quedará sin vínculo: aparecerá como observación en el cierre del mes.')
    }
  } else if (subcategoria) {
    const naturaleza = (NATURALEZA[subcategoria.naturaleza] ?? subcategoria.naturaleza).toLowerCase()
    agregar('info', `Gasto ${naturaleza}: no se vincula a facturas.`)
  }

  const duplicado =
    monto !== null && fechaValida && proveedorId !== null
      ? posibleDuplicado(contexto.egresos, { proveedorId, monto, fecha: form.fecha })
      : undefined
  if (duplicado) {
    agregar(
      'warn',
      `Posible duplicado: ${duplicado.codigo} (${duplicado.proveedor}, ${formatoMoneda(duplicado.monto)}, ${duplicado.fecha}).`,
    )
  }

  const pendiente = monto !== null && quedaPendiente(monto, contexto.umbral)
  if (pendiente) agregar('info', `Quedará pendiente de aprobación (≥ ${formatoMonedaEntera(contexto.umbral)}).`)

  return {
    hallazgos: resumenEgreso(hallazgosSueltos),
    errores: hallazgosSueltos.filter((h) => h.tipo === 'err').length,
    advertencias: hallazgosSueltos.filter((h) => h.tipo === 'warn').length,
    monto,
    subcategoria,
    lineaElegida,
    pendiente,
  }
}

/** Campos de v_egresos_listado que usan el filtro, los totales, el detalle y las acciones. */
export interface EgresoListado {
  id: number
  codigo: string
  fecha: string
  proveedor: string
  /** Código del proveedor del maestro (PRV-0001); la búsqueda también lo usa. */
  proveedor_codigo?: string
  descripcion: string | null
  monto: number
  subcategoria: string
  naturaleza: string
  estado: string
  motivo_rechazo: string | null
  /** Motivo con el que se anuló un egreso aprobado (null si no está anulado). */
  motivo_anulacion?: string | null
  origen: string
  /** Id de la carga masiva de la que viene (null si se registró a mano). */
  lote_id?: number | null
  mes_cerrado: boolean
  /** '3884-2', 'CTR-001', 'PRY-1001' o null si no tiene vínculo. */
  vinculo: string | null
  registrado_por_nombre: string | null
  aprobado_por_nombre: string | null
  /** Quién anuló el egreso (null si no está anulado). */
  anulado_por_nombre?: string | null
  /** Texto original de «Aprobación» en QuickBooks (solo los migrados lo traen). */
  qbo_aprobacion?: string | null
}

/** Directo, ni rechazado ni anulado, de un mes abierto y sin vínculo: lo que el cierre del mes marca como observación. */
export const esDirectoSinVinculoAbierto = (fila: Pick<EgresoListado, 'estado' | 'mes_cerrado' | 'naturaleza' | 'vinculo'>): boolean =>
  fila.estado !== 'rechazado' && fila.estado !== 'anulado' && !fila.mes_cerrado && fila.naturaleza === 'directo' && fila.vinculo === null

/** Filtra por chip, naturaleza y búsqueda (proveedor y su código, descripción, subcategoría o código); fecha descendente. */
export function filtrarEgresos<T extends EgresoListado>(
  filas: readonly T[],
  chip: string,
  naturaleza: string,
  busqueda: string,
): T[] {
  const q = normalizar(busqueda)
  const codigo = busqueda.trim().toLowerCase()
  return filas
    .filter((f) => {
      if (chip === CHIP_POR_APROBAR) return f.estado === 'pendiente'
      if (chip === CHIP_RECHAZADOS) return f.estado === 'rechazado'
      if (chip === CHIP_ANULADOS) return f.estado === 'anulado'
      if (chip === CHIP_SIN_VINCULO) return esDirectoSinVinculoAbierto(f)
      return true
    })
    .filter((f) => naturaleza === 'Todas' || NATURALEZA[f.naturaleza] === naturaleza)
    .filter(
      (f) =>
        !q ||
        normalizar(`${f.proveedor} ${f.proveedor_codigo ?? ''} ${f.descripcion ?? ''} ${f.subcategoria}`).includes(q) ||
        f.codigo.toLowerCase().includes(codigo),
    )
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id - a.id)
}

/** Egresos pendientes de aprobación (incluye los históricos, que no se pueden decidir). */
export const pendientes = <T extends Pick<EgresoListado, 'estado'>>(filas: readonly T[]): T[] =>
  filas.filter((f) => f.estado === 'pendiente')

/** Suma con signo (las devoluciones restan) de los egresos aprobados, en centavos enteros. */
export function totalAprobado(filas: readonly Pick<EgresoListado, 'estado' | 'monto'>[]): number {
  const centavos = filas.filter((f) => f.estado === 'aprobado').reduce((suma, f) => suma + Math.round(f.monto * 100), 0)
  return centavos / 100
}

/**
 * Texto del vínculo: el vínculo si lo hay, 'sin vínculo' si es directo y no lo tiene, y
 * `textoNoDirecto` ('' en la tabla, 'no aplica' en el detalle) si el gasto no se vincula.
 */
export function textoVinculo(fila: Pick<EgresoListado, 'vinculo' | 'naturaleza'>, textoNoDirecto = ''): string {
  if (fila.vinculo) return fila.vinculo
  return fila.naturaleza === 'directo' ? 'sin vínculo' : textoNoDirecto
}

export const TEXTO_APROBADO_D14 = 'Aprobado en la revisión previa a la migración (D14)'

/** Egreso migrado que en QuickBooks figuraba «NOT approved» y quedó aprobado en la revisión D14. */
function esAprobadoD14(fila: Pick<EgresoListado, 'origen' | 'estado' | 'qbo_aprobacion'>): boolean {
  return (
    fila.origen === 'historico' &&
    fila.estado === 'aprobado' &&
    (fila.qbo_aprobacion ?? '').trim().toLowerCase() === 'not approved'
  )
}

/** Fila «Validación» del detalle: estado, motivo y quién registró y aprobó. */
export function textoValidacion(
  fila: Pick<
    EgresoListado,
    | 'estado'
    | 'motivo_rechazo'
    | 'motivo_anulacion'
    | 'origen'
    | 'registrado_por_nombre'
    | 'aprobado_por_nombre'
    | 'anulado_por_nombre'
    | 'qbo_aprobacion'
  >,
): string {
  const partes: string[] = []
  const registro = fila.origen !== 'historico' && fila.registrado_por_nombre ? `registrado por ${fila.registrado_por_nombre}` : null
  if (fila.estado === 'aprobado') {
    if (esAprobadoD14(fila)) return TEXTO_APROBADO_D14
    if (fila.aprobado_por_nombre) {
      partes.push('Aprobado')
      if (registro) partes.push(registro)
      partes.push(`aprobado por ${fila.aprobado_por_nombre}`)
      return partes.join(' · ')
    }
    partes.push(fila.origen === 'historico' ? 'Aprobado' : 'Aprobado automáticamente (bajo el umbral)')
  } else if (fila.estado === 'rechazado') {
    partes.push('Rechazado')
    if (fila.motivo_rechazo) partes.push(fila.motivo_rechazo)
  } else if (fila.estado === 'anulado') {
    partes.push('Anulado')
    if (fila.motivo_anulacion) partes.push(fila.motivo_anulacion)
    if (registro) partes.push(registro)
    if (fila.anulado_por_nombre) partes.push(`anulado por ${fila.anulado_por_nombre}`)
    return partes.join(' · ')
  } else {
    partes.push('Pendiente')
  }
  if (registro) partes.push(registro)
  return partes.join(' · ')
}

export type AccionEgreso = 'aprobar' | 'rechazar' | 'eliminar' | 'anular' | 'vincular' | 'quitar_vinculo'

export interface SituacionEgreso {
  alerta: { tipo: 'info' | 'err'; texto: string; detalle: string | null } | null
  acciones: AccionEgreso[]
  /** 'Cambiar vínculo' si ya tiene vínculo, 'Vincular a factura' si no; null sin acción de vínculo. */
  textoVincular: string | null
}

/**
 * Qué se puede hacer con el egreso abierto, en el orden del prototipo. En un mes cerrado nunca se
 * aprueba, rechaza, elimina ni anula, pero sí se corrige el vínculo (D11). Un egreso histórico es solo
 * lectura; uno de carga masiva no se elimina ni se anula (se corrige revirtiendo el lote) y uno anulado
 * ya no tiene acciones.
 */
export function situacionEgreso(
  fila: Pick<EgresoListado, 'fecha' | 'estado' | 'origen' | 'mes_cerrado' | 'naturaleza' | 'vinculo'> & { lote_id?: number | null },
): SituacionEgreso {
  const puedeVincular = fila.origen !== 'historico' && fila.naturaleza === 'directo' && fila.estado !== 'rechazado' && fila.estado !== 'anulado'
  const accionesVinculo: AccionEgreso[] = puedeVincular ? (fila.vinculo ? ['vincular', 'quitar_vinculo'] : ['vincular']) : []
  const textoVincular = puedeVincular ? (fila.vinculo ? 'Cambiar vínculo' : 'Vincular a factura') : null

  // El histórico va primero: casi todo lo migrado está en meses cerrados y debe leerse como solo lectura.
  if (fila.origen === 'historico') {
    return {
      alerta: {
        tipo: 'info',
        texto: 'Registro migrado de QuickBooks: solo lectura.',
        detalle: 'Para corregirlo, registra el ajuste en un mes abierto.',
      },
      acciones: [],
      textoVincular: null,
    }
  }
  if (fila.mes_cerrado) {
    const mes = nombreMes(mesDeFecha(fila.fecha)) ?? mesDeFecha(fila.fecha)
    return {
      alerta: {
        tipo: 'err',
        texto: `${mes} está cerrado: este egreso no se puede aprobar, rechazar, eliminar ni anular.`,
        detalle:
          'Solo se puede corregir su vínculo (D11); el cambio queda en la bitácora. Reabrir el mes queda en la bitácora con su motivo.',
      },
      acciones: accionesVinculo,
      textoVincular,
    }
  }
  // Solo lo registrado a mano se elimina o se anula: lo de una carga se corrige revirtiendo el lote.
  const esDeCarga = fila.origen === 'carga' || (fila.lote_id ?? null) !== null
  const acciones: AccionEgreso[] = []
  if (fila.estado === 'pendiente') acciones.push('aprobar', 'rechazar')
  if (fila.estado === 'pendiente' && !esDeCarga) acciones.push('eliminar')
  if (fila.estado === 'aprobado' && !esDeCarga) acciones.push('anular')
  return { alerta: null, acciones: [...acciones, ...accionesVinculo], textoVincular }
}

/** Panel «Vínculo a factura» del detalle: válido con factura emitida y línea elegida (HU-02.4 Esc. 2). */
export function validarVinculoDetalle(
  facturaNum: string,
  lineaN: string,
  factura: Pick<FacturaVinculable, 'num' | 'estado'> | null,
): { valido: boolean; textoLinea: string | null } {
  const numero = facturaNum.trim()
  if (!numero) return { valido: false, textoLinea: 'Escribe el número' }
  if (!factura || factura.estado !== 'emitida' || String(factura.num) !== numero) {
    return { valido: false, textoLinea: 'La factura no existe o no está emitida' }
  }
  return { valido: lineaN !== '', textoLinea: null }
}
