/**
 * Eliminar y desactivar maestros comerciales (HU-05.7): cliente, contrato, proyecto y servicio, con las vistas
 * reales, el router real y Supabase falso. Cubre CP-05.7.1, 05.7.3, 05.7.4, 05.7.6 y 05.7.7.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { reiniciarSupabaseFalso, responderRpc, responderTabla, supabaseFalso, ultimaEscritura } from '@/__tests__/apoyo/supabaseFalso'
import { abrirMaestro, datosDeMaestros, desmontarMaestro, SERVICIOS, textosDeAcciones } from '@/__tests__/apoyo/montarMaestros'
import { useAvisosStore } from '@/stores/avisos'
import type { UsoMaestro } from '@/dominio/usoMaestro'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeMaestros()
})
afterEach(desmontarMaestro)

const uso = (parcial: Partial<UsoMaestro>): UsoMaestro => ({
  tipo: 'cliente',
  clave: '1',
  codigo: 'X',
  nombre: 'X',
  migrado: false,
  referencias: {},
  total: 0,
  eliminable: true,
  motivo: null,
  ...parcial,
})

const boton = (texto: string): HTMLButtonElement | undefined =>
  Array.from(document.body.querySelectorAll('button')).find((b) => (b.textContent ?? '').trim() === texto)
const clic = async (texto: string) => {
  const b = boton(texto)
  if (!b) throw new Error(`No hay botón "${texto}"`)
  await new DOMWrapper(b).trigger('click')
  await flushPromises()
}

describe('cliente: eliminar desde su ficha (CP-05.7.1, 05.7.3)', () => {
  it('en uso: "Eliminar" queda deshabilitado con la explicación y la acción equivalente', async () => {
    responderRpc('uso_maestro', uso({ referencias: { facturas: 2, tickets: 1 }, total: 3, eliminable: false, motivo: 'MAESTRO_EN_USO' }))
    await abrirMaestro('/maestros/clientes/1', ['maestros'])
    expect(boton('Eliminar')?.disabled).toBe(true)
    expect(document.body.textContent).toContain('No se puede eliminar: tiene 2 facturas y 1 ticket.')
    expect(document.body.textContent).toContain('Márcalo Inactivo')
  })

  it('sin uso: confirma, elimina, recarga el listado y vuelve a él', async () => {
    responderRpc('eliminar_maestro', null)
    const { router } = await abrirMaestro('/maestros/clientes/3', ['maestros'])
    await clic('Eliminar')
    await clic('Sí, eliminar')
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('eliminar_maestro', { p_tipo: 'cliente', p_clave: '3' })
    expect(router.currentRoute.value.name).toBe('clientes')
    expect(useAvisosStore().texto).toBe('Cliente eliminado.')
  })
})

describe('servicio: eliminar y desactivar (CP-05.7.1, 05.7.6)', () => {
  it('sin uso: elimina por código, avisa y vuelve al listado', async () => {
    responderRpc('uso_maestro', uso({ tipo: 'servicio', clave: 'NC:CB:LA' }))
    responderRpc('eliminar_maestro', null)
    const { router } = await abrirMaestro('/maestros/servicios/NC:CB:LA', ['maestros'])
    await clic('Eliminar')
    await clic('Sí, eliminar')
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('eliminar_maestro', { p_tipo: 'servicio', p_clave: 'NC:CB:LA' })
    expect(router.currentRoute.value.name).toBe('servicios')
    expect(useAvisosStore().texto).toBe('Servicio eliminado.')
  })

  it('el campo Estado guarda activo = false al desactivar', async () => {
    await abrirMaestro('/maestros/servicios/NC:CB:LA', ['maestros'])
    const estado = document.body.querySelector<HTMLSelectElement>('#srv-estado')!
    expect(estado.value).toBe('activo')
    await new DOMWrapper(estado).setValue('inactivo')
    await clic('Guardar')
    expect(ultimaEscritura('servicios')?.payload).toMatchObject({ activo: false })
  })

  it('un servicio nuevo no muestra Estado ni Eliminar', async () => {
    await abrirMaestro('/maestros/servicios/nuevo', ['maestros'])
    expect(document.body.querySelector('#srv-estado')).toBeNull()
    expect(boton('Eliminar')).toBeUndefined()
  })

  it('el listado muestra la columna Estado y el chip Inactivos filtra', async () => {
    responderTabla('servicios', [SERVICIOS[0], { ...SERVICIOS[1], activo: false }])
    const { w } = await abrirMaestro('/maestros/servicios', ['maestros'])
    expect(w.text()).toContain('inactivo')
    await w.findAll('.itu-chip').find((c) => c.text() === 'Inactivos')!.trigger('click')
    const filas = w.findAll('tbody tr').map((f) => f.text())
    expect(filas).toHaveLength(1)
    expect(filas[0]).toContain('NC:CB:LA')
  })
})

describe('contrato: eliminar y selector de servicios (CP-05.7.3, 05.7.4)', () => {
  it('migrado: "Eliminar" deshabilitado con la explicación de migrado', async () => {
    responderRpc('uso_maestro', uso({ tipo: 'contrato', migrado: true, eliminable: false, motivo: 'MAESTRO_MIGRADO' }))
    await abrirMaestro('/maestros/contratos/1', ['maestros'])
    expect(boton('Eliminar')?.disabled).toBe(true)
    expect(document.body.textContent).toContain('Registro migrado de QuickBooks: no se elimina.')
  })

  it('el selector de servicio ofrece solo activos, más el actual marcado como inactivo', async () => {
    responderTabla('servicios', [SERVICIOS[0], { ...SERVICIOS[1], activo: false }])
    await abrirMaestro('/maestros/contratos/nuevo', ['maestros'])
    const textos = (): string[] =>
      Array.from(document.body.querySelectorAll('#ctr-servicio option')).map((o) => o.textContent ?? '')
    expect(textos()).toEqual(['Elige un servicio', 'MI:HD:LA · Mesa de ayuda'])
    desmontarMaestro()
    setActivePinia(createPinia())
    responderTabla('servicios', [{ ...SERVICIOS[0], activo: false }, SERVICIOS[1]])
    await abrirMaestro('/maestros/contratos/1', ['maestros'])
    expect(textos()).toContain('MI:HD:LA · Mesa de ayuda (inactivo)')
  })
})

describe('proyecto: eliminar desde su ficha (CP-05.7.1)', () => {
  it('sin uso: elimina y vuelve al listado', async () => {
    responderRpc('eliminar_maestro', null)
    const { router } = await abrirMaestro('/maestros/proyectos/1', ['maestros'])
    await clic('Eliminar')
    await clic('Sí, eliminar')
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('eliminar_maestro', { p_tipo: 'proyecto', p_clave: '1' })
    expect(router.currentRoute.value.name).toBe('proyectos')
  })
})

describe('sin permiso (CP-05.7.7)', () => {
  it.each([
    ['clientes', '/maestros/clientes/1'],
    ['servicios', '/maestros/servicios/NC:CB:LA'],
    ['contratos', '/maestros/contratos/1'],
    ['proyectos', '/maestros/proyectos/1'],
  ])('%s: analista no ve "Eliminar" ni consulta el uso', async (_n, ruta) => {
    await abrirMaestro(ruta, ['analista'])
    expect(textosDeAcciones()).not.toContain('Eliminar')
    expect(supabaseFalso.rpc).not.toHaveBeenCalledWith('uso_maestro', expect.anything())
  })
})
