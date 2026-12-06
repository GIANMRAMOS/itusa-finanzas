/** Cubre CP-05.1.1, CP-05.1.5, CP-05.2.2 (llamadas a las RPC) y los errores traducidos. Nunca toca Supabase real. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  reiniciarSupabaseFalso,
  responderRpc,
  responderTabla,
  supabaseFalso,
} from '@/__tests__/apoyo/supabaseFalso'
import { traducirError } from '@/dominio/errores'
import {
  guardarCliente,
  listarClientes,
  listarContratosDeCliente,
  listarFacturasDeCliente,
  unificarClientes,
  type DatosCliente,
} from '../clientes'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

const datos: DatosCliente = {
  nombre: 'Little Havana Bakery',
  tipo: 'nuevo',
  estado: 'activo',
  industria: '',
  contacto: '',
  correo: 'ana@lhb.com',
  notas: '',
}

beforeEach(() => reiniciarSupabaseFalso())

describe('guardarCliente', () => {
  it('alta: llama a guardar_cliente con p_id null, los datos, los alias y los parecidos', async () => {
    responderRpc('guardar_cliente', 42)
    const id = await guardarCliente(null, datos, ['LHB', 'Little Havana'], ['Little Havana Bakery Co'])
    expect(id).toBe(42)
    expect(supabaseFalso.rpc).toHaveBeenCalledTimes(1)
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('guardar_cliente', {
      p_id: null,
      p_datos: datos,
      p_alias: ['LHB', 'Little Havana'],
      p_parecidos: ['Little Havana Bakery Co'],
    })
  })

  it('edición: envía el id existente', async () => {
    responderRpc('guardar_cliente', 7)
    await guardarCliente(7, datos, [], [])
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('guardar_cliente', expect.objectContaining({ p_id: 7, p_alias: [] }))
  })

  it('nombre repetido (CLIENTE_DUPLICADO): lanza y se traduce', async () => {
    responderRpc('guardar_cliente', null, { code: 'P0001', message: 'CLIENTE_DUPLICADO' })
    const error = await guardarCliente(null, datos, [], []).catch((e: unknown) => e)
    expect(traducirError(error)).toBe('Ya existe un cliente con ese nombre (sin distinguir mayúsculas, espacios ni tildes).')
  })

  it('alias repetido y sin permiso se traducen', async () => {
    responderRpc('guardar_cliente', null, { code: 'P0001', message: 'ALIAS_DUPLICADO' })
    expect(traducirError(await guardarCliente(null, datos, ['x'], []).catch((e: unknown) => e))).toBe(
      'El alias ya pertenece a otro cliente.',
    )
    responderRpc('guardar_cliente', null, { code: 'P0001', message: 'SIN_PERMISO' })
    expect(traducirError(await guardarCliente(null, datos, [], []).catch((e: unknown) => e))).toBe(
      'No tienes permiso para esta acción.',
    )
  })

  it('23505 de la BD (nombre repetido por la API directa) se traduce', async () => {
    responderRpc('guardar_cliente', null, { code: '23505', message: 'duplicate key' })
    expect(traducirError(await guardarCliente(null, datos, [], []).catch((e: unknown) => e))).toBe(
      'Ya existe un registro con ese dato.',
    )
  })
})

describe('unificarClientes', () => {
  it('llama a unificar_clientes con origen y destino y devuelve facturas y monto', async () => {
    responderRpc('unificar_clientes', { facturas: 3, monto: 1200 })
    const r = await unificarClientes(2, 1)
    expect(r).toEqual({ facturas: 3, monto: 1200 })
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('unificar_clientes', { p_origen: 2, p_destino: 1 })
  })

  it.each([
    ['UNIFICAR_MISMO_CLIENTE', 'Elige un cliente distinto para unificar.'],
    ['CLIENTE_YA_UNIFICADO', 'Ese cliente ya fue unificado en otro.'],
    ['UNIFICACION_EN_CADENA', 'No se puede unificar: el cliente destino ya está unificado en otro, o hay clientes unificados en este.'],
    ['SIN_PERMISO', 'No tienes permiso para esta acción.'],
  ])('error %s se propaga y se traduce', async (codigo, texto) => {
    responderRpc('unificar_clientes', null, { code: 'P0001', message: codigo })
    expect(traducirError(await unificarClientes(1, 2).catch((e: unknown) => e))).toBe(texto)
  })

  it('42501 (RLS) se traduce como falta de permiso', async () => {
    responderRpc('unificar_clientes', null, { code: '42501', message: 'permission denied' })
    expect(traducirError(await unificarClientes(1, 2).catch((e: unknown) => e))).toBe('No tienes permiso para esta acción.')
  })
})

describe('lecturas', () => {
  it('listarClientes lee la vista v_clientes_listado y devuelve [] si no hay datos', async () => {
    responderTabla('v_clientes_listado', null)
    expect(await listarClientes()).toEqual([])
    expect(supabaseFalso.from).toHaveBeenCalledWith('v_clientes_listado')
  })

  it('listarClientes lanza el error de la BD', async () => {
    responderTabla('v_clientes_listado', null, { code: '42501' })
    await expect(listarClientes()).rejects.toMatchObject({ code: '42501' })
  })

  it('listarFacturasDeCliente filtra por cliente efectivo', async () => {
    responderTabla('v_facturas', [{ num: 5 }])
    expect(await listarFacturasDeCliente(9)).toEqual([{ num: 5 }])
    expect(supabaseFalso.from).toHaveBeenCalledWith('v_facturas')
  })

  it('listarContratosDeCliente devuelve solo los códigos', async () => {
    responderTabla('contratos', [{ codigo: 'CTR-001' }, { codigo: 'CTR-002' }])
    expect(await listarContratosDeCliente(9)).toEqual(['CTR-001', 'CTR-002'])
  })
})
