/**
 * Detalle de factura: alertas por situación, motivo de anulación, margen negativo, KPI y permisos por rol.
 * Cubre HU-01.3 Esc. 1 a 4, HU-01.4 Esc. 1 y 2, CP-01.3.1 a 01.3.6, CP-01.4.1, CP-01.4.3.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { reiniciarSupabaseFalso, responderRpc, responderTabla } from '@/__tests__/apoyo/supabaseFalso'
import { abrirFacturacion, datosDeFacturacion, desmontar, FACTURAS } from '@/__tests__/apoyo/montarFacturacion'
import { avisoActual, boton, clic, el, escribir, llamadas, panel } from '@/__tests__/apoyo/interaccion'
import { textosDeAcciones } from '@/__tests__/apoyo/montarFacturacion'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeFacturacion()
})
afterEach(desmontar)

const alerta = (): Element | null => document.querySelector('.app-drawer .itu-note')
const celdas = (selector: string): string[] => Array.from(document.querySelectorAll(selector)).map((c) => c.textContent?.trim() ?? '')

/** Cambia las filas del listado que cumplen `donde` (por número) con los campos de `cambios`. */
function modificar(num: number, cambios: Record<string, unknown>): void {
  responderTabla('v_facturas_listado', FACTURAS.map((f) => (f.num === num ? { ...f, ...cambios } : f)))
}

describe('Alertas del detalle: texto, tipo y ausencia de acciones', () => {
  it('histórica: aviso informativo, explica cómo corregirla y no ofrece acciones (CP-01.3.4)', async () => {
    await abrirFacturacion('/facturacion/3884', ['analista'])
    expect(alerta()?.textContent).toContain('Registro migrado de QuickBooks: solo lectura.')
    expect(alerta()?.textContent).toContain('Para corregirlo, registra el ajuste en un mes abierto.')
    expect(alerta()?.classList.contains('itu-note--error')).toBe(false)
    expect(alerta()?.getAttribute('role')).toBe('status')
    expect(textosDeAcciones()).not.toContain('Anular factura')
  })

  it('de lote: aviso informativo con el código del lote (CP-01.3.5)', async () => {
    await abrirFacturacion('/facturacion/3888', ['analista'])
    expect(alerta()?.textContent).toContain('Importada de QuickBooks (L-001): se corrige en QuickBooks y se vuelve a importar.')
    expect(alerta()?.classList.contains('itu-note--error')).toBe(false)
    expect(textosDeAcciones()).not.toContain('Anular factura')
  })

  it('de mes cerrado: alerta de error con su explicación (CP-01.3.6)', async () => {
    await abrirFacturacion('/facturacion/3870', ['analista'])
    expect(alerta()?.textContent).toContain('Sep 2026 está cerrado: no se puede modificar.')
    expect(alerta()?.textContent).toContain('Reabre el mes desde Cierre de periodo si es imprescindible.')
    expect(alerta()?.classList.contains('itu-note--error')).toBe(true)
    expect(alerta()?.getAttribute('role')).toBe('alert')
    expect(textosDeAcciones()).not.toContain('Anular factura')
  })

  it('con egresos vinculados: alerta de error con la cantidad exacta y sin botón Anular (CP-01.3.3)', async () => {
    modificar(3889, { egresos_vinculados: 2 })
    await abrirFacturacion('/facturacion/3889', ['analista'])
    expect(alerta()?.textContent).toContain('No se puede anular: tiene 2 egresos vinculados. Desvincúlalos primero.')
    expect(alerta()?.classList.contains('itu-note--error')).toBe(true)
    expect(textosDeAcciones()).not.toContain('Anular factura')
  })

  it('la histórica con egresos muestra la explicación de histórica, no la de egresos (prioridad)', async () => {
    await abrirFacturacion('/facturacion/3884', ['analista'])
    expect(panel()).not.toContain('No se puede anular')
  })

  it('una de lote en un mes cerrado muestra primero el mes cerrado', async () => {
    modificar(3888, { mes_cerrado: true, fecha: '2026-09-22', mes: '2026-09-01' })
    await abrirFacturacion('/facturacion/3888', ['analista'])
    expect(alerta()?.textContent).toContain('Sep 2026 está cerrado: no se puede modificar.')
    expect(panel()).not.toContain('se corrige en QuickBooks')
  })

  it('una emitida del sistema en mes abierto y sin egresos no tiene alerta y sí ofrece Anular', async () => {
    await abrirFacturacion('/facturacion/3889', ['analista'])
    expect(alerta()).toBeNull()
    expect(textosDeAcciones()).toContain('Anular factura')
  })

  it('un borrador de mes cerrado no ofrece editar ni eliminar', async () => {
    modificar(3890, { mes_cerrado: true })
    await abrirFacturacion('/facturacion/3890', ['analista'])
    expect(alerta()?.textContent).toContain('Dic 2026 está cerrado: no se puede modificar.')
    expect(textosDeAcciones()).not.toContain('Editar y emitir')
    expect(textosDeAcciones()).not.toContain('Eliminar borrador')
  })

  it('una anulada no ofrece ninguna acción y muestra su motivo', async () => {
    await abrirFacturacion('/facturacion/3880', ['analista'])
    for (const t of ['Anular factura', 'Editar y emitir', 'Eliminar borrador']) expect(textosDeAcciones()).not.toContain(t)
    expect(celdas('.app-drawer .kv td')).toContain('Error de cliente')
  })
})

