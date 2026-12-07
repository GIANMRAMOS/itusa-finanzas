import { beforeEach, describe, expect, it, vi } from 'vitest'
import { reiniciarSupabaseFalso, responderTabla, supabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import { leerPendientesInicio, listarResultadoMeses } from '../inicio'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

const constructorDe = (i: number) => supabaseFalso.from.mock.results[i]?.value as Record<string, ReturnType<typeof vi.fn>>

beforeEach(() => reiniciarSupabaseFalso())

describe('leerPendientesInicio', () => {
  it('lee la fila única de v_pendientes_inicio con maybeSingle', async () => {
    responderTabla('v_pendientes_inicio', { hoy: '2026-12-05', egresos_por_aprobar_n: 3 })
    const fila = await leerPendientesInicio()
    expect(fila).toMatchObject({ hoy: '2026-12-05', egresos_por_aprobar_n: 3 })
    expect(supabaseFalso.from).toHaveBeenCalledWith('v_pendientes_inicio')
    expect(constructorDe(0)!.maybeSingle).toHaveBeenCalled()
  })

  it('sin fila (usuario inactivo) devuelve null', async () => {
    responderTabla('v_pendientes_inicio', null)
    expect(await leerPendientesInicio()).toBeNull()
  })

  it('propaga el error de la vista', async () => {
    responderTabla('v_pendientes_inicio', null, { message: 'falló' })
    await expect(leerPendientesInicio()).rejects.toMatchObject({ message: 'falló' })
  })
})

describe('listarResultadoMeses', () => {
  it('lee v_resultado_mes ordenado por mes', async () => {
    responderTabla('v_resultado_mes', [{ mes: '2026-01-01' }, { mes: '2026-02-01' }])
    expect(await listarResultadoMeses()).toHaveLength(2)
    expect(supabaseFalso.from).toHaveBeenCalledWith('v_resultado_mes')
    expect(constructorDe(0)!.order).toHaveBeenCalledWith('mes')
  })

  it('sin datos devuelve una lista vacía y propaga el error', async () => {
    responderTabla('v_resultado_mes', null)
    expect(await listarResultadoMeses()).toEqual([])
    responderTabla('v_resultado_mes', null, { message: 'falló' })
    await expect(listarResultadoMeses()).rejects.toMatchObject({ message: 'falló' })
  })
})
