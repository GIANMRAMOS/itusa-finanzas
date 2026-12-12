/**
 * Inmutabilidad de un mes cerrado desde el formulario de egresos (CP-07.2.7) y regresión de `listarPeriodos`
 * (lee `v_periodos`). Con Oct cerrado: la validación del formulario lo advierte y, si la base de datos
 * rechaza con MES_CERRADO, el error sale traducido, sin guardar ni navegar.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { avisoActual, boton, clic, el, elegirProveedor, escribir, llamadas, textoValidacion } from '@/__tests__/apoyo/interaccion'
import { datosDeFacturacion, desmontar as desmontarFacturacion } from '@/__tests__/apoyo/montarFacturacion'
import { abrirEgresos, datosDeEgresos, desmontar as desmontarEgresos } from '@/__tests__/apoyo/montarEgresos'
import { abrirCierre, datosDeCierre, desmontar as desmontarCierre, FILAS_CIERRE, MES_OCT_CERRADO, MES_SEP, MES_AGO } from '@/__tests__/apoyo/montarCierre'
import { usePeriodosStore } from '@/stores/periodos'
import { reiniciarSupabaseFalso, responderRpc, responderTabla, supabaseFalso } from '@/__tests__/apoyo/supabaseFalso'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

const MES_CERRADO_OCT = { code: 'P0001', message: 'MES_CERRADO', details: 'facturas: el mes 2026-10 está cerrado.' }
const TEXTO_OCT = 'Oct 2026 está cerrado: no admite registros, cambios, anulaciones ni reversiones.'
/** Sep y Oct cerrados; Nov y Dic abiertos. */
const PERIODOS_OCT_CERRADO = [
  { mes: '2026-09-01', estado: 'cerrado' },
  { mes: '2026-10-01', estado: 'cerrado' },
  { mes: '2026-11-01', estado: 'abierto' },
  { mes: '2026-12-01', estado: 'abierto' },
]

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
})
afterEach(() => {
  desmontarFacturacion()
  desmontarEgresos()
  desmontarCierre()
})

describe('Egreso en un mes cerrado (CP-07.2.7)', () => {
  beforeEach(() => {
    datosDeEgresos()
    responderTabla('v_periodos', PERIODOS_OCT_CERRADO)
  })

  async function llenar(fecha: string): Promise<void> {
    await escribir('#egr-fecha', fecha)
    await elegirProveedor('cdw')
    await escribir('#egr-monto', '50')
    await escribir('#egr-categoria', 'Gastos de Proyectos')
    await escribir('#egr-subcategoria', '1')
    await escribir('#egr-cliente', '1')
    await escribir('#egr-referencia', 'CTR-007')
  }

  it('con fecha de Oct el formulario avisa que el mes está cerrado y no deja registrar', async () => {
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await llenar('2026-10-15')
    expect(textoValidacion()).toContain('Oct 2026 está cerrado: no admite registros.')
    expect(boton('Registrar egreso')?.disabled).toBe(true)
    await clic('Registrar egreso')
    expect(llamadas('registrar_egreso')).toHaveLength(0)
  })

  it('si la RPC rechaza con MES_CERRADO muestra el error del mes, sin aviso ni navegación', async () => {
    responderTabla('v_periodos', [{ mes: '2026-10-01', estado: 'abierto' }])
    responderRpc('registrar_egreso', null, { ...MES_CERRADO_OCT, details: 'egresos: el mes 2026-10 está cerrado.' })
    const { router } = await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await llenar('2026-10-15')
    await clic('Registrar egreso')
    expect(el('.itu-note--error').textContent?.trim()).toBe(TEXTO_OCT)
    expect(avisoActual()).toBe('')
    expect(router.currentRoute.value.name).toBe('egresos-nuevo')
  })
})

describe('Cerrar un mes se refleja en los formularios sin recargar la página', () => {
  it('tras cerrar Oct con Facturación ya cargada, se vuelven a pedir los periodos y el listado, y Oct figura cerrado', async () => {
    datosDeCierre()
    datosDeFacturacion()
    const { router } = await abrirCierre('/facturacion', ['finanzas'])
    const pedidos = (tabla: string): number => supabaseFalso.from.mock.calls.filter((c) => c[0] === tabla).length
    const periodosAntes = pedidos('v_periodos')
    const listadoAntes = pedidos('v_facturas_listado')
    await router.push('/cierre/2026-10')
    await flushPromises()
    responderTabla('v_periodos', PERIODOS_OCT_CERRADO)
    responderTabla('v_estado_cierre', [FILAS_CIERRE[0], FILAS_CIERRE[1], MES_OCT_CERRADO, MES_SEP, MES_AGO])
    await clic('Cerrar Oct 2026')
    expect(avisoActual()).toBe('Oct 2026 cerrado.')
    expect(pedidos('v_periodos')).toBeGreaterThan(periodosAntes)
    expect(pedidos('v_facturas_listado')).toBeGreaterThan(listadoAntes)
    expect(usePeriodosStore().filas.find((p) => p.mes === '2026-10-01')?.estado).toBe('cerrado')
  })
})