describe('Anular con motivo (HU-01.3 Esc. 1 y 2)', () => {
  const abrirAnulacion = async () => {
    const r = await abrirFacturacion('/facturacion/3889', ['analista'])
    await clic('Anular factura')
    return r
  }

  it('al abrir: sin mensaje de error, Confirmar deshabilitado y el botón Anular se oculta', async () => {
    await abrirAnulacion()
    expect(boton('Confirmar anulación')?.disabled).toBe(true)
    expect(panel()).not.toContain('Mínimo 5 caracteres')
    expect(boton('Anular factura')).toBeUndefined()
  })

  it.each(['a', 'abc', 'abcd', '  abcd  '])('el motivo «%s» tiene menos de 5 caracteres: mensaje y Confirmar deshabilitado', async (motivo) => {
    await abrirAnulacion()
    await escribir('#fac-motivo', motivo)
    expect(panel()).toContain('Mínimo 5 caracteres')
    expect(boton('Confirmar anulación')?.disabled).toBe(true)
  })

  it('solo espacios: Confirmar deshabilitado y sin mensaje', async () => {
    await abrirAnulacion()
    await escribir('#fac-motivo', '       ')
    expect(boton('Confirmar anulación')?.disabled).toBe(true)
    expect(panel()).not.toContain('Mínimo 5 caracteres')
  })

  it('exactamente 5 caracteres habilita Confirmar y el mensaje desaparece', async () => {
    await abrirAnulacion()
    await escribir('#fac-motivo', 'abc')
    expect(panel()).toContain('Mínimo 5 caracteres')
    await escribir('#fac-motivo', 'abcde')
    expect(panel()).not.toContain('Mínimo 5 caracteres')
    expect(boton('Confirmar anulación')?.disabled).toBe(false)
  })

  it('el motivo se envía recortado y se avisa "Factura 3889 anulada."', async () => {
    responderRpc('anular_factura', null)
    const { router } = await abrirAnulacion()
    await escribir('#fac-motivo', '  Error de cliente  ')
    await clic('Confirmar anulación')
    expect(llamadas('anular_factura')).toHaveLength(1)
    expect(llamadas('anular_factura')[0]?.[1]).toEqual({ p_id: 5, p_motivo: 'Error de cliente' })
    expect(avisoActual()).toBe('Factura 3889 anulada.')
    expect(router.currentRoute.value.name).toBe('facturacion')
  })

  it('con el motivo corto, forzar el clic no llama a la RPC', async () => {
    await abrirAnulacion()
    await escribir('#fac-motivo', 'abc')
    boton('Confirmar anulación')!.click()
    await flushPromises()
    expect(llamadas('anular_factura')).toHaveLength(0)
  })

  it('Cancelar borra el motivo escrito: al reabrir el campo está vacío', async () => {
    await abrirAnulacion()
    await escribir('#fac-motivo', 'Error de cliente')
    await clic('Cancelar')
    expect(panel()).not.toContain('Confirmar anulación')
    expect(boton('Anular factura')).toBeDefined()
    await clic('Anular factura')
    expect(el<HTMLTextAreaElement>('#fac-motivo').value).toBe('')
  })

  it.each([
    ['FACTURA_CON_EGRESOS', '2', 'No se puede anular: tiene 2 egresos vinculados. Desvincúlalos primero.'],
    ['MES_CERRADO', 'facturas: el mes 2026-09 está cerrado.', 'Sep 2026 está cerrado: no admite registros, cambios, anulaciones ni reversiones.'],
    ['FACTURA_NO_EMITIDA', null, 'Solo se puede anular una factura emitida.'],
    ['FACTURA_HISTORICA', null, 'Registro migrado de QuickBooks: solo lectura.'],
    ['FACTURA_DE_LOTE', null, 'Factura importada de QuickBooks: se corrige en QuickBooks y se vuelve a importar.'],
    ['MOTIVO_CORTO', null, 'El motivo debe tener al menos 5 caracteres.'],
    ['SIN_PERMISO', null, 'No tienes permiso para esta acción.'],
  ])('si el servidor responde %s se muestra «%s» y el panel sigue abierto', async (codigo, details, texto) => {
    responderRpc('anular_factura', null, { code: 'P0001', message: codigo, details })
    const { router } = await abrirAnulacion()
    await escribir('#fac-motivo', 'Error de cliente')
    await clic('Confirmar anulación')
    expect(el('.app-drawer .itu-note--error').textContent?.trim()).toBe(texto)
    expect(router.currentRoute.value.name).toBe('facturacion-detalle')
    expect(avisoActual()).toBe('')
  })

  it('eliminar un borrador con error del servidor lo muestra traducido y no avisa éxito', async () => {
    responderRpc('eliminar_borrador', null, { code: 'P0001', message: 'FACTURA_NO_BORRADOR' })
    const { router } = await abrirFacturacion('/facturacion/3890', ['analista'])
    await clic('Eliminar borrador')
    expect(el('.app-drawer .itu-note--error').textContent?.trim()).toBe('La factura ya no es un borrador. Recarga la lista.')
    expect(router.currentRoute.value.name).toBe('facturacion-detalle')
    expect(avisoActual()).toBe('')
  })
})

