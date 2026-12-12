/** Cubre el acceso a datos de facturación: lecturas de vistas, paginación, las RPC de pago y propagación de errores. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  reiniciarSupabaseFalso,
  responderRpc,
  responderTabla,
  responderTablaPaginada,
  supabaseFalso,
} from '@/__tests__/apoyo/supabaseFalso'
import { listarFacturas, listarLineas, marcarFacturasPagadas, quitarPagoFacturas } from '../facturas'
import { listarPeriodos } from '../periodos'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

const constructorDe = (indice = 0) => supabaseFalso.from.mock.results[indice]?.value as Record<string, ReturnType<typeof vi.fn>>

beforeEach(() => reiniciarSupabaseFalso())

describe('lecturas', () => {
  it('listarFacturas lee v_facturas_listado ordenado por número descendente', async () => {
    responderTabla('v_facturas_listado', [{ id: 1, num: 3884 }])
    expect(await listarFacturas()).toEqual([{ id: 1, num: 3884 }])
    expect(supabaseFalso.from).toHaveBeenCalledWith('v_facturas_listado')
    expect(constructorDe().order).toHaveBeenCalledWith('num', { ascending: false })
  })

  it('listarFacturas pide la segunda página cuando la primera trae 1,000 filas (H-E1)', async () => {
    const primera = Array.from({ length: 1000 }, (_, i) => ({ id: i + 1, num: 5000 - i }))
    responderTablaPaginada('v_facturas_listado', [primera, [{ id: 1001, num: 3000 }]])
    const filas = await listarFacturas()
    expect(filas).toHaveLength(1001)
    expect(constructorDe(0).range).toHaveBeenCalledWith(0, 999)
    expect(constructorDe(1).range).toHaveBeenCalledWith(1000, 1999)
    expect(supabaseFalso.from).toHaveBeenCalledTimes(2)
  })

  it('listarFacturas con una sola página incompleta no pide más', async () => {
    responderTabla('v_facturas_listado', [{ id: 1, num: 3884 }])
    await listarFacturas()
    expect(supabaseFalso.from).toHaveBeenCalledTimes(1)
    expect(constructorDe().range).toHaveBeenCalledWith(0, 999)
  })

  it('listarFacturas con data null devuelve lista vacía', async () => {
    responderTabla('v_facturas_listado', null)
    expect(await listarFacturas()).toEqual([])
  })

  it('listarLineas filtra por factura_id y ordena por n', async () => {
    responderTabla('v_factura_lineas', [{ id: 5, n: 1 }])
    expect(await listarLineas(9)).toEqual([{ id: 5, n: 1 }])
    expect(supabaseFalso.from).toHaveBeenCalledWith('v_factura_lineas')
    expect(constructorDe().eq).toHaveBeenCalledWith('factura_id', 9)
    expect(constructorDe().order).toHaveBeenCalledWith('n')
  })

  it('un error de lectura se propaga', async () => {
    responderTabla('v_facturas_listado', null, { code: 'PGRST301', message: 'jwt expired' })
    await expect(listarFacturas()).rejects.toMatchObject({ code: 'PGRST301' })
  })

  it('listarPeriodos lee v_periodos ordenada por mes', async () => {
    responderTabla('v_periodos', [{ mes: '2026-09-01', estado: 'cerrado' }])
    expect(await listarPeriodos()).toEqual([{ mes: '2026-09-01', estado: 'cerrado' }])
    expect(constructorDe().order).toHaveBeenCalledWith('mes')
  })
})

describe('pago de facturas (F11)', () => {
  it('marcarFacturasPagadas llama a marcar_facturas_cobradas con los ids y la fecha, y devuelve cuántas marcó', async () => {
    responderRpc('marcar_facturas_cobradas', 2)
    expect(await marcarFacturasPagadas([3, 5], '2026-12-05')).toBe(2)
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('marcar_facturas_cobradas', { p_ids: [3, 5], p_fecha: '2026-12-05' })
  })

  it('quitarPagoFacturas llama a quitar_cobro_facturas con los ids y el motivo, y devuelve cuántas quitó', async () => {
    responderRpc('quitar_cobro_facturas', 1)
    expect(await quitarPagoFacturas([1], 'Pago rechazado por el banco')).toBe(1)
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('quitar_cobro_facturas', { p_ids: [1], p_motivo: 'Pago rechazado por el banco' })
  })

  it.each([
    ['marcar_facturas_cobradas', () => marcarFacturasPagadas([1], '2026-12-05')],
    ['quitar_cobro_facturas', () => quitarPagoFacturas([1], 'Motivo suficiente')],
  ])('%s propaga el error crudo para que el store lo traduzca', async (rpc, llamar) => {
    responderRpc(rpc, null, { code: 'P0001', message: 'FACTURA_YA_COBRADA', details: '3884' })
    await expect(llamar()).rejects.toMatchObject({ code: 'P0001', message: 'FACTURA_YA_COBRADA' })
  })
})
