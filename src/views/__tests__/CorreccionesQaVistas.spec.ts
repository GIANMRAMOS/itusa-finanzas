/**
 * Correcciones QA (014), nivel de pantalla: la cota de fecha en el panel de egreso y el rechazo silencioso
 * de RLS (0 filas) en las pantallas de maestros.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { avisoActual, boton, clic, el, elegirProveedor, escribir, llamadas, textoValidacion } from '@/__tests__/apoyo/interaccion'
import { abrirEgresos, datosDeEgresos, desmontar, EGRESOS } from '@/__tests__/apoyo/montarEgresos'
import { abrirMaestro, datosDeMaestros, desmontarMaestro } from '@/__tests__/apoyo/montarMaestros'
import { reiniciarSupabaseFalso, responderEscritura, responderRpc, responderTabla } from '@/__tests__/apoyo/supabaseFalso'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
})

describe('Registrar egreso: cota de fecha (QA-FUN-01)', () => {
  beforeEach(() => {
    datosDeEgresos()
    responderTabla('v_egresos_listado', EGRESOS.filter((e) => e.id !== 1))
  })
  afterEach(desmontar)

  async function llenar(): Promise<void> {
    await elegirProveedor('cdw')
    await escribir('#egr-monto', '50')
    await escribir('#egr-categoria', 'Gastos de Proyectos')
    await escribir('#egr-subcategoria', '1')
    await escribir('#egr-cliente', '1')
    await escribir('#egr-referencia', 'CTR-007')
  }

  it('2024-12-31 muestra el error y bloquea el registro sin llamar a la RPC', async () => {
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await llenar()
    await escribir('#egr-fecha', '2024-12-31')
    expect(textoValidacion()).toContain('La fecha de pago es anterior al inicio del sistema (Ene 2025).')
    expect(boton('Registrar egreso')?.disabled).toBe(true)
    boton('Registrar egreso')?.click()
    expect(llamadas('registrar_egreso')).toHaveLength(0)
  })

  it('2025-01-01 no muestra el error de cota', async () => {
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await llenar()
    await escribir('#egr-fecha', '2025-01-01')
    expect(textoValidacion()).not.toContain('anterior al inicio del sistema')
  })

  it('si la RPC responde FECHA_ANTERIOR_A_SISTEMA con detalle, el panel muestra el texto con el mes', async () => {
    responderRpc('registrar_egreso', null, { code: 'P0001', message: 'FECHA_ANTERIOR_A_SISTEMA', details: '2025-01' })
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await llenar()
    await clic('Registrar egreso')
    expect(el('.itu-note--error').textContent).toContain('La fecha es anterior al inicio del sistema (Ene 2025).')
    expect(avisoActual()).toBe('')
  })
})

describe('Maestros: 0 filas afectadas por RLS (QA-FUN-04)', () => {
  beforeEach(datosDeMaestros)
  afterEach(desmontarMaestro)

  it('Parámetros: muestra el error de permiso y no avisa «Parámetros guardados.»', async () => {
    await abrirMaestro('/maestros/parametros', ['admin'])
    responderEscritura('parametros', [])
    await escribir('#par-umbral', '1500')
    await clic('Guardar parámetros')
    expect(document.body.textContent).toContain('No tienes permiso para esta acción.')
    expect(avisoActual()).not.toContain('guardados')
  })

  it('Categorías: muestra el error de permiso y no avisa «Subcategoría guardada.»', async () => {
    await abrirMaestro('/maestros/categorias/1', ['admin'])
    responderEscritura('categorias_gasto', null)
    await escribir('#cat-naturaleza', 'general')
    await new DOMWrapper(el('.itu-check input')).setValue(true)
    await clic('Guardar')
    expect(document.body.textContent).toContain('No tienes permiso para esta acción.')
    expect(avisoActual()).not.toContain('guardada')
  })

  it('un error real de la base (23505) no se disfraza de SIN_PERMISO', async () => {
    await abrirMaestro('/maestros/parametros', ['admin'])
    responderEscritura('parametros', null, { code: '23505', message: 'duplicate key' })
    await escribir('#par-umbral', '1500')
    await clic('Guardar parámetros')
    expect(document.body.textContent).not.toContain('No tienes permiso para esta acción.')
    expect(avisoActual()).not.toContain('guardados')
  })
})
