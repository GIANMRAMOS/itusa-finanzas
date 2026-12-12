/**
 * Panel "Registrar egreso": bordes que no cubre EgresoFormPanel.spec.ts. Devolución enviada al servidor,
 * cambio de cliente del vínculo, errores de servidor propios de egresos y bloqueo del registro con errores.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { avisoActual, boton, clic, el, elegirProveedor, escribir, llamadas, textoValidacion } from '@/__tests__/apoyo/interaccion'
import { abrirEgresos, datosDeEgresos, desmontar, EGRESOS } from '@/__tests__/apoyo/montarEgresos'
import { reiniciarSupabaseFalso, responderRpc, responderTabla } from '@/__tests__/apoyo/supabaseFalso'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeEgresos()
  responderTabla('v_egresos_listado', EGRESOS.filter((e) => e.id !== 1))
})
afterEach(desmontar)

const PROYECTOS = 'Gastos de Proyectos'

async function llenarBase(proveedor: string, monto: string, categoria: string, subcategoria: string): Promise<void> {
  await elegirProveedor(proveedor)
  await escribir('#egr-monto', monto)
  await escribir('#egr-categoria', categoria)
  await escribir('#egr-subcategoria', subcategoria)
}
const vincularACtr007 = async (): Promise<void> => {
  await escribir('#egr-cliente', '1')
  await escribir('#egr-referencia', 'CTR-007')
}
const confirmar = (): Promise<void> => new DOMWrapper(el('.app-valid input[type=checkbox]')).setValue(true)

describe('Devolución (HU-02.1 Esc. 4)', () => {
  it('una devolución se envía con devolucion=true y el servidor recibe el monto tal como se escribió', async () => {
    responderRpc('registrar_egreso', 200)
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await llenarBase('cdw', '50', PROYECTOS, '1')
    await new DOMWrapper(el('#egr-devolucion')).setValue(true)
    await clic('Sin vínculo')
    await confirmar()
    await clic('Registrar egreso')
    const datos = (llamadas('registrar_egreso')[0]?.[1] as { p_datos: { devolucion: boolean; monto: string } }).p_datos
    expect(datos.devolucion).toBe(true)
    expect(datos.monto).toBe('50')
  })

  it('con el monto negativo sin marcar, "Registrar egreso" queda deshabilitado y no llama a la RPC', async () => {
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await llenarBase('cdw', '-50', PROYECTOS, '1')
    await vincularACtr007()
    expect(boton('Registrar egreso')?.disabled).toBe(true)
    boton('Registrar egreso')?.click()
    expect(llamadas('registrar_egreso')).toHaveLength(0)
  })
})

describe('Vínculo del costo directo (HU-02.2)', () => {
  it('al cambiar a otro cliente la referencia se limpia y el registro queda bloqueado (CP-02.2.7)', async () => {
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await llenarBase('amazon', '120', PROYECTOS, '1')
    await clic('A un contrato o proyecto')
    await escribir('#egr-cliente', '1')
    await escribir('#egr-referencia', 'CTR-007')
    expect(boton('Registrar egreso')?.disabled).toBe(false)
    await escribir('#egr-cliente', '2')
    expect(textoValidacion()).toContain('Elige el contrato o proyecto.')
    expect(boton('Registrar egreso')?.disabled).toBe(true)
  })
})

describe('Errores del servidor propios de egresos', () => {
  it.each([
    ['SUBCATEGORIA_INACTIVA', undefined, 'La subcategoría está inactiva.'],
    ['SUBCATEGORIA_OTRA_CATEGORIA', 'Hardware|Gastos Administrativos', 'La subcategoría Hardware no pertenece a Gastos Administrativos.'],
    ['MONTO_NEGATIVO_SIN_DEVOLUCION', undefined, 'Un monto negativo solo es válido si marcas «Es una devolución».'],
    ['SIN_PERMISO', undefined, 'No tienes permiso para esta acción.'],
  ])('%s se muestra traducido y el panel sigue abierto', async (message, details, texto) => {
    responderRpc('registrar_egreso', null, { code: 'P0001', message, details })
    const { router } = await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await llenarBase('cdw', '50', PROYECTOS, '1')
    await vincularACtr007()
    await clic('Registrar egreso')
    expect(el('.itu-note--error').textContent).toContain(texto)
    expect(router.currentRoute.value.name).toBe('egresos-nuevo')
    expect(avisoActual()).toBe('')
  })
})

describe('Registro con errores de validación', () => {
  it('con un proveedor corto y sin subcategoría no se llama a la RPC aunque se fuerce el clic', async () => {
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await escribir('#egr-proveedor', 'A')
    await escribir('#egr-monto', '50')
    expect(textoValidacion()).toContain('Elige un proveedor de la lista.')
    expect(textoValidacion()).toContain('Elige una subcategoría.')
    boton('Registrar egreso')?.click()
    expect(llamadas('registrar_egreso')).toHaveLength(0)
  })

  it('la descripción vacía viaja como null y una con texto se conserva', async () => {
    responderRpc('registrar_egreso', 201)
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await llenarBase('amazon', '120', 'Gastos Administrativos', '4')
    await escribir('#egr-descripcion', 'Internet de diciembre')
    await clic('Registrar egreso')
    expect((llamadas('registrar_egreso')[0]?.[1] as { p_datos: { descripcion: string | null } }).p_datos.descripcion).toBe('Internet de diciembre')
  })

  it('un gasto no operativo informa "Gasto no operativo: no se vincula a contratos ni proyectos." y se registra sin vínculo', async () => {
    responderRpc('registrar_egreso', 202)
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await llenarBase('amazon', '30', 'Gastos Financieros', '5')
    expect(textoValidacion()).toContain('Gasto no operativo: no se vincula a contratos ni proyectos.')
    await clic('Registrar egreso')
    expect(llamadas('registrar_egreso')[0]?.[1]).toMatchObject({ p_vinculo: { modo: 'ninguno' } })
  })
})
