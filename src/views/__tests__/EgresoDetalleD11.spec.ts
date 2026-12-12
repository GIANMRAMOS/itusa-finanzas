/**
 * Detalle de egreso: bordes del motivo de rechazo (HU-02.3 Esc. 2 y 3), corrección del vínculo en un mes
 * cerrado (D11, HU-02.4) y qué ve cada rol según el estado y el origen del egreso.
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

const ACCIONES = ['Aprobar', 'Rechazar', 'Vincular a contrato o proyecto', 'Cambiar vínculo', 'Quitar vínculo']
const accionesVisibles = (): string[] => textosDeAcciones().filter((t) => ACCIONES.includes(t))
const MENSAJE_CERRADO = 'Sep 2026 está cerrado: este egreso no se puede aprobar, rechazar, eliminar ni anular.'

/** Egreso 5 (Insight, Sep 2026 cerrado) con o sin vínculo. */
const cerradoConVinculo = (): void =>
  responderTabla('v_egresos_listado', EGRESOS.map((e) => (e.id === 5 ? { ...e, vinculo: 'CTR-007', directo_sin_vinculo: false } : e)))

describe('Motivo del rechazo: bordes (CP-02.3.2 y CP-02.3.3)', () => {
  it('4 caracteres deshabilitan "Confirmar rechazo" y 5 lo habilitan', async () => {
    await abrirEgresos('/egresos/2', ['finanzas'])
    await clic('Rechazar')
    await escribir('#egr-motivo', 'abcd')
    expect(boton('Confirmar rechazo')?.disabled).toBe(true)
    expect(panel()).toContain('Mínimo 5 caracteres')
    await escribir('#egr-motivo', 'abcde')
    expect(boton('Confirmar rechazo')?.disabled).toBe(false)
    expect(panel()).not.toContain('Mínimo 5 caracteres')
  })

  it('los espacios no cuentan: "  ab  " y "     " siguen deshabilitados', async () => {
    await abrirEgresos('/egresos/2', ['finanzas'])
    await clic('Rechazar')
    await escribir('#egr-motivo', '  ab  ')
    expect(boton('Confirmar rechazo')?.disabled).toBe(true)
    await escribir('#egr-motivo', '       ')
    expect(boton('Confirmar rechazo')?.disabled).toBe(true)
  })

  it('el motivo se envía sin los espacios de los extremos', async () => {
    responderRpc('rechazar_egreso', null)
    await abrirEgresos('/egresos/2', ['finanzas'])
    await clic('Rechazar')
    await escribir('#egr-motivo', '   Proveedor no autorizado  ')
    await clic('Confirmar rechazo')
    expect(llamadas('rechazar_egreso')[0]?.[1]).toEqual({ p_id: 2, p_motivo: 'Proveedor no autorizado' })
  })

  it('un motivo corto no llama a la RPC aunque se fuerce el clic', async () => {
    await abrirEgresos('/egresos/2', ['finanzas'])
    await clic('Rechazar')
    await escribir('#egr-motivo', 'no')
    boton('Confirmar rechazo')?.click()
    expect(llamadas('rechazar_egreso')).toHaveLength(0)
  })

  it('el error del servidor MOTIVO_CORTO se muestra traducido y el panel no se cierra', async () => {
    responderRpc('rechazar_egreso', null, { code: 'P0001', message: 'MOTIVO_CORTO' })
    const { router } = await abrirEgresos('/egresos/2', ['finanzas'])
    await clic('Rechazar')
    await escribir('#egr-motivo', 'motivo válido')
    await clic('Confirmar rechazo')
    expect(el('.itu-note--error').textContent).toContain('El motivo debe tener al menos 5 caracteres.')
    expect(router.currentRoute.value.name).toBe('egresos-detalle')
  })
})

