/**
 * Panel "Registrar egreso": CP-02.1.1 a CP-02.1.8, vínculos, errores del servidor y permisos.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper, flushPromises } from '@vue/test-utils'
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
  // Sin el CDW de hace dos días, para que el caso feliz no sea un duplicado.
  responderTabla('v_egresos_listado', EGRESOS.filter((e) => e.id !== 1))
})
afterEach(desmontar)

const CATEGORIA_PROYECTOS = 'Gastos de Proyectos'

/** Datos base: proveedor, monto, categoría y subcategoría (1 = Hardware, 2 = Licencias, 4 = Telefonía). */
async function llenarBase(proveedor: string, monto: string, categoria: string, subcategoria: string): Promise<void> {
  await escribir('#egr-proveedor', proveedor)
  await escribir('#egr-monto', monto)
  await escribir('#egr-categoria', categoria)
  await escribir('#egr-subcategoria', subcategoria)
}

/** Vincula a la factura 3884 y espera a que termine la búsqueda. */
async function vincularA3884(): Promise<void> {
  await escribir('#egr-factura', '3884')
  await esperarBusqueda()
}

const textoPanel = (): string => document.querySelector('.app-drawer')?.textContent ?? ''

describe('Apertura del formulario', () => {
  it('abre con la fecha de hoy, Registrar deshabilitado y la ayuda con los errores', async () => {
    await abrirEgresos('/egresos/nuevo', ['analista'])
    expect(el<HTMLInputElement>('#egr-fecha').value).toBe('2026-12-05')
    expect(boton('Registrar egreso')?.disabled).toBe(true)
    expect(textoValidacion()).toContain('El proveedor debe tener al menos 2 caracteres.')
    expect(document.body.textContent).toMatch(/Registrar está deshabilitado: corrige \d+ errores\./)
  })

  it('Naturaleza y Grupo son de solo lectura y se deducen de la subcategoría', async () => {
    await abrirEgresos('/egresos/nuevo', ['analista'])
    expect(document.querySelector('#egr-naturaleza')).toBeNull()
    expect(document.querySelector('#egr-grupo')).toBeNull()
    await escribir('#egr-categoria', CATEGORIA_PROYECTOS)
    await escribir('#egr-subcategoria', '2')
    const lectura = Array.from(document.querySelectorAll('.app-ro')).map((e) => e.textContent ?? '')
    expect(lectura.some((t) => t.includes('Naturaleza') && t.includes('Directo'))).toBe(true)
    expect(lectura.some((t) => t.includes('Grupo') && t.includes('Licencias'))).toBe(true)
    expect(el('.app-big').textContent).toContain('Directo · Licencias')
  })

  it('el select de subcategoría solo muestra las activas de la categoría; cambiar la categoría la limpia', async () => {
    await abrirEgresos('/egresos/nuevo', ['analista'])
    await escribir('#egr-categoria', CATEGORIA_PROYECTOS)
    const opciones = Array.from(el<HTMLSelectElement>('#egr-subcategoria').options).map((o) => o.text)
    expect(opciones).toEqual(['Elige una subcategoría', 'Hardware', 'Licencias', 'Subcontratistas'])
    await escribir('#egr-subcategoria', '1')
    expect(el<HTMLSelectElement>('#egr-subcategoria').value).toBe('1')
    await escribir('#egr-categoria', 'Gastos Administrativos')
    expect(el<HTMLSelectElement>('#egr-subcategoria').value).toBe('')
  })
})

describe('Registro con vínculo a factura', () => {
  it('con datos válidos registra, avisa "Egreso registrado y aprobado." y vuelve al listado (CP-02.1.1)', async () => {
    responderRpc('registrar_egreso', 99)
    const { router } = await abrirEgresos('/egresos/nuevo', ['analista'])
    await llenarBase('CDW', '186.50', CATEGORIA_PROYECTOS, '1')
    await vincularA3884()
    expect(textoValidacion()).toContain('Listo para registrar.')
    expect(el('.app-big').textContent).toContain('$186.50')
    await clic('Registrar egreso')
    const [, argumentos] = llamadas('registrar_egreso')[0] as [string, Record<string, unknown>]
    expect(argumentos.p_datos).toMatchObject({
      fecha: '2026-12-05', proveedor: 'CDW', monto: '186.50', devolucion: false, subcategoria_id: 1, categoria: CATEGORIA_PROYECTOS, descripcion: null,
    })
    expect(argumentos.p_vinculo).toEqual({ modo: 'factura', factura_num: '3884', linea_n: 1 })
    expect(argumentos.p_advertencias).toEqual([])
    expect(avisoActual()).toBe('Egreso registrado y aprobado.')
    expect(router.currentRoute.value.name).toBe('egresos')
  })

  it('un monto desde el umbral queda pendiente y el aviso lo dice (CP-02.1.2)', async () => {
    responderRpc('registrar_egreso', 100)
    await abrirEgresos('/egresos/nuevo', ['analista'])
    await llenarBase('Pax8', '2310', CATEGORIA_PROYECTOS, '2')
    await vincularA3884()
    expect(textoValidacion()).toContain('Quedará pendiente de aprobación (≥ $1,000).')
    // La línea LI de $1,000 queda con margen negativo: es una advertencia que se confirma.
    await new DOMWrapper(el('.app-valid input[type=checkbox]')).setValue(true)
    await clic('Registrar egreso')
    expect(llamadas('registrar_egreso')[0]?.[1]).toMatchObject({ p_vinculo: { modo: 'factura', factura_num: '3884', linea_n: 2 } })
    expect(avisoActual()).toBe('Egreso registrado: pendiente de aprobación.')
  })

  it('una elección manual de línea viaja al servidor', async () => {
    responderRpc('registrar_egreso', 101)
    await abrirEgresos('/egresos/nuevo', ['analista'])
    await llenarBase('CDW', '50', CATEGORIA_PROYECTOS, '1')
    await vincularA3884()
    await escribir('#egr-linea', '2')
    await new DOMWrapper(el('.app-valid input[type=checkbox]')).setValue(true)
    await clic('Registrar egreso')
    expect(llamadas('registrar_egreso')[0]?.[1]).toMatchObject({ p_vinculo: { linea_n: 2 } })
  })
})

