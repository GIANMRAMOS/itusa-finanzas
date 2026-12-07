/**
 * Bordes del panel de cierre: límite de 10 caracteres (9 vs 10, solo espacios), mes en curso, mes futuro,
 * mes anterior abierto, mes posterior cerrado, roles sin permiso y errores del servidor que no cambian la lista.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { avisoActual, boton, clic, escribir, llamadas, panel } from '@/__tests__/apoyo/interaccion'
import {
  abrirCierre,
  datosDeCierre,
  desmontar,
  FILAS_CIERRE,
  MES_AGO,
  MES_NOV,
  MES_OCT,
  MES_SEP,
  MES_SEP_REABIERTO,
  textosDeAcciones,
} from '@/__tests__/apoyo/montarCierre'
import { reiniciarSupabaseFalso, responderRpc, responderTabla } from '@/__tests__/apoyo/supabaseFalso'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeCierre()
})
afterEach(desmontar)

const deshabilitado = (texto: string): boolean => (boton(texto) as HTMLButtonElement).disabled
/** Oct abierto con 2 observaciones y sin bloqueos: exige justificación. */
const OCT_CON_OBS = { ...MES_OCT, directos_sin_vinculo_n: 2, directos_sin_vinculo_monto: 900, observaciones: 2 }

describe('Justificación al cerrar: límite de 10 caracteres', () => {
  beforeEach(() => responderTabla('v_estado_cierre', [OCT_CON_OBS, MES_SEP]))

  it('9 caracteres: deshabilitado y "Faltan 1 caracteres"', async () => {
    await abrirCierre('/cierre/2026-10', ['cierre'])
    await escribir('#cie-justificacion', '123456789')
    expect(panel()).toContain('Faltan 1 caracteres')
    expect(deshabilitado('Cerrar Oct 2026')).toBe(true)
  })

  it('10 caracteres: habilitado y envía exactamente el texto', async () => {
    await abrirCierre('/cierre/2026-10', ['cierre'])
    await escribir('#cie-justificacion', '1234567890')
    expect(panel()).not.toContain('Faltan')
    expect(deshabilitado('Cerrar Oct 2026')).toBe(false)
    await clic('Cerrar Oct 2026')
    expect(llamadas('cerrar_mes')[0]![1]).toEqual({ p_mes: '2026-10', p_justificacion: '1234567890' })
  })

  it('solo espacios: no cuenta, "Faltan 10 caracteres" y sigue deshabilitado', async () => {
    await abrirCierre('/cierre/2026-10', ['cierre'])
    await escribir('#cie-justificacion', '            ')
    expect(panel()).toContain('Faltan 10 caracteres')
    expect(deshabilitado('Cerrar Oct 2026')).toBe(true)
    await clic('Cerrar Oct 2026')
    expect(llamadas('cerrar_mes')).toHaveLength(0)
  })

  it('9 caracteres rodeados de espacios siguen siendo cortos y 10 con espacios se envían recortados', async () => {
    await abrirCierre('/cierre/2026-10', ['cierre'])
    await escribir('#cie-justificacion', '   123456789   ')
    expect(deshabilitado('Cerrar Oct 2026')).toBe(true)
    await escribir('#cie-justificacion', '  1234567890  ')
    expect(deshabilitado('Cerrar Oct 2026')).toBe(false)
    await clic('Cerrar Oct 2026')
    expect(llamadas('cerrar_mes')[0]![1]).toEqual({ p_mes: '2026-10', p_justificacion: '1234567890' })
  })

  it('sin observaciones no se exige justificación aunque se deje vacía', async () => {
    responderTabla('v_estado_cierre', [MES_OCT, MES_SEP])
    await abrirCierre('/cierre/2026-10', ['cierre'])
    expect(panel()).not.toContain('Faltan')
    expect(deshabilitado('Cerrar Oct 2026')).toBe(false)
  })
})

describe('Motivo al reabrir: límite de 10 caracteres', () => {
  it('9 caracteres: deshabilitado; 10: habilitado; solo espacios: deshabilitado', async () => {
    await abrirCierre('/cierre/2026-09', ['cierre'])
    await escribir('#cie-motivo', '123456789')
    expect(deshabilitado('Reabrir mes')).toBe(true)
    await escribir('#cie-motivo', '          ')
    expect(deshabilitado('Reabrir mes')).toBe(true)
    await escribir('#cie-motivo', '1234567890')
    expect(deshabilitado('Reabrir mes')).toBe(false)
  })

  it('el motivo se envía recortado', async () => {
    await abrirCierre('/cierre/2026-09', ['cierre'])
    await escribir('#cie-motivo', '  Ajuste de ingresos  ')
    await clic('Reabrir mes')
    expect(llamadas('reabrir_mes')[0]![1]).toEqual({ p_mes: '2026-09', p_motivo: 'Ajuste de ingresos' })
  })

  it('un motivo corto no llama a la RPC aunque se fuerce el clic', async () => {
    await abrirCierre('/cierre/2026-09', ['cierre'])
    await escribir('#cie-motivo', 'error')
    await clic('Reabrir mes')
    expect(llamadas('reabrir_mes')).toHaveLength(0)
  })
})

