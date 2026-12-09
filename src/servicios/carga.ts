/*
 * Lecturas y escrituras de la carga de QuickBooks (HU-04.6). Es el único lugar con supabase-js de la carga:
 * arma el contexto de validación con consultas por lote de números (`in`), sin N+1, y llama a las RPC
 * `contabilizar_lote_facturas` y `revertir_lote`.
 */
import type {
  AliasServicioCarga,
  ClienteCarga,
  DocumentoExistente,
  DocumentoImportado,
  LineaComparable,
  LoteConHash,
  RangoReporte,
  ServicioCarga,
  TipoDocumentoSifi,
  VinculosDocumento,
} from '@/dominio/carga/quickbooks/tipos'
import type { PayloadCarga } from '@/dominio/carga/quickbooks/payload'
import type { PeriodoMes } from '@/dominio/periodos'
import { leerTodasLasFilas } from '@/servicios/paginado'
import { supabase } from '@/servicios/supabase'
import { listarClientes } from './clientes'
import { fechaHoy } from './parametros'
import { listarPeriodos } from './periodos'
import { listarServicios } from './servicios'

/** Cuántos números (o ids) se piden en cada consulta `in`, para no pasar el largo máximo de la URL. */
export const TAMANO_BLOQUE = 200

/** Lo que no depende del archivo: se carga una vez por carga. */
export interface ContextoBaseCarga {
  hoy: string
  clientes: ClienteCarga[]
  servicios: ServicioCarga[]
  aliasServicios: AliasServicioCarga[]
  periodos: PeriodoMes[]
}

/** Documentos de SiFi con esos números, en los dos tipos (un número puede existir como el otro tipo). */
export interface DocumentosExistentes {
  facturas: DocumentoExistente[]
  notas: DocumentoExistente[]
}

/** Resultado de `contabilizar_lote_facturas`. */
export interface ResultadoContabilizar {
  lote_id: number
  codigo: string
  facturas_creadas: number
  facturas_actualizadas: number
  notas_creadas: number
  notas_actualizadas: number
  omitidas: number
  monto: number
}

/** Fila de v_lotes. */
export interface FilaLote {
  id: number
  codigo: string
  tipo: string
  archivo: string
  cargado_en: string
  cargado_por: string | null
  filas: number
  rechazadas: number
  monto: number
  estado: 'en_proceso' | 'contabilizado' | 'revertido'
  revertido_en: string | null
  revertido_por: string | null
  motivo_reversion: string | null
  fuente: string | null
  archivo_hash: string | null
  periodo_reporte: string | null
  facturas_creadas: number
  facturas_actualizadas: number
  notas_creadas: number
  notas_actualizadas: number
  omitidas: number
  monto_facturas: number
  monto_notas: number
  cargado_por_nombre: string | null
  revertido_por_nombre: string | null
  documentos_n: number
  /** null si se puede revertir; si no: tipo_no_soportado, no_contabilizado, superado, mes_cerrado, egresos, tickets o notas. */
  bloqueo_reversion: string | null
  bloqueo_detalle: string | null
}

/** Fila de v_lote_documentos. */
export interface FilaLoteDocumento {
  lote_id: number
  tipo: TipoDocumentoSifi
  num: number
  accion: 'crear' | 'actualizar'
  documento_id: number
  total: number
  fecha: string | null
  cliente_nombre: string | null
  fecha_antes: string | null
  cliente_antes_nombre: string | null
  total_antes: number | null
  /** El documento sigue siendo de este lote (otra carga posterior no lo tocó). */
  vigente: boolean
}

export interface DetalleLote {
  lote: FilaLote
  documentos: FilaLoteDocumento[]
}

/** Cuántos lotes recientes se listan. */
export const LOTES_RECIENTES = 50

/** Parte una lista en bloques de `tamano` elementos. */
export function enBloques<T>(lista: readonly T[], tamano = TAMANO_BLOQUE): T[][] {
  const bloques: T[][] = []
  for (let i = 0; i < lista.length; i += tamano) bloques.push(lista.slice(i, i + tamano))
  return bloques
}

