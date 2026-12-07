import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { reiniciarSupabaseFalso, responderTabla, supabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import { usePendientesStore } from '../pendientes'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
})

describe('usePendientesStore', () => {
  it('carga la fila y solo una vez salvo que se fuerce', async () => {
    responderTabla('v_pendientes_inicio', { borradores_n: 2 })
    const store = usePendientesStore()
    await store.cargar()
    await store.cargar()
    expect(store.estado).toBe('lista')
    expect(store.fila).toMatchObject({ borradores_n: 2 })
    expect(supabaseFalso.from).toHaveBeenCalledTimes(1)
    await store.cargar(true)
    expect(supabaseFalso.from).toHaveBeenCalledTimes(2)
  })

  it('dos cargas simultáneas hacen una sola lectura, aunque una sea forzada', async () => {
    responderTabla('v_pendientes_inicio', { borradores_n: 2 })
    const store = usePendientesStore()
    await Promise.all([store.cargar(true), store.cargar(true)])
    expect(supabaseFalso.from).toHaveBeenCalledTimes(1)
    await store.cargar(true)
    expect(supabaseFalso.from).toHaveBeenCalledTimes(2)
  })

  it('con error deja el mensaje en error y no lanza', async () => {
    const store = usePendientesStore()
    await expect(store.cargar(true)).resolves.toBeUndefined()
    expect(store.estado).toBe('error')
    expect(store.error).toBeTruthy()
    expect(store.fila).toBeNull()
  })

  it('tras un error se puede volver a cargar', async () => {
    const store = usePendientesStore()
    await store.cargar()
    responderTabla('v_pendientes_inicio', { borradores_n: 1 })
    await store.cargar()
    expect(store.estado).toBe('lista')
    expect(store.error).toBeNull()
  })
})
