/** Cubre el acceso a datos de facturación (solo lectura): lecturas de vistas, paginación y propagación de errores. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  reiniciarSupabaseFalso,
  responderTabla,
  responderTablaPaginada,
  supabaseFalso,
} from '@/__tests__/apoyo/supabaseFalso'
import { listarFacturas, listarLineas } from '../facturas'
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
