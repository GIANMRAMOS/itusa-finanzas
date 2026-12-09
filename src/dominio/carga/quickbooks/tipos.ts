/*
 * Tipos de la carga de QuickBooks Online («Sales by Customer Detail»). Los comparten el dominio,
 * el store y las pantallas. TypeScript puro: sin Vue ni Supabase.
 */
import type { Hallazgo } from '../../validacion'

export type TipoDocumentoQbo = 'factura' | 'nota_credito' | 'otro'
export type TipoDocumentoSifi = 'factura' | 'nota_credito'

/** Rango del reporte en fechas ISO (YYYY-MM-DD), ambos extremos incluidos. */
export interface RangoReporte {
  desde: string
  hasta: string
}

/** Resultado de interpretar la fila 3 del reporte: el rango, o el motivo por el que no se pudo calcular. */
export type LecturaRango = { rango: RangoReporte; motivo: null } | { rango: null; motivo: string }

export type CodigoErrorArchivo =
  | 'ARCHIVO_VACIO'
  | 'ARCHIVO_NO_ES_REPORTE'
  | 'ARCHIVO_INCOMPLETO'
  | 'FALTAN_COLUMNAS'
  | 'BASE_CASH'
  | 'BASE_DESCONOCIDA'
  | 'VALOR_NO_NUMERICO'
  | 'FILA_FUERA_DE_BLOQUE'
  | 'CLIENTE_SIN_TOTAL'
  | 'TOTAL_CLIENTE_NO_CUADRA'
  | 'TOTAL_GENERAL_NO_CUADRA'
  | 'DEMASIADAS_FILAS'

/** Error bloqueante del archivo: no se puede pasar al paso 2. `fila` es la fila del archivo (desde 1) si aplica. */
export interface ErrorArchivo {
  codigo: CodigoErrorArchivo
  mensaje: string
  fila: number | null
}

/** Una fila de detalle del reporte, con los valores numéricos ya leídos (null si la celda venía vacía). */
export interface FilaDetalleQbo {
  /** Número de fila en el archivo (desde 1), para citarla en los mensajes. */
  filaArchivo: number
  clienteQbo: string
  fechaTexto: string
  tipoQbo: string
  numTexto: string
  productoQbo: string
  descripcion: string
  cantidad: number | null
  precio: number | null
  monto: number | null
}

export interface ReporteQbo {
  empresa: string
  /** Fila 3 del reporte tal como viene (por ejemplo «December 1-8, 2026»). */
  periodoTexto: string
  /** Rango interpretado; null si no se pudo (ver `motivoSinRango`). */
  rango: RangoReporte | null
  motivoSinRango: string | null
  base: 'accrual'
  filas: FilaDetalleQbo[]
  /** Nombres de cliente en el orden del archivo. */
  clientes: string[]
  /** Suma del reporte: la fila TOTAL. */
  totalGeneral: number
}

/** Línea de un documento ya normalizada: cantidad y montos en positivo (también en las notas de crédito). */
export interface LineaQbo {
  n: number
  filaArchivo: number
  servicioQbo: string
  descripcion: string
  cantidad: number
  precio: number
  monto: number
}

/** Un documento del archivo: las filas que comparten tipo, número, cliente y fecha. */
export interface DocumentoQbo {
  /** Identificador estable dentro del archivo: `F:3976`, `NC:3983`, `OTRO:…`. Único por documento. */
  clave: string
  tipo: TipoDocumentoQbo
  tipoQbo: string
  /** Número entero positivo, o null si `numTexto` no lo es. */
  num: number | null
  numTexto: string
  /** Fecha ISO, o null si la del archivo no es válida. */
  fecha: string | null
  fechaTexto: string
  clienteQbo: string
  /** Líneas normalizadas (vacías en los documentos de tipo `otro` o si alguna línea no se pudo resolver). */
  lineas: LineaQbo[]
  /** Total del documento según QuickBooks, con su signo (suma de los montos del archivo). */
  totalQbo: number
  /** Errores y advertencias de la lectura: número, fecha y líneas. */
  hallazgos: Hallazgo[]
  filasArchivo: number[]
}

