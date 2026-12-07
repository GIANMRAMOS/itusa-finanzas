import { leerTodasLasFilas } from '@/servicios/paginado'
import { supabase } from '@/servicios/supabase'

/** Fila de v_facturas_listado: una factura con su cliente efectivo, referencia y márgenes ya calculados. */
export interface FilaFactura {
  id: number
  num: number
  fecha: string
  mes: string
  cliente_id: number
  contrato_id: number | null
  proyecto_id: number | null
  segmento: string
  desde: string | null
  hasta: string | null
  estado: string
  origen: string
  lote_id: number | null
  motivo_anulacion: string | null
  registrado_por: string | null
  creado_en: string
  emitida_en: string | null
  anulada_en: string | null
  cliente_nombre: string
  cliente_efectivo_id: number
  cliente_efectivo_nombre: string
  contrato_codigo: string | null
  proyecto_codigo: string | null
  referencia: string | null
  lote_codigo: string | null
  total: number
  costo_directo: number
  mano_obra: number
  costo_vinculado: number
  margen: number
  margen_pct: number | null
  n_lineas: number
  descripciones: string | null
  egresos_vinculados: number
  mes_cerrado: boolean
}

/** Fila de v_factura_lineas. Una línea de borrador puede traer campos nulos. */
export interface FilaLinea {
  id: number
  factura_id: number
  n: number
  servicio_codigo: string | null
  linea: string | null
  tipo: string | null
  linea_nombre_corto: string | null
  descripcion: string
  cantidad: number | null
  precio: number | null
  subtotal: number | null
  costo_directo: number
  mano_obra: number
  margen: number
  margen_pct: number | null
  egresos_vinculados: number
  tickets: number
}

/** Egreso de v_egresos vinculado a una línea de factura. */
export interface FilaEgresoVinculado {
  id: number
  codigo: string
  fecha: string
  proveedor: string
  subcategoria: string
  factura_linea_id: number
  estado: string
  monto: number
}

/** Datos base que recibe la RPC. El número viaja como texto: la BD devuelve FACTURA_NUM_INVALIDO si no es entero. */
export interface DatosFacturaRpc {
  num: string
  fecha: string
  cliente_id: number | null
  contrato_id: number | null
  proyecto_id: number | null
  desde: string | null
  hasta: string | null
  /** Solo en facturas de horas excedentes de una bolsa (mes YYYY-MM). */
  excedente?: { contrato_id: number; mes: string } | null
}

/** Línea tal cual la escribió el usuario; la BD convierte y valida los números. */
export interface LineaFacturaRpc {
  servicio_codigo: string | null
  descripcion: string
  cantidad: string | null
  precio: string | null
  /** Ids de los tickets que factura la línea; solo en facturas de horas. */
  tickets?: number[]
}

export const textoONulo = (valor: string | null): string | null => (valor === null || valor.trim() === '' ? null : valor)

function prepararDatos(datos: DatosFacturaRpc): DatosFacturaRpc {
  const { excedente, ...base } = datos
  return {
    ...base,
    num: datos.num.trim(),
    desde: textoONulo(datos.desde),
    hasta: textoONulo(datos.hasta),
    // La clave solo viaja si hay excedente: así el payload de las facturas sin horas no cambia.
    ...(excedente ? { excedente: { contrato_id: excedente.contrato_id, mes: excedente.mes } } : {}),
  }
}

/** El formulario acepta coma decimal (parsearNumero); la BD solo entiende el punto. */
export const numeroParaBd = (valor: string | null): string | null => textoONulo(valor)?.trim().replace(',', '.') ?? null

function prepararLineas(lineas: readonly LineaFacturaRpc[]): LineaFacturaRpc[] {
  return lineas.map((l) => ({
    servicio_codigo: textoONulo(l.servicio_codigo),
    descripcion: l.descripcion,
    cantidad: numeroParaBd(l.cantidad),
    precio: numeroParaBd(l.precio),
    // La clave solo viaja si hay tickets: así los payloads de las facturas sin horas no cambian.
    ...(l.tickets && l.tickets.length > 0 ? { tickets: [...l.tickets] } : {}),
  }))
}

/** Todas las facturas: el histórico pasa de 1,000 filas, así que se lee por páginas (H-E1). */
export function listarFacturas(): Promise<FilaFactura[]> {
  return leerTodasLasFilas<FilaFactura>((desde, hasta) =>
    supabase.from('v_facturas_listado').select('*').order('num', { ascending: false }).range(desde, hasta),
  )
}

export async function listarLineas(facturaId: number): Promise<FilaLinea[]> {
  const { data, error } = await supabase
    .from('v_factura_lineas')
    .select('*')
    .eq('factura_id', facturaId)
    .order('n')
  if (error) throw error
  return (data ?? []) as FilaLinea[]
}

/** Egresos no rechazados vinculados a las líneas dadas; sin líneas no consulta. */
export async function listarEgresosVinculados(lineaIds: readonly number[]): Promise<FilaEgresoVinculado[]> {
  if (lineaIds.length === 0) return []
  const { data, error } = await supabase
    .from('v_egresos')
    .select('id, codigo, fecha, proveedor, subcategoria, factura_linea_id, estado, monto')
    .in('factura_linea_id', [...lineaIds])
    .neq('estado', 'rechazado')
    .order('fecha')
  if (error) throw error
  return (data ?? []) as FilaEgresoVinculado[]
}

/** Crea (id null) o actualiza un borrador con sus líneas. Devuelve el id de la factura. */
export async function guardarBorrador(
  id: number | null,
  datos: DatosFacturaRpc,
  lineas: readonly LineaFacturaRpc[],
  advertencias: readonly string[],
): Promise<number> {
  const { data, error } = await supabase.rpc('guardar_borrador', {
    p_id: id,
    p_datos: prepararDatos(datos),
    p_lineas: prepararLineas(lineas),
    p_advertencias: [...advertencias],
  })
  if (error) throw error
  return data as number
}

/** Emite una factura nueva (id null) o la de un borrador existente. Devuelve el id de la factura. */
export async function emitirFactura(
  id: number | null,
  datos: DatosFacturaRpc,
  lineas: readonly LineaFacturaRpc[],
  advertencias: readonly string[],
): Promise<number> {
  const { data, error } = await supabase.rpc('emitir_factura', {
    p_id: id,
    p_datos: prepararDatos(datos),
    p_lineas: prepararLineas(lineas),
    p_advertencias: [...advertencias],
  })
  if (error) throw error
  return data as number
}

export async function eliminarBorrador(id: number): Promise<void> {
  const { error } = await supabase.rpc('eliminar_borrador', { p_id: id })
  if (error) throw error
}

export async function anularFactura(id: number, motivo: string): Promise<void> {
  const { error } = await supabase.rpc('anular_factura', { p_id: id, p_motivo: motivo })
  if (error) throw error
}
