import { beforeEach, describe, expect, it, vi } from 'vitest'
import { reiniciarSupabaseFalso, responderTabla, responderTablaPaginada, supabaseFalso, ultimaEscritura } from '@/__tests__/apoyo/supabaseFalso'
import { actualizarProveedor, crearProveedor, listarProveedores } from '../proveedores'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => reiniciarSupabaseFalso())

describe('listarProveedores', () => {
  it('lee v_proveedores ordenada por nombre e id con range', async () => {
    responderTabla('v_proveedores', [{ id: 1 }])
    expect(await listarProveedores()).toEqual([{ id: 1 }])
    const constructor = supabaseFalso.from.mock.results[0]?.value as Record<string, ReturnType<typeof vi.fn>>
    expect(supabaseFalso.from).toHaveBeenCalledWith('v_proveedores')
    expect(constructor.order).toHaveBeenNthCalledWith(1, 'nombre')
    expect(constructor.order).toHaveBeenNthCalledWith(2, 'id')
    expect(constructor.range).toHaveBeenCalledWith(0, 999)
  })

  it('lee todas las páginas cuando hay más de 1,000 proveedores', async () => {
    const pagina = (desde: number, n: number) => Array.from({ length: n }, (_, i) => ({ id: desde + i }))
    responderTablaPaginada('v_proveedores', [pagina(0, 1000), pagina(1000, 5)])
    expect(await listarProveedores()).toHaveLength(1005)
  })

  it('propaga el error de la base', async () => {
    responderTabla('v_proveedores', null, { code: '42501', message: 'denied' })
    await expect(listarProveedores()).rejects.toMatchObject({ code: '42501' })
  })
})

describe('escritura', () => {
  it('crear inserta solo el nombre', async () => {
    responderTabla('proveedores', null)
    await crearProveedor({ nombre: 'CDW' })
    expect(ultimaEscritura('proveedores')).toMatchObject({ tipo: 'insert', payload: { nombre: 'CDW' } })
  })

  it('actualizar envía nombre y estado filtrando por id', async () => {
    responderTabla('proveedores', null)
    await actualizarProveedor(3, { nombre: 'CDW', activo: true })
    expect(ultimaEscritura('proveedores')).toMatchObject({ tipo: 'update', payload: { nombre: 'CDW', activo: true }, filtros: [['id', 3]] })
  })

  it('un error de escritura se propaga', async () => {
    responderTabla('proveedores', null, { code: '23505', message: 'x' })
    await expect(crearProveedor({ nombre: 'CDW' })).rejects.toMatchObject({ code: '23505' })
  })
})
