/*
 * Traducción de errores al español. Los códigos nuevos de negocio
 * (VINCULO_*, LOTE_*, etc.) se agregan aquí con cada épica.
 */
import { enriquecerMensajeCarga } from './carga/detalleError'
import { formatoMoneda } from './dinero'
import { nombreMes } from './fechas'
import { parsearDetalleUso, TEXTO_MAESTRO_EN_USO, TEXTO_MAESTRO_MIGRADO, textoUso } from './usoMaestro'

export type CodigoNegocio =
  | 'MES_CERRADO'
  | 'MES_ANTERIOR_ABIERTO'
  | 'MES_POSTERIOR_CERRADO'
  | 'ULTIMO_ADMIN'
  | 'SIN_USUARIO'
  | 'ALIAS_ES_OTRO_CLIENTE'
  | 'SIN_PERMISO'
  | 'CLIENTE_NO_EXISTE'
  | 'CLIENTE_DUPLICADO'
  | 'ALIAS_DUPLICADO'
  | 'NOMBRE_INVALIDO'
  | 'PROYECTO_CON_PENDIENTES'
  | 'FECHA_FUTURA'
  | 'FECHA_INVALIDA'
  | 'CLIENTE_INACTIVO'
  | 'REFERENCIA_DOBLE'
  | 'REFERENCIA_OTRO_CLIENTE'
  | 'PROYECTO_CERRADO'
  | 'MOTIVO_CORTO'
  | 'PROVEEDOR_INVALIDO'
  | 'PROVEEDOR_REQUERIDO'
  | 'PROVEEDOR_NO_EXISTE'
  | 'PROVEEDOR_INACTIVO'
  | 'MONTO_INVALIDO'
  | 'MONTO_NEGATIVO_SIN_DEVOLUCION'
  | 'SUBCATEGORIA_NO_EXISTE'
  | 'SUBCATEGORIA_INACTIVA'
  | 'SUBCATEGORIA_OTRA_CATEGORIA'
  | 'CONCEPTO_NO_VALIDO'
  | 'CONCEPTO_INACTIVO'
  | 'CATEGORIA_NO_EXISTE'
  | 'SUBCATEGORIA_MAESTRO_NO_EXISTE'
  | 'CATALOGO_CODIGO_AMBIGUO'
  | 'VINCULO_INVALIDO'
  | 'VINCULO_SIN_CLIENTE'
  | 'VINCULO_SIN_REFERENCIA'
  | 'EGRESO_NO_EXISTE'
  | 'EGRESO_HISTORICO'
  | 'EGRESO_NO_PENDIENTE'
  | 'EGRESO_RECHAZADO'
  | 'EGRESO_NO_DIRECTO'
  | 'TECNICO_NO_EXISTE'
  | 'TECNICO_INACTIVO'
  | 'SERVICIO_NO_EXISTE'
  | 'MES_INVALIDO'
  | 'MES_FUTURO'
  | 'MES_EN_CURSO'
  | 'MES_YA_CERRADO'
  | 'MES_NO_CERRADO'
  | 'MES_CON_BLOQUEOS'
  | 'JUSTIFICACION_CORTA'
  | 'MOTIVO_REAPERTURA_CORTO'
  | 'EGRESO_NO_APROBADO'
  | 'EGRESO_ANULADO'
  | 'EGRESO_DE_LOTE'
  | 'MAESTRO_TIPO_INVALIDO'
  | 'MAESTRO_NO_EXISTE'
  | 'MAESTRO_MIGRADO'
  | 'MAESTRO_EN_USO'
  | 'CARGA_DATOS_INVALIDOS'
  | 'CARGA_BASE_NO_ACCRUAL'
  | 'CARGA_SIN_DOCUMENTOS'
  | 'CARGA_SIN_CAMBIOS'
  | 'CARGA_DEMASIADOS_DOCUMENTOS'
  | 'CARGA_ALIAS_OTRO_CLIENTE'
  | 'CARGA_ALIAS_SERVICIO_INVALIDO'
  | 'CARGA_DOC_INVALIDO'
  | 'CARGA_DOC_REPETIDO'
  | 'CARGA_NUM_EN_OTRO_TIPO'
  | 'CARGA_FECHA_INVALIDA'
  | 'CARGA_FECHA_FUTURA'
  | 'CARGA_MES_CERRADO'
  | 'CARGA_CLIENTE_INVALIDO'
  | 'CARGA_REFERENCIA_INVALIDA'
  | 'CARGA_FACTURA_ORIGEN_INVALIDA'
  | 'CARGA_SERVICIO_INVALIDO'
  | 'CARGA_LINEA_INVALIDA'
  | 'CARGA_TOTAL_CERO'
  | 'CARGA_DOC_YA_EXISTE'
  | 'CARGA_DOC_NO_EXISTE'
  | 'LOTE_TIPO_NO_SOPORTADO'
  | 'LOTE_NO_EXISTE'
  | 'LOTE_NO_CONTABILIZADO'
  | 'LOTE_SUPERADO'
  | 'LOTE_MES_CERRADO'
  | 'LOTE_CON_NOTAS'
  | 'CARGAS_QUICKBOOKS_EXISTEN'
  | 'PRECIO_NEGATIVO'
  | 'BITACORA_INMUTABLE'
  | 'FECHA_ANTERIOR_A_SISTEMA'
  | 'CARGA_FECHA_ANTERIOR_A_SISTEMA'
  | 'CLIENTE_ES_ALIAS_DE_OTRO'
  | 'COBRO_SIN_FACTURAS'
  | 'COBRO_DEMASIADAS'
  | 'FACTURA_NO_EXISTE'
  | 'FACTURA_YA_COBRADA'
  | 'FACTURA_NO_COBRADA'
  | 'COBRO_ANTES_DE_FACTURA'
  | 'SELECCION_VACIA'
  | 'SELECCION_EXCEDE_TOPE'
  | 'DESTINO_INVALIDO'
  | 'DESTINO_NO_EXISTE'
  | 'LINEA_NO_EXISTE'
  | 'CLIENTE_DISTINTO'
  | 'LINEA_YA_ASIGNADA'
  | 'LINEA_SIN_ASIGNAR'
  | 'FACTURA_DESTINO_DERIVADO'