const SIN_VINCULOS: VinculosDocumento = { egresos: 0, tickets: 0, excedentes: 0 }

// ---------------------------------------------------------------------------
// Contexto de validación
// ---------------------------------------------------------------------------

interface FilaAliasServicio {
  alias: string
  servicio_codigo: string
}

async function listarAliasServicios(): Promise<AliasServicioCarga[]> {
  const filas = await leerTodasLasFilas<FilaAliasServicio>((desde, hasta) =>
    supabase.from('servicio_alias').select('alias, servicio_codigo').order('id').range(desde, hasta),
  )
  return filas.map((fila) => ({ alias: fila.alias, servicioCodigo: fila.servicio_codigo }))
}

/** Clientes con sus alias, servicios con sus alias, periodos y «hoy» del servidor. */
export async function leerContextoCarga(): Promise<ContextoBaseCarga> {
  const [hoy, clientes, servicios, aliasServicios, periodos] = await Promise.all([
    fechaHoy(),
    listarClientes(),
    listarServicios(),
    listarAliasServicios(),
    listarPeriodos(),
  ])
  return {
    hoy,
    clientes: clientes.map((c) => ({
      id: c.id,
      nombre: c.nombre,
      estado: c.estado,
      unificadoEn: c.unificado_en,
      alias: c.alias ?? [],
    })),
    servicios: servicios.map((s) => ({ codigo: s.codigo, nombre: s.nombre, activo: s.activo, notas: s.notas })),
    aliasServicios,
    periodos,
  }
}

interface FilaFacturaExistente {
  id: number
  num: number
  fecha: string
  cliente_id: number
  cliente_nombre: string
  estado: string
  origen: string
  lote_codigo: string | null
  total: number
}

interface FilaNotaExistente {
  id: number
  num: number
  fecha: string
  cliente_id: number
  cliente_nombre: string
  origen: string
  lote_codigo: string | null
  total: number
}

interface FilaLineaExistente {
  documento_id: number
  n: number
  servicio_codigo: string | null
  descripcion: string
  cantidad: number | null
  precio: number | null
}

function lineasPorDocumento(filas: readonly FilaLineaExistente[]): Map<number, LineaComparable[]> {
  const mapa = new Map<number, LineaComparable[]>()
  for (const fila of [...filas].sort((a, b) => a.n - b.n)) {
    const lineas = mapa.get(fila.documento_id) ?? []
    lineas.push({
      servicio_codigo: fila.servicio_codigo ?? '',
      descripcion: fila.descripcion,
      cantidad: fila.cantidad ?? 0,
      precio: fila.precio ?? 0,
    })
    mapa.set(fila.documento_id, lineas)
  }
  return mapa
}

/** Lee todas las filas de una tabla o vista filtrando una columna con `in`, en bloques y paginando cada uno. */
async function leerPorBloques<T>(
  tabla: string,
  columnas: string,
  columnaFiltro: string,
  valores: readonly (number | string)[],
  columnaOrden: string,
): Promise<T[]> {
  const filas: T[] = []
  for (const bloque of enBloques(valores)) {
    filas.push(
      ...(await leerTodasLasFilas<T>((desde, hasta) =>
        supabase.from(tabla).select(columnas).in(columnaFiltro, bloque).order(columnaOrden).range(desde, hasta),
      )),
    )
  }
  return filas
}

