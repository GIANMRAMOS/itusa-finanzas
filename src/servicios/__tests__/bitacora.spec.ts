import { beforeEach, describe, expect, it, vi } from 'vitest'
import { reiniciarSupabaseFalso, responderTabla, responderTablaPaginada, supabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import { listarBitacora, ultimosMovimientos } from '../bitacora'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

const filas = (n: number, desde = 1): { id: number }[] => Array.from({ length: n }, (_, i) => ({ id: desde + i }))
const constructorDe = (i: number) => supabaseFalso.from.mock.results[i]?.value as Record<string, ReturnType<typeof vi.fn>>

beforeEach(() => reiniciarSupabaseFalso())

describe('listarBitacora', () => {
  it('pagina con range sobre v_bitacora ordenada por id', async () => {
    responderTablaPaginada('v_bitacora', [filas(1000, 1), filas(200, 1001)])
    const r = await listarBitacora()
    expect(r).toHaveLength(1200)
    expect(supabaseFalso.from).toHaveBeenCalledTimes(2)
    expect(supabaseFalso.from).toHaveBeenCalledWith('v_bitacora')
    expect(constructorDe(0)!.order).toHaveBeenCalledWith('id')
    expect(constructorDe(0)!.range).toHaveBeenCalledWith(0, 999)
    expect(constructorDe(1)!.range).toHaveBeenCalledWith(1000, 1999)
  })

  it('propaga el error de la vista', async () => {
    // Sin páginas configuradas se usa la respuesta de la tabla, que aquí trae el error.
    responderTabla('v_bitacora', null, { message: 'falló' })
    await expect(listarBitacora()).rejects.toMatchObject({ message: 'falló' })
  })
})

describe('ultimosMovimientos', () => {
  it('ordena por ts e id descendentes y limita a 8 por defecto', async () => {
    responderTabla('v_bitacora', filas(3))
    expect(await ultimosMovimientos()).toHaveLength(3)
    const c = constructorDe(0)!
    expect(c.order).toHaveBeenNthCalledWith(1, 'ts', { ascending: false })
    expect(c.order).toHaveBeenNthCalledWith(2, 'id', { ascending: false })
    expect(c.limit).toHaveBeenCalledWith(8)
  })

  it('acepta otro límite y propaga el error', async () => {
    responderTabla('v_bitacora', [])
    await ultimosMovimientos(3)
    expect(constructorDe(0)!.limit).toHaveBeenCalledWith(3)
    responderTabla('v_bitacora', null, { message: 'falló' })
    await expect(ultimosMovimientos()).rejects.toMatchObject({ message: 'falló' })
  })
})