describe('Validación en vivo', () => {
  it('un mes cerrado y una fecha futura bloquean el registro (CP-02.1.4)', async () => {
    await abrirEgresos('/egresos/nuevo', ['analista'])
    await llenarBase('CDW', '50', CATEGORIA_PROYECTOS, '1')
    await vincularA3884()
    await escribir('#egr-fecha', '2026-09-10')
    expect(textoValidacion()).toContain('Sep 2026 está cerrado: no admite registros.')
    expect(boton('Registrar egreso')?.disabled).toBe(true)
    await escribir('#egr-fecha', '2026-12-06')
    expect(textoValidacion()).toContain('La fecha de pago no puede ser futura.')
    expect(boton('Registrar egreso')?.disabled).toBe(true)
  })

  it('un proveedor corto, un monto en cero y una factura inexistente se avisan', async () => {
    responderTabla('v_facturas_listado', null)
    await abrirEgresos('/egresos/nuevo', ['analista'])
    await llenarBase('A', '0', CATEGORIA_PROYECTOS, '1')
    await escribir('#egr-factura', '99999')
    await esperarBusqueda()
    expect(textoValidacion()).toContain('El proveedor debe tener al menos 2 caracteres.')
    expect(textoValidacion()).toContain('El monto debe ser distinto de $0.')
    expect(textoValidacion()).toContain('La factura 99999 no existe.')
    expect(boton('Registrar egreso')?.disabled).toBe(true)
  })

  it('un monto negativo exige la devolución; al marcarla se guarda negativo (CP-02.1.6)', async () => {
    await abrirEgresos('/egresos/nuevo', ['analista'])
    await llenarBase('CDW', '-50', CATEGORIA_PROYECTOS, '1')
    await vincularA3884()
    expect(textoValidacion()).toContain('Un monto negativo solo es válido si marcas «Es una devolución».')
    await new DOMWrapper(el('#egr-devolucion')).setValue(true)
    expect(textoValidacion()).not.toContain('Un monto negativo solo es válido')
    expect(el('.app-big').textContent).toContain('-$50.00')
    expect(boton('Registrar egreso')?.disabled).toBe(false)
  })

  it('una devolución con el monto escrito en positivo se muestra negativa', async () => {
    await abrirEgresos('/egresos/nuevo', ['analista'])
    await llenarBase('CDW', '50', CATEGORIA_PROYECTOS, '1')
    await new DOMWrapper(el('#egr-devolucion')).setValue(true)
    expect(el('.app-big').textContent).toContain('-$50.00')
  })

  it('un posible duplicado exige confirmar y manda las advertencias (CP-02.1.7)', async () => {
    responderTabla('v_egresos_listado', EGRESOS)
    responderRpc('registrar_egreso', 102)
    await abrirEgresos('/egresos/nuevo', ['analista'])
    await llenarBase('cdw ', '186.50', CATEGORIA_PROYECTOS, '1')
    await vincularA3884()
    expect(textoValidacion()).toContain('Posible duplicado: E-00001 (CDW, $186.50, 2026-12-03).')
    expect(boton('Registrar egreso')?.disabled).toBe(true)
    expect(document.body.textContent).toContain('Marca «Revisé las advertencias…» para habilitar el registro.')
    await new DOMWrapper(el('.app-valid input[type=checkbox]')).setValue(true)
    expect(boton('Registrar egreso')?.disabled).toBe(false)
    await clic('Registrar egreso')
    const advertencias = (llamadas('registrar_egreso')[0]?.[1] as { p_advertencias: string[] }).p_advertencias
    expect(advertencias).toHaveLength(1)
    expect(advertencias[0]).toContain('Posible duplicado')
  })

  it('cambiar la advertencia después de confirmarla desmarca la casilla', async () => {
    await abrirEgresos('/egresos/nuevo', ['analista'])
    await llenarBase('CDW', '400', CATEGORIA_PROYECTOS, '1')
    await vincularA3884()
    expect(textoValidacion()).toContain('La línea 3884-1 quedaría con margen negativo (-$100.00).')
    await new DOMWrapper(el('.app-valid input[type=checkbox]')).setValue(true)
    expect(boton('Registrar egreso')?.disabled).toBe(false)
    await escribir('#egr-monto', '500')
    expect(textoValidacion()).toContain('(-$200.00)')
    expect(el<HTMLInputElement>('.app-valid input[type=checkbox]').checked).toBe(false)
    expect(boton('Registrar egreso')?.disabled).toBe(true)
  })
})

