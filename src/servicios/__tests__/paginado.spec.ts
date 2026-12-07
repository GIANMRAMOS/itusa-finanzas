import { describe, expect, it, vi } from 'vitest'
import { TAMANO_PAGINA, leerTodasLasFilas } from '../paginado'

const pagina = (n: number): number[] => Array.from({ length: n }, (_, i) => i)

describe('leerTodasLasFilas', () => {
  it('una página incompleta termina la lectura', async () => {
    const pedir = vi.fn().mockResolvedValue({ data: pagina(5), error: null })
    expect(await leerTodasLasFilas(pedir)).toHaveLength(5)
    expect(pedir).toHaveBeenCalledTimes(1)
    expect(pedir).toHaveBeenCalledWith(0, TAMANO_PAGINA - 1)
  })

  it('junta las páginas completas hasta recibir una incompleta', async () => {
    const pedir = vi
      .fn()
      .mockResolvedValueOnce({ data: pagina(1000), error: null })
      .mockResolvedValueOnce({ data: pagina(1000), error: null })
      .mockResolvedValueOnce({ data: pagina(3), error: null })
    expect(await leerTodasLasFilas(pedir)).toHaveLength(2003)
    expect(pedir.mock.calls).toEqual([[0, 999], [1000, 1999], [2000, 2999]])
  })

  it('si el total es múltiplo de 1,000 pide una página más y termina con la vacía', async () => {
    const pedir = vi
      .fn()
      .mockResolvedValueOnce({ data: pagina(1000), error: null })
      .mockResolvedValueOnce({ data: null, error: null })
    expect(await leerTodasLasFilas(pedir)).toHaveLength(1000)
    expect(pedir).toHaveBeenCalledTimes(2)
  })

  it('propaga el error de cualquier página', async () => {
    const pedir = vi
      .fn()
      .mockResolvedValueOnce({ data: pagina(1000), error: null })
      .mockResolvedValueOnce({ data: null, error: { code: 'PGRST301' } })
    await expect(leerTodasLasFilas(pedir)).rejects.toMatchObject({ code: 'PGRST301' })
  })
})