/** Vínculos de cada factura: egresos (en cualquier estado), tickets y excedentes, con una consulta por bloque. */
async function leerVinculosDeFacturas(
  facturaIds: readonly number[],
  lineasDeFactura: ReadonlyMap<number, readonly number[]>,
): Promise<Map<number, VinculosDocumento>> {
  const facturaDeLinea = new Map<number, number>()
  for (const [facturaId, ids] of lineasDeFactura) for (const id of ids) facturaDeLinea.set(id, facturaId)
  const lineaIds = [...facturaDeLinea.keys()]

  const [egresos, tickets, excedentes] = await Promise.all([
    leerPorBloques<{ id: number; factura_linea_id: number }>('egresos', 'id, factura_linea_id', 'factura_linea_id', lineaIds, 'id'),
    leerPorBloques<{ id: number; factura_linea_id: number }>('tickets', 'id, factura_linea_id', 'factura_linea_id', lineaIds, 'id'),
    leerPorBloques<{ factura_id: number }>('excedentes_facturados', 'contrato_id, mes, factura_id', 'factura_id', facturaIds, 'factura_id'),
  ])

  const vinculos = new Map<number, VinculosDocumento>(facturaIds.map((id) => [id, { ...SIN_VINCULOS }]))
  const sumar = (facturaId: number | undefined, campo: keyof VinculosDocumento): void => {
    const actual = facturaId === undefined ? undefined : vinculos.get(facturaId)
    if (actual) actual[campo] += 1
  }
  for (const e of egresos) sumar(facturaDeLinea.get(e.factura_linea_id), 'egresos')
  for (const t of tickets) sumar(facturaDeLinea.get(t.factura_linea_id), 'tickets')
  for (const x of excedentes) sumar(x.factura_id, 'excedentes')
  return vinculos
}

async function leerFacturasExistentes(nums: readonly number[]): Promise<DocumentoExistente[]> {
  const cabeceras = await leerPorBloques<FilaFacturaExistente>(
    'v_facturas_listado',
    'id, num, fecha, cliente_id, cliente_nombre, estado, origen, lote_codigo, total',
    'num',
    nums,
    'id',
  )
  if (cabeceras.length === 0) return []
  const ids = cabeceras.map((c) => c.id)
  const filasLinea = await leerPorBloques<{
    id: number
    factura_id: number
    n: number
    servicio_codigo: string | null
    descripcion: string
    cantidad: number | null
    precio: number | null
  }>('v_factura_lineas', 'id, factura_id, n, servicio_codigo, descripcion, cantidad, precio', 'factura_id', ids, 'id')

  const lineasDeFactura = new Map<number, number[]>()
  for (const l of filasLinea) lineasDeFactura.set(l.factura_id, [...(lineasDeFactura.get(l.factura_id) ?? []), l.id])
  const lineas = lineasPorDocumento(filasLinea.map((l) => ({ ...l, documento_id: l.factura_id })))
  const vinculos = await leerVinculosDeFacturas(ids, lineasDeFactura)

  return cabeceras.map((c) => ({
    tipo: 'factura',
    id: c.id,
    num: c.num,
    estado: c.estado,
    origen: c.origen,
    loteCodigo: c.lote_codigo,
    total: c.total,
    fecha: c.fecha,
    clienteId: c.cliente_id,
    clienteNombre: c.cliente_nombre,
    lineas: lineas.get(c.id) ?? [],
    vinculos: vinculos.get(c.id) ?? { ...SIN_VINCULOS },
  }))
}

async function leerNotasExistentes(nums: readonly number[]): Promise<DocumentoExistente[]> {
  const cabeceras = await leerPorBloques<FilaNotaExistente>(
    'v_notas_credito',
    'id, num, fecha, cliente_id, cliente_nombre, origen, lote_codigo, total',
    'num',
    nums,
    'id',
  )
  if (cabeceras.length === 0) return []
  const filasLinea = await leerPorBloques<{
    id: number
    nota_credito_id: number
    n: number
    servicio_codigo: string
    descripcion: string
    cantidad: number
    precio: number
  }>(
    'nota_credito_lineas',
    'id, nota_credito_id, n, servicio_codigo, descripcion, cantidad, precio',
    'nota_credito_id',
    cabeceras.map((c) => c.id),
    'id',
  )
  const lineas = lineasPorDocumento(filasLinea.map((l) => ({ ...l, documento_id: l.nota_credito_id })))
  return cabeceras.map((c) => ({
    tipo: 'nota_credito',
    id: c.id,
    num: c.num,
    estado: 'emitida',
    origen: c.origen,
    loteCodigo: c.lote_codigo,
    total: c.total,
    fecha: c.fecha,
    clienteId: c.cliente_id,
    clienteNombre: c.cliente_nombre,
    lineas: lineas.get(c.id) ?? [],
    vinculos: { ...SIN_VINCULOS },
  }))
}

