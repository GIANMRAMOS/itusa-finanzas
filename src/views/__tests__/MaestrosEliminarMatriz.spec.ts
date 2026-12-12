/**
 * HU-05.7 en los 7 paneles de maestros, con la misma tabla de casos: en uso (con su acción equivalente),
 * migrado (D39), carrera al confirmar (Esc. 7), roles sin permiso (Esc. 6) y Estado
 * de solo lectura sin el rol de maestros. Vistas reales, router real y Supabase falso; el servicio de
 * eliminación se simula para fijar lo que responde la base.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { boton, clic } from '@/__tests__/apoyo/interaccion'
import { abrirMaestro, datosDeMaestros, desmontarMaestro } from '@/__tests__/apoyo/montarMaestros'
import { reiniciarSupabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import { useAvisosStore } from '@/stores/avisos'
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

// tipo, ruta de la ficha, nombre de la ruta del listado, fragmento de la acción equivalente
const alertas = (): string => Array.from(document.body.querySelectorAll('[role="alert"]')).map((a) => a.textContent ?? '').join(' | ')

const PANELES: Array<[TipoMaestro, string, string, string]> = [
  ['cliente', '/maestros/clientes/1', 'clientes', 'Márcalo Inactivo'],
  ['contrato', '/maestros/contratos/1', 'contratos', 'Fija su fecha de fin'],
  ['proyecto', '/maestros/proyectos/1', 'proyectos', 'Ciérralo o suspéndelo'],
  ['servicio', '/maestros/servicios/NC:CB:LA', 'servicios', 'Desactívalo'],
  ['tecnico', '/maestros/personal/1', 'personal', 'Desactívalo'],
  ['subcategoria', '/maestros/categorias/1', 'categorias', 'Desactívala'],
  ['proveedor', '/maestros/proveedores/2', 'proveedores', 'Desactívalo'],
]

describe('los 7 paneles: en uso (CP-05.7.3)', () => {
  it.each(PANELES)('%s: «Eliminar» deshabilitado con el conteo y «%s»', async (tipo, ruta, _l, accion) => {
    servicio.usoMaestro.mockResolvedValue(
      uso(tipo, { referencias: { facturas: 2, tickets: 1 }, total: 3, eliminable: false, motivo: 'MAESTRO_EN_USO' }),
    )
    await abrirMaestro(ruta, ['admin'])
    expect(boton('Eliminar')?.disabled).toBe(true)
    expect(document.body.textContent).toContain('No se puede eliminar: tiene 2 facturas y 1 ticket.')
    expect(document.body.textContent).toContain(accion)
    boton('Eliminar')?.click()
    expect(servicio.eliminarMaestro).not.toHaveBeenCalled()
  })
})

describe('los 7 paneles: migrado (CP-05.7.4, D39)', () => {
  it.each(PANELES)('%s: «Eliminar» deshabilitado con la explicación de QuickBooks', async (tipo, ruta) => {
    servicio.usoMaestro.mockResolvedValue(uso(tipo, { migrado: true, eliminable: false, motivo: 'MAESTRO_MIGRADO' }))
    await abrirMaestro(ruta, ['admin'])
    expect(boton('Eliminar')?.disabled).toBe(true)
    expect(document.body.textContent).toContain('Registro migrado de QuickBooks: no se elimina. Puedes desactivarlo.')
  })
})

describe('los 7 paneles: sin uso y carrera (CP-05.7.1, Esc. 7)', () => {
  it.each(PANELES)('%s: sin uso, al confirmar elimina, avisa y vuelve al listado', async (tipo, ruta, listado) => {
    servicio.usoMaestro.mockResolvedValue(uso(tipo))
    servicio.eliminarMaestro.mockResolvedValue(undefined)
    const { router } = await abrirMaestro(ruta, ['admin'])
    await clic('Eliminar')
    await clic('Sí, eliminar')
    expect(servicio.eliminarMaestro).toHaveBeenCalledTimes(1)
    expect(servicio.eliminarMaestro.mock.calls[0]?.[0]).toBe(tipo)
    expect(router.currentRoute.value.name).toBe(listado)
    expect(useAvisosStore().texto).toMatch(/eliminad[oa]\.$/)
  })

  it.each(PANELES)('%s: si lo usaron antes de confirmar, muestra el error, sigue en la ficha y queda bloqueado', async (tipo, ruta) => {
    servicio.usoMaestro.mockResolvedValueOnce(uso(tipo))
    servicio.eliminarMaestro.mockRejectedValue({ code: 'P0001', message: 'MAESTRO_EN_USO', details: 'referencia_nueva' })
    const { router } = await abrirMaestro(ruta, ['admin'])
    servicio.usoMaestro.mockResolvedValue(uso(tipo, { referencias: { tickets: 1 }, total: 1, eliminable: false, motivo: 'MAESTRO_EN_USO' }))
    const rutaAntes = router.currentRoute.value.fullPath
    await clic('Eliminar')
    await clic('Sí, eliminar')
    expect(alertas()).toContain('No se puede eliminar: acaba de usarse en otro registro. Recarga.')
    expect(router.currentRoute.value.fullPath).toBe(rutaAntes)
    expect(useAvisosStore().texto ?? '').toBe('')
    expect(boton('Eliminar')?.disabled).toBe(true)
  })

  it.each([
    ['MAESTRO_NO_EXISTE', 'El registro ya no existe. Recarga la lista.'],
    ['MAESTRO_MIGRADO', 'Registro migrado de QuickBooks: no se elimina. Puedes desactivarlo.'],
    ['SIN_PERMISO', 'No tienes permiso para esta acción.'],
  ])('un rechazo %s de la base se muestra traducido', async (codigo, texto) => {
    servicio.usoMaestro.mockResolvedValue(uso('servicio'))
    servicio.eliminarMaestro.mockRejectedValue({ code: 'P0001', message: codigo })
    await abrirMaestro('/maestros/servicios/NC:CB:LA', ['admin'])
    await clic('Eliminar')
    await clic('Sí, eliminar')
    expect(alertas()).toContain(texto)
  })
})

describe('sin el rol que elimina (CP-05.7.7, Esc. 6)', () => {
  // Contratos y proyectos también los elimina operaciones; el resto, solo admin.
  const rolesSinPermiso = (tipo: TipoMaestro): string[] =>
    tipo === 'contrato' || tipo === 'proyecto' ? ['finanzas', 'gerencia'] : ['finanzas', 'operaciones', 'gerencia']
  it.each(PANELES.flatMap(([tipo, ruta]) => rolesSinPermiso(tipo).map((rol) => [rol, tipo, ruta] as const)))(
    '%s no ve «Eliminar» en %s ni consulta su uso',
    async (rol, _tipo, ruta) => {
      servicio.usoMaestro.mockResolvedValue(uso('cliente'))
      await abrirMaestro(ruta, [rol])
      expect(boton('Eliminar')).toBeUndefined()
      expect(document.body.textContent).not.toContain('Eliminar registro')
      expect(servicio.usoMaestro).not.toHaveBeenCalled()
    },
  )

  it.each([
    ['servicio', '/maestros/servicios/NC:CB:LA', '#srv-estado', 'finanzas'],
    ['técnico', '/maestros/personal/1', '#tec-estado', 'gerencia'],
  ])('%s: sin el rol que edita el campo Estado no se puede cambiar', async (_n, ruta, selector, rol) => {
    await abrirMaestro(ruta, [rol])
    const estado = document.body.querySelector<HTMLSelectElement>(selector)
    expect(estado).not.toBeNull()
    expect(estado!.disabled).toBe(true)
  })
})
