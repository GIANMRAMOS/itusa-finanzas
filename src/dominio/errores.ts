/*
 * Traducción de errores al español. Los códigos nuevos de negocio
 * (FACTURA_DUPLICADA, VINCULO_*, etc.) se agregan aquí con cada épica.
 */
import { formatoMoneda } from './dinero'
import { nombreMes } from './fechas'

export type CodigoNegocio =
  | 'MES_CERRADO'
  | 'MES_ANTERIOR_ABIERTO'
  | 'MES_POSTERIOR_CERRADO'
  | 'ULTIMO_ADMIN'
  | 'SIN_USUARIO'
  | 'ALIAS_ES_OTRO_CLIENTE'
  | 'UNIFICACION_EN_CADENA'
  | 'SIN_PERMISO'
  | 'CLIENTE_NO_EXISTE'
  | 'CLIENTE_YA_UNIFICADO'
  | 'UNIFICAR_MISMO_CLIENTE'
  | 'CLIENTE_DUPLICADO'
  | 'ALIAS_DUPLICADO'
  | 'NOMBRE_INVALIDO'
  | 'PROYECTO_CON_PENDIENTES'
  | 'FACTURA_NUM_INVALIDO'
  | 'FACTURA_DUPLICADA'
  | 'FECHA_FUTURA'
  | 'FECHA_INVALIDA'
  | 'CLIENTE_INACTIVO'
  | 'CLIENTE_UNIFICADO'
  | 'REFERENCIA_DOBLE'
  | 'REFERENCIA_OTRO_CLIENTE'
  | 'CONTRATO_NO_INICIA'
  | 'CONTRATO_VENCIDO'
  | 'PROYECTO_CERRADO'
  | 'PERIODO_INCOMPLETO'
  | 'PERIODO_INVERTIDO'
  | 'FACTURA_SIN_LINEAS'
  | 'LINEA_INVALIDA'
  | 'TOTAL_CERO'
  | 'FACTURA_NO_EXISTE'
  | 'FACTURA_NO_BORRADOR'
  | 'FACTURA_NO_EMITIDA'
  | 'FACTURA_HISTORICA'
  | 'FACTURA_DE_LOTE'
  | 'FACTURA_CON_EGRESOS'
  | 'MOTIVO_CORTO'
  | 'PROVEEDOR_INVALIDO'
  | 'MONTO_INVALIDO'
  | 'MONTO_NEGATIVO_SIN_DEVOLUCION'
  | 'SUBCATEGORIA_NO_EXISTE'
  | 'SUBCATEGORIA_INACTIVA'
  | 'SUBCATEGORIA_OTRA_CATEGORIA'
  | 'VINCULO_INVALIDO'
  | 'VINCULO_FACTURA_NO_EXISTE'
  | 'VINCULO_FACTURA_NO_EMITIDA'
  | 'VINCULO_LINEA_NO_EXISTE'
  | 'VINCULO_SIN_CLIENTE'
  | 'VINCULO_SIN_REFERENCIA'
  | 'EGRESO_NO_EXISTE'
  | 'EGRESO_HISTORICO'
  | 'EGRESO_NO_PENDIENTE'
  | 'EGRESO_RECHAZADO'
  | 'EGRESO_NO_DIRECTO'

const MENSAJE_GENERICO = 'No se pudo completar la acción. Intenta de nuevo.'
const MENSAJE_CONEXION = 'No se pudo conectar con el servidor. Revisa tu conexión.'
const SUFIJO_MES_CERRADO = 'está cerrado: no admite registros, cambios, anulaciones ni reversiones.'

export const MENSAJE_NO_HABILITADO =
  'Tu usuario no está habilitado en el sistema. Habla con el administrador.'

export const MENSAJE_CREDENCIALES = 'Correo o contraseña incorrectos.'

