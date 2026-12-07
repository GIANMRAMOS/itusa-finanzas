/**
 * Panel de factura (nueva y edición de borrador): CP-01.1.1 a CP-01.1.9, CP-01.2.1 a CP-01.2.3 y permisos.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { reiniciarSupabaseFalso, responderRpc, responderTabla, supabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import { abrirFacturacion, datosDeFacturacion, desmontar, FACTURAS } from '@/__tests__/apoyo/montarFacturacion'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeFacturacion()
})
afterEach(desmontar)

const el = <T extends Element = HTMLElement>(selector: string): T => {
  const e = document.body.querySelector<T>(selector)
  if (!e) throw new Error(`No se encontró ${selector}`)
  return e
}
const escribir = async (selector: string, valor: string) => {
  await new DOMWrapper(el(selector)).setValue(valor)
}
const boton = (texto: string): HTMLButtonElement | undefined =>
  Array.from(document.body.querySelectorAll('button')).find((b) => (b.textContent ?? '').trim() === texto)
const clic = async (texto: string) => {
  const b = boton(texto)
  if (!b) throw new Error(`No hay botón "${texto}"`)
  await new DOMWrapper(b).trigger('click')
  await flushPromises()
}
const textoValidacion = () => document.body.querySelector('.app-valid')?.textContent ?? ''
const avisoActual = () => document.body.querySelector('.app-toast')?.textContent?.trim() ?? ''
const llamadas = (rpc: string) => supabaseFalso.rpc.mock.calls.filter((c) => c[0] === rpc)

/** Completa Brickell, CTR-007 y una línea MI:MS:LA (el precio sale del servicio: $1,850.00). */
async function llenarFacturaValida(): Promise<void> {
  await escribir('#fac-cliente', '1')
  await escribir('#fac-ref', 'CTR-007')
  await escribir('select[aria-label="Servicio de la línea 1"]', 'MI:MS:LA')
  await flushPromises()
}

describe('Nueva factura', () => {
  it('abre con el número sugerido, la fecha de hoy y Emitir deshabilitado con "corrige N errores" (CP-01.1.2)', async () => {
    await abrirFacturacion('/facturacion/nueva', ['analista'])
    expect(el<HTMLInputElement>('#fac-num').value).toBe('3891')
    expect(el<HTMLInputElement>('#fac-fecha').value).toBe('2026-12-05')
    expect(boton('Emitir factura')?.disabled).toBe(true)
    expect(boton('Guardar borrador')?.disabled).toBe(true)
    expect(textoValidacion()).toContain('Elige un cliente.')
    expect(document.body.textContent).toMatch(/Emitir está deshabilitado: corrige \d+ errores\./)
  })

  it('con datos válidos emite, avisa "Factura 3891 emitida." y vuelve al listado (CP-01.1.1)', async () => {
    responderRpc('emitir_factura', 99)
    const { router } = await abrirFacturacion('/facturacion/nueva', ['analista'])
    await llenarFacturaValida()
    expect(textoValidacion()).toContain('Lista para emitir.')
    expect(el('.app-big').textContent).toContain('$1,850.00')
    expect(el('.app-big').textContent).toContain('1 líneas · Recurrente (anual)')
    await clic('Emitir factura')
    const [, argumentos] = llamadas('emitir_factura')[0] as [string, Record<string, unknown>]
    expect(argumentos).toMatchObject({ p_id: null, p_advertencias: [] })
    expect(argumentos.p_datos).toMatchObject({ num: '3891', fecha: '2026-12-05', cliente_id: 1, contrato_id: 1, proyecto_id: null })
    expect(argumentos.p_lineas).toEqual([{ servicio_codigo: 'MI:MS:LA', descripcion: 'Servicio administrado', cantidad: '1', precio: '1850' }])
    expect(avisoActual()).toBe('Factura 3891 emitida.')
    expect(router.currentRoute.value.name).toBe('facturacion')
  })

  it('un número repetido muestra su error (CP-01.1.3)', async () => {
    await abrirFacturacion('/facturacion/nueva', ['analista'])
    await escribir('#fac-num', '3884')
    expect(textoValidacion()).toContain('La factura 3884 ya existe.')
  })

  it('un posible duplicado exige marcar la casilla y manda las advertencias (CP-01.1.6)', async () => {
    responderTabla('v_facturas_listado', [
      ...FACTURAS,
      { ...FACTURAS[4], id: 7, num: 3885, fecha: '2026-12-03', total: 1850, descripciones: 'Otra' },
    ])
    responderRpc('emitir_factura', 100)
    await abrirFacturacion('/facturacion/nueva', ['analista'])
    await llenarFacturaValida()
    expect(textoValidacion()).toContain('Posible duplicado: la factura 3885 del 2026-12-03')
    expect(boton('Emitir factura')?.disabled).toBe(true)
    expect(document.body.textContent).toContain('Marca «Revisé las advertencias…» para habilitar la emisión.')
    await new DOMWrapper(el('.app-valid input[type=checkbox]')).setValue(true)
    expect(boton('Emitir factura')?.disabled).toBe(false)
    await clic('Emitir factura')
    const argumentos = llamadas('emitir_factura')[0]?.[1] as { p_advertencias: string[] }
    expect(argumentos.p_advertencias).toHaveLength(1)
    expect(argumentos.p_advertencias[0]).toContain('Posible duplicado')
  })

  it('guarda un borrador con líneas completas y avisa que no cuenta hasta emitirse (CP-01.2.1)', async () => {
    responderRpc('guardar_borrador', 101)
    await abrirFacturacion('/facturacion/nueva', ['analista'])
    await llenarFacturaValida()
    expect(boton('Guardar borrador')?.disabled).toBe(false)
    await clic('Guardar borrador')
    expect(llamadas('guardar_borrador')).toHaveLength(1)
    expect(avisoActual()).toBe('Borrador 3891 guardado: no cuenta hasta emitirse.')
  })

  it('con una línea incompleta no se puede guardar el borrador (D13, CP-01.2.2)', async () => {
    await abrirFacturacion('/facturacion/nueva', ['analista'])
    await escribir('#fac-cliente', '1')
    expect(boton('Guardar borrador')?.disabled).toBe(true)
    expect(textoValidacion()).toContain('Línea 1: elige un código de servicio.')
  })

  it('un error del servidor se muestra traducido en el panel', async () => {
    responderRpc('emitir_factura', null, { code: 'P0001', message: 'MES_CERRADO', details: 'facturas: el mes 2026-09 está cerrado.' })
    await abrirFacturacion('/facturacion/nueva', ['analista'])
    await llenarFacturaValida()
    await clic('Emitir factura')
    expect(el('.itu-note--error').textContent).toContain('Sep 2026 está cerrado')
  })

  it('elegir un servicio completa el precio y la descripción', async () => {
    await abrirFacturacion('/facturacion/nueva', ['analista'])
    await escribir('select[aria-label="Servicio de la línea 1"]', 'BI:PC:LA')
    expect(el<HTMLInputElement>('input[aria-label="Precio de la línea 1"]').value).toBe('95')
    expect(el<HTMLInputElement>('input[aria-label="Descripción de la línea 1"]').value).toBe('Soporte de PC')
  })

  it('cambiar de cliente limpia la referencia', async () => {
    await abrirFacturacion('/facturacion/nueva', ['analista'])
    await escribir('#fac-cliente', '1')
    await escribir('#fac-ref', 'CTR-007')
    expect(el<HTMLSelectElement>('#fac-ref').value).toBe('CTR-007')
    await escribir('#fac-cliente', '')
    expect(el<HTMLSelectElement>('#fac-ref').value).toBe('')
  })

  it('desde un proyecto (?cliente&proyecto) precarga cliente y referencia', async () => {
    await abrirFacturacion('/facturacion/nueva?cliente=1&proyecto=1', ['analista'])
    expect(el<HTMLSelectElement>('#fac-cliente').value).toBe('1')
    expect(el<HTMLSelectElement>('#fac-ref').value).toBe('PRY-1287')
    expect(el('.app-big').textContent).toContain('Proyecto')
  })
})

