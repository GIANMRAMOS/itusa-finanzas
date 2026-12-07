/**
 * Flujos completos del cierre con las vistas reales, el router y la guardia reales y Supabase falso:
 * "ir a resolver" hacia Facturación y Egresos (CP-07.1.3), cerrar y reabrir un mes y la inmutabilidad en la vista
 * (CP-07.2.6 y CP-07.2.7).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { avisoActual, clic, escribir } from '@/__tests__/apoyo/interaccion'
import {
  abrirCierre,
  datosDeCierre,
  desmontar,
  FILAS_CIERRE,
  MES_OCT,
  MES_OCT_CERRADO,
  MES_SEP,
  MES_SEP_REABIERTO,
} from '@/__tests__/apoyo/montarCierre'
import { reiniciarSupabaseFalso, responderRpc, responderTabla } from '@/__tests__/apoyo/supabaseFalso'
import { traducirError } from '@/dominio/errores'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeCierre()
})
afterEach(desmontar)

const [DIC, NOV, , , AGO] = FILAS_CIERRE
const filasMeses = (w: { findAll: (s: string) => { text: () => string }[] }): string[] => w.findAll('#cie-meses tbody tr').map((f) => f.text())

describe('"ir a resolver" abre la pantalla con el filtro aplicado (CP-07.1.3)', () => {
  it('borradores → Facturación con el chip "Borrador" y el año "Todos"', async () => {
    const { w, router } = await abrirCierre('/cierre/2026-11', ['analista'])
    const enlace = document.querySelector<HTMLAnchorElement>('#cie-lista tbody tr a')!
    enlace.click()
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('facturacion')
    expect(w.findAll('.itu-chip').find((c) => c.text() === 'Borrador')!.classes()).toContain('itu-chip--on')
  })

  it('egresos pendientes → Egresos con "Por aprobar" aplicado', async () => {
    const { w, router } = await abrirCierre('/cierre/2026-11', ['analista'])
    document.querySelectorAll<HTMLAnchorElement>('#cie-lista tbody tr')[1]!.querySelector('a')!.click()
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('egresos')
    expect(w.findAll('.itu-chip').find((c) => c.text().startsWith('Por aprobar'))!.classes()).toContain('itu-chip--on')
  })
})

describe('Cerrar y reabrir meses', () => {
  it('cerrar Oct → la lista lo muestra cerrado', async () => {
    const { w } = await abrirCierre('/cierre/2026-10', ['cierre'])
    responderTabla('v_estado_cierre', [DIC, NOV, MES_OCT_CERRADO, MES_SEP, AGO])
    await clic('Cerrar Oct 2026')
    const oct = filasMeses(w).find((f) => f.startsWith('Oct 2026'))!
    expect(oct).toContain('Cerrado')
    expect(oct).toContain('Sin observaciones')
    expect(w.text()).toContain('2 meses abiertos: Nov 2026, Dic 2026')
  })

  it('reabrir Sep → vuelve a abierto con la nota del motivo', async () => {
    const { w } = await abrirCierre('/cierre/2026-09', ['cierre'])
    await escribir('#cie-motivo', 'Ajuste de ingresos')
    responderTabla('v_estado_cierre', [DIC, NOV, MES_OCT, MES_SEP_REABIERTO, AGO])
    await clic('Reabrir mes')
    expect(avisoActual()).toBe('Sep 2026 reabierto.')
    const sep = filasMeses(w).find((f) => f.startsWith('Sep 2026'))!
    expect(sep).toContain('Abierto')
    expect(sep).toContain('Reabierto: ajuste de ingresos')
  })
})

describe('Inmutabilidad de un mes cerrado (CP-07.2.6 y CP-07.2.7)', () => {
  it('la RPC rechazada por mes cerrado se muestra con el nombre del mes', () => {
    const rechazo = { code: 'P0001', message: 'MES_CERRADO', details: 'mes 2026-10' }
    expect(traducirError(rechazo)).toBe('Oct 2026 está cerrado: no admite registros, cambios, anulaciones ni reversiones.')
  })

  it('un cierre rechazado por el servidor no cambia la lista de meses', async () => {
    responderRpc('cerrar_mes', null, { code: 'P0001', message: 'MES_CERRADO', details: 'mes 2026-10' })
    const { w } = await abrirCierre('/cierre/2026-10', ['cierre'])
    await clic('Cerrar Oct 2026')
    expect(document.querySelector('.app-drawer .itu-note--error')?.textContent).toContain('Oct 2026 está cerrado')
    expect(filasMeses(w).find((f) => f.startsWith('Oct 2026'))).toContain('Abierto')
  })
})