describe('Margen y KPI (HU-01.4)', () => {
  it('el pie de la tabla de líneas cuadra: total − costo − mano de obra = margen (CP-01.4.1)', async () => {
    await abrirFacturacion('/facturacion/3889', ['analista'])
    const pie = celdas('.app-drawer tfoot td').filter(Boolean)
    expect(pie).toEqual(['Total', '$2,000.00', '$500.00', '$100.00', '$1,400.00', '70.0%'])
    const kpis = Array.from(document.querySelectorAll('.itu-kpi')).map((k) => k.textContent ?? '')
    expect(kpis[3]).toContain('$1,400.00')
    expect(kpis[3]).toContain('70.0%')
  })

  it('cada línea muestra subtotal, costo, mano de obra, margen y margen %', async () => {
    await abrirFacturacion('/facturacion/3889', ['analista'])
    const filas = Array.from(document.querySelectorAll('.app-drawer tbody tr')).map((f) => f.textContent ?? '')
    const linea1 = filas.find((f) => f.includes('Soporte mensual')) ?? ''
    const linea2 = filas.find((f) => f.includes('Horas extra')) ?? ''
    expect(linea1).toContain('$1,500.00')
    expect(linea1).toContain('$900.00')
    expect(linea1).toContain('60.0%')
    expect(linea2).toContain('$500.00')
    expect(linea2).toContain('$600.00')
    expect(linea2).toContain('-$100.00')
    expect(linea2).toContain('-20.0%')
  })

  it('solo la línea de margen negativo se destaca como negativa, en margen y en margen % (CP-01.4.3)', async () => {
    await abrirFacturacion('/facturacion/3889', ['analista'])
    const negativas = Array.from(document.querySelectorAll('.app-drawer tbody td.neg')).map((c) => c.textContent?.trim())
    expect(negativas).toEqual(['-$100.00', '-20.0%'])
  })

  it('una factura sin línea negativa no marca ninguna celda como negativa', async () => {
    responderTabla('v_factura_lineas', [
      { id: 11, factura_id: 5, n: 1, servicio_codigo: 'MI:MS:LA', linea: 'MI', tipo: 'LA', linea_nombre_corto: 'Managed IT', descripcion: 'Soporte mensual', cantidad: 1, precio: 1500, subtotal: 1500, costo_directo: 500, mano_obra: 100, margen: 900, margen_pct: 0.6, egresos_vinculados: 1, tickets: 0 },
    ])
    await abrirFacturacion('/facturacion/3889', ['analista'])
    expect(document.querySelectorAll('.app-drawer tbody td.neg')).toHaveLength(0)
  })

  it('el margen de la factura entera puede ser negativo y se ve con signo', async () => {
    modificar(3889, { margen: -250, costo_directo: 2000, mano_obra: 250 })
    await abrirFacturacion('/facturacion/3889', ['analista'])
    const kpis = Array.from(document.querySelectorAll('.itu-kpi')).map((k) => k.textContent ?? '')
    expect(kpis[3]).toContain('-$250.00')
    expect(kpis[3]).toContain('-12.5%')
  })

  it('sin egresos ni líneas el detalle muestra los estados vacíos', async () => {
    responderTabla('v_factura_lineas', [])
    await abrirFacturacion('/facturacion/3889', ['analista'])
    expect(panel()).toContain('Sin líneas')
    expect(panel()).toContain('Sin egresos vinculados')
  })

  it('la tabla de egresos muestra proveedor, subcategoría, línea, estado y monto', async () => {
    await abrirFacturacion('/facturacion/3889', ['analista'])
    const fila = Array.from(document.querySelectorAll('.app-drawer tbody tr')).find((f) => f.textContent?.includes('Cisco Systems'))
    const texto = fila?.textContent ?? ''
    for (const parte of ['2026-11-26', 'Cisco Systems', 'Hardware', '3889-1', 'Aprobado', '$500.00']) expect(texto).toContain(parte)
  })
})