const MENSAJE_GENERICO = 'No se pudo completar la acción. Intenta de nuevo.'
const MENSAJE_CONEXION = 'No se pudo conectar con el servidor. Revisa tu conexión.'
const SUFIJO_MES_CERRADO = 'está cerrado: no admite registros, cambios, anulaciones ni reversiones.'

export const MENSAJE_NO_HABILITADO =
  'Tu usuario no está habilitado en el sistema. Habla con el administrador.'

export const MENSAJE_CREDENCIALES = 'Correo o contraseña incorrectos.'

export const MENSAJES_NEGOCIO: Record<CodigoNegocio, string> = {
  MES_CERRADO: `El mes ${SUFIJO_MES_CERRADO}`,
  MES_ANTERIOR_ABIERTO: 'Hay un mes anterior abierto: ciérralo primero.',
  MES_POSTERIOR_CERRADO: 'Hay meses posteriores cerrados: reabre primero el más reciente.',
  ULTIMO_ADMIN: 'Debe quedar al menos un administrador activo.',
  SIN_USUARIO: 'Tu sesión no es válida. Vuelve a ingresar.',
  ALIAS_ES_OTRO_CLIENTE: 'El alias coincide con el nombre de otro cliente.',
  SIN_PERMISO: 'No tienes permiso para esta acción.',
  CLIENTE_NO_EXISTE: 'El cliente ya no existe. Recarga la lista.',
  CLIENTE_DUPLICADO: 'Ya existe un cliente con ese nombre (sin distinguir mayúsculas, espacios ni tildes).',
  ALIAS_DUPLICADO: 'El alias ya pertenece a otro cliente.',
  NOMBRE_INVALIDO: 'El nombre debe tener al menos 3 letras.',
  PROYECTO_CON_PENDIENTES: 'No se puede cerrar: tiene egresos pendientes de aprobación.',
  FECHA_FUTURA: 'La fecha no puede ser futura.',
  FECHA_INVALIDA: 'La fecha no es válida.',
  CLIENTE_INACTIVO: 'El cliente está inactivo.',
  REFERENCIA_DOBLE: 'Elige un contrato o un proyecto, no ambos.',
  REFERENCIA_OTRO_CLIENTE: 'El contrato o proyecto no es de este cliente.',
  PROYECTO_CERRADO: 'El proyecto está cerrado.',
  MOTIVO_CORTO: 'El motivo debe tener al menos 5 caracteres.',
  PROVEEDOR_INVALIDO: 'El proveedor debe tener al menos 2 caracteres.',
  PROVEEDOR_REQUERIDO: 'Elige un proveedor de la lista.',
  PROVEEDOR_NO_EXISTE: 'El proveedor ya no existe. Recarga la lista.',
  PROVEEDOR_INACTIVO: 'El proveedor está desactivado: elige otro.',
  MONTO_INVALIDO: 'El monto debe ser distinto de $0.',
  MONTO_NEGATIVO_SIN_DEVOLUCION: 'Un monto negativo solo es válido si marcas «Es una devolución».',
  SUBCATEGORIA_NO_EXISTE: 'La subcategoría ya no existe. Recarga la lista.',
  SUBCATEGORIA_INACTIVA: 'La subcategoría está inactiva.',
  SUBCATEGORIA_OTRA_CATEGORIA: 'La subcategoría no pertenece a la categoría elegida.',
  CONCEPTO_NO_VALIDO: 'El concepto no pertenece a la subcategoría elegida. Elige otro o déjalo vacío.',
  CONCEPTO_INACTIVO: 'El concepto está inactivo para esta subcategoría: elige otro o déjalo vacío.',
  CATEGORIA_NO_EXISTE: 'La categoría no existe en el maestro. Créala primero en Categorías de gasto.',
  SUBCATEGORIA_MAESTRO_NO_EXISTE: 'La subcategoría no existe en el maestro. Créala primero en Categorías de gasto.',
  CATALOGO_CODIGO_AMBIGUO: 'Hay códigos de servicio que solo difieren en mayúsculas del catálogo.',
  VINCULO_INVALIDO: 'Elige el tipo de vínculo.',
  VINCULO_SIN_CLIENTE: 'Elige el cliente del vínculo.',
  VINCULO_SIN_REFERENCIA: 'Elige el contrato o proyecto.',
  EGRESO_NO_EXISTE: 'El egreso ya no existe. Recarga la lista.',
  EGRESO_HISTORICO: 'Registro migrado de QuickBooks: solo lectura.',
  EGRESO_NO_PENDIENTE: 'El egreso ya no está pendiente. Recarga la lista.',
  EGRESO_RECHAZADO: 'Un egreso rechazado no se vincula.',
  EGRESO_NO_DIRECTO: 'Gasto general o no operativo: no se vincula a facturas.',
  TECNICO_NO_EXISTE: 'El técnico ya no existe. Recarga la lista.',
  TECNICO_INACTIVO: 'El técnico está inactivo.',
  SERVICIO_NO_EXISTE: 'El código de servicio no existe.',
  MES_INVALIDO: 'El mes no es válido.',
  MES_FUTURO: 'No se puede cerrar un mes futuro.',
  MES_EN_CURSO: 'El mes sigue en curso: se cierra cuando termine.',
  MES_YA_CERRADO: 'El mes ya está cerrado. Recarga la lista.',
  MES_NO_CERRADO: 'El mes no está cerrado. Recarga la lista.',
  MES_CON_BLOQUEOS: 'No se puede cerrar: hay bloqueos.',
  JUSTIFICACION_CORTA: 'La justificación de las observaciones debe tener al menos 10 caracteres.',
  MOTIVO_REAPERTURA_CORTO: 'El motivo debe tener al menos 10 caracteres.',
  EGRESO_NO_APROBADO: 'Solo se puede anular un egreso aprobado. Recarga la lista.',
  EGRESO_ANULADO: 'Un egreso anulado no se vincula.',
  EGRESO_DE_LOTE: 'Egreso de una carga: se corrige revirtiendo el lote.',
  MAESTRO_TIPO_INVALIDO: MENSAJE_GENERICO,
  MAESTRO_NO_EXISTE: 'El registro ya no existe. Recarga la lista.',
  MAESTRO_MIGRADO: TEXTO_MAESTRO_MIGRADO,
  MAESTRO_EN_USO: `${TEXTO_MAESTRO_EN_USO} Desactívalo.`,
  CARGA_DATOS_INVALIDOS: 'Los datos de la carga no son válidos. Vuelve a subir el archivo.',
  CARGA_BASE_NO_ACCRUAL: 'El reporte debe estar en base Accrual (devengado).',
  CARGA_SIN_DOCUMENTOS: 'El archivo no trae documentos para cargar.',
  CARGA_SIN_CAMBIOS: 'No hay nada nuevo que cargar',
  CARGA_DEMASIADOS_DOCUMENTOS: 'El archivo supera el máximo de 5,000 documentos o 10,000 líneas. Genera el reporte por un rango menor.',
  CARGA_ALIAS_OTRO_CLIENTE: 'Un alias de cliente ya pertenece a otro cliente.',
  CARGA_ALIAS_SERVICIO_INVALIDO: 'Un alias de servicio no es válido: el servicio no existe, el alias ya apunta a otro servicio o es un código de SiFi.',
  CARGA_DOC_INVALIDO: 'Un documento tiene datos inválidos (tipo, número o líneas).',
  CARGA_DOC_REPETIDO: 'Un documento aparece más de una vez en la carga.',
  CARGA_NUM_EN_OTRO_TIPO: 'Un número ya existe en SiFi como otro tipo de documento (factura o nota de crédito).',
  CARGA_FECHA_INVALIDA: 'Un documento tiene una fecha no válida.',
  CARGA_FECHA_FUTURA: 'Un documento tiene una fecha futura.',
  CARGA_MES_CERRADO: 'Un documento cae en un mes cerrado.',
  CARGA_CLIENTE_INVALIDO: 'Un documento tiene un cliente que no existe o está inactivo.',
  CARGA_REFERENCIA_INVALIDA: 'Un documento tiene un contrato o proyecto no válido.',
  CARGA_FACTURA_ORIGEN_INVALIDA: 'La factura de origen de una nota de crédito no es válida.',
  CARGA_SERVICIO_INVALIDO: 'Un documento tiene un servicio que no existe o está inactivo.',
  CARGA_LINEA_INVALIDA: 'Un documento tiene líneas incompletas o que no cuadran.',
  CARGA_TOTAL_CERO: 'Un documento tiene un total que no es mayor que $0.',
  CARGA_DOC_YA_EXISTE: 'Un documento ya existe en SiFi: los datos están desactualizados. Vuelve a validar el archivo.',
  CARGA_DOC_NO_EXISTE: 'Un documento por actualizar ya no existe en SiFi. Vuelve a validar el archivo.',
  LOTE_TIPO_NO_SOPORTADO: 'Solo se pueden revertir lotes de facturas.',
  LOTE_NO_EXISTE: 'El lote ya no existe. Recarga la lista.',
  LOTE_NO_CONTABILIZADO: 'El lote no está contabilizado: ya fue revertido o sigue en proceso.',
  LOTE_SUPERADO: 'No se puede revertir: otra carga posterior actualizó documentos de este lote.',
  LOTE_MES_CERRADO: 'No se puede revertir: hay documentos en un mes cerrado.',
  LOTE_CON_NOTAS:
    'No se puede revertir: hay notas de crédito de otro lote que apuntan a facturas de este lote. Revierte primero el lote de esas notas.',
  CARGAS_QUICKBOOKS_EXISTEN: 'Hay cargas de QuickBooks registradas: revierte los lotes desde la aplicación antes de deshacer esta migración.',
  PRECIO_NEGATIVO: 'Solo las facturas históricas admiten líneas con precio negativo.',
  BITACORA_INMUTABLE: 'La bitácora no se puede modificar ni borrar.',
  FECHA_ANTERIOR_A_SISTEMA: 'La fecha es anterior al inicio del sistema.',
  CARGA_FECHA_ANTERIOR_A_SISTEMA: 'Un documento tiene una fecha anterior al inicio del sistema.',
  CLIENTE_ES_ALIAS_DE_OTRO: 'El nombre coincide con un alias de otro cliente.',
  COBRO_SIN_FACTURAS: 'Selecciona al menos una factura.',
  COBRO_DEMASIADAS: 'Selecciona como máximo 1000 facturas por vez.',
  FACTURA_NO_EXISTE: 'Una factura seleccionada ya no existe. Recarga la lista.',
  FACTURA_YA_COBRADA: 'Alguna factura seleccionada ya estaba pagada. Recarga la lista.',
  FACTURA_NO_COBRADA: 'Alguna factura seleccionada ya estaba pendiente de pago. Recarga la lista.',
  COBRO_ANTES_DE_FACTURA: 'La fecha de cobro no puede ser anterior a la fecha de la factura.',
  SELECCION_VACIA: 'Selecciona al menos una línea.',
  SELECCION_EXCEDE_TOPE: 'Selecciona como máximo 1000 líneas por vez.',
  DESTINO_INVALIDO: 'Elige un proyecto o un contrato (solo uno).',
  DESTINO_NO_EXISTE: 'El proyecto o contrato ya no existe. Recarga la lista.',
  LINEA_NO_EXISTE: 'Una línea seleccionada ya no existe. Recarga la lista.',
  CLIENTE_DISTINTO: 'Las líneas deben ser de facturas del mismo cliente del proyecto o contrato.',
  LINEA_YA_ASIGNADA: 'Una línea ya está asignada a otro destino. Quítala primero y vuelve a asignarla.',
  LINEA_SIN_ASIGNAR: 'Una línea seleccionada no tiene destino asignado. Recarga la lista.',
  FACTURA_DESTINO_DERIVADO: 'El destino de una factura se asigna por líneas.',
}

