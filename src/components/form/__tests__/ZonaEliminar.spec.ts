import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { configurarUsuario, loginCorrecto, reiniciarSupabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import type { UsoMaestro } from '@/dominio/usoMaestro'
import { useSesionStore } from '@/stores/sesion'
import ZonaEliminar from '../ZonaEliminar.vue'

const servicio = vi.hoisted(() => ({ usoMaestro: vi.fn(), eliminarMaestro: vi.fn() }))
vi.mock('@/servicios/eliminarMaestro', () => servicio)
vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

const libre: UsoMaestro = {
  tipo: 'cliente', clave: '5', codigo: 'C005', nombre: 'Acme', migrado: false,
  referencias: {}, total: 0, eliminable: true, motivo: null,
}
const enUso: UsoMaestro = {
  ...libre, referencias: { facturas: 2, tickets: 1 }, total: 3, eliminable: false, motivo: 'MAESTRO_EN_USO',
}

let w: VueWrapper | null = null

async function montar(roles: string[], uso: UsoMaestro, props: Record<string, unknown> = {}) {
  loginCorrecto()
  configurarUsuario({ roles })
  await useSesionStore().ingresar('a@b.c', 'x')
  servicio.usoMaestro.mockResolvedValue(uso)
  w = mount(ZonaEliminar, { props: { tipo: 'cliente', clave: 5, nombre: 'Acme', ...props } })
  await flushPromises()
  return w
}
const boton = (texto: string) => w!.findAll('button').find((b) => b.text() === texto)

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  servicio.usoMaestro.mockReset()
  servicio.eliminarMaestro.mockReset()
})
afterEach(() => { w?.unmount(); w = null })

describe('ZonaEliminar', () => {
  it('sin el rol de maestros no se muestra ni consulta el uso', async () => {
    await montar(['analista', 'aprobador'], libre)
    expect(w!.find('section').exists()).toBe(false)
    expect(servicio.usoMaestro).not.toHaveBeenCalled()
  })

  it('sin clave (registro nuevo) no se muestra', async () => {
    await montar(['maestros'], libre, { clave: null })
    expect(w!.find('section').exists()).toBe(false)
  })

  it('en uso: botón deshabilitado, explicación con conteo y acción equivalente enlazada por aria-describedby', async () => {
    await montar(['maestros'], enUso)
    const eliminar = boton('Eliminar')!
    expect(eliminar.attributes('disabled')).toBeDefined()
    const nota = w!.find(`#${eliminar.attributes('aria-describedby')}`)
    expect(nota.text()).toBe('No se puede eliminar: tiene 2 facturas y 1 ticket. Márcalo Inactivo para que no se use más.')
  })

  it('sin uso: pide confirmación, cancelar vuelve atrás y confirmar elimina y emite eliminado', async () => {
    servicio.eliminarMaestro.mockResolvedValue(undefined)
    await montar(['maestros'], libre)
    await boton('Eliminar')!.trigger('click')
    expect(w!.text()).toContain('¿Eliminar Acme? No se puede deshacer.')
    await boton('Cancelar')!.trigger('click')
    expect(boton('Eliminar')).toBeDefined()
    expect(servicio.eliminarMaestro).not.toHaveBeenCalled()

    await boton('Eliminar')!.trigger('click')
    await boton('Sí, eliminar')!.trigger('click')
    await flushPromises()
    expect(servicio.eliminarMaestro).toHaveBeenCalledWith('cliente', 5)
    expect(w!.emitted('eliminado')).toHaveLength(1)
  })

  it('si la base rechaza, muestra el error en una alerta y no emite', async () => {
    servicio.eliminarMaestro.mockRejectedValue({ code: 'P0001', message: 'MAESTRO_EN_USO', details: 'referencia_nueva' })
    await montar(['maestros'], libre)
    servicio.usoMaestro.mockResolvedValue(enUso)
    await boton('Eliminar')!.trigger('click')
    await boton('Sí, eliminar')!.trigger('click')
    await flushPromises()
    expect(w!.find('[role="alert"]').text()).toBe('No se puede eliminar: acaba de usarse en otro registro. Recarga.')
    expect(w!.emitted('eliminado')).toBeUndefined()
  })
})
