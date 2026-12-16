/*
 * Reglas de egresos (EP-02). TypeScript puro: valida el formulario en vivo con los textos del
 * prototipo, calcula el monto y el estado de aprobación, filtra el listado y decide qué se puede
 * hacer con un egreso. La base de datos es la autoridad: aquí solo se adelanta el aviso al usuario.
 */
import { NATURALEZA } from './catalogos'
import { formatoMoneda, formatoMonedaEntera, parsearNumero, redondear2 } from './dinero'
import { diasEntre, esFechaIso, mesDeFecha, nombreMes } from './fechas'
import { antesDelInicio, FECHA_INICIO_SISTEMA, mesCerrado, type PeriodoMes } from './periodos'
import { normalizar } from './texto'
import { hayAdvertencias, hayErrores, type Hallazgo } from './validacion'

export type ModoVinculo = 'referencia' | 'ninguno'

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
  /** Concepto (nivel 3) opcional; vacío = sin concepto. */
  conceptoCodigo: string
  modo: ModoVinculo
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

/** Concepto (nivel 3) válido de una combinación categoría-subcategoría, tal como lo necesita el formulario. */
export interface ConceptoEgreso {
  categoria_gasto_id: number
  concepto_codigo: string
  nombre: string
  /** La combinación concepto-subcategoría está activa. */
  activo: boolean
  /** El concepto está activo en el maestro. */
  concepto_activo: boolean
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

export interface ContextoEgreso {
  hoy: string
  periodos: readonly PeriodoMes[]
  categorias: readonly CategoriaEgreso[]
  /** Conceptos de todas las combinaciones; sin ellos no se valida el concepto elegido. */
  conceptos?: readonly ConceptoEgreso[]
  egresos: readonly EgresoResumen[]
  umbral: number
  /** Proveedores del maestro (activos o no): sirven para detectar uno desactivado o que ya no existe. */
  proveedores: readonly { id: number; activo: boolean }[]
  contratos: readonly { codigo: string; cliente_id: number }[]
  proyectos: readonly { codigo: string; cliente_id: number }[]
}

export interface ResultadoValidacionEgreso {
  /** Con el resumen ('Listo para registrar.' …) al inicio cuando no hay errores. */
  hallazgos: Hallazgo[]
  errores: number
  advertencias: number
  /** Monto con signo (la devolución es negativa); null si el texto no es un número. */
  monto: number | null
  subcategoria: CategoriaEgreso | null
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

/** Formulario nuevo: fecha de hoy y vínculo a contrato o proyecto (el modo por defecto). */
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
    conceptoCodigo: '',
    modo: 'referencia',
    clienteId: '',
    referencia: '',
  }
}

/** Proyecto o contrato desde el que se abrió «Registrar egreso» (query ?proyecto=PRY-1001 o ?contrato=CTR-001). */
export interface OrigenEgreso {
  tipo: 'proyecto' | 'contrato'
  id: number
  codigo: string
  clienteId: number
}

/**
 * Resuelve el origen de la consulta contra los maestros. `origen` es null si no se pidió ninguno o no existe;
 * `solicitado` es el código que se pidió (para avisar cuando no existe).
 */
export function origenDeConsulta(
  consulta: Readonly<Record<string, unknown>>,
  contratos: readonly { id: number; codigo: string; cliente_id: number }[],
  proyectos: readonly { id: number; codigo: string; cliente_id: number }[],
): { origen: OrigenEgreso | null; solicitado: string | null } {
  const texto = (valor: unknown): string | null => (typeof valor === 'string' && valor.trim() !== '' ? valor.trim() : null)
  const proyecto = texto(consulta.proyecto)
  const contrato = proyecto ? null : texto(consulta.contrato)
  const solicitado = proyecto ?? contrato
  if (!solicitado) return { origen: null, solicitado: null }
  const fila = proyecto ? proyectos.find((p) => p.codigo === proyecto) : contratos.find((k) => k.codigo === contrato)
  if (!fila) return { origen: null, solicitado }
  return { origen: { tipo: proyecto ? 'proyecto' : 'contrato', id: fila.id, codigo: fila.codigo, clienteId: fila.cliente_id }, solicitado }
}

/** Conceptos que se ofrecen para una subcategoría: los activos (de la combinación y del maestro), por nombre. */
export function conceptosOfrecibles(conceptos: readonly ConceptoEgreso[], categoriaGastoId: number): ConceptoEgreso[] {
  return conceptos
    .filter((c) => c.categoria_gasto_id === categoriaGastoId && c.activo && c.concepto_activo)
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
}

/** Monto con signo y en centavos: con devolución es -|m|; null si el texto no es un número. */
export function montoEfectivo(form: Pick<FormEgreso, 'monto' | 'devolucion'>): number | null {
  const valor = parsearNumero(form.monto)
  if (Number.isNaN(valor)) return null
  return redondear2(form.devolucion ? -Math.abs(valor) : valor)
}

/** Desde el umbral (≥) el egreso requiere aprobación; se compara el valor absoluto. */
export const quedaPendiente = (monto: number, umbral: number): boolean => Math.abs(monto) >= umbral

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
  } else if (antesDelInicio(form.fecha)) {
    const inicio = nombreMes(FECHA_INICIO_SISTEMA.slice(0, 7)) ?? FECHA_INICIO_SISTEMA
    agregar('err', `La fecha de pago es anterior al inicio del sistema (${inicio}).`)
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

  if (subcategoria && form.conceptoCodigo) {
    const concepto = conceptosOfrecibles(contexto.conceptos ?? [], subcategoria.id).find((c) => c.concepto_codigo === form.conceptoCodigo)
    if (!concepto) agregar('err', `El concepto elegido no es válido para ${subcategoria.subcategoria}: elige otro o déjalo vacío.`)
  }

  if (subcategoria?.naturaleza === 'directo') {
    if (form.modo === 'referencia') {
      validarVinculoReferencia(form, contexto, agregar)
    } else {
      agregar('warn', 'Quedará sin vínculo: aparecerá como observación en el cierre del mes.')
    }
  } else if (subcategoria) {
    const naturaleza = (NATURALEZA[subcategoria.naturaleza] ?? subcategoria.naturaleza).toLowerCase()
    agregar('info', `Gasto ${naturaleza}: no se vincula a contratos ni proyectos.`)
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
  /** Concepto (nivel 3); null si no se eligió o es histórico. */
  concepto?: string | null
  naturaleza: string
  estado: string
  motivo_rechazo: string | null
  /** Motivo con el que se anuló un egreso aprobado (null si no está anulado). */
  motivo_anulacion?: string | null
  origen: string
  /** Id de la carga masiva de la que viene (null si se registró a mano). */
  lote_id?: number | null
  mes_cerrado: boolean
  /** 'CTR-001', 'PRY-1001' o null si no tiene vínculo. */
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
        normalizar(`${f.proveedor} ${f.proveedor_codigo ?? ''} ${f.descripcion ?? ''} ${f.subcategoria} ${f.concepto ?? ''}`).includes(q) ||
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
  /** 'Cambiar vínculo' si ya tiene vínculo, 'Vincular a contrato o proyecto' si no; null sin acción de vínculo. */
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
  const textoVincular = puedeVincular ? (fila.vinculo ? 'Cambiar vínculo' : 'Vincular a contrato o proyecto') : null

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