const MENSAJES_CODIGO: Record<string, string> = {
  '42501': 'No tienes permiso para esta acción.',
  '23505': 'Ya existe un registro con ese dato.',
  '23503': 'El registro está en uso por otros datos.',
  '23514': 'Algún dato no cumple las reglas del sistema.',
  PGRST301: 'Tu sesión expiró. Vuelve a ingresar.',
}

/** Restricciones únicas que tienen un mensaje propio (se busca su nombre en el error 23505). */
const MENSAJES_RESTRICCION: Record<string, string> = {
  proveedores_nombre_unico: 'Ya existe un proveedor con ese nombre.',
  categorias_gasto_combinacion_unica: 'Esa subcategoría ya existe en esa categoría.',
  servicios_codigo_ci: 'Ya existe un servicio con ese código (sin distinguir mayúsculas).',
  subservicios_codigo_ci: 'Ya existe un subservicio con ese código en la línea (sin distinguir mayúsculas).',
  gasto_categorias_nombre_unico: 'Ya existe una categoría con ese nombre.',
  gasto_subcategorias_nombre_unico: 'Ya existe una subcategoría con ese nombre.',
}

/** Mensaje de la restricción violada en un 23505, o null si no es una de las conocidas. */
function mensajeDeRestriccion(e: unknown): string | null {
  const texto = `${leerCampo(e, 'message') ?? ''} ${leerCampo(e, 'details') ?? ''}`
  const nombre = Object.keys(MENSAJES_RESTRICCION).find((restriccion) => texto.includes(restriccion))
  return nombre ? (MENSAJES_RESTRICCION[nombre] ?? null) : null
}

