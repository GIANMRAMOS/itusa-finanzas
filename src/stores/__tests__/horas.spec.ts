import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { reiniciarSupabaseFalso, responderTabla, supabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import type { FilaTicket } from '@/servicios/tickets'
import { useHorasStore } from '../horas'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

const ticket = (extra: Partial<FilaTicket>): FilaTicket =>
  ({
    id: 1,
    codigo: 'NJ-48201',
    fecha: '2026-12-01',
    tecnico_id: 1,
    contrato_id: null,
    horas: 1,
    costo: 34.7,
    descripcion: 'Impresora sin conexión',
    cliente_efectivo_nombre: 'Wynwood Design',
    tecnico_nombre: 'Carlos Medina',
    ...extra,
  }) as FilaTicket

const registro = [
  ticket({ id: 1, codigo: 'NJ-48201' }),
  ticket({ id: 2, codigo: 'NJ-48202', fecha: '2026-12-04', cliente_efectivo_nombre: 'Kendall Builders', horas: 2, costo: 69.4 }),
]

const tablasConsultadas = (): string[] => supabaseFalso.from.mock.calls.map((c) => c[0] as string)
const veces = (tabla: string): number => tablasConsultadas().filter((t) => t === tabla).length

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  responderTabla('v_tickets_listado', registro)
})

describe('cargar', () => {
  it('trae los tickets y no recarga sin forzar', async () => {
    const store = useHorasStore()
    await store.cargar()
    await store.cargar()
    expect(store.estado).toBe('lista')
    expect(store.filas).toHaveLength(2)
    expect(veces('v_tickets_listado')).toBe(1)
  })

  it('forzar vuelve a pedir los datos', async () => {
    const store = useHorasStore()
    await store.cargar()
    await store.cargar(true)
    expect(veces('v_tickets_listado')).toBe(2)
  })

  it('un error de la lectura deja el estado en error con el mensaje traducido', async () => {
    responderTabla('v_tickets_listado', null, { code: 'PGRST301', message: 'jwt expired' })
    const store = useHorasStore()
    await store.cargar()
    expect(store.estado).toBe('error')
    expect(store.error).toBe('Tu sesión expiró. Vuelve a ingresar.')
  })

  it('un fallo de red se muestra como falta de conexión', async () => {
    responderTabla('v_tickets_listado', null, new TypeError('Failed to fetch'))
    const store = useHorasStore()
    await store.cargar()
    expect(store.error).toBe('No se pudo conectar con el servidor. Revisa tu conexión.')
  })
})

describe('derivados', () => {
  it('visibles filtra por la búsqueda y ordena por fecha descendente', async () => {
    const store = useHorasStore()
    await store.cargar()
    expect(store.visibles.map((f) => f.codigo)).toEqual(['NJ-48202', 'NJ-48201'])
    store.busqueda = 'kendall'
    expect(store.visibles.map((f) => f.codigo)).toEqual(['NJ-48202'])
  })

  it('totales suma las horas y el costo de lo visible', async () => {
    const store = useHorasStore()
    await store.cargar()
    expect(store.totales).toEqual({ horas: 3, costo: 104.1 })
    store.busqueda = 'wynwood'
    expect(store.totales).toEqual({ horas: 1, costo: 34.7 })
  })
})
