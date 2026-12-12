/** Cubre el acceso a datos de horas: lectura de la vista de tickets, paginación y errores. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  reiniciarSupabaseFalso,
  responderTabla,
  responderTablaPaginada,
  supabaseFalso,
} from '@/__tests__/apoyo/supabaseFalso'
import { listarTickets } from '../tickets'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

const constructorDe = (indice = 0) => supabaseFalso.from.mock.results[indice]?.value as Record<string, ReturnType<typeof vi.fn>>

beforeEach(() => reiniciarSupabaseFalso())

describe('lecturas', () => {
  it('listarTickets lee v_tickets_listado por fecha descendente y código', async () => {
    responderTabla('v_tickets_listado', [{ id: 1, codigo: 'NJ-1' }])
    expect(await listarTickets()).toEqual([{ id: 1, codigo: 'NJ-1' }])
    expect(supabaseFalso.from).toHaveBeenCalledWith('v_tickets_listado')
    expect(constructorDe().order).toHaveBeenNthCalledWith(1, 'fecha', { ascending: false })
    expect(constructorDe().order).toHaveBeenNthCalledWith(2, 'codigo')
  })

  it('listarTickets pide la segunda página cuando la primera trae 1,000 filas (H-E1)', async () => {
    const primera = Array.from({ length: 1000 }, (_, i) => ({ id: i + 1 }))
    responderTablaPaginada('v_tickets_listado', [primera, [{ id: 1001 }]])
    expect(await listarTickets()).toHaveLength(1001)
    expect(constructorDe(0).range).toHaveBeenCalledWith(0, 999)
    expect(constructorDe(1).range).toHaveBeenCalledWith(1000, 1999)
  })

  it('listarTickets propaga el error de la lectura', async () => {
    responderTabla('v_tickets_listado', null, { code: 'PGRST301', message: 'jwt expired' })
    await expect(listarTickets()).rejects.toMatchObject({ code: 'PGRST301' })
  })
})
