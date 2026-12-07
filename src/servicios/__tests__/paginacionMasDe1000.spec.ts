/**
 * Lectura paginada de egresos y facturas por encima de 1,000 filas (H-E1: PostgREST corta cada respuesta
 * en 1,000 sin avisar). Se prueba con tres páginas, con un total múltiplo exacto de 1,000, con el orden
 * por clave única y con el store, que debe quedar con todas las filas y no con las primeras 1,000.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { reiniciarSupabaseFalso, responderTabla, responderTablaPaginada, supabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import { useEgresosStore } from '@/stores/egresos'
import { listarEgresos } from '../egresos'
import { listarFacturas } from '../facturas'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

const filas = (n: number, desde = 1): { id: number }[] => Array.from({ length: n }, (_, i) => ({ id: desde + i }))
const constructorDe = (i: number) => supabaseFalso.from.mock.results[i]?.value as Record<string, ReturnType<typeof vi.fn>>
const rangos = (): unknown[][] => supabaseFalso.from.mock.results.map((r) => (r.value as Record<string, ReturnType<typeof vi.fn>>).range!.mock.calls[0] as unknown[])

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
})

describe('listarEgresos por encima de 1,000 filas', () => {
  it('2,500 filas: pide tres páginas y devuelve las 2,500 sin repetir ni saltar ninguna', async () => {
    responderTablaPaginada('v_egresos_listado', [filas(1000, 1), filas(1000, 1001), filas(500, 2001)])
    const r = await listarEgresos()
    expect(r).toHaveLength(2500)
    expect(new Set(r.map((f) => f.id)).size).toBe(2500)
    expect(rangos()).toEqual([[0, 999], [1000, 1999], [2000, 2999]])
  })

  it('exactamente 2,000 filas: pide una tercera página, que llega vacía, y termina', async () => {
    responderTablaPaginada('v_egresos_listado', [filas(1000, 1), filas(1000, 1001)])
    expect(await listarEgresos()).toHaveLength(2000)
    expect(supabaseFalso.from).toHaveBeenCalledTimes(3)
  })

  it('exactamente 1,000 filas: pide una segunda página vacía y no pierde ninguna', async () => {
    responderTablaPaginada('v_egresos_listado', [filas(1000)])
    expect(await listarEgresos()).toHaveLength(1000)
    expect(supabaseFalso.from).toHaveBeenCalledTimes(2)
  })

  it('999 filas: una sola consulta', async () => {
    responderTabla('v_egresos_listado', filas(999))
    expect(await listarEgresos()).toHaveLength(999)
    expect(supabaseFalso.from).toHaveBeenCalledTimes(1)
  })

  it('cada página se ordena por fecha e id descendentes (clave única) para que no se solapen', async () => {
    responderTablaPaginada('v_egresos_listado', [filas(1000), filas(1)])
    await listarEgresos()
    for (const i of [0, 1]) {
      const orden = constructorDe(i).order!.mock.calls
      expect(orden).toEqual([['fecha', { ascending: false }], ['id', { ascending: false }]])
    }
  })
})

describe('listarFacturas por encima de 1,000 filas', () => {
  it('2,500 facturas: pide tres páginas y las junta', async () => {
    responderTablaPaginada('v_facturas_listado', [filas(1000, 1), filas(1000, 1001), filas(500, 2001)])
    expect(await listarFacturas()).toHaveLength(2500)
    expect(rangos()).toEqual([[0, 999], [1000, 1999], [2000, 2999]])
  })

  it('cada página se ordena por número descendente', async () => {
    responderTablaPaginada('v_facturas_listado', [filas(1000), filas(2)])
    await listarFacturas()
    expect(constructorDe(0).order).toHaveBeenCalledWith('num', { ascending: false })
    expect(constructorDe(1).order).toHaveBeenCalledWith('num', { ascending: false })
  })

  it('un error en la segunda página se propaga y no devuelve datos parciales', async () => {
    responderTablaPaginada('v_facturas_listado', [filas(1000)])
    const original = supabaseFalso.from.getMockImplementation()!
    // La primera página sale bien; la segunda responde con el error de sesión.
    supabaseFalso.from.mockImplementationOnce(original)
    supabaseFalso.from.mockImplementationOnce((tabla: string) => {
      const c = original(tabla)
      const mal = Promise.resolve({ data: null, error: { code: 'PGRST301', message: 'jwt expired' } })
      c.then = (ok, no) => mal.then(ok, no)
      return c
    })
    await expect(listarFacturas()).rejects.toMatchObject({ code: 'PGRST301' })
  })
})

describe('store de egresos con más de 1,000 filas', () => {
  it('cargar deja las 1,200 filas en el store y el contador de "Por aprobar" las ve todas', async () => {
    const todas = [
      ...Array.from({ length: 1000 }, (_, i) => ({ id: 2000 - i, codigo: `E-${2000 - i}`, estado: 'aprobado', fecha: '2026-11-01' })),
      ...Array.from({ length: 200 }, (_, i) => ({ id: 1000 - i, codigo: `E-${1000 - i}`, estado: i < 3 ? 'pendiente' : 'aprobado', fecha: '2026-10-01' })),
    ]
    responderTablaPaginada('v_egresos_listado', [todas.slice(0, 1000), todas.slice(1000)])
    const store = useEgresosStore()
    await store.cargar()
    expect(store.estado).toBe('lista')
    expect(store.filas).toHaveLength(1200)
    expect(store.porAprobar).toHaveLength(3)
  })
})
