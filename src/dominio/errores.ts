/*
 * Traducción de errores al español. Los códigos nuevos de negocio
 * (FACTURA_DUPLICADA, etc.) se agregan aquí con cada épica.
 */

export type CodigoNegocio =
  | 'MES_CERRADO'
  | 'MES_ANTERIOR_ABIERTO'
  | 'MES_POSTERIOR_CERRADO'
  | 'ULTIMO_ADMIN'
  | 'SIN_USUARIO'
  | 'ALIAS_ES_OTRO_CLIENTE'
  | 'UNIFICACION_EN_CADENA'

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
}

const MENSAJES_CODIGO: Record<string, string> = {
  '42501': 'No tienes permiso para esta acción.',
  '23505': 'Ya existe un registro con ese dato.',
  '23503': 'El registro está en uso por otros datos.',
  '23514': 'Algún dato no cumple las reglas del sistema.',
  PGRST301: 'Tu sesión expiró. Vuelve a ingresar.',
}

const MESES_ABREVIADOS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']

/** '2026-09' → 'Sep 2026'; devuelve null si el texto no es un mes válido. */
function nombreMes(ym: string): string | null {
  const coincidencia = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(ym)
  if (!coincidencia) return null
  const mes = MESES_ABREVIADOS[Number(coincidencia[2]) - 1]
  return mes ? `${mes} ${coincidencia[1]}` : null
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

/** Convierte un error (de Postgres, PostgREST o de red) en un mensaje en español para el usuario. */
export function traducirError(e: unknown): string {
  if (esFalloDeRed(e)) return MENSAJE_CONEXION

  const codigo = leerCampo(e, 'code')
  if (codigo === 'P0001') {
    const mensaje = leerCampo(e, 'message')
    if (mensaje && esCodigoNegocio(mensaje)) {
      if (mensaje === 'MES_CERRADO') {
        const mes = /\b(\d{4}-\d{2})\b/.exec(leerCampo(e, 'details') ?? '')?.[1]
        const nombre = mes ? nombreMes(mes) : null
        if (nombre) return `${nombre} ${SUFIJO_MES_CERRADO}`
      }
      return MENSAJES_NEGOCIO[mensaje]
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
