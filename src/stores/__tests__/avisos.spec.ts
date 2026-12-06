import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useAvisosStore } from '../avisos'

beforeEach(() => {
  setActivePinia(createPinia())
  vi.useFakeTimers()
})
afterEach(() => vi.useRealTimers())

describe('store de avisos', () => {
  it('muestra el texto y lo quita a los 3.4 s', () => {
    const avisos = useAvisosStore()
    avisos.mostrar('Cliente actualizado.')
    expect(avisos.texto).toBe('Cliente actualizado.')
    vi.advanceTimersByTime(3399)
    expect(avisos.texto).toBe('Cliente actualizado.')
    vi.advanceTimersByTime(1)
    expect(avisos.texto).toBeNull()
  })

  it('un aviso nuevo reinicia el temporizador del anterior', () => {
    const avisos = useAvisosStore()
    avisos.mostrar('Primero')
    vi.advanceTimersByTime(3000)
    avisos.mostrar('Segundo')
    vi.advanceTimersByTime(3000)
    expect(avisos.texto).toBe('Segundo')
    vi.advanceTimersByTime(400)
    expect(avisos.texto).toBeNull()
  })
})