export type EstadoDocumento = 'nuevo' | 'sin_cambios' | 'con_cambios' | 'error' | 'rechazado'

/** Lo que se compara de un documento ya registrado en SiFi con el del archivo. */
export interface LineaComparable {
  servicio_codigo: string
  descripcion: string
  cantidad: number
  precio: number
}

export interface DocumentoComparable {
  fecha: string
  clienteId: number
  clienteNombre: string
  lineas: LineaComparable[]
}

export type CampoLineaCambiada = 'servicio_codigo' | 'descripcion' | 'cantidad' | 'precio'

export type Diferencia =
  | { tipo: 'fecha'; antes: string; despues: string }
  | { tipo: 'cliente'; antes: string; despues: string }
  | { tipo: 'linea_agregada'; n: number; linea: LineaComparable }
  | { tipo: 'linea_quitada'; n: number; linea: LineaComparable }
  | { tipo: 'linea_cambiada'; n: number; campo: CampoLineaCambiada; antes: string | number; despues: string | number }
  | { tipo: 'total'; antes: number; despues: number }

export interface VinculosDocumento {
  egresos: number
  tickets: number
  excedentes: number
}

/** Factura o nota de crédito que ya existe en SiFi con el mismo número. */
export interface DocumentoExistente extends DocumentoComparable {
  tipo: TipoDocumentoSifi
  id: number
  num: number
  /** 'borrador', 'emitida' o 'anulada' (las notas siempre 'emitida'). */
  estado: string
  origen: string
  loteCodigo: string | null
  total: number
  vinculos: VinculosDocumento
}

/** Factura o nota importada de QuickBooks (origen carga, lote no revertido): sirve para avisar de las faltantes. */
export interface DocumentoImportado {
  tipo: TipoDocumentoSifi
  num: number
  fecha: string
  clienteNombre: string
  total: number
  loteCodigo: string
}

export interface ClienteCarga {
  id: number
  nombre: string
  estado: string
  unificadoEn: number | null
  alias: string[]
}

export interface ServicioCarga {
  codigo: string
  nombre: string
  activo: boolean
  notas: string | null
}

export interface AliasServicioCarga {
  alias: string
  servicioCodigo: string
}

export type EstadoCorrespondencia = 'automatica' | 'elegida' | 'pendiente'

export interface CorrespondenciaCliente {
  nombreQbo: string
  estado: EstadoCorrespondencia
  /** Cliente de SiFi al que se factura (el destino si el original está unificado); null si está pendiente. */
  cliente: ClienteCarga | null
  via: 'nombre' | 'alias' | 'elegido' | null
  /** Aviso cuando el cliente fue unificado en otro. */
  advertencia: string | null
  /** Clientes parecidos, con la coincidencia sin signos primero (solo si está pendiente). */
  sugerencias: ClienteCarga[]
}

/** `inexistente`: el texto tiene formato de código de SiFi pero ese código no existe (error de la línea). */
export type EstadoCorrespondenciaServicio = EstadoCorrespondencia | 'inexistente'

export interface CorrespondenciaServicio {
  productoQbo: string
  estado: EstadoCorrespondenciaServicio
  servicio: ServicioCarga | null
  via: 'codigo' | 'alias' | 'elegido' | null
  /** Servicios que traen en sus notas «Código en QuickBooks: <texto>» (solo si está pendiente). */
  sugeridos: ServicioCarga[]
}

/** Referencia opcional (contrato o proyecto) que el usuario asigna a una factura; la valida la base. */
export interface ReferenciaDocumento {
  contratoId: number | null
  proyectoId: number | null
}