export const MENSAJES_NEGOCIO: Record<CodigoNegocio, string> = {
  MES_CERRADO: `El mes ${SUFIJO_MES_CERRADO}`,
  MES_ANTERIOR_ABIERTO: 'Hay un mes anterior abierto: ciérralo primero.',
  MES_POSTERIOR_CERRADO: 'Hay un mes posterior cerrado: reábrelo primero.',
  ULTIMO_ADMIN: 'Debe quedar al menos un administrador activo.',
  SIN_USUARIO: 'Tu sesión no es válida. Vuelve a ingresar.',
  ALIAS_ES_OTRO_CLIENTE: 'El alias coincide con el nombre de otro cliente.',
  UNIFICACION_EN_CADENA:
    'No se puede unificar: el cliente destino ya está unificado en otro, o hay clientes unificados en este.',
  SIN_PERMISO: 'No tienes permiso para esta acción.',
  CLIENTE_NO_EXISTE: 'El cliente ya no existe. Recarga la lista.',
  CLIENTE_YA_UNIFICADO: 'Ese cliente ya fue unificado en otro.',
  UNIFICAR_MISMO_CLIENTE: 'Elige un cliente distinto para unificar.',
  CLIENTE_DUPLICADO: 'Ya existe un cliente con ese nombre (sin distinguir mayúsculas, espacios ni tildes).',
  ALIAS_DUPLICADO: 'El alias ya pertenece a otro cliente.',
  NOMBRE_INVALIDO: 'El nombre debe tener al menos 3 letras.',
  PROYECTO_CON_PENDIENTES: 'No se puede cerrar: tiene egresos pendientes de aprobación.',
  FACTURA_NUM_INVALIDO: 'El número de factura debe ser un entero.',
  FACTURA_DUPLICADA: 'Ese número de factura ya existe.',
  FECHA_FUTURA: 'La fecha no puede ser futura.',
  FECHA_INVALIDA: 'La fecha no es válida.',
  CLIENTE_INACTIVO: 'El cliente está inactivo.',
  CLIENTE_UNIFICADO: 'El cliente fue unificado en otro: factura al cliente destino.',
  REFERENCIA_DOBLE: 'Elige un contrato o un proyecto, no ambos.',
  REFERENCIA_OTRO_CLIENTE: 'El contrato o proyecto no es de este cliente.',
  CONTRATO_NO_INICIA: 'El contrato aún no inicia en la fecha de la factura.',
  CONTRATO_VENCIDO: 'El contrato está vencido en la fecha de la factura.',
  PROYECTO_CERRADO: 'El proyecto está cerrado.',
  PERIODO_INCOMPLETO: 'Periodo de servicio: indica ambas fechas o ninguna.',
  PERIODO_INVERTIDO: 'Periodo de servicio: el fin es anterior al inicio.',
  FACTURA_SIN_LINEAS: 'Agrega al menos una línea.',
  LINEA_INVALIDA: 'Hay líneas incompletas o con valores inválidos.',
  TOTAL_CERO: 'El total debe ser mayor que $0.',
  FACTURA_NO_EXISTE: 'La factura ya no existe. Recarga la lista.',
  FACTURA_NO_BORRADOR: 'La factura ya no es un borrador. Recarga la lista.',
  FACTURA_NO_EMITIDA: 'Solo se puede anular una factura emitida.',
  FACTURA_HISTORICA: 'Registro migrado de QuickBooks: solo lectura.',
  FACTURA_DE_LOTE: 'Factura de una carga: se corrige revirtiendo el lote.',
  FACTURA_CON_EGRESOS: 'No se puede anular: tiene egresos vinculados. Desvincúlalos primero.',
  MOTIVO_CORTO: 'El motivo debe tener al menos 5 caracteres.',
  PROVEEDOR_INVALIDO: 'El proveedor debe tener al menos 2 caracteres.',
  MONTO_INVALIDO: 'El monto debe ser distinto de $0.',
  MONTO_NEGATIVO_SIN_DEVOLUCION: 'Un monto negativo solo es válido si marcas «Es una devolución».',
  SUBCATEGORIA_NO_EXISTE: 'La subcategoría ya no existe. Recarga la lista.',
  SUBCATEGORIA_INACTIVA: 'La subcategoría está inactiva.',
  SUBCATEGORIA_OTRA_CATEGORIA: 'La subcategoría no pertenece a la categoría elegida.',
  VINCULO_INVALIDO: 'Elige el tipo de vínculo.',
  VINCULO_FACTURA_NO_EXISTE: 'La factura no existe.',
  VINCULO_FACTURA_NO_EMITIDA: 'La factura no está emitida.',
  VINCULO_LINEA_NO_EXISTE: 'Elige una línea de la factura.',
  VINCULO_SIN_CLIENTE: 'Elige el cliente del vínculo.',
  VINCULO_SIN_REFERENCIA: 'Elige el contrato o proyecto.',
  EGRESO_NO_EXISTE: 'El egreso ya no existe. Recarga la lista.',
  EGRESO_HISTORICO: 'Registro migrado de QuickBooks: solo lectura.',
  EGRESO_NO_PENDIENTE: 'El egreso ya no está pendiente. Recarga la lista.',
  EGRESO_RECHAZADO: 'Un egreso rechazado no se vincula.',
  EGRESO_NO_DIRECTO: 'Gasto general o no operativo: no se vincula a facturas.',
}

const MENSAJES_CODIGO: Record<string, string> = {
  '42501': 'No tienes permiso para esta acción.',
  '23505': 'Ya existe un registro con ese dato.',
  '23503': 'El registro está en uso por otros datos.',
  '23514': 'Algún dato no cumple las reglas del sistema.',
  PGRST301: 'Tu sesión expiró. Vuelve a ingresar.',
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
    case 'FACTURA_DUPLICADA':
      return detalle ? `La factura ${detalle} ya existe.` : null
    case 'CLIENTE_UNIFICADO':
      return detalle ? `El cliente fue unificado en ${detalle}: factura al cliente destino.` : null
    case 'REFERENCIA_OTRO_CLIENTE':
      if (detalle?.startsWith('CTR')) return `El contrato ${detalle} no es de este cliente.`
      if (detalle?.startsWith('PRY')) return `El proyecto ${detalle} no es de este cliente.`
      return null
    case 'CONTRATO_NO_INICIA':
      return detalle ? `El contrato aún no inicia (${detalle}).` : null
    case 'CONTRATO_VENCIDO':
      return detalle ? `El contrato venció el ${detalle}.` : null
    case 'LINEA_INVALIDA':
      return detalle && /^\d+$/.test(detalle) ? `Línea ${detalle}: revisa código, descripción, cantidad y precio.` : null
    case 'FACTURA_CON_EGRESOS':
      return detalle && /^\d+$/.test(detalle)
        ? `No se puede anular: tiene ${detalle} egresos vinculados. Desvincúlalos primero.`
        : null
    case 'SUBCATEGORIA_OTRA_CATEGORIA': {
      const [subcategoria, categoria] = (detalle ?? '').split('|').map((t) => t.trim())
      return subcategoria && categoria ? `La subcategoría ${subcategoria} no pertenece a ${categoria}.` : null
    }
    case 'VINCULO_FACTURA_NO_EXISTE':
      return detalle ? `La factura ${detalle} no existe.` : null
    case 'VINCULO_FACTURA_NO_EMITIDA':
      return detalle ? `La factura ${detalle} no está emitida.` : null
    case 'VINCULO_LINEA_NO_EXISTE': {
      const factura = /^(\d+)-\d+$/.exec(detalle ?? '')?.[1]
      return factura ? `La línea ${detalle} no existe en la factura ${factura}.` : null
    }
    default:
      return null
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
