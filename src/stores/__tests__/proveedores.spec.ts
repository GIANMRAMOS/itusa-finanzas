import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { PROVEEDORES } from '@/__tests__/apoyo/montarProveedores'
import { reiniciarSupabaseFalso, responderTabla, supabaseFalso, ultimaEscritura } from '@/__tests__/apoyo/supabaseFalso'
import { useProveedoresStore } from '../maestros/proveedores'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  responderTabla('v_proveedores', PROVEEDORES)
  responderTabla('proveedores', null)
})

const llamadasA = (tabla: string): number => supabaseFalso.from.mock.calls.filter((c) => c[0] === tabla).length

describe('useProveedoresStore', () => {
  it('cargar lee v_proveedores una sola vez salvo que se fuerce', async () => {
    const store = useProveedoresStore()
    await store.cargar()
    await store.cargar()
    expect(store.estado).toBe('lista')
    expect(store.filas).toHaveLength(5)
    expect(llamadasA('v_proveedores')).toBe(1)
    await store.cargar(true)
    expect(llamadasA('v_proveedores')).toBe(2)
  })

  it('activos y visibles respetan el chip y la búsqueda', async () => {
    const store = useProveedoresStore()
    await store.cargar()
    expect(store.activos).toHaveLength(4)
    store.chip = 'Inactivos'
    expect(store.visibles.map((p) => p.nombre)).toEqual(['Old Vendor Inc'])
    store.chip = 'Todos'
    store.busqueda = 'cdw'
    expect(store.visibles.map((p) => p.nombre)).toEqual(['CDW Corporation', 'Cdwise LLC'])
  })

  it('un error de lectura queda traducido y en estado de error', async () => {
    responderTabla('v_proveedores', null, { code: 'PGRST301', message: 'jwt expired' })
    const store = useProveedoresStore()
    await store.cargar()
    expect(store.estado).toBe('error')
    expect(store.error).toBe('Tu sesión expiró. Vuelve a ingresar.')
  })

  it('guardar sin id inserta solo el nombre (el código lo genera la BD) y recarga', async () => {
    const store = useProveedoresStore()
    await store.guardar(null, { nombre: 'Nuevo SA' })
    expect(ultimaEscritura('proveedores')).toMatchObject({ tipo: 'insert', payload: { nombre: 'Nuevo SA' } })
    expect(llamadasA('v_proveedores')).toBe(1)
  })

  it('guardar con id actualiza nombre y estado y recarga', async () => {
    const store = useProveedoresStore()
    await store.guardar(2, { nombre: 'Amazon', activo: false })
    expect(ultimaEscritura('proveedores')).toMatchObject({
      tipo: 'update',
      payload: { nombre: 'Amazon', activo: false },
      filtros: [['id', 2]],
    })
    expect(llamadasA('v_proveedores')).toBe(1)
  })

  it('guardar propaga el error del servidor para que lo muestre quien llama', async () => {
    responderTabla('proveedores', null, { code: '23505', message: 'violates unique constraint "proveedores_nombre_unico"' })
    const store = useProveedoresStore()
    await expect(store.guardar(null, { nombre: 'CDW Corporation' })).rejects.toMatchObject({ code: '23505' })
  })
})
