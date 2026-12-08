/**
 * Eliminar un egreso pendiente y anular uno aprobado (HU-02.6): bordes del motivo, errores del servidor con
 * su texto traducido, cancelaciones, permisos por rol y estados sin acciones (Esc. 1 a 7).
 * Complementa EgresoDetallePanel.spec.ts (camino feliz y matriz mínima de roles).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { avisoActual, boton, clic, el, escribir, llamadas, panel } from '@/__tests__/apoyo/interaccion'
import { abrirEgresos, datosDeEgresos, desmontar, EGRESOS, textosDeAcciones } from '@/__tests__/apoyo/montarEgresos'
import { reiniciarSupabaseFalso, responderRpc, responderTabla } from '@/__tests__/apoyo/supabaseFalso'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeEgresos()
})
afterEach(desmontar)

const TODAS = ['Aprobar', 'Rechazar', 'Eliminar egreso', 'Anular egreso', 'Vincular a factura', 'Cambiar vínculo', 'Quitar vínculo']
const accionesVisibles = (): string[] => textosDeAcciones().filter((t) => TODAS.includes(t))
const errorVisible = (): string => el('.itu-note--error').textContent ?? ''

describe('Anular: motivo (HU-02.6 Esc. 3)', () => {
  it('4 caracteres deshabilitan "Confirmar anulación" y 5 lo habilitan', async () => {
    await abrirEgresos('/egresos/1', ['aprobador'])
    await clic('Anular egreso')
    await escribir('#egr-motivo-anular', 'abcd')
    expect(boton('Confirmar anulación')?.disabled).toBe(true)
    expect(panel()).toContain('Mínimo 5 caracteres')
    await escribir('#egr-motivo-anular', 'abcde')
    expect(boton('Confirmar anulación')?.disabled).toBe(false)
  })

  it('los espacios no cuentan y el motivo viaja sin los de los extremos', async () => {
    responderRpc('anular_egreso', null)
    await abrirEgresos('/egresos/1', ['aprobador'])
    await clic('Anular egreso')
    await escribir('#egr-motivo-anular', '  ab  ')
    expect(boton('Confirmar anulación')?.disabled).toBe(true)
    await escribir('#egr-motivo-anular', '     ')
    expect(boton('Confirmar anulación')?.disabled).toBe(true)
    await escribir('#egr-motivo-anular', '   Cargado al proveedor equivocado  ')
    await clic('Confirmar anulación')
    expect(llamadas('anular_egreso')[0]?.[1]).toEqual({ p_id: 1, p_motivo: 'Cargado al proveedor equivocado' })
  })

  it('un motivo corto no llama a la RPC aunque se fuerce el clic', async () => {
    await abrirEgresos('/egresos/1', ['aprobador'])
    await clic('Anular egreso')
    await escribir('#egr-motivo-anular', 'no')
    boton('Confirmar anulación')?.click()
    expect(llamadas('anular_egreso')).toHaveLength(0)
  })

  it('Cancelar cierra la sección de anulación sin llamar a la RPC', async () => {
    await abrirEgresos('/egresos/1', ['aprobador'])
    await clic('Anular egreso')
    await escribir('#egr-motivo-anular', 'Registrado dos veces')
    await clic('Cancelar')
    expect(panel()).not.toContain('Confirmar anulación')
    expect(llamadas('anular_egreso')).toHaveLength(0)
    expect(boton('Anular egreso')).toBeDefined()
  })
})

describe('Anular: errores del servidor traducidos (CP-02.6.3 a CP-02.6.6)', () => {
  it.each([
    ['MOTIVO_CORTO', 'El motivo debe tener al menos 5 caracteres.'],
    ['EGRESO_NO_APROBADO', 'Solo se puede anular un egreso aprobado. Recarga la lista.'],
    ['EGRESO_DE_LOTE', 'Egreso de una carga: se corrige revirtiendo el lote.'],
    ['SIN_PERMISO', 'No tienes permiso para esta acción.'],
  ])('%s se muestra como «%s», el panel sigue abierto y no hay aviso', async (codigo, texto) => {
    responderRpc('anular_egreso', null, { code: 'P0001', message: codigo })
    const { router } = await abrirEgresos('/egresos/1', ['aprobador'])
    await clic('Anular egreso')
    await escribir('#egr-motivo-anular', 'Registrado dos veces')
    await clic('Confirmar anulación')
    expect(errorVisible()).toContain(texto)
    expect(router.currentRoute.value.name).toBe('egresos-detalle')
    expect(avisoActual()).toBe('')
  })

  it('MES_CERRADO con su detalle nombra el mes', async () => {
    responderRpc('anular_egreso', null, { code: 'P0001', message: 'MES_CERRADO', details: 'egresos: el mes 2026-09 está cerrado.' })
    await abrirEgresos('/egresos/1', ['aprobador'])
    await clic('Anular egreso')
    await escribir('#egr-motivo-anular', 'Registrado dos veces')
    await clic('Confirmar anulación')
    expect(errorVisible()).toContain('Sep 2026')
    expect(errorVisible()).toContain('cerrado')
  })

  it('un fallo de red muestra el mensaje de conexión', async () => {
    responderRpc('anular_egreso', null, { message: 'Failed to fetch' })
    await abrirEgresos('/egresos/1', ['aprobador'])
    await clic('Anular egreso')
    await escribir('#egr-motivo-anular', 'Registrado dos veces')
    await clic('Confirmar anulación')
    expect(errorVisible()).toContain('No se pudo conectar con el servidor. Revisa tu conexión.')
  })
})

describe('Eliminar: confirmación y errores (CP-02.6.1, CP-02.6.4 a CP-02.6.6)', () => {
  it('Cancelar la confirmación no llama a la RPC y vuelve a mostrar el botón', async () => {
    await abrirEgresos('/egresos/2', ['analista'])
    await clic('Eliminar egreso')
    expect(panel()).toContain('¿Eliminar el egreso E-00002?')
    await clic('Cancelar')
    expect(llamadas('eliminar_egreso')).toHaveLength(0)
    expect(panel()).not.toContain('Sí, eliminar')
    expect(boton('Eliminar egreso')).toBeDefined()
  })

  it.each([
    ['EGRESO_NO_PENDIENTE', 'El egreso ya no está pendiente. Recarga la lista.'],
    ['EGRESO_DE_LOTE', 'Egreso de una carga: se corrige revirtiendo el lote.'],
    ['SIN_PERMISO', 'No tienes permiso para esta acción.'],
  ])('%s se muestra como «%s», el panel sigue abierto y no hay aviso', async (codigo, texto) => {
    responderRpc('eliminar_egreso', null, { code: 'P0001', message: codigo })
    const { router } = await abrirEgresos('/egresos/2', ['analista'])
    await clic('Eliminar egreso')
    await clic('Sí, eliminar')
    expect(errorVisible()).toContain(texto)
    expect(router.currentRoute.value.name).toBe('egresos-detalle')
    expect(avisoActual()).toBe('')
  })

  it('un permiso denegado por la base (42501) se muestra en español', async () => {
    responderRpc('eliminar_egreso', null, { code: '42501', message: 'permission denied for table egresos' })
    await abrirEgresos('/egresos/2', ['analista'])
    await clic('Eliminar egreso')
    await clic('Sí, eliminar')
    expect(errorVisible()).not.toMatch(/permission denied/i)
    expect(errorVisible().length).toBeGreaterThan(0)
  })

  it('Esc. 1: tras eliminar, el egreso desaparece del listado y se avisa con su código', async () => {
    responderRpc('eliminar_egreso', null)
    await abrirEgresos('/egresos/2', ['analista'])
    expect(document.body.textContent).toContain('Pax8')
    responderTabla('v_egresos_listado', EGRESOS.filter((e) => e.id !== 2))
    await clic('Eliminar egreso')
    await clic('Sí, eliminar')
    expect(avisoActual()).toBe('Egreso E-00002 eliminado.')
    expect(document.body.textContent).not.toContain('Pax8')
  })

  it('Esc. 2: tras anular, el egreso queda como Anulado en el listado y se avisa con su código', async () => {
    responderRpc('anular_egreso', null)
    await abrirEgresos('/egresos/1', ['aprobador'])
    responderTabla(
      'v_egresos_listado',
      EGRESOS.map((e) =>
        e.id === 1
          ? { ...e, estado: 'anulado', motivo_anulacion: 'Registrado dos veces', anulado_por_nombre: 'Rosa Díaz', vinculo: null, factura_linea_id: null }
          : e,
      ),
    )
    await clic('Anular egreso')
    await escribir('#egr-motivo-anular', 'Registrado dos veces')
    await clic('Confirmar anulación')
    expect(avisoActual()).toBe('Egreso E-00001 anulado: ya no afecta el resultado.')
    expect(document.body.textContent).toContain('Anulado')
  })
})

describe('Permisos por rol y estados sin acciones (Esc. 4 a 7)', () => {
  it('quien tiene analista y aprobador ve «Eliminar egreso» en un pendiente y «Anular egreso» en un aprobado', async () => {
    await abrirEgresos('/egresos/2', ['analista', 'aprobador'])
    expect(accionesVisibles()).toContain('Eliminar egreso')
    expect(accionesVisibles()).not.toContain('Anular egreso')
    desmontar()
    setActivePinia(createPinia())
    await abrirEgresos('/egresos/1', ['analista', 'aprobador'])
    expect(accionesVisibles()).toContain('Anular egreso')
    expect(accionesVisibles()).not.toContain('Eliminar egreso')
  })

  it.each(['gerencia', 'cierre', 'maestros', 'admin'])('el rol %s no ve eliminar ni anular en un pendiente ni en un aprobado', async (rol) => {
    for (const id of [1, 2]) {
      setActivePinia(createPinia())
      await abrirEgresos(`/egresos/${id}`, [rol])
      expect(accionesVisibles(), `${rol} E-0000${id}`).toEqual([])
      desmontar()
    }
  })

  it('un aprobado aprobado en automático (sin aprobador) lo anula el aprobador (D42)', async () => {
    await abrirEgresos('/egresos/1', ['aprobador'])
    expect(EGRESOS.find((e) => e.id === 1)?.aprobado_por).toBeNull()
    expect(accionesVisibles()).toContain('Anular egreso')
  })

  it('un anulado no ofrece ninguna acción ni con todos los roles de acción (Esc. 7)', async () => {
    await abrirEgresos('/egresos/9', ['analista', 'aprobador'])
    expect(accionesVisibles()).toEqual([])
  })

  it('un rechazado, un histórico y un egreso de carga no ofrecen aprobar/eliminar/anular según su estado (Esc. 5)', async () => {
    // 3 rechazado, 6 histórico pendiente, 7 carga aprobado (sin anular)
    const esperado: Record<number, string[]> = { 3: [], 6: [], 7: [] }
    for (const [id, acciones] of Object.entries(esperado)) {
      setActivePinia(createPinia())
      await abrirEgresos(`/egresos/${id}`, ['analista', 'aprobador'])
      expect(accionesVisibles().filter((t) => t === 'Eliminar egreso' || t === 'Anular egreso'), `E-${id}`).toEqual(acciones)
      desmontar()
    }
  })

  it('un egreso de mes cerrado muestra la alerta y no ofrece eliminar ni anular (Esc. 4)', async () => {
    await abrirEgresos('/egresos/5', ['analista', 'aprobador'])
    expect(panel()).toContain('Sep 2026 está cerrado: este egreso no se puede aprobar, rechazar, eliminar ni anular.')
    expect(accionesVisibles()).not.toContain('Eliminar egreso')
    expect(accionesVisibles()).not.toContain('Anular egreso')
  })
})
