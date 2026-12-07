import { beforeEach, describe, expect, it, vi } from 'vitest'
import { reiniciarSupabaseFalso, responderTabla, responderTablaPaginada, supabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import { listarCuadre, listarMovimientosOrigen, listarNotApproved } from '../migracion'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

type Constructor = Record<string, ReturnType<typeof vi.fn>>
const constructorDe = (i: number) => supabaseFalso.from.mock.results[i]?.value as Constructor

beforeEach(() => reiniciarSupabaseFalso())

describe('listarCuadre', () => {
  it('lee v_cuadre_migracion ordenado por orden', async () => {
    responderTabla('v_cuadre_migracion', [{ clave: 'facturas_n' }])
    expect(await listarCuadre()).toEqual([{ clave: 'facturas_n' }])
    expect(supabaseFalso.from).toHaveBeenCalledWith('v_cuadre_migracion')
    expect(constructorDe(0)!.order).toHaveBeenCalledWith('orden')
  })

  it('sin datos devuelve lista vacía y con error lo propaga', async () => {
    responderTabla('v_cuadre_migracion', null)
    expect(await listarCuadre()).toEqual([])
    responderTabla('v_cuadre_migracion', null, { message: 'permission denied' })
    await expect(listarCuadre()).rejects.toMatchObject({ message: 'permission denied' })
  })
})

describe('listarMovimientosOrigen', () => {
  it('lee v_movimientos_origen; vacío y error se tratan igual que en el cuadre', async () => {
    responderTabla('v_movimientos_origen', [{ origen: 'historico' }])
    expect(await listarMovimientosOrigen()).toEqual([{ origen: 'historico' }])
    responderTabla('v_movimientos_origen', null)
    expect(await listarMovimientosOrigen()).toEqual([])
    responderTabla('v_movimientos_origen', null, { message: 'falló' })
    await expect(listarMovimientosOrigen()).rejects.toMatchObject({ message: 'falló' })
  })
})

describe('listarNotApproved', () => {
  it('filtra históricos «NOT approved» sin distinguir mayúsculas, ordena y lee por páginas', async () => {
    const pagina = (n: number) => Array.from({ length: n }, (_, i) => ({ codigo: `E-${i}` }))
    responderTablaPaginada('v_egresos_listado', [pagina(1000), pagina(3)])
    const filas = await listarNotApproved()
    expect(filas).toHaveLength(1003)
    expect(supabaseFalso.from).toHaveBeenCalledTimes(2)
    const c = constructorDe(1)!
    expect(supabaseFalso.from).toHaveBeenCalledWith('v_egresos_listado')
    expect(c.eq).toHaveBeenCalledWith('origen', 'historico')
    expect(c.ilike).toHaveBeenCalledWith('qbo_aprobacion', 'not approved')
    expect(c.order).toHaveBeenNthCalledWith(1, 'fecha')
    expect(c.order).toHaveBeenNthCalledWith(2, 'id')
    expect(c.range).toHaveBeenCalledWith(1000, 1999)
  })

  it('propaga el error de lectura', async () => {
    responderTabla('v_egresos_listado', null, { message: 'falló' })
    await expect(listarNotApproved()).rejects.toMatchObject({ message: 'falló' })
  })
})