describe('Editar un borrador', () => {
  beforeEach(() => {
    responderTabla('v_factura_lineas', [
      { id: 31, factura_id: 2, n: 1, servicio_codigo: 'MI:MS:LA', linea: 'MI', tipo: 'LA', linea_nombre_corto: 'Managed IT', descripcion: 'Servicio administrado', cantidad: 1, precio: null, subtotal: null, costo_directo: 0, mano_obra: 0, margen: 0, margen_pct: null, egresos_vinculados: 0, tickets: 0 },
    ])
  })

  it('muestra "Editando el borrador 3890." con sus datos y la línea sin precio', async () => {
    await abrirFacturacion('/facturacion/3890/editar', ['analista'])
    expect(document.body.textContent).toContain('Editando el borrador 3890.')
    expect(document.querySelector('.app-drawer')?.getAttribute('aria-label')).toBe('Editar y emitir 3890')
    expect(el<HTMLInputElement>('#fac-num').value).toBe('3890')
    expect(el<HTMLInputElement>('input[aria-label="Precio de la línea 1"]').value).toBe('')
    expect(textoValidacion()).toContain('Línea 1: el precio debe ser ≥ $0.')
    expect(boton('Emitir factura')?.disabled).toBe(true)
  })

  it('al completar el precio emite sobre el mismo id del borrador (CP-01.2.3)', async () => {
    responderRpc('emitir_factura', 2)
    await abrirFacturacion('/facturacion/3890/editar', ['analista'])
    await escribir('input[aria-label="Precio de la línea 1"]', '500')
    await clic('Emitir factura')
    expect(llamadas('emitir_factura')[0]?.[1]).toMatchObject({ p_id: 2 })
    expect(avisoActual()).toBe('Factura 3890 emitida.')
  })

  it('una factura emitida no se puede editar', async () => {
    await abrirFacturacion('/facturacion/3889/editar', ['analista'])
    expect(document.body.textContent).toContain('Esta factura ya no se puede editar')
  })

  it('un número inexistente avisa que la factura ya no existe', async () => {
    await abrirFacturacion('/facturacion/9999/editar', ['analista'])
    expect(document.body.textContent).toContain('La factura ya no existe')
  })
})

describe('Permisos', () => {
  it.each(['gerencia', 'aprobador', 'cierre', 'maestros', 'admin'])('el rol %s no entra a nueva ni a editar', async (rol) => {
    const { router } = await abrirFacturacion('/facturacion/nueva', [rol])
    expect(router.currentRoute.value.name).toBe('sin-permiso')
    await router.push('/facturacion/3890/editar')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('sin-permiso')
  })
})
