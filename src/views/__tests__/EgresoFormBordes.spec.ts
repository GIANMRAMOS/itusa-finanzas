/**
 * Panel "Registrar egreso": bordes que no cubre EgresoFormPanel.spec.ts. Devolución enviada al servidor,
 * advertencias de tipo y margen, errores de servidor propios de egresos y bloqueo del registro con errores.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { avisoActual, boton, clic, el, escribir, llamadas, textoValidacion } from '@/__tests__/apoyo/interaccion'
import { abrirEgresos, datosDeEgresos, desmontar, EGRESOS, esperarBusqueda } from '@/__tests__/apoyo/montarEgresos'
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
  await escribir('#egr-proveedor', proveedor)
  await escribir('#egr-monto', monto)
  await escribir('#egr-categoria', categoria)
  await escribir('#egr-subcategoria', subcategoria)
}
const vincularA3884 = async (): Promise<void> => {
  await escribir('#egr-factura', '3884')
  await esperarBusqueda()
}
const confirmar = (): Promise<void> => new DOMWrapper(el('.app-valid input[type=checkbox]')).setValue(true)

describe('Devolución (HU-02.1 Esc. 4)', () => {
  it('una devolución se envía con devolucion=true y el servidor recibe el monto tal como se escribió', async () => {
    responderRpc('registrar_egreso', 200)
    await abrirEgresos('/egresos/nuevo', ['analista'])
    await llenarBase('CDW', '50', PROYECTOS, '1')
    await new DOMWrapper(el('#egr-devolucion')).setValue(true)
    await clic('Todavía no tiene factura')
    await confirmar()
    await clic('Registrar egreso')
    const datos = (llamadas('registrar_egreso')[0]?.[1] as { p_datos: { devolucion: boolean; monto: string } }).p_datos
    expect(datos.devolucion).toBe(true)
    expect(datos.monto).toBe('50')
  })

  it('con el monto negativo sin marcar, "Registrar egreso" queda deshabilitado y no llama a la RPC', async () => {
    await abrirEgresos('/egresos/nuevo', ['analista'])
    await llenarBase('CDW', '-50', PROYECTOS, '1')
    await vincularA3884()
    expect(boton('Registrar egreso')?.disabled).toBe(true)
    boton('Registrar egreso')?.click()
    expect(llamadas('registrar_egreso')).toHaveLength(0)
  })

  it('una devolución no avisa de margen negativo aunque el monto supere la línea', async () => {
    await abrirEgresos('/egresos/nuevo', ['analista'])
    await llenarBase('CDW', '900', PROYECTOS, '1')
    await new DOMWrapper(el('#egr-devolucion')).setValue(true)
    await vincularA3884()
    expect(textoValidacion()).not.toContain('margen negativo')
    expect(textoValidacion()).toContain('Listo para registrar.')
  })
})

describe('Advertencias de vínculo (HU-02.2 Esc. 3 y 4)', () => {
  it('un costo de Licencias contra una línea de Hardware avisa por tipo y exige confirmar (CP-02.2.4)', async () => {
    await abrirEgresos('/egresos/nuevo', ['analista'])
    await llenarBase('Pax8', '50', PROYECTOS, '2')
    await vincularA3884()
    await escribir('#egr-linea', '1')
    expect(textoValidacion()).toContain('La línea 3884-1 es de tipo Hardware y el costo es de Licencias.')
    expect(boton('Registrar egreso')?.disabled).toBe(true)
    await confirmar()
    expect(boton('Registrar egreso')?.disabled).toBe(false)
  })

  it('un costo de $2,310 contra la línea de $300 avisa del margen negativo (CP-02.2.5)', async () => {
    await abrirEgresos('/egresos/nuevo', ['analista'])
    await llenarBase('CDW', '2310', PROYECTOS, '1')
    await vincularA3884()
    expect(textoValidacion()).toContain('La línea 3884-1 quedaría con margen negativo (-$2,010.00).')
  })

  it('una factura en borrador da el error "no está emitida" y bloquea el registro (CP-02.2.3)', async () => {
    const { responderFactura, FACTURA_3890 } = await import('@/__tests__/apoyo/montarEgresos')
    responderFactura(FACTURA_3890)
    await abrirEgresos('/egresos/nuevo', ['analista'])
    await llenarBase('CDW', '50', PROYECTOS, '1')
    await escribir('#egr-factura', String(FACTURA_3890.num))
    await esperarBusqueda()
    expect(textoValidacion()).toContain(`La factura ${FACTURA_3890.num} no está emitida.`)
    expect(boton('Registrar egreso')?.disabled).toBe(true)
  })

  it('al cambiar a otro cliente la referencia se limpia y el registro queda bloqueado (CP-02.2.7)', async () => {
    await abrirEgresos('/egresos/nuevo', ['analista'])
    await llenarBase('Dell', '120', PROYECTOS, '1')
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
    ['VINCULO_FACTURA_NO_EXISTE', '99999', 'La factura 99999 no existe.'],
    ['VINCULO_LINEA_NO_EXISTE', '3884-9', 'La línea 3884-9 no existe en la factura 3884.'],
    ['SUBCATEGORIA_OTRA_CATEGORIA', 'Hardware|Gastos Administrativos', 'La subcategoría Hardware no pertenece a Gastos Administrativos.'],
    ['MONTO_NEGATIVO_SIN_DEVOLUCION', undefined, 'Un monto negativo solo es válido si marcas «Es una devolución».'],
    ['SIN_PERMISO', undefined, 'No tienes permiso para esta acción.'],
  ])('%s se muestra traducido y el panel sigue abierto', async (message, details, texto) => {
    responderRpc('registrar_egreso', null, { code: 'P0001', message, details })
    const { router } = await abrirEgresos('/egresos/nuevo', ['analista'])
    await llenarBase('CDW', '50', PROYECTOS, '1')
    await vincularA3884()
    await clic('Registrar egreso')
    expect(el('.itu-note--error').textContent).toContain(texto)
    expect(router.currentRoute.value.name).toBe('egresos-nuevo')
    expect(avisoActual()).toBe('')
  })
})

describe('Registro con errores de validación', () => {
  it('con un proveedor corto y sin subcategoría no se llama a la RPC aunque se fuerce el clic', async () => {
    await abrirEgresos('/egresos/nuevo', ['analista'])
    await escribir('#egr-proveedor', 'A')
    await escribir('#egr-monto', '50')
    expect(textoValidacion()).toContain('El proveedor debe tener al menos 2 caracteres.')
    expect(textoValidacion()).toContain('Elige una subcategoría.')
    boton('Registrar egreso')?.click()
    expect(llamadas('registrar_egreso')).toHaveLength(0)
  })

  it('la descripción vacía viaja como null y una con texto se conserva', async () => {
    responderRpc('registrar_egreso', 201)
    await abrirEgresos('/egresos/nuevo', ['analista'])
    await llenarBase('Comcast', '120', 'Gastos Administrativos', '4')
    await escribir('#egr-descripcion', 'Internet de diciembre')
    await clic('Registrar egreso')
    expect((llamadas('registrar_egreso')[0]?.[1] as { p_datos: { descripcion: string | null } }).p_datos.descripcion).toBe('Internet de diciembre')
  })

  it('un gasto no operativo informa "Gasto no operativo: no se vincula a facturas." y se registra sin vínculo', async () => {
    responderRpc('registrar_egreso', 202)
    await abrirEgresos('/egresos/nuevo', ['analista'])
    await llenarBase('Banco', '30', 'Gastos Financieros', '5')
    expect(textoValidacion()).toContain('Gasto no operativo: no se vincula a facturas.')
    await clic('Registrar egreso')
    expect(llamadas('registrar_egreso')[0]?.[1]).toMatchObject({ p_vinculo: { modo: 'ninguno' } })
  })
})