function esCodigoNegocio(valor: string): valor is CodigoNegocio {
  return Object.prototype.hasOwnProperty.call(MENSAJES_NEGOCIO, valor)
}

function leerCampo(e: unknown, campo: string): string | undefined {
  if (typeof e !== 'object' || e === null) return undefined
  const valor = (e as Record<string, unknown>)[campo]
  return typeof valor === 'string' ? valor : undefined
}

function esFalloDeRed(e: unknown): boolean {
  if (e instanceof TypeError) return true
  const mensaje = leerCampo(e, 'message')
  return mensaje !== undefined && /failed to fetch|networkerror|network request failed|fetch failed/i.test(mensaje)
}

/** Texto del detalle sin espacios, o null si viene vacío. */
function limpiarDetalle(detalle: string | undefined): string | null {
  const texto = detalle?.trim()
  return texto ? texto : null
}

/** '2026-10' → 'Oct 2026'; null si el detalle no es un mes válido. */
function mesDeDetalle(detalle: string | null): string | null {
  return detalle ? nombreMes(detalle) : null
}

/** Mensaje más específico a partir del `details` de la BD; null si el código no lo usa o el detalle no sirve. */
function enriquecerMensaje(codigo: CodigoNegocio, detalles: string | undefined): string | null {
  const detalle = limpiarDetalle(detalles)
  switch (codigo) {
    case 'MES_CERRADO': {
      const mes = /\b(\d{4}-\d{2})\b/.exec(detalle ?? '')?.[1]
      const nombre = mes ? nombreMes(mes) : null
      return nombre ? `${nombre} ${SUFIJO_MES_CERRADO}` : null
    }
    case 'PROYECTO_CON_PENDIENTES': {
      const monto = Number.parseFloat(detalle ?? '')
      return Number.isFinite(monto)
        ? `No se puede cerrar: tiene ${formatoMoneda(monto)} en egresos pendientes de aprobación.`
        : null
    }
    case 'REFERENCIA_OTRO_CLIENTE':
      if (detalle?.startsWith('CTR')) return `El contrato ${detalle} no es de este cliente.`
      if (detalle?.startsWith('PRY')) return `El proyecto ${detalle} no es de este cliente.`
      return null
    case 'SUBCATEGORIA_OTRA_CATEGORIA': {
      const [subcategoria, categoria] = (detalle ?? '').split('|').map((t) => t.trim())
      return subcategoria && categoria ? `La subcategoría ${subcategoria} no pertenece a ${categoria}.` : null
    }
    case 'FECHA_ANTERIOR_A_SISTEMA': {
      const mes = mesDeDetalle(detalle)
      return mes ? `La fecha es anterior al inicio del sistema (${mes}).` : null
    }
    case 'FACTURA_YA_COBRADA':
      return detalle ? `Facturas ya pagadas: ${detalle}. Recarga la lista.` : null
    case 'FACTURA_NO_COBRADA':
      return detalle ? `Facturas ya pendientes de pago: ${detalle}. Recarga la lista.` : null
    case 'COBRO_ANTES_DE_FACTURA':
      return detalle ? `La fecha de cobro es anterior a la fecha de las facturas: ${detalle}.` : null
    case 'CLIENTE_DISTINTO':
      return detalle ? `Las facturas ${detalle} no son del cliente del proyecto o contrato.` : null
    case 'LINEA_YA_ASIGNADA':
      return detalle ? `Ya están asignadas: ${detalle}. Quítalas primero y vuelve a asignarlas.` : null
    case 'LINEA_SIN_ASIGNAR':
      return detalle ? `Sin destino asignado: ${detalle}. Recarga la lista.` : null
    case 'SELECCION_EXCEDE_TOPE':
      return detalle ? `Seleccionaste ${detalle} líneas: el máximo es 1000 por vez.` : null
    case 'SERVICIO_NO_EXISTE':
      return detalle ? `El código de servicio ${detalle} no existe.` : null
    case 'MES_EN_CURSO': {
      const mes = mesDeDetalle(detalle)
      return mes ? `${mes} sigue en curso: se cierra cuando termine.` : null
    }
    case 'MES_YA_CERRADO': {
      const mes = mesDeDetalle(detalle)
      return mes ? `${mes} ya está cerrado.` : null
    }
    case 'MES_NO_CERRADO': {
      const mes = mesDeDetalle(detalle)
      return mes ? `${mes} no está cerrado.` : null
    }
    case 'MES_CON_BLOQUEOS':
      return detalle && /^\d+$/.test(detalle) ? `No se puede cerrar: hay ${detalle} bloqueos.` : null
    case 'JUSTIFICACION_CORTA':
      return detalle && /^\d+$/.test(detalle) ? `Faltan ${detalle} caracteres en la justificación.` : null
    case 'MAESTRO_EN_USO': {
      if (detalle === 'referencia_nueva') return 'No se puede eliminar: acaba de usarse en otro registro. Recarga.'
      const frase = textoUso(parsearDetalleUso(detalle))
      return frase ? `No se puede eliminar: ${frase}.` : null
    }
    default:
      return enriquecerMensajeCarga(codigo, detalle)
  }
}