/**
 * Facturas y notas de SiFi con esos números (con líneas, estado, origen, lote y vínculos de egresos, tickets y
 * excedentes). Los números se piden en bloques de 200 y cada consulta se pagina.
 */
export async function documentosExistentes(nums: readonly number[]): Promise<DocumentosExistentes> {
  const unicos = [...new Set(nums)]
  if (unicos.length === 0) return { facturas: [], notas: [] }
  const [facturas, notas] = await Promise.all([leerFacturasExistentes(unicos), leerNotasExistentes(unicos)])
  return { facturas, notas }
}

/** Lotes contabilizados que se hicieron con un archivo del mismo contenido (hash). */
export async function lotesConHash(hash: string): Promise<LoteConHash[]> {
  const { data, error } = await supabase
    .from('v_lotes')
    .select('codigo')
    .eq('archivo_hash', hash)
    .eq('estado', 'contabilizado')
    .order('id')
  if (error) throw error
  return ((data ?? []) as { codigo: string }[]).map((fila) => ({ codigo: fila.codigo }))
}

interface FilaDocumentoImportado {
  tipo: TipoDocumentoSifi
  num: number
  fecha: string
  cliente_nombre: string
  total: number
  lote_codigo: string
}

/** Facturas y notas importadas de QuickBooks (lote no revertido) con fecha dentro del rango del reporte. */
export async function documentosImportadosEnRango(rango: RangoReporte | null): Promise<DocumentoImportado[]> {
  if (rango === null) return []
  const filas = await leerTodasLasFilas<FilaDocumentoImportado>((desde, hasta) =>
    supabase
      .from('v_documentos_quickbooks')
      .select('tipo, num, fecha, cliente_nombre, total, lote_codigo')
      .gte('fecha', rango.desde)
      .lte('fecha', rango.hasta)
      .order('tipo')
      .order('num')
      .range(desde, hasta),
  )
  return filas.map((f) => ({
    tipo: f.tipo,
    num: f.num,
    fecha: f.fecha,
    clienteNombre: f.cliente_nombre,
    total: f.total,
    loteCodigo: f.lote_codigo,
  }))
}

// ---------------------------------------------------------------------------
// Escrituras y lotes
// ---------------------------------------------------------------------------

/** Contabiliza el lote en una sola transacción. Los errores de la base se propagan tal cual. */
export async function contabilizarLoteFacturas(payload: PayloadCarga): Promise<ResultadoContabilizar> {
  const { data, error } = await supabase.rpc('contabilizar_lote_facturas', {
    p_lote: payload.p_lote,
    p_documentos: payload.p_documentos,
    p_alias: payload.p_alias,
  })
  if (error) throw error
  return data as ResultadoContabilizar
}

/** Lotes más recientes primero. */
export async function listarLotes(): Promise<FilaLote[]> {
  const { data, error } = await supabase
    .from('v_lotes')
    .select('*')
    .order('id', { ascending: false })
    .limit(LOTES_RECIENTES)
  if (error) throw error
  return (data ?? []) as FilaLote[]
}

/** Un lote con sus documentos; null si el lote no existe. */
export async function detalleLote(id: number): Promise<DetalleLote | null> {
  const { data, error } = await supabase.from('v_lotes').select('*').eq('id', id).maybeSingle()
  if (error) throw error
  if (!data) return null
  const documentos = await leerTodasLasFilas<FilaLoteDocumento>((desde, hasta) =>
    supabase
      .from('v_lote_documentos')
      .select('*')
      .eq('lote_id', id)
      .order('tipo')
      .order('num')
      .range(desde, hasta),
  )
  return { lote: data as FilaLote, documentos }
}

export async function revertirLote(id: number, motivo: string): Promise<void> {
  const { error } = await supabase.rpc('revertir_lote', { p_id: id, p_motivo: motivo })
  if (error) throw error
}
