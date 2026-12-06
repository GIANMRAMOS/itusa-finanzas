import { supabase } from '@/servicios/supabase'

/** Fila de v_clientes_listado. */
export interface FilaCliente {
  id: number
  codigo: string
  nombre: string
  tipo: string | null
  estado: string
  industria: string | null
  contacto: string | null
  correo: string | null
  notas: string | null
  unificado_en: number | null
  migrado: boolean
  unificado_en_nombre: string | null
  alias: string[]
  facturas: number
  facturado: number
}

export interface FilaFacturaDeCliente {
  num: number
  fecha: string
  segmento: string
  estado: string
  total: number
}

export interface DatosCliente {
  nombre: string
  tipo: string
  estado: string
  industria: string
  contacto: string
  correo: string
  notas: string
}

export interface ResultadoUnificacion {
  facturas: number
  monto: number
}

export async function listarClientes(): Promise<FilaCliente[]> {
  const { data, error } = await supabase.from('v_clientes_listado').select('*').order('nombre')
  if (error) throw error
  return (data ?? []) as FilaCliente[]
}

/** Crea (id null) o edita un cliente con sus alias, en una sola transacción. Devuelve el id. */
export async function guardarCliente(
  id: number | null,
  datos: DatosCliente,
  alias: string[],
  parecidosRevisados: string[],
): Promise<number> {
  const { data, error } = await supabase.rpc('guardar_cliente', {
    p_id: id,
    p_datos: datos,
    p_alias: alias,
    p_parecidos: parecidosRevisados,
  })
  if (error) throw error
  return data as number
}

export async function unificarClientes(origen: number, destino: number): Promise<ResultadoUnificacion> {
  const { data, error } = await supabase.rpc('unificar_clientes', { p_origen: origen, p_destino: destino })
  if (error) throw error
  return data as ResultadoUnificacion
}

export async function listarFacturasDeCliente(id: number): Promise<FilaFacturaDeCliente[]> {
  const { data, error } = await supabase
    .from('v_facturas')
    .select('num, fecha, segmento, estado, total')
    .eq('cliente_efectivo_id', id)
    .order('num', { ascending: false })
  if (error) throw error
  return (data ?? []) as FilaFacturaDeCliente[]
}

/** Códigos de los contratos del cliente. */
export async function listarContratosDeCliente(id: number): Promise<string[]> {
  const { data, error } = await supabase.from('contratos').select('codigo').eq('cliente_id', id)
  if (error) throw error
  return ((data ?? []) as Array<{ codigo: string }>).map((fila) => fila.codigo)
}