/** Convierte un error (de Postgres, PostgREST o de red) en un mensaje en español para el usuario. */
export function traducirError(e: unknown): string {
  if (esFalloDeRed(e)) return MENSAJE_CONEXION

  const codigo = leerCampo(e, 'code')
  if (codigo === 'P0001') {
    const mensaje = leerCampo(e, 'message')
    if (mensaje && esCodigoNegocio(mensaje)) {
      return enriquecerMensaje(mensaje, leerCampo(e, 'details')) ?? MENSAJES_NEGOCIO[mensaje]
    }
    return MENSAJE_GENERICO
  }
  if (codigo === '23505') {
    const propio = mensajeDeRestriccion(e)
    if (propio) return propio
  }
  if (codigo && Object.prototype.hasOwnProperty.call(MENSAJES_CODIGO, codigo)) {
    return MENSAJES_CODIGO[codigo] ?? MENSAJE_GENERICO
  }
  return MENSAJE_GENERICO
}

/**
 * Mensaje del ingreso: genérico a propósito (HU-11.1, Esc. 2),
 * nunca indica si falló el correo o la contraseña.
 */
export function mensajeErrorIngreso(e: { code?: string; status?: number } | null): string {
  if (e === null) return MENSAJE_CREDENCIALES
  if (e.status === 429 || e.code === 'over_request_rate_limit') {
    return 'Demasiados intentos. Espera unos minutos y vuelve a intentar.'
  }
  // Un fallo de red del cliente de autenticación llega con estado 0.
  if (e.status === 0 || esFalloDeRed(e)) return MENSAJE_CONEXION
  return MENSAJE_CREDENCIALES
}

/** Valores de `v_lotes.bloqueo_reversion` y el error de la RPC `revertir_lote` que corresponde a cada uno. */
const CODIGO_DE_BLOQUEO: Record<string, CodigoNegocio> = {
  tipo_no_soportado: 'LOTE_TIPO_NO_SOPORTADO',
  no_contabilizado: 'LOTE_NO_CONTABILIZADO',
  superado: 'LOTE_SUPERADO',
  mes_cerrado: 'LOTE_MES_CERRADO',
  notas: 'LOTE_CON_NOTAS',
}

/**
 * Texto de «No se puede revertir: …» para el bloqueo que informa la vista de lotes. La vista y la RPC usan la misma
 * función en la base, así que el texto coincide con el error que daría `revertir_lote`. Null si el lote se puede revertir.
 */
export function textoBloqueoReversion(bloqueo: string | null, detalle: string | null): string | null {
  if (bloqueo === null) return null
  const codigo = CODIGO_DE_BLOQUEO[bloqueo]
  if (codigo === undefined) return MENSAJE_GENERICO
  return enriquecerMensaje(codigo, detalle ?? undefined) ?? MENSAJES_NEGOCIO[codigo]
}
