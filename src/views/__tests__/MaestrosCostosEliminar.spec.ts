/**
 * HU-05.7 en los maestros de costos (técnicos, subcategorías y proveedores): eliminar sin uso, bloqueo con
 * explicación, Estado Activo/Inactivo (D43) y permisos. Vistas reales, router real y Supabase falso;
 * el servicio de eliminación se simula para fijar el uso que devuelve la base.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { avisoActual, boton, clic, el, escribir } from '@/__tests__/apoyo/interaccion'
import { abrirMaestro, datosDeMaestros, desmontarMaestro } from '@/__tests__/apoyo/montarMaestros'
import { reiniciarSupabaseFalso, ultimaEscritura } from '@/__tests__/apoyo/supabaseFalso'
import type { TipoMaestro, UsoMaestro } from '@/dominio/usoMaestro'

const servicio = vi.hoisted(() => ({ usoMaestro: vi.fn(), eliminarMaestro: vi.fn() }))
vi.mock('@/servicios/eliminarMaestro', () => servicio)
vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

const uso = (tipo: TipoMaestro, extra: Partial<UsoMaestro> = {}): UsoMaestro => ({
  tipo, clave: '1', codigo: 'X', nombre: 'X', migrado: false, referencias: {}, total: 0, eliminable: true, motivo: null, ...extra,
})

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeMaestros()
  servicio.usoMaestro.mockReset()
  servicio.eliminarMaestro.mockReset()
})
afterEach(desmontarMaestro)

describe('Técnicos: Estado y eliminar', () => {
  it('el listado tiene columna Estado y el chip Inactivos filtra', async () => {
    const { w } = await abrirMaestro('/maestros/personal', ['analista'])
    expect(w.findAll('thead th').map((t) => t.text())).toContain('Estado')
    await w.findAll('.itu-chip').find((c) => c.text() === 'Inactivos')!.trigger('click')
    expect(w.find('tbody').text()).not.toContain('Carlos Ruiz')
  })

  it('cambiar el Estado a Inactivo guarda activo: false', async () => {
    servicio.usoMaestro.mockResolvedValue(uso('tecnico'))
    await abrirMaestro('/maestros/personal/1', ['maestros'])
    expect(el<HTMLSelectElement>('#tec-estado').value).toBe('activo')
    await escribir('#tec-estado', 'inactivo')
    await clic('Guardar')
    expect(ultimaEscritura('tecnicos')).toMatchObject({ tipo: 'update', payload: { activo: false }, filtros: [['id', 1]] })
  })

  it('el alta no muestra Estado ni zona de eliminar y guarda activo: true', async () => {
    await abrirMaestro('/maestros/personal/nuevo', ['maestros'])
    expect(document.querySelector('#tec-estado')).toBeNull()
    expect(document.body.textContent).not.toContain('Eliminar registro')
    await escribir('#tec-nombre', 'Marta Díaz')
    await escribir('#tec-pago', '4000')
    await escribir('#tec-horas', '160')
    await clic('Guardar')
    expect(ultimaEscritura('tecnicos')).toMatchObject({ tipo: 'insert', payload: { activo: true } })
  })

  it('en uso: Eliminar deshabilitado con la explicación', async () => {
    servicio.usoMaestro.mockResolvedValue(
      uso('tecnico', { referencias: { tickets: 4 }, total: 4, eliminable: false, motivo: 'MAESTRO_EN_USO' }),
    )
    await abrirMaestro('/maestros/personal/1', ['maestros'])
    expect(boton('Eliminar')?.disabled).toBe(true)
    expect(document.body.textContent).toContain('No se puede eliminar: tiene 4 tickets.')
  })

  it('sin uso: elimina, vuelve al listado y recarga', async () => {
    servicio.usoMaestro.mockResolvedValue(uso('tecnico'))
    servicio.eliminarMaestro.mockResolvedValue(undefined)
    const { router } = await abrirMaestro('/maestros/personal/2', ['maestros'])
    await clic('Eliminar')
    await clic('Sí, eliminar')
    expect(servicio.eliminarMaestro).toHaveBeenCalledWith('tecnico', 2)
    expect(router.currentRoute.value.name).toBe('personal')
    expect(avisoActual()).toBe('Técnico eliminado.')
  })
})

describe('Subcategorías: Estado y eliminar', () => {
  it('el listado tiene columna Estado', async () => {
    const { w } = await abrirMaestro('/maestros/categorias', ['analista'])
    expect(w.findAll('thead th').map((t) => t.text())).toContain('Estado')
    expect(w.find('tbody').text()).toContain('activo')
  })

  it('cambiar el Estado a Inactivo guarda activo: false', async () => {
    servicio.usoMaestro.mockResolvedValue(uso('subcategoria'))
    await abrirMaestro('/maestros/categorias/1', ['maestros'])
    await escribir('#cat-estado', 'inactivo')
    await clic('Guardar')
    expect(ultimaEscritura('categorias_gasto')).toMatchObject({ tipo: 'update', payload: { activo: false }, filtros: [['id', 1]] })
  })

  it('en uso: Eliminar deshabilitado con la explicación', async () => {
    servicio.usoMaestro.mockResolvedValue(
      uso('subcategoria', { referencias: { egresos: 3 }, total: 3, eliminable: false, motivo: 'MAESTRO_EN_USO' }),
    )
    await abrirMaestro('/maestros/categorias/1', ['maestros'])
    expect(boton('Eliminar')?.disabled).toBe(true)
    expect(document.body.textContent).toContain('No se puede eliminar: tiene 3 egresos.')
  })

  it('sin uso: elimina y vuelve al listado', async () => {
    servicio.usoMaestro.mockResolvedValue(uso('subcategoria'))
    servicio.eliminarMaestro.mockResolvedValue(undefined)
    const { router } = await abrirMaestro('/maestros/categorias/1', ['maestros'])
    await clic('Eliminar')
    await clic('Sí, eliminar')
    expect(servicio.eliminarMaestro).toHaveBeenCalledWith('subcategoria', 1)
    expect(router.currentRoute.value.name).toBe('categorias')
  })
})

describe('Proveedores: eliminar', () => {
  it('migrado: Eliminar deshabilitado con la explicación', async () => {
    servicio.usoMaestro.mockResolvedValue(uso('proveedor', { migrado: true, eliminable: false, motivo: 'MAESTRO_MIGRADO' }))
    await abrirMaestro('/maestros/proveedores/4', ['maestros'])
    expect(boton('Eliminar')?.disabled).toBe(true)
    expect(document.body.textContent).toContain('Registro migrado de QuickBooks: no se elimina.')
  })

  it('sin uso: elimina y vuelve al listado', async () => {
    servicio.usoMaestro.mockResolvedValue(uso('proveedor'))
    servicio.eliminarMaestro.mockResolvedValue(undefined)
    const { router } = await abrirMaestro('/maestros/proveedores/2', ['maestros'])
    await clic('Eliminar')
    await clic('Sí, eliminar')
    expect(servicio.eliminarMaestro).toHaveBeenCalledWith('proveedor', 2)
    expect(router.currentRoute.value.name).toBe('proveedores')
  })

  it('sin el rol de maestros no hay zona de eliminar', async () => {
    await abrirMaestro('/maestros/proveedores/2', ['analista'])
    expect(boton('Eliminar')).toBeUndefined()
    expect(servicio.usoMaestro).not.toHaveBeenCalled()
  })
})