describe('Mes en curso, futuro y anterior abierto', () => {
  it('el mes en curso con justificación válida sigue sin poder cerrarse y avisa por qué', async () => {
    responderTabla('v_estado_cierre', [
      { ...FILAS_CIERRE[0]!, anterior_abierto: false, bloqueos: 0, directos_sin_vinculo_n: 1, observaciones: 1 },
      MES_SEP,
    ])
    await abrirCierre('/cierre/2026-12', ['cierre'])
    await escribir('#cie-justificacion', 'Costos de proyecto pendientes')
    expect(panel()).toContain('El mes sigue en curso: se cierra cuando termine.')
    expect(deshabilitado('Cerrar Dic 2026')).toBe(true)
    await clic('Cerrar Dic 2026')
    expect(llamadas('cerrar_mes')).toHaveLength(0)
  })

  it('un mes futuro que no está en la lista no existe: sin acciones de cerrar', async () => {
    await abrirCierre('/cierre/2027-01', ['cierre'])
    expect(panel()).toContain('No se encontró el mes 2027-01.')
    expect(textosDeAcciones().some((t) => /^Cerrar [A-Z][a-z]{2} \d{4}$/.test(t))).toBe(false)
  })

  it('con el mes anterior abierto no se puede cerrar aunque la justificación sea válida (CP-07.2.5)', async () => {
    responderTabla('v_estado_cierre', [{ ...MES_NOV, borradores_n: 0, pendientes_n: 0, bloqueos: 1 }, MES_OCT, MES_SEP])
    await abrirCierre('/cierre/2026-11', ['cierre'])
    await escribir('#cie-justificacion', 'Costos de proyecto pendientes')
    expect(panel()).toContain('Hay un mes anterior abierto: ciérralo primero')
    expect(panel()).toContain('No se puede cerrar: hay 1 bloqueos.')
    expect(deshabilitado('Cerrar Nov 2026')).toBe(true)
  })

  it('el ítem del mes anterior lleva al panel de Oct, que sí se puede cerrar', async () => {
    const { router } = await abrirCierre('/cierre/2026-11', ['cierre'])
    document.querySelectorAll<HTMLAnchorElement>('#cie-lista tbody tr')[2]!.querySelector('a')!.click()
    await new Promise((r) => setTimeout(r))
    await vi.waitFor(() => expect(router.currentRoute.value.params.ym).toBe('2026-10'))
    await vi.waitFor(() => expect(boton('Cerrar Oct 2026')).toBeDefined())
    expect(deshabilitado('Cerrar Oct 2026')).toBe(false)
  })
})

describe('Mes posterior cerrado al reabrir', () => {
  it('Ago no se reabre con Sep cerrado; tras reabrir Sep, Ago ya se puede reabrir', async () => {
    const { router } = await abrirCierre('/cierre/2026-08', ['cierre'])
    await escribir('#cie-motivo', 'Ajuste de ingresos')
    expect(deshabilitado('Reabrir mes')).toBe(true)
    await clic('Reabrir mes')
    expect(llamadas('reabrir_mes')).toHaveLength(0)

    await router.push('/cierre/2026-09')
    await vi.waitFor(() => expect(boton('Reabrir mes')).toBeDefined())
    responderTabla('v_estado_cierre', [FILAS_CIERRE[0], FILAS_CIERRE[1], MES_OCT, MES_SEP_REABIERTO, { ...MES_AGO, posterior_cerrado: false }])
    await escribir('#cie-motivo', 'Ajuste de ingresos')
    await clic('Reabrir mes')
    expect(avisoActual()).toBe('Sep 2026 reabierto.')

    await router.push('/cierre/2026-08')
    await vi.waitFor(() => expect(boton('Reabrir mes')).toBeDefined())
    expect(panel()).not.toContain('Hay meses posteriores cerrados')
    await escribir('#cie-motivo', 'Ajuste de ingresos')
    expect(deshabilitado('Reabrir mes')).toBe(false)
  })

  it('un mes abierto no ofrece "Reabrir mes"', async () => {
    await abrirCierre('/cierre/2026-10', ['cierre'])
    expect(textosDeAcciones()).not.toContain('Reabrir mes')
    expect(document.querySelector('#cie-motivo')).toBeNull()
  })

  it('un mes cerrado no ofrece "Cerrar"', async () => {
    await abrirCierre('/cierre/2026-09', ['cierre'])
    expect(textosDeAcciones().some((t) => /^Cerrar [A-Z][a-z]{2} \d{4}$/.test(t))).toBe(false)
    expect(document.querySelector('#cie-justificacion')).toBeNull()
  })
})

