/**
 * Flujos completos de Egresos con las vistas reales, el router y la guardia reales y Supabase falso:
 * registrar sobre el umbral → por aprobar → aprobar, y directo sin vínculo → vincular → sale del chip.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { avisoActual, clic, el, elegirProveedor, escribir, llamadas } from '@/__tests__/apoyo/interaccion'
import { abrirEgresos, datosDeEgresos, desmontar, EGRESOS, esperarBusqueda } from '@/__tests__/apoyo/montarEgresos'
import { reiniciarSupabaseFalso, responderRpc, responderTabla } from '@/__tests__/apoyo/supabaseFalso'
import type { FilaEgreso } from '@/servicios/egresos'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeEgresos()
})
afterEach(desmontar)

const filasRegistro = (): string[] => Array.from(document.querySelectorAll('#egr-registro tbody tr')).map((f) => f.textContent ?? '')
const filasPorAprobar = (): string[] => Array.from(document.querySelectorAll('#egr-por-aprobar tbody tr')).map((f) => f.textContent ?? '')
const tituloPorAprobar = (): string => document.querySelector('#egr-por-aprobar h2')?.textContent ?? ''

describe('Flujos de egresos', () => {
  it('registrar sobre el umbral → aparece en "Por aprobar" → aprobar con el mismo usuario → sale de la sección', async () => {
    const nuevo: FilaEgreso = {
      ...EGRESOS[1]!, id: 50, codigo: 'E-00050', proveedor: 'Softchoice', fecha: '2026-12-05', mes: '2026-12-01', monto: 1500,
      estado: 'pendiente', registrado_por_nombre: 'Ana Pérez',
    }
    responderRpc('registrar_egreso', 50)
    responderRpc('aprobar_egreso', null)
    const { router } = await abrirEgresos('/egresos', ['analista', 'aprobador'])
    expect(tituloPorAprobar()).toBe('Por aprobar (2)')

    await router.push('/egresos/nuevo')
    await flushPromises()
    await elegirProveedor('amazon')
    await escribir('#egr-monto', '1500')
    await escribir('#egr-categoria', 'Gastos de Proyectos')
    await escribir('#egr-subcategoria', '2')
    await escribir('#egr-factura', '3884')
    await esperarBusqueda()
    // Tras registrar, el servidor ya devuelve el nuevo egreso pendiente.
    responderTabla('v_egresos_listado', [...EGRESOS, nuevo])
    // La línea elegida (LI de $1,000) queda con margen negativo: advertencia que se confirma.
    await new DOMWrapper(el('.app-valid input[type=checkbox]')).setValue(true)
    await clic('Registrar egreso')
    expect(avisoActual()).toBe('Egreso registrado: pendiente de aprobación.')
    expect(router.currentRoute.value.name).toBe('egresos')
    expect(tituloPorAprobar()).toBe('Por aprobar (3)')
    expect(filasPorAprobar().some((f) => f.includes('Softchoice'))).toBe(true)

    await router.push('/egresos/50')
    await flushPromises()
    responderTabla('v_egresos_listado', [...EGRESOS, { ...nuevo, estado: 'aprobado', aprobado_por_nombre: 'Ana Pérez' }])
    await clic('Aprobar')
    expect(llamadas('aprobar_egreso')[0]?.[1]).toEqual({ p_id: 50 })
    expect(router.currentRoute.value.name).toBe('egresos')
    expect(tituloPorAprobar()).toBe('Por aprobar (2)')
    expect(filasPorAprobar().some((f) => f.includes('Softchoice'))).toBe(false)
    expect(filasRegistro().find((f) => f.includes('Softchoice'))).toContain('Aprobado')
  })

  it('directo sin vínculo → vincular → desaparece del chip "Directos sin vínculo en meses abiertos"', async () => {
    responderRpc('vincular_egreso', null)
    const { w, router } = await abrirEgresos('/egresos', ['analista'])
    await w.findAll('.itu-chip').find((c) => c.text() === 'Directos sin vínculo en meses abiertos')!.trigger('click')
    expect(filasRegistro().some((f) => f.includes('Graybar'))).toBe(true)

    await w.findAll('#egr-registro tbody tr').find((f) => f.text().includes('Graybar'))!.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.fullPath).toBe('/egresos/4')
    await clic('Vincular a factura')
    await escribir('#egr-det-factura', '3884')
    await esperarBusqueda()
    await escribir('#egr-det-linea', '1')
    responderTabla('v_egresos_listado', EGRESOS.map((e) => (e.id === 4 ? { ...e, vinculo: '3884-1', directo_sin_vinculo: false } : e)))
    await clic('Guardar vínculo')
    expect(llamadas('vincular_egreso')[0]?.[1]).toEqual({ p_id: 4, p_vinculo: { modo: 'factura', factura_num: '3884', linea_n: 1 } })
    expect(router.currentRoute.value.name).toBe('egresos')
    expect(filasRegistro().some((f) => f.includes('Graybar'))).toBe(false)
    expect(filasRegistro().some((f) => f.includes('Ingram Micro'))).toBe(true)
  })

  it('quitar el vínculo devuelve el egreso al chip de directos sin vínculo', async () => {
    responderRpc('vincular_egreso', null)
    const { w, router } = await abrirEgresos('/egresos/1', ['analista'])
    responderTabla('v_egresos_listado', EGRESOS.map((e) => (e.id === 1 ? { ...e, vinculo: null, factura_num: null, linea_n: null, directo_sin_vinculo: true } : e)))
    await clic('Quitar vínculo')
    await clic('Confirmar quitar vínculo')
    expect(router.currentRoute.value.name).toBe('egresos')
    await w.findAll('.itu-chip').find((c) => c.text() === 'Directos sin vínculo en meses abiertos')!.trigger('click')
    expect(filasRegistro().some((f) => f.includes('CDW'))).toBe(true)
  })
})
