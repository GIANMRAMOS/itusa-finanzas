import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { reiniciarSupabaseFalso, responderTablaPaginada, supabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import { useSesionStore } from '../sesion'
import { useBitacoraStore } from '../bitacora'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

const entrada = (id: number, ts: string, usuario_id: string | null, accion: string) => ({
  id,
  ts,
  fecha_hora: ts.slice(0, 16).replace('T', ' '),
  usuario_id,
  usuario_nombre: usuario_id ? 'Alguien' : null,
  origen: usuario_id ? 'app' : 'migracion',
  accion,
  entidad: 'x',
  registro: 'R',
  registro_texto: 'R',
  detalle: null,
  datos: null,
})

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  responderTablaPaginada('v_bitacora', [
    [
      entrada(1, '2026-12-01T10:00:00Z', null, 'Crear cliente'),
      entrada(2, '2026-12-03T10:00:00Z', 'u-1', 'Emitir factura'),
      entrada(3, '2026-12-02T10:00:00Z', 'u-2', 'Aprobar egreso'),
    ],
  ])
  useSesionStore().usuarioId = 'u-1'
})

describe('useBitacoraStore', () => {
  it('carga las filas ordenadas del más reciente al más antiguo y solo una vez salvo que se fuerce', async () => {
    const store = useBitacoraStore()
    await store.cargar()
    await store.cargar()
    expect(store.estado).toBe('lista')
    expect(store.filas.map((f) => f.id)).toEqual([2, 3, 1])
    expect(supabaseFalso.from).toHaveBeenCalledTimes(1)
    await store.cargar(true)
    expect(supabaseFalso.from).toHaveBeenCalledTimes(2)
  })

  it('visibles aplica el chip con el usuario de la sesión', async () => {
    const store = useBitacoraStore()
    await store.cargar()
    expect(store.visibles).toHaveLength(3)
    store.chip = 'Tú'
    expect(store.visibles.map((f) => f.id)).toEqual([2])
    store.chip = 'Otro usuario'
    expect(store.visibles.map((f) => f.id)).toEqual([3, 1])
  })

  it('visibles aplica la búsqueda sin tildes ni mayúsculas', async () => {
    const store = useBitacoraStore()
    await store.cargar()
    store.busqueda = 'EMITIR'
    expect(store.visibles.map((f) => f.id)).toEqual([2])
    store.busqueda = 'zzz'
    expect(store.visibles).toEqual([])
  })

  it('con error de la lectura deja el mensaje y el estado en error', async () => {
    reiniciarSupabaseFalso()
    const store = useBitacoraStore()
    await store.cargar()
    expect(store.estado).toBe('error')
    expect(store.error).toBeTruthy()
  })
})
