/**
 * Panel del mes en el cierre de periodo: resumen y lista de cierre (CP-07.1.2, CP-07.1.3), cierre (CP-07.2.1,
 * CP-07.2.3 a CP-07.2.5), reapertura (CP-07.3.1 a CP-07.3.4), error del servidor y mes inexistente.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { avisoActual, boton, clic, escribir, llamadas, panel } from '@/__tests__/apoyo/interaccion'
import {
  abrirCierre,
  datosDeCierre,
  desmontar,
  ERROR_MES_CON_BLOQUEOS,
  FILAS_CIERRE,
  MES_OCT,
  MES_OCT_CERRADO,
  MES_SEP,
  MES_SEP_REABIERTO,
  textosDeAcciones,
} from '@/__tests__/apoyo/montarCierre'
import { reiniciarSupabaseFalso, responderRpc, responderTabla } from '@/__tests__/apoyo/supabaseFalso'
import { AYUDA_BLOQUEOS, AYUDA_REAPERTURA, TEXTO_INMUTABLE } from '@/dominio/cierre'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeCierre()
})
afterEach(desmontar)

const filasLista = (): string[] => Array.from(document.querySelectorAll('#cie-lista tbody tr')).map((f) => f.textContent ?? '')

describe('Panel del mes abierto: resumen y lista de cierre (CP-07.1.2)', () => {
  it('Nov muestra las píldoras, los KPI y los 6 ítems con conteos y montos', async () => {
    await abrirCierre('/cierre/2026-11', ['analista'])
    const texto = panel()
    expect(texto).toContain('Cierre de periodo')
    expect(texto).toContain('Nov 2026')
    expect(texto).toContain('Abierto')
    expect(texto).toContain('Bloqueo')
    expect(texto).toContain('$7,200.00')
    expect(texto).toContain('margen 33.3%')
    expect(texto).toContain('impiden cerrar')
    expect(texto).toContain('requieren justificación')
    const filas = filasLista()
    expect(filas).toHaveLength(6)
    expect(filas[0]).toContain('Facturas en borrador')
    expect(filas[0]).toContain('$150.00')
    expect(filas[1]).toContain('3')
    expect(filas[1]).toContain('$2,500.00')
    expect(filas[2]).toContain('Hay un mes anterior abierto: ciérralo primero')
    expect(filas[2]).toContain('—')
  })

  it('los ítems con alerta llevan la clase de fila y los que están al día no', async () => {
    await abrirCierre('/cierre/2026-11', ['analista'])
    const clases = Array.from(document.querySelectorAll('#cie-lista tbody tr')).map((f) => f.className)
    expect(clases[0]).toContain('rerr')
    expect(clases[3]).toContain('rwarn')
  })

  it('Oct sin pendientes muestra todo "Al día" y ningún "ir a resolver"', async () => {
    await abrirCierre('/cierre/2026-10', ['analista'])
    expect(filasLista().every((f) => f.includes('Al día'))).toBe(true)
    expect(textosDeAcciones()).not.toContain('ir a resolver')
    expect(panel()).toContain('Sin bloqueos')
  })
})

describe('"ir a resolver" (CP-07.1.3, CP-07.2.5)', () => {
  it('los borradores llevan a Facturación con el chip y el año', async () => {
    const { router } = await abrirCierre('/cierre/2026-11', ['analista'])
    const enlace = Array.from(document.querySelectorAll('#cie-lista tbody tr'))[0]!.querySelector('a')!
    expect(enlace.textContent?.trim()).toBe('ir a resolver')
    expect(enlace.getAttribute('href')).toBe('/facturacion?chip=Borrador&anio=Todos')
    expect(router.resolve({ name: 'facturacion', query: { chip: 'Borrador', anio: 'Todos' } }).fullPath).toBe(enlace.getAttribute('href'))
  })

  it('los egresos pendientes llevan a Egresos con el chip "Por aprobar"', async () => {
    await abrirCierre('/cierre/2026-11', ['analista'])
    const enlace = Array.from(document.querySelectorAll('#cie-lista tbody tr'))[1]!.querySelector('a')!
    expect(decodeURIComponent((enlace.getAttribute('href') ?? '').replace(/\+/g, ' '))).toBe('/egresos?chip=Por aprobar')
  })

  it('el mes anterior abierto lleva al panel del primer mes abierto', async () => {
    await abrirCierre('/cierre/2026-11', ['analista'])
    const enlace = Array.from(document.querySelectorAll('#cie-lista tbody tr'))[2]!.querySelector('a')!
    expect(enlace.getAttribute('href')).toBe('/cierre/2026-10')
  })
})

describe('Cerrar el mes (CP-07.2.1, CP-07.2.3, CP-07.2.4)', () => {
  it('Oct sin observaciones: cierra con un clic, llama a cerrar_mes con p_mes, avisa y vuelve a la lista', async () => {
    const { router } = await abrirCierre('/cierre/2026-10', ['cierre'])
    expect(panel()).toContain('Cerrar Oct 2026')
    expect(panel()).toContain(TEXTO_INMUTABLE)
    responderTabla('v_estado_cierre', [FILAS_CIERRE[0], FILAS_CIERRE[1], MES_OCT_CERRADO, MES_SEP, FILAS_CIERRE[4]])
    await clic('Cerrar Oct 2026')
    expect(llamadas('cerrar_mes')[0]![1]).toEqual({ p_mes: '2026-10', p_justificacion: '' })
    expect(avisoActual()).toBe('Oct 2026 cerrado.')
    expect(router.currentRoute.value.name).toBe('cierre')
  })

  it('con observaciones exige 10 caracteres y avisa cuántos faltan', async () => {
    responderTabla('v_estado_cierre', [{ ...MES_OCT, directos_sin_vinculo_n: 2, directos_sin_vinculo_monto: 900, observaciones: 2 }, MES_SEP])
    await abrirCierre('/cierre/2026-10', ['cierre'])
    expect((boton('Cerrar Oct 2026') as HTMLButtonElement).disabled).toBe(true)
    await escribir('#cie-justificacion', 'dos')
    expect(panel()).toContain('Faltan 7 caracteres')
    expect((boton('Cerrar Oct 2026') as HTMLButtonElement).disabled).toBe(true)
    await escribir('#cie-justificacion', 'Costos de proyecto')
    expect(panel()).not.toContain('Faltan')
    expect((boton('Cerrar Oct 2026') as HTMLButtonElement).disabled).toBe(false)
    await clic('Cerrar Oct 2026')
    expect(llamadas('cerrar_mes')[0]![1]).toEqual({ p_mes: '2026-10', p_justificacion: 'Costos de proyecto' })
  })

  it('con bloqueos muestra la alerta y deshabilita el botón', async () => {
    await abrirCierre('/cierre/2026-11', ['cierre'])
    expect(panel()).toContain('No se puede cerrar: hay 5 bloqueos.')
    expect(panel()).toContain(AYUDA_BLOQUEOS)
    expect((boton('Cerrar Nov 2026') as HTMLButtonElement).disabled).toBe(true)
  })

  it('el mes en curso no se puede cerrar', async () => {
    responderTabla('v_estado_cierre', [{ ...FILAS_CIERRE[0], anterior_abierto: false, bloqueos: 0 }, MES_SEP])
    await abrirCierre('/cierre/2026-12', ['cierre'])
    expect(panel()).toContain('El mes sigue en curso: se cierra cuando termine.')
    expect((boton('Cerrar Dic 2026') as HTMLButtonElement).disabled).toBe(true)
  })

  it('un error del servidor se muestra traducido y el panel sigue abierto', async () => {
    responderRpc('cerrar_mes', null, ERROR_MES_CON_BLOQUEOS)
    const { router } = await abrirCierre('/cierre/2026-10', ['cierre'])
    await clic('Cerrar Oct 2026')
    expect(document.querySelector('.app-drawer .itu-note--error')?.textContent).toContain('No se puede cerrar: hay 5 bloqueos.')
    expect(router.currentRoute.value.name).toBe('cierre-mes')
  })

  it.each(['analista', 'aprobador', 'gerencia', 'maestros', 'admin'])('el rol %s ve el resumen pero no la sección de cerrar', async (rol) => {
    await abrirCierre('/cierre/2026-10', [rol])
    expect(panel()).toContain('Lista de cierre')
    expect(textosDeAcciones()).not.toContain('Cerrar Oct 2026')
  })
})

describe('Mes cerrado y reapertura (CP-07.3.1 a CP-07.3.4)', () => {
  it('Sep cerrado muestra la alerta con la fecha, la nota, solo ingresos y utilidad y no la lista de cierre', async () => {
    await abrirCierre('/cierre/2026-09', ['cierre'])
    const texto = panel()
    expect(texto).toContain('Sep 2026 está cerrado desde 2026-10-31.')
    expect(texto).toContain('Migración QuickBooks')
    expect(texto).toContain('$9,400.00')
    expect(texto).toContain('$3,600.00')
    expect(texto).not.toContain('Lista de cierre')
    expect(texto).not.toContain('bloqueos')
  })

  it('el más reciente se reabre con motivo de 10 caracteres: RPC, aviso y vuelta a la lista', async () => {
    const { router } = await abrirCierre('/cierre/2026-09', ['cierre'])
    expect(panel()).toContain(AYUDA_REAPERTURA)
    expect((boton('Reabrir mes') as HTMLButtonElement).disabled).toBe(true)
    await escribir('#cie-motivo', 'corto')
    expect((boton('Reabrir mes') as HTMLButtonElement).disabled).toBe(true)
    await escribir('#cie-motivo', 'Ajuste de ingresos')
    responderTabla('v_estado_cierre', [FILAS_CIERRE[0], FILAS_CIERRE[1], MES_OCT, MES_SEP_REABIERTO, FILAS_CIERRE[4]])
    await clic('Reabrir mes')
    expect(llamadas('reabrir_mes')[0]![1]).toEqual({ p_mes: '2026-09', p_motivo: 'Ajuste de ingresos' })
    expect(avisoActual()).toBe('Sep 2026 reabierto.')
    expect(router.currentRoute.value.name).toBe('cierre')
  })

  it('con un mes posterior cerrado avisa y no deja reabrir', async () => {
    await abrirCierre('/cierre/2026-08', ['cierre'])
    expect(panel()).toContain('Hay meses posteriores cerrados: reabre primero el más reciente.')
    await escribir('#cie-motivo', 'Ajuste de ingresos')
    expect((boton('Reabrir mes') as HTMLButtonElement).disabled).toBe(true)
  })

  it('el analista ve el mes cerrado pero no "Reabrir mes"', async () => {
    await abrirCierre('/cierre/2026-09', ['analista'])
    expect(panel()).toContain('Sep 2026 está cerrado desde 2026-10-31.')
    expect(textosDeAcciones()).not.toContain('Reabrir mes')
    expect(document.querySelector('#cie-motivo')).toBeNull()
  })

  it('un error al reabrir se muestra y el panel sigue abierto', async () => {
    responderRpc('reabrir_mes', null, { code: 'P0001', message: 'MES_POSTERIOR_CERRADO', details: '2026-09' })
    const { router } = await abrirCierre('/cierre/2026-09', ['cierre'])
    await escribir('#cie-motivo', 'Ajuste de ingresos')
    await clic('Reabrir mes')
    expect(document.querySelector('.app-drawer .itu-note--error[role="alert"]')).not.toBeNull()
    expect(router.currentRoute.value.name).toBe('cierre-mes')
  })
})

describe('Mes inexistente', () => {
  it.each(['2026-03', 'abc'])('el mes %s muestra que no se encontró y ninguna acción', async (ym) => {
    await abrirCierre(`/cierre/${ym}`, ['cierre'])
    await flushPromises()
    expect(panel()).toContain(`No se encontró el mes ${ym}.`)
    expect(textosDeAcciones().some((t) => /^Cerrar [A-Z][a-z]{2} \d{4}$/.test(t) || t === 'Reabrir mes')).toBe(false)
  })
})
