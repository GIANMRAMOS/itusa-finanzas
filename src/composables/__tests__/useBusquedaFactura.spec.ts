/** Búsqueda de factura con espera (debounce): solo vale la última consulta (CP-02.2.1 a CP-02.2.3). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import type { FacturaBuscada } from '@/dominio/egreso'
import { RETARDO_BUSQUEDA_MS, useBusquedaFactura } from '../useBusquedaFactura'

const encontrada = (num: string): FacturaBuscada => ({
  buscada: num,
  fila: { id: 1, num: Number(num), fecha: '2026-11-20', estado: 'emitida', segmento: 'recurrente', referencia: null, total: 100, cliente_efectivo_nombre: 'X' },
  lineas: [],
})

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('useBusquedaFactura', () => {
  it('no consulta antes de que pase la espera y consulta una sola vez con el último texto', async () => {
    const buscar = vi.fn(async (n: string) => encontrada(n))
    const { programar, resultado } = useBusquedaFactura(buscar)
    programar('3')
    programar('38')
    programar(' 3884 ')
    await vi.advanceTimersByTimeAsync(RETARDO_BUSQUEDA_MS - 1)
    expect(buscar).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(buscar).toHaveBeenCalledTimes(1)
    expect(buscar).toHaveBeenCalledWith('3884')
    expect(resultado.value?.buscada).toBe('3884')
  })

  it('un número vacío se resuelve al instante, sin consultar, y cancela la consulta pendiente', async () => {
    const buscar = vi.fn(async (n: string) => encontrada(n))
    const { programar, resultado, error } = useBusquedaFactura(buscar)
    programar('3884')
    programar('   ')
    expect(resultado.value).toEqual({ buscada: '', fila: null, lineas: [] })
    expect(error.value).toBeNull()
    await vi.advanceTimersByTimeAsync(RETARDO_BUSQUEDA_MS * 4)
    expect(buscar).not.toHaveBeenCalled()
  })

  it('descarta una respuesta vieja que llega después de una consulta más nueva', async () => {
    const pendientes: Record<string, (f: FacturaBuscada) => void> = {}
    const buscar = vi.fn((n: string) => new Promise<FacturaBuscada>((ok) => { pendientes[n] = ok }))
    const { programar, resultado } = useBusquedaFactura(buscar)
    programar('3884')
    await vi.advanceTimersByTimeAsync(RETARDO_BUSQUEDA_MS)
    programar('3885')
    await vi.advanceTimersByTimeAsync(RETARDO_BUSQUEDA_MS)
    pendientes['3885']!(encontrada('3885'))
    await vi.advanceTimersByTimeAsync(0)
    pendientes['3884']!(encontrada('3884'))
    await vi.advanceTimersByTimeAsync(0)
    expect(resultado.value?.buscada).toBe('3885')
  })

  it('un error se traduce al español, limpia el resultado y se borra con la siguiente búsqueda correcta', async () => {
    const buscar = vi
      .fn()
      .mockRejectedValueOnce({ code: 'PGRST301', message: 'jwt expired' })
      .mockResolvedValueOnce(encontrada('3884'))
    const { programar, resultado, error } = useBusquedaFactura(buscar)
    programar('3884')
    await vi.advanceTimersByTimeAsync(RETARDO_BUSQUEDA_MS)
    expect(error.value).toBe('Tu sesión expiró. Vuelve a ingresar.')
    expect(resultado.value).toBeNull()
    programar('3884')
    await vi.advanceTimersByTimeAsync(RETARDO_BUSQUEDA_MS)
    expect(error.value).toBeNull()
    expect(resultado.value?.buscada).toBe('3884')
  })

  it('un error de una consulta vieja no pisa el resultado de la nueva', async () => {
    let fallar: (e: unknown) => void = () => {}
    const buscar = vi
      .fn()
      .mockImplementationOnce(() => new Promise((_, no) => { fallar = no }))
      .mockResolvedValueOnce(encontrada('3885'))
    const { programar, resultado, error } = useBusquedaFactura(buscar)
    programar('3884')
    await vi.advanceTimersByTimeAsync(RETARDO_BUSQUEDA_MS)
    programar('3885')
    await vi.advanceTimersByTimeAsync(RETARDO_BUSQUEDA_MS)
    fallar({ code: '42501' })
    await vi.advanceTimersByTimeAsync(0)
    expect(error.value).toBeNull()
    expect(resultado.value?.buscada).toBe('3885')
  })

  it('al destruir el ámbito se cancela la consulta pendiente', async () => {
    const buscar = vi.fn(async (n: string) => encontrada(n))
    const scope = effectScope()
    const { programar } = scope.run(() => useBusquedaFactura(buscar))!
    programar('3884')
    scope.stop()
    await vi.advanceTimersByTimeAsync(RETARDO_BUSQUEDA_MS * 2)
    expect(buscar).not.toHaveBeenCalled()
  })
})
