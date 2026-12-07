import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { reiniciarSupabaseFalso, responderTabla, supabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import { usePeriodosStore } from '../periodos'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
})

describe('usePeriodosStore', () => {
  it('carga una sola vez salvo que se fuerce', async () => {
    responderTabla('v_periodos', [{ mes: '2026-09-01', estado: 'cerrado' }])
    const store = usePeriodosStore()
    await store.cargar()
    await store.cargar()
    expect(store.estado).toBe('lista')
    expect(store.filas).toHaveLength(1)
    expect(supabaseFalso.from).toHaveBeenCalledTimes(1)
    await store.cargar(true)
    expect(supabaseFalso.from).toHaveBeenCalledTimes(2)
  })

  it('un fallo de red deja el estado en error con el mensaje traducido', async () => {
    responderTabla('v_periodos', null, new TypeError('Failed to fetch'))
    const store = usePeriodosStore()
    await store.cargar()
    expect(store.estado).toBe('error')
    expect(store.error).toBe('No se pudo conectar con el servidor. Revisa tu conexión.')
  })
})
