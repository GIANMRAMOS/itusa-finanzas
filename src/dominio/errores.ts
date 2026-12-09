/*
 * Traducción de errores al español. Los códigos nuevos de negocio
 * (FACTURA_DUPLICADA, VINCULO_*, etc.) se agregan aquí con cada épica.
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
  | 'PROVEEDOR_REQUERIDO'
  | 'PROVEEDOR_NO_EXISTE'
  | 'PROVEEDOR_INACTIVO'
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
  | 'TICKET_CODIGO_INVALIDO'
  | 'TICKET_DUPLICADO'
  | 'TECNICO_NO_EXISTE'
  | 'TECNICO_INACTIVO'
  | 'TECNICO_SIN_COSTO_HORA'
  | 'PROYECTO_NO_EN_CURSO'
  | 'SERVICIO_NO_EXISTE'
  | 'HORAS_INVALIDAS'
  | 'HORAS_MAXIMO'
  | 'AJUSTE_INVALIDO'
  | 'LINEA_FACTURA_INVALIDA'
  | 'LINEA_FACTURA_NO_EXISTE'
  | 'LINEA_FACTURA_NO_EMITIDA'
  | 'LINEA_OTRO_CLIENTE'
  | 'TICKET_NO_EXISTE'
  | 'TICKET_REPETIDO'
  | 'TICKET_OTRO_CLIENTE'
  | 'TICKET_YA_FACTURADO'
  | 'TICKET_EN_BOLSA'
  | 'TICKET_OTRA_REFERENCIA'
  | 'EXCEDENTE_INVALIDO'
  | 'EXCEDENTE_SIN_BOLSA'
  | 'EXCEDENTE_OTRO_CONTRATO'
  | 'EXCEDENTE_SIN_HORAS'
  | 'EXCEDENTE_YA_FACTURADO'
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
  | 'CARGA_DOC_ANULADO'
  | 'CARGA_DOC_CON_VINCULOS'
  | 'LOTE_TIPO_NO_SOPORTADO'
  | 'LOTE_NO_EXISTE'
  | 'LOTE_NO_CONTABILIZADO'
  | 'LOTE_SUPERADO'
  | 'LOTE_MES_CERRADO'
  | 'LOTE_CON_EGRESOS'
  | 'LOTE_CON_TICKETS'
  | 'LOTE_CON_NOTAS'
  | 'CARGAS_QUICKBOOKS_EXISTEN'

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
  FACTURA_DE_LOTE: 'Factura importada de QuickBooks: se corrige en QuickBooks y se vuelve a importar.',
  FACTURA_CON_EGRESOS: 'No se puede anular: tiene egresos vinculados. Desvincúlalos primero.',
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
  TICKET_CODIGO_INVALIDO: 'Indica el número de ticket.',
  TICKET_DUPLICADO: 'El ticket ya está registrado.',
  TECNICO_NO_EXISTE: 'El técnico ya no existe. Recarga la lista.',
  TECNICO_INACTIVO: 'El técnico está inactivo.',
  TECNICO_SIN_COSTO_HORA: 'Falta el costo hora del técnico: completa sus horas productivas en Personal.',
  PROYECTO_NO_EN_CURSO: 'El proyecto no está en curso.',
  SERVICIO_NO_EXISTE: 'El código de servicio no existe.',
  HORAS_INVALIDAS: 'Las horas deben ser mayores que 0.',
  HORAS_MAXIMO: 'Máximo 12 h por ticket.',
  AJUSTE_INVALIDO: 'El ajuste de horas a cobrar debe ser un número mayor o igual a 0.',
  LINEA_FACTURA_INVALIDA: 'Escribe la línea como número de factura y línea (ej. 3883-1).',
  LINEA_FACTURA_NO_EXISTE: 'La línea de factura no existe.',
  LINEA_FACTURA_NO_EMITIDA: 'La factura de esa línea no está emitida.',
  LINEA_OTRO_CLIENTE: 'La línea es de otro cliente.',
  TICKET_NO_EXISTE: 'Un ticket de la factura ya no existe. Recarga Horas.',
  TICKET_REPETIDO: 'Un ticket aparece en más de una línea.',
  TICKET_OTRO_CLIENTE: 'Un ticket es de otro cliente.',
  TICKET_YA_FACTURADO: 'Un ticket ya está facturado. Recarga Horas.',
  TICKET_EN_BOLSA: 'Un ticket es de una bolsa de horas: se cobra como excedente.',
  TICKET_OTRA_REFERENCIA: 'Un ticket tiene otra referencia que la factura.',
  EXCEDENTE_INVALIDO: 'El excedente a facturar no es válido.',
  EXCEDENTE_SIN_BOLSA: 'El contrato no tiene bolsa de horas.',
  EXCEDENTE_OTRO_CONTRATO: 'La factura del excedente debe ir a su contrato.',
  EXCEDENTE_SIN_HORAS: 'Ese mes no tiene horas excedentes.',
  EXCEDENTE_YA_FACTURADO: 'El excedente ya está facturado.',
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
  CARGA_CLIENTE_INVALIDO: 'Un documento tiene un cliente que no existe, está inactivo o fue unificado.',
  CARGA_REFERENCIA_INVALIDA: 'Un documento tiene un contrato o proyecto no válido.',
  CARGA_FACTURA_ORIGEN_INVALIDA: 'La factura de origen de una nota de crédito no es válida.',
  CARGA_SERVICIO_INVALIDO: 'Un documento tiene un servicio que no existe o está inactivo.',
  CARGA_LINEA_INVALIDA: 'Un documento tiene líneas incompletas o que no cuadran.',
  CARGA_TOTAL_CERO: 'Un documento tiene un total que no es mayor que $0.',
  CARGA_DOC_YA_EXISTE: 'Un documento ya existe en SiFi: los datos están desactualizados. Vuelve a validar el archivo.',
  CARGA_DOC_NO_EXISTE: 'Un documento por actualizar ya no existe en SiFi. Vuelve a validar el archivo.',
  CARGA_DOC_ANULADO: 'Un documento por actualizar está anulado en SiFi.',
  CARGA_DOC_CON_VINCULOS: 'Un documento por actualizar tiene egresos, tickets o excedentes vinculados.',
  LOTE_TIPO_NO_SOPORTADO: 'Solo se pueden revertir lotes de facturas.',
  LOTE_NO_EXISTE: 'El lote ya no existe. Recarga la lista.',
  LOTE_NO_CONTABILIZADO: 'El lote no está contabilizado: ya fue revertido o sigue en proceso.',
  LOTE_SUPERADO: 'No se puede revertir: otra carga posterior actualizó documentos de este lote.',
  LOTE_MES_CERRADO: 'No se puede revertir: hay documentos en un mes cerrado.',
  LOTE_CON_EGRESOS: 'No se puede revertir: hay documentos con egresos vinculados.',
  LOTE_CON_TICKETS: 'No se puede revertir: hay documentos con tickets vinculados.',
  LOTE_CON_NOTAS:
    'No se puede revertir: hay notas de crédito de otro lote que apuntan a facturas de este lote. Revierte primero el lote de esas notas.',
  CARGAS_QUICKBOOKS_EXISTEN: 'Hay cargas de QuickBooks registradas: revierte los lotes desde la aplicación antes de deshacer esta migración.',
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

/** 'CTR-007|2026-11' → { contrato: 'CTR-007', mes: 'Nov 2026' }; null si el detalle no tiene ese formato. */
function excedenteDeDetalle(detalle: string | null): { contrato: string; mes: string } | null {
  const [contrato, ym] = (detalle ?? '').split('|').map((t) => t.trim())
  const mes = ym ? nombreMes(ym) : null
  return contrato && mes ? { contrato, mes } : null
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
    case 'TICKET_DUPLICADO':
      return detalle ? `El ticket ${detalle} ya está registrado.` : null
    case 'TECNICO_SIN_COSTO_HORA':
      return detalle ? `Falta el costo hora de ${detalle}: completa sus horas productivas en Personal.` : null
    case 'PROYECTO_NO_EN_CURSO':
      return detalle ? `El proyecto ${detalle} no está en curso.` : null
    case 'SERVICIO_NO_EXISTE':
      return detalle ? `El código de servicio ${detalle} no existe.` : null
    case 'LINEA_FACTURA_NO_EXISTE':
      return detalle ? `La línea de factura ${detalle} no existe.` : null
    case 'LINEA_FACTURA_NO_EMITIDA':
      return detalle ? `La factura de la línea ${detalle} no está emitida.` : null
    case 'LINEA_OTRO_CLIENTE':
      return detalle ? `La línea ${detalle} es de otro cliente.` : null
    case 'TICKET_REPETIDO':
      return detalle ? `El ticket ${detalle} aparece en más de una línea.` : null
    case 'TICKET_OTRO_CLIENTE':
      return detalle ? `El ticket ${detalle} es de otro cliente.` : null
    case 'TICKET_YA_FACTURADO':
      return detalle ? `El ticket ${detalle} ya está facturado.` : null
    case 'TICKET_EN_BOLSA':
      return detalle ? `El ticket ${detalle} es de una bolsa de horas: se cobra como excedente.` : null
    case 'TICKET_OTRA_REFERENCIA':
      return detalle ? `El ticket ${detalle} tiene otra referencia que la factura.` : null
    case 'EXCEDENTE_OTRO_CONTRATO':
      return detalle ? `La factura del excedente debe ir al contrato ${detalle}.` : null
    case 'EXCEDENTE_SIN_HORAS': {
      const partes = excedenteDeDetalle(detalle)
      return partes ? `${partes.contrato} no tiene horas excedentes en ${partes.mes}.` : null
    }
    case 'EXCEDENTE_YA_FACTURADO': {
      const partes = excedenteDeDetalle(detalle)
      return partes ? `El excedente de ${partes.contrato} de ${partes.mes} ya está facturado.` : null
    }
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
  egresos: 'LOTE_CON_EGRESOS',
  tickets: 'LOTE_CON_TICKETS',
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
