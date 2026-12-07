/** Cubre el acceso a datos del cierre: lectura de v_estado_cierre, payload de las RPC y propagación de errores. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { reiniciarSupabaseFalso, responderRpc, responderTabla, supabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import { cerrarMes, listarMesesCierre, reabrirMes } from '../cierre'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

const constructorDe = (indice = 0) => supabaseFalso.from.mock.results[indice]?.value as Record<string, ReturnType<typeof vi.fn>>

beforeEach(() => {
  reiniciarSupabaseFalso()
})

describe('listarMesesCierre', () => {
  it('lee v_estado_cierre ordenada por mes descendente', async () => {
    responderTabla('v_estado_cierre', [{ mes: '2026-10-01', estado: 'abierto' }])
    expect(await listarMesesCierre()).toEqual([{ mes: '2026-10-01', estado: 'abierto' }])
    expect(supabaseFalso.from).toHaveBeenCalledWith('v_estado_cierre')
    expect(constructorDe().order).toHaveBeenCalledWith('mes', { ascending: false })
  })

  it('sin datos devuelve una lista vacía', async () => {
    responderTabla('v_estado_cierre', null)
    expect(await listarMesesCierre()).toEqual([])
  })

  it('un error de lectura se propaga', async () => {
    responderTabla('v_estado_cierre', null, { code: 'PGRST301', message: 'jwt expired' })
    await expect(listarMesesCierre()).rejects.toMatchObject({ code: 'PGRST301' })
  })
})

describe('RPC de cierre', () => {
  it('cerrarMes envía p_mes y p_justificacion', async () => {
    responderRpc('cerrar_mes', null)
    await cerrarMes('2026-10', 'x')
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('cerrar_mes', { p_mes: '2026-10', p_justificacion: 'x' })
  })

  it('reabrirMes envía p_mes y p_motivo', async () => {
    responderRpc('reabrir_mes', null)
    await reabrirMes('2026-09', 'Corrección de una factura')
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('reabrir_mes', { p_mes: '2026-09', p_motivo: 'Corrección de una factura' })
  })

  it('el error de la RPC se propaga', async () => {
    responderRpc('cerrar_mes', null, { code: 'P0001', message: 'MES_CON_BLOQUEOS', details: '1' })
    await expect(cerrarMes('2026-10', '')).rejects.toMatchObject({ message: 'MES_CON_BLOQUEOS' })
    responderRpc('reabrir_mes', null, { code: 'P0001', message: 'MES_NO_CERRADO', details: '2026-10' })
    await expect(reabrirMes('2026-10', 'motivo largo')).rejects.toMatchObject({ message: 'MES_NO_CERRADO' })
  })
})