describe('Aprobar: avisos y errores (CP-02.3.1 y CP-02.3.4)', () => {
  it('avisa "Egreso aprobado: ya afecta el resultado." y recarga el listado', async () => {
    responderRpc('aprobar_egreso', null)
    await abrirEgresos('/egresos/2', ['finanzas'])
    const lecturasAntes = (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso.from.mock.calls.filter((c) => c[0] === 'v_egresos_listado').length
    await clic('Aprobar')
    expect(avisoActual()).toBe('Egreso aprobado: ya afecta el resultado.')
    const lecturasDespues = (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso.from.mock.calls.filter((c) => c[0] === 'v_egresos_listado').length
    expect(lecturasDespues).toBeGreaterThan(lecturasAntes)
  })

  it('si el servidor responde MES_CERRADO con el mes, el error nombra el mes', async () => {
    responderRpc('aprobar_egreso', null, { code: 'P0001', message: 'MES_CERRADO', details: 'egresos: el mes 2026-12 está cerrado.' })
    await abrirEgresos('/egresos/2', ['finanzas'])
    await clic('Aprobar')
    expect(el('.itu-note--error').textContent).toContain('Dic 2026 está cerrado: no admite registros, cambios, anulaciones ni reversiones.')
  })

  it('un permiso denegado por el servidor (42501) se muestra en español', async () => {
    responderRpc('aprobar_egreso', null, { code: '42501', message: 'permission denied for function aprobar_egreso' })
    await abrirEgresos('/egresos/2', ['finanzas'])
    await clic('Aprobar')
    expect(el('.itu-note--error').textContent).toContain('No tienes permiso para esta acción.')
  })

  it('un fallo de red al aprobar muestra el mensaje de conexión', async () => {
    const { supabaseFalso } = await import('@/__tests__/apoyo/supabaseFalso')
    const original = supabaseFalso.rpc.getMockImplementation()
    supabaseFalso.rpc.mockImplementation((nombre: string, argumentos?: unknown) =>
      nombre === 'aprobar_egreso'
        ? Promise.reject(new TypeError('Failed to fetch'))
        : (original?.(nombre, argumentos) ?? Promise.reject(new Error(`Sin respuesta para ${nombre}`))),
    )
    try {
      await abrirEgresos('/egresos/2', ['finanzas'])
      await clic('Aprobar')
      expect(el('.itu-note--error').textContent).toContain('No se pudo conectar con el servidor. Revisa tu conexión.')
    } finally {
      // reiniciarSupabaseFalso solo limpia las llamadas: se devuelve la implementación original para no contaminar otras pruebas.
      if (original) supabaseFalso.rpc.mockImplementation(original)
    }
  })
})

describe('Mes cerrado: el vínculo se corrige, la aprobación no (D11, CP-02.3.4, CP-02.4.1 y CP-02.4.3)', () => {
  it('un rol de solo lectura ve la alerta de mes cerrado y ninguna acción', async () => {
    await abrirEgresos('/egresos/5', ['gerencia'])
    expect(panel()).toContain(MENSAJE_CERRADO)
    expect(accionesVisibles()).toEqual([])
  })

  it('un pendiente de mes cerrado tampoco se puede aprobar ni rechazar aunque el rol sea finanzas', async () => {
    responderTabla('v_egresos_listado', EGRESOS.map((e) => (e.id === 5 ? { ...e, estado: 'pendiente' } : e)))
    await abrirEgresos('/egresos/5', ['finanzas'])
    expect(accionesVisibles()).not.toContain('Aprobar')
    expect(accionesVisibles()).not.toContain('Rechazar')
    expect(llamadas('aprobar_egreso')).toHaveLength(0)
  })

  it('finanzas ve la alerta y "Vincular a contrato o proyecto" en un directo sin vínculo', async () => {
    await abrirEgresos('/egresos/5', ['finanzas'])
    expect(panel()).toContain(MENSAJE_CERRADO)
    expect(accionesVisibles()).toEqual(['Vincular a contrato o proyecto'])
  })

  it('vincula un egreso de un mes cerrado: envía la RPC con su id y avisa', async () => {
    responderRpc('vincular_egreso', null)
    const { router } = await abrirEgresos('/egresos/5', ['finanzas'])
    await clic('Vincular a contrato o proyecto')
    await escribir('#egr-det-cliente', '1')
    await escribir('#egr-det-referencia', 'PRY-1287')
    await clic('Guardar vínculo')
    expect(llamadas('vincular_egreso')[0]?.[1]).toEqual({
      p_id: 5,
      p_vinculo: { modo: 'referencia', cliente_id: 1, contrato_id: null, proyecto_id: 1 },
    })
    expect(avisoActual()).toBe('Vínculo actualizado.')
    expect(router.currentRoute.value.name).toBe('egresos')
  })

  it('cambia el vínculo de un egreso de un mes cerrado a otro proyecto', async () => {
    responderRpc('vincular_egreso', null)
    cerradoConVinculo()
    await abrirEgresos('/egresos/5', ['finanzas'])
    await clic('Cambiar vínculo')
    await escribir('#egr-det-cliente', '1')
    await escribir('#egr-det-referencia', 'PRY-1287')
    await clic('Guardar vínculo')
    expect(llamadas('vincular_egreso')[0]?.[1]).toEqual({
      p_id: 5,
      p_vinculo: { modo: 'referencia', cliente_id: 1, contrato_id: null, proyecto_id: 1 },
    })
  })

  it('quita el vínculo de un egreso de un mes cerrado tras confirmar', async () => {
    responderRpc('vincular_egreso', null)
    cerradoConVinculo()
    await abrirEgresos('/egresos/5', ['finanzas'])
    await clic('Quitar vínculo')
    expect(panel()).toContain('El egreso quedará sin vínculo (CTR-007)')
    await clic('Confirmar quitar vínculo')
    expect(llamadas('vincular_egreso')[0]?.[1]).toEqual({ p_id: 5, p_vinculo: { modo: 'ninguno' } })
    expect(avisoActual()).toBe('Vínculo quitado.')
  })

  it('un error del servidor al vincular en un mes cerrado se muestra traducido', async () => {
    responderRpc('vincular_egreso', null, { code: 'P0001', message: 'SIN_PERMISO' })
    await abrirEgresos('/egresos/5', ['finanzas'])
    await clic('Vincular a contrato o proyecto')
    await escribir('#egr-det-cliente', '1')
    await escribir('#egr-det-referencia', 'CTR-007')
    await clic('Guardar vínculo')
    expect(el('.itu-note--error').textContent).toContain('No tienes permiso para esta acción.')
  })
})

describe('Qué ve cada rol según estado y origen (CP-02.3.6)', () => {
  it('un histórico pendiente es solo lectura incluso para finanzas', async () => {
    await abrirEgresos('/egresos/6', ['finanzas'])
    expect(panel()).toContain('Registro migrado de QuickBooks: solo lectura.')
    expect(accionesVisibles()).toEqual([])
  })

  it('un rechazado no ofrece acciones ni a finanzas y muestra su motivo', async () => {
    await abrirEgresos('/egresos/3', ['finanzas'])
    expect(panel()).toContain('Duplicado de E-S004')
    expect(accionesVisibles()).toEqual([])
  })

  it('finanzas ve en un pendiente directo las acciones de aprobación y de vínculo', async () => {
    await abrirEgresos('/egresos/2', ['finanzas'])
    expect(accionesVisibles()).toEqual(['Aprobar', 'Rechazar', 'Cambiar vínculo', 'Quitar vínculo'])
  })

  it('un gasto general pendiente solo ofrece aprobar y rechazar', async () => {
    responderTabla('v_egresos_listado', EGRESOS.map((e) => (e.id === 3 ? { ...e, estado: 'pendiente', motivo_rechazo: null } : e)))
    await abrirEgresos('/egresos/3', ['finanzas'])
    expect(accionesVisibles()).toEqual(['Aprobar', 'Rechazar'])
  })

  it('un gasto general pendiente no ofrece nada a gerencia', async () => {
    responderTabla('v_egresos_listado', EGRESOS.map((e) => (e.id === 3 ? { ...e, estado: 'pendiente', motivo_rechazo: null } : e)))
    await abrirEgresos('/egresos/3', ['gerencia'])
    expect(accionesVisibles()).toEqual([])
  })

  it.each(['gerencia', 'operaciones'])('el rol %s no ve acciones en un egreso de mes cerrado', async (rol) => {
    await abrirEgresos('/egresos/5', [rol])
    expect(accionesVisibles()).toEqual([])
  })
})