describe('Gasto general y otros vínculos', () => {
  it('un gasto general no muestra la sección de vínculo y viaja sin vínculo (CP-02.1.8)', async () => {
    responderRpc('registrar_egreso', 103)
    await abrirEgresos('/egresos/nuevo', ['analista'])
    await llenarBase('Comcast', '120', 'Gastos Administrativos', '4')
    expect(textoPanel()).not.toContain('Vínculo del costo directo')
    expect(textoValidacion()).toContain('Gasto general: no se vincula a facturas.')
    await clic('Registrar egreso')
    expect(llamadas('registrar_egreso')[0]?.[1]).toMatchObject({ p_vinculo: { modo: 'ninguno' } })
  })

  it('un directo sin vínculo avisa que quedará como observación y exige confirmar', async () => {
    responderRpc('registrar_egreso', 104)
    await abrirEgresos('/egresos/nuevo', ['analista'])
    await llenarBase('Graybar', '90', CATEGORIA_PROYECTOS, '1')
    await clic('Todavía no tiene factura')
    expect(textoValidacion()).toContain('Quedará sin vínculo: aparecerá como observación en el cierre del mes.')
    expect(boton('Registrar egreso')?.disabled).toBe(true)
    await new DOMWrapper(el('.app-valid input[type=checkbox]')).setValue(true)
    await clic('Registrar egreso')
    expect(llamadas('registrar_egreso')[0]?.[1]).toMatchObject({ p_vinculo: { modo: 'ninguno' } })
  })

  it('vinculado a un contrato envía el cliente y el contrato', async () => {
    responderRpc('registrar_egreso', 105)
    await abrirEgresos('/egresos/nuevo', ['analista'])
    await llenarBase('Dell', '120', CATEGORIA_PROYECTOS, '1')
    await clic('A un contrato o proyecto')
    expect(textoValidacion()).toContain('Elige el cliente del vínculo.')
    await escribir('#egr-cliente', '1')
    await escribir('#egr-referencia', 'CTR-007')
    await clic('Registrar egreso')
    expect(llamadas('registrar_egreso')[0]?.[1]).toMatchObject({ p_vinculo: { modo: 'referencia', cliente_id: 1, contrato_id: 1, proyecto_id: null } })
  })

  it('vinculado a un proyecto envía el proyecto', async () => {
    responderRpc('registrar_egreso', 106)
    await abrirEgresos('/egresos/nuevo', ['analista'])
    await llenarBase('Dell', '120', CATEGORIA_PROYECTOS, '1')
    await clic('A un contrato o proyecto')
    await escribir('#egr-cliente', '1')
    await escribir('#egr-referencia', 'PRY-1287')
    await clic('Registrar egreso')
    expect(llamadas('registrar_egreso')[0]?.[1]).toMatchObject({ p_vinculo: { modo: 'referencia', cliente_id: 1, contrato_id: null, proyecto_id: 1 } })
  })
})

describe('Errores del servidor y permisos', () => {
  it('un error del servidor se muestra traducido y no navega', async () => {
    responderRpc('registrar_egreso', null, { code: 'P0001', message: 'MES_CERRADO', details: 'egresos: el mes 2026-09 está cerrado.' })
    const { router } = await abrirEgresos('/egresos/nuevo', ['analista'])
    await llenarBase('CDW', '50', CATEGORIA_PROYECTOS, '1')
    await vincularA3884()
    await clic('Registrar egreso')
    expect(el('.itu-note--error').textContent).toContain('Sep 2026 está cerrado')
    expect(router.currentRoute.value.name).toBe('egresos-nuevo')
    expect(avisoActual()).toBe('')
  })

  it('Cancelar vuelve al listado sin llamar a la RPC', async () => {
    const { router } = await abrirEgresos('/egresos/nuevo', ['analista'])
    await clic('Cancelar')
    expect(router.currentRoute.value.name).toBe('egresos')
    expect(llamadas('registrar_egreso')).toHaveLength(0)
  })

  it.each(['gerencia', 'aprobador', 'cierre', 'maestros', 'admin'])('el rol %s no entra a /egresos/nuevo', async (rol) => {
    const { router } = await abrirEgresos('/egresos/nuevo', [rol])
    expect(router.currentRoute.value.name).toBe('sin-permiso')
    await flushPromises()
    expect(llamadas('registrar_egreso')).toHaveLength(0)
  })

  it('analista + aprobador sí entra', async () => {
    const { router } = await abrirEgresos('/egresos/nuevo', ['analista', 'aprobador'])
    expect(router.currentRoute.value.name).toBe('egresos-nuevo')
  })
})