export interface DecisionesCarga {
  /** Nombre del cliente en QuickBooks → id del cliente de SiFi elegido. */
  clientes: Readonly<Record<string, number>>
  /** Producto/Servicio de QuickBooks → código de servicio de SiFi elegido. */
  servicios: Readonly<Record<string, string>>
  /** Claves de los documentos con cambios que el usuario confirmó actualizar. */
  actualizar: ReadonlySet<string>
  /** Clave del documento → referencia opcional. */
  referencias: Readonly<Record<string, ReferenciaDocumento>>
}

export interface LoteConHash {
  codigo: string
}

export interface ContextoValidacion {
  /** Hoy según el servidor (YYYY-MM-DD). */
  hoy: string
  clientes: readonly ClienteCarga[]
  servicios: readonly ServicioCarga[]
  aliasServicios: readonly AliasServicioCarga[]
  periodos: readonly { mes: string; estado: 'abierto' | 'cerrado' }[]
  facturasExistentes: readonly DocumentoExistente[]
  notasExistentes: readonly DocumentoExistente[]
  /** Lotes contabilizados con el mismo hash del archivo. */
  lotesConHash: readonly LoteConHash[]
  /** Facturas y notas importadas de QuickBooks (origen carga, lote no revertido), para detectar faltantes. */
  importados: readonly DocumentoImportado[]
}

export interface LineaValidada {
  n: number
  servicioQbo: string
  servicioCodigo: string | null
  descripcion: string
  cantidad: number
  precio: number
  monto: number
}

export interface DocumentoValidado {
  clave: string
  tipo: TipoDocumentoQbo
  tipoQbo: string
  num: number | null
  numTexto: string
  fecha: string | null
  clienteQbo: string
  clienteId: number | null
  clienteNombre: string | null
  lineas: LineaValidada[]
  /** Total en positivo que se registraría (el de las notas se resta en los reportes). */
  total: number
  estado: EstadoDocumento
  hallazgos: Hallazgo[]
  diferencias: Diferencia[]
  /** Todas las diferencias son de texto de descripción (posible falso «cambió» del histórico). */
  soloDescripcion: boolean
  /** Con cambios y sin bloqueos: el usuario puede confirmar la actualización. */
  actualizable: boolean
  /** El usuario confirmó actualizarlo (solo si `actualizable`). */
  confirmado: boolean
  existente: DocumentoExistente | null
}

export interface ResumenValidacion {
  documentos: number
  nuevos: number
  sinCambios: number
  conCambios: number
  conCambiosConfirmados: number
  conCambiosSinConfirmar: number
  conError: number
  rechazados: number
  /** Documentos que se enviarían: nuevos + con cambios confirmados. */
  contabilizables: number
  facturasContabilizables: number
  notasContabilizables: number
  montoFacturas: number
  montoNotas: number
  /** Facturas menos notas de lo que se enviaría. */
  montoNeto: number
  /** Hay algo que contabilizar (contabilizables > 0). Si no, se muestra `mensajeSinNada` y no se puede contabilizar. */
  hayAlgoQueContabilizar: boolean
  mensajeSinNada: string | null
}

export interface FaltantesReporte {
  /** false si no se pudo interpretar el rango del reporte. */
  calculado: boolean
  /** Por qué no se calculó (rango no interpretable o «All Dates»). */
  motivo: string | null
  rango: RangoReporte | null
  /** Importadas de QuickBooks dentro del rango que no vienen en el archivo, por fecha y número. */
  documentos: DocumentoImportado[]
}

export interface ResultadoValidacion {
  documentos: DocumentoValidado[]
  resumen: ResumenValidacion
  clientes: CorrespondenciaCliente[]
  servicios: CorrespondenciaServicio[]
  faltantes: FaltantesReporte
  /** Avisos del archivo (ya cargado antes, facturas faltantes); no bloquean. */
  avisosArchivo: Hallazgo[]
}
