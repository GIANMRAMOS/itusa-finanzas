import { beforeEach, describe, expect, it, vi } from 'vitest'
import { reiniciarSupabaseFalso, responderRpc, supabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import { eliminarMaestro, usoMaestro } from '../eliminarMaestro'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => reiniciarSupabaseFalso())

describe('usoMaestro', () => {
  it('llama uso_maestro con la clave en texto y devuelve la respuesta', async () => {
    responderRpc('uso_maestro', { eliminable: true })
    expect(await usoMaestro('cliente', 12)).toEqual({ eliminable: true })
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('uso_maestro', { p_tipo: 'cliente', p_clave: '12' })
  })

  it('propaga el error', async () => {
    const error = { code: 'P0001', message: 'MAESTRO_NO_EXISTE' }
    responderRpc('uso_maestro', null, error)
    await expect(usoMaestro('servicio', 'ZZ:PR:LA')).rejects.toBe(error)
  })
})

describe('eliminarMaestro', () => {
  it('llama eliminar_maestro con tipo y clave', async () => {
    responderRpc('eliminar_maestro', null)
    await eliminarMaestro('servicio', 'ZZ:PR:LA')
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('eliminar_maestro', { p_tipo: 'servicio', p_clave: 'ZZ:PR:LA' })
  })

  it('propaga MAESTRO_EN_USO', async () => {
    const error = { code: 'P0001', message: 'MAESTRO_EN_USO', details: 'facturas=2' }
    responderRpc('eliminar_maestro', null, error)
    await expect(eliminarMaestro('cliente', 3)).rejects.toBe(error)
  })
})