describe('Roles sin permiso (CP-07.3.4)', () => {
  it.each(['analista', 'aprobador', 'gerencia', 'maestros', 'admin'])('%s ve el mes cerrado sin "Reabrir mes" ni campo de motivo', async (rol) => {
    await abrirCierre('/cierre/2026-09', [rol])
    expect(panel()).toContain('Sep 2026 está cerrado desde 2026-10-31.')
    expect(panel()).toContain('$9,400.00')
    expect(textosDeAcciones()).not.toContain('Reabrir mes')
    expect(document.querySelector('#cie-motivo')).toBeNull()
  })

  it.each(['analista', 'aprobador', 'gerencia', 'maestros', 'admin'])('%s ve el mes abierto sin campo de justificación', async (rol) => {
    await abrirCierre('/cierre/2026-10', [rol])
    expect(document.querySelector('#cie-justificacion')).toBeNull()
    expect(panel()).not.toContain('Cerrar Oct 2026')
  })

  it.each(['analista', 'aprobador', 'gerencia', 'maestros', 'admin'])('%s ve la lista de meses de Cierre', async (rol) => {
    const { w } = await abrirCierre('/cierre', [rol])
    expect(w.findAll('#cie-meses tbody tr')).toHaveLength(5)
  })
})

describe('Errores del servidor: el panel sigue, no hay aviso y la lista conserva su estado', () => {
  const filasMeses = (): string[] => Array.from(document.querySelectorAll('#cie-meses tbody tr')).map((f) => f.textContent ?? '')

  it.each([
    ['MES_YA_CERRADO', '2026-10', 'Oct 2026 ya está cerrado.'],
    ['MES_EN_CURSO', '2026-10', 'Oct 2026 sigue en curso: se cierra cuando termine.'],
    ['MES_ANTERIOR_ABIERTO', '2026-09', 'Hay un mes anterior abierto: ciérralo primero.'],
    ['MES_CON_BLOQUEOS', '1', 'No se puede cerrar: hay 1 bloqueos.'],
    ['JUSTIFICACION_CORTA', '8', 'Faltan 8 caracteres en la justificación.'],
    ['SIN_PERMISO', '', 'No tienes permiso para esta acción.'],
  ])('al cerrar, %s se muestra traducido', async (codigo, detalle, texto) => {
    responderRpc('cerrar_mes', null, { code: 'P0001', message: codigo, details: detalle })
    const { router, w } = await abrirCierre('/cierre/2026-10', ['cierre'])
    await clic('Cerrar Oct 2026')
    expect(document.querySelector('.app-drawer .itu-note--error')?.textContent).toContain(texto)
    expect(avisoActual()).toBe('')
    expect(router.currentRoute.value.name).toBe('cierre-mes')
    expect(filasMeses().find((f) => f.startsWith('Oct 2026'))).toContain('Abierto')
    expect(w.text()).toContain('3 meses abiertos')
  })

  it.each([
    ['MES_NO_CERRADO', '2026-09', 'Sep 2026 no está cerrado.'],
    ['MES_POSTERIOR_CERRADO', '2026-10', 'Hay meses posteriores cerrados: reabre primero el más reciente.'],
    ['MOTIVO_REAPERTURA_CORTO', '', 'El motivo debe tener al menos 10 caracteres.'],
  ])('al reabrir, %s se muestra traducido', async (codigo, detalle, texto) => {
    responderRpc('reabrir_mes', null, { code: 'P0001', message: codigo, details: detalle })
    const { router } = await abrirCierre('/cierre/2026-09', ['cierre'])
    await escribir('#cie-motivo', 'Ajuste de ingresos')
    await clic('Reabrir mes')
    expect(document.querySelector('.app-drawer .itu-note--error')?.textContent).toContain(texto)
    expect(avisoActual()).toBe('')
    expect(router.currentRoute.value.name).toBe('cierre-mes')
    expect(filasMeses().find((f) => f.startsWith('Sep 2026'))).toContain('Cerrado')
  })

  it('un fallo de red al cerrar se explica sin jerga y se puede reintentar con éxito', async () => {
    responderRpc('cerrar_mes', null, new TypeError('Failed to fetch'))
    const { router } = await abrirCierre('/cierre/2026-10', ['cierre'])
    await clic('Cerrar Oct 2026')
    expect(document.querySelector('.app-drawer .itu-note--error')?.textContent).toContain('No se pudo conectar con el servidor')
    expect(deshabilitado('Cerrar Oct 2026')).toBe(false)
    responderRpc('cerrar_mes', null)
    await clic('Cerrar Oct 2026')
    expect(avisoActual()).toBe('Oct 2026 cerrado.')
    expect(router.currentRoute.value.name).toBe('cierre')
  })

  it('tras un rechazo por carrera (MES_YA_CERRADO) la lista del cierre se vuelve a pedir al servidor', async () => {
    responderRpc('cerrar_mes', null, { code: 'P0001', message: 'MES_YA_CERRADO', details: '2026-10' })
    await abrirCierre('/cierre/2026-10', ['cierre'])
    const antes = vi.mocked((await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso.from).mock.calls.filter((c) => c[0] === 'v_estado_cierre').length
    await clic('Cerrar Oct 2026')
    const despues = vi.mocked((await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso.from).mock.calls.filter((c) => c[0] === 'v_estado_cierre').length
    expect(despues).toBeGreaterThan(antes)
    expect(document.querySelector('.app-drawer .itu-note--error')?.textContent).toContain('Oct 2026 ya está cerrado.')
  })
})
