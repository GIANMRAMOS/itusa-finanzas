/**
 * Flujo de egresos por cada uno de los cinco roles (X9): qué ve y qué puede accionar cada rol en el listado y en el detalle.
 * La expectativa sale de la matriz del SQL (egreso.* = finanzas y admin) escrita a mano, y se contrasta con permisos.ts
 * para que botones, matriz y base no se desalineen. Complementa EgresoDetallePanel.spec.ts, que solo ejercita finanzas,
 * gerencia y operaciones.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { llamadas, clic, avisoActual } from '@/__tests__/apoyo/interaccion'
import { abrirEgresos, datosDeEgresos, desmontar, textosDeAcciones } from '@/__tests__/apoyo/montarEgresos'
import { reiniciarSupabaseFalso, responderRpc } from '@/__tests__/apoyo/supabaseFalso'
import { ROLES, type Rol } from '@/dominio/roles'
import { puede } from '@/dominio/permisos'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeEgresos()
})
afterEach(desmontar)

const ESCRIBEN: Rol[] = ['finanzas', 'admin']
const SOLO_LECTURA: Rol[] = ['operaciones', 'gerencia']
const ACCIONES = ['Aprobar', 'Rechazar', 'Eliminar egreso', 'Anular egreso', 'Vincular a contrato o proyecto', 'Cambiar vínculo', 'Quitar vínculo']
const visibles = (): string[] => textosDeAcciones().filter((t) => ACCIONES.includes(t))

describe('egresos: la matriz de permisos coincide con lo que exige el SQL', () => {
  it.each(['egreso.registrar', 'egreso.aprobar', 'egreso.eliminar', 'egreso.anular', 'egreso.vincular'] as const)(
    '%s lo puede finanzas o admin y ningún otro rol',
    (accion) => {
      for (const rol of ROLES) expect(puede([rol], accion), `${rol} / ${accion}`).toBe(ESCRIBEN.includes(rol))
    },
  )
})

describe('egresos: listado', () => {
  it.each(ESCRIBEN)('%s ve «Registrar egreso»', async (rol) => {
    await abrirEgresos('/egresos', [rol])
    expect(textosDeAcciones()).toContain('Registrar egreso')
  })

  it.each(SOLO_LECTURA)('%s ve el listado pero no «Registrar egreso»', async (rol) => {
    const { router } = await abrirEgresos('/egresos', [rol])
    expect(router.currentRoute.value.name).toBe('egresos')
    expect(textosDeAcciones()).not.toContain('Registrar egreso')
  })

  it('consulta no entra a Egresos: la guardia lo manda a sin-permiso y no hay botones de acción', async () => {
    const { router } = await abrirEgresos('/egresos', ['consulta'])
    expect(router.currentRoute.value.name).toBe('sin-permiso')
    expect(textosDeAcciones()).not.toContain('Registrar egreso')
    expect(visibles()).toEqual([])
  })

  it.each(SOLO_LECTURA)('%s no abre el formulario /egresos/nuevo', async (rol) => {
    const { router } = await abrirEgresos('/egresos/nuevo', [rol])
    expect(router.currentRoute.value.name).toBe('sin-permiso')
  })
})

describe('egresos: detalle de un pendiente (E-00002) por rol', () => {
  it.each(ESCRIBEN)('%s puede aprobar, rechazar y eliminar', async (rol) => {
    await abrirEgresos('/egresos/2', [rol])
    expect(visibles()).toEqual(expect.arrayContaining(['Aprobar', 'Rechazar', 'Eliminar egreso']))
  })

  it.each(SOLO_LECTURA)('%s ve el detalle sin ninguna acción', async (rol) => {
    await abrirEgresos('/egresos/2', [rol])
    expect(document.body.textContent).toContain('Pax8')
    expect(visibles()).toEqual([])
  })

  it('consulta no ve el detalle: sin-permiso y sin acciones', async () => {
    const { router } = await abrirEgresos('/egresos/2', ['consulta'])
    expect(router.currentRoute.value.name).toBe('sin-permiso')
    expect(visibles()).toEqual([])
  })

  it('admin aprueba: llama a la RPC con el id y avisa', async () => {
    responderRpc('aprobar_egreso', null)
    await abrirEgresos('/egresos/2', ['admin'])
    await clic('Aprobar')
    expect(llamadas('aprobar_egreso')[0]?.[1]).toEqual({ p_id: 2 })
    expect(avisoActual()).toBe('Egreso aprobado: ya afecta el resultado.')
  })

  it('el servidor responde SIN_PERMISO (rol cambiado en otra sesión): el panel muestra el error y no avisa éxito', async () => {
    responderRpc('aprobar_egreso', null, { code: 'P0001', message: 'SIN_PERMISO' })
    await abrirEgresos('/egresos/2', ['finanzas'])
    await clic('Aprobar')
    expect(document.querySelector('.itu-note--error')).not.toBeNull()
    expect(avisoActual()).toBe('')
  })
})

describe('egresos: detalle de un aprobado (E-00001) por rol', () => {
  it.each(ESCRIBEN)('%s puede anular y cambiar el vínculo; no aprobar ni rechazar', async (rol) => {
    await abrirEgresos('/egresos/1', [rol])
    const v = visibles()
    expect(v).toEqual(expect.arrayContaining(['Anular egreso', 'Cambiar vínculo']))
    expect(v).not.toContain('Aprobar')
    expect(v).not.toContain('Rechazar')
  })

  it.each(SOLO_LECTURA)('%s no ve acciones sobre un aprobado', async (rol) => {
    await abrirEgresos('/egresos/1', [rol])
    expect(visibles()).toEqual([])
  })

  it('un usuario con consulta + finanzas obtiene la unión de permisos', async () => {
    await abrirEgresos('/egresos/1', ['consulta', 'finanzas'])
    expect(visibles()).toContain('Anular egreso')
  })
})