describe('Permisos por rol en el detalle (HU-11.3)', () => {
  it('solo el analista ve Anular en una emitida del sistema', async () => {
    await abrirFacturacion('/facturacion/3889', ['analista'])
    expect(textosDeAcciones()).toContain('Anular factura')
  })

  it('el analista ve Editar y emitir y Eliminar borrador en un borrador', async () => {
    await abrirFacturacion('/facturacion/3890', ['analista'])
    expect(textosDeAcciones()).toContain('Editar y emitir')
    expect(textosDeAcciones()).toContain('Eliminar borrador')
  })

  it('con varios roles (gerencia + analista) conserva las acciones del analista', async () => {
    await abrirFacturacion('/facturacion/3889', ['gerencia', 'analista'])
    expect(textosDeAcciones()).toContain('Anular factura')
  })

  it.each(['gerencia', 'aprobador', 'cierre', 'maestros', 'admin'])(
    'el rol %s ve las alertas y la información, pero no puede actuar',
    async (rol) => {
      modificar(3889, { egresos_vinculados: 2 })
      await abrirFacturacion('/facturacion/3889', [rol])
      expect(alerta()?.textContent).toContain('No se puede anular: tiene 2 egresos vinculados.')
      expect(panel()).toContain('Soporte mensual')
      for (const t of ['Anular factura', 'Confirmar anulación', 'Editar y emitir', 'Eliminar borrador']) {
        expect(textosDeAcciones()).not.toContain(t)
      }
    },
  )

  it('un rol sin permiso no puede disparar la anulación aunque la RPC exista', async () => {
    responderRpc('anular_factura', null)
    await abrirFacturacion('/facturacion/3889', ['gerencia'])
    expect(boton('Anular factura')).toBeUndefined()
    expect(llamadas('anular_factura')).toHaveLength(0)
    // Un clic en cualquier parte del detalle tampoco dispara nada.
    await new DOMWrapper(el('.app-drawer')).trigger('click')
    expect(llamadas('anular_factura')).toHaveLength(0)
  })
})
