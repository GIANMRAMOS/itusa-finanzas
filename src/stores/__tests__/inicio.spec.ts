import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { reiniciarSupabaseFalso, responderTabla, supabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import { useInicioStore } from '../inicio'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
})

describe('useInicioStore', () => {
  it('carga resultados y movimientos', async () => {
    responderTabla('v_resultado_mes', [{ mes: '2026-12-01', ingresos: 100 }])
    responderTabla('v_bitacora', [{ id: 2 }, { id: 1 }])
    const store = useInicioStore()
    await store.cargar()
    expect(store.estado).toBe('lista')
    expect(store.resultados).toHaveLength(1)
    expect(store.movimientos).toHaveLength(2)
    expect(store.error).toBeNull()
  })

  it('si falla una de las lecturas deja el estado en error con el mensaje', async () => {
    responderTabla('v_resultado_mes', [])
    const store = useInicioStore()
    await store.cargar()
    expect(store.estado).toBe('error')
    expect(store.error).toBeTruthy()
  })
})

describe('useInicioStore: sin movimientos (quien no tiene bitacora.ver)', () => {
  it('cargar(false) no pide v_bitacora, deja movimientos vacíos y termina en lista sin error', async () => {
    responderTabla('v_resultado_mes', [{ mes: '2026-12-01', ingresos: 100 }])
    const store = useInicioStore()
    await store.cargar(false)
    expect(supabaseFalso.from).not.toHaveBeenCalledWith('v_bitacora')
    expect(store.estado).toBe('lista')
    expect(store.movimientos).toEqual([])
    expect(store.resultados).toHaveLength(1)
    expect(store.error).toBeNull()
  })

  it('cargar(false) vacía los movimientos que hubiera de una carga anterior', async () => {
    responderTabla('v_resultado_mes', [{ mes: '2026-12-01', ingresos: 100 }])
    responderTabla('v_bitacora', [{ id: 2 }, { id: 1 }])
    const store = useInicioStore()
    await store.cargar()
    expect(store.movimientos).toHaveLength(2)
    await store.cargar(false)
    expect(store.movimientos).toEqual([])
  })

  it('cargar(false) sigue avisando si fallan los resultados', async () => {
    responderTabla('v_resultado_mes', null, { message: 'Failed to fetch' })
    const store = useInicioStore()
    await store.cargar(false)
    expect(store.estado).toBe('error')
    expect(store.error).toBeTruthy()
  })
})

describe('useInicioStore: fallo parcial', () => {
  it('si fallan los resultados conserva los movimientos que sí llegaron', async () => {
    responderTabla('v_resultado_mes', null, { message: 'Failed to fetch' })
    responderTabla('v_bitacora', [{ id: 2 }, { id: 1 }])
    const store = useInicioStore()
    await store.cargar()
    expect(store.estado).toBe('error')
    expect(store.error).toBeTruthy()
    expect(store.movimientos).toHaveLength(2)
    expect(store.resultados).toHaveLength(0)
  })

  it('si fallan los movimientos conserva los resultados', async () => {
    responderTabla('v_resultado_mes', [{ mes: '2026-12-01', ingresos: 100 }])
    responderTabla('v_bitacora', null, { message: 'Failed to fetch' })
    const store = useInicioStore()
    await store.cargar()
    expect(store.estado).toBe('error')
    expect(store.resultados).toHaveLength(1)
    expect(store.movimientos).toHaveLength(0)
  })

  it('tras un error, una nueva carga correcta limpia el error', async () => {
    responderTabla('v_resultado_mes', null, { message: 'Failed to fetch' })
    responderTabla('v_bitacora', [])
    const store = useInicioStore()
    await store.cargar()
    responderTabla('v_resultado_mes', [])
    await store.cargar()
    expect(store.estado).toBe('lista')
    expect(store.error).toBeNull()
  })
})
