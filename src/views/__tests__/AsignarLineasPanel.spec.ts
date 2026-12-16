/**
 * Panel «Facturación» de un proyecto o contrato: líneas del cliente en meses abiertos, asignar, quitar con motivo,
 * líneas de otro destino bloqueadas y permisos.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { avisoActual, boton, clic, el, escribir, llamadas, panel } from '@/__tests__/apoyo/interaccion'
import { abrirVinculo, datosDeVinculo, desmontarVinculo } from '@/__tests__/apoyo/montarVinculoLineas'
import { reiniciarSupabaseFalso, responderRpc } from '@/__tests__/apoyo/supabaseFalso'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeVinculo()
})
afterEach(desmontarVinculo)

const marcar = async (etiqueta: string): Promise<void> => {
  await new DOMWrapper(el(`input[aria-label="${etiqueta}"]`)).setValue(true)
  await flushPromises()
}
/** Elige en la lista de arriba la factura con ese número (clic en su fila). */
const elegirFactura = async (num: number): Promise<void> => {
  const fila = Array.from(document.querySelectorAll<HTMLTableRowElement>('#vinc-facturas tbody tr')).find((tr) =>
    (tr.textContent ?? '').includes(String(num)),
  )
  if (!fila) throw new Error(`No está la factura ${num} en la lista`)
  fila.click()
  await flushPromises()
}
/** Número de cada factura listada (primera celda), en el orden en que se ve. */
const filasFacturas = (): string[] =>
  Array.from(document.querySelectorAll('#vinc-facturas tbody tr')).map((tr) => (tr.querySelector('td')?.textContent ?? '').trim())
const casillas = (): string[] => Array.from(document.querySelectorAll('.app-drawer input[type="checkbox"]')).map((c) => c.getAttribute('aria-label') ?? '')

describe('contenido del panel', () => {
  it('muestra las líneas del cliente con su destino y el título del proyecto', async () => {
    await abrirVinculo('/maestros/proyectos/1/facturacion', ['finanzas'])
    await elegirFactura(3889)
    expect(panel()).toContain('Facturación · PRY-1287')
    expect(panel()).toContain('Soporte mensual')
    expect(panel()).toContain('Sin asignar')
    expect(panel()).toContain('Asignada a PRY-1287')
  })

  it('las líneas de otro destino se ven bloqueadas con «Asignada a …» y sin casilla', async () => {
    await abrirVinculo('/maestros/proyectos/1/facturacion', ['finanzas'])
    await elegirFactura(3889)
    expect(panel()).toContain('Asignada a PRY-1200')
    expect(panel()).toContain('Asignada a CTR-007')
    expect(casillas()).toEqual([
      'Seleccionar la línea 1 de la factura 3889',
      'Seleccionar la línea 2 de la factura 3889',
      'Seleccionar la línea 1 de la factura 3888',
    ])
  })

  it('pide las facturas del cliente del proyecto y, al elegir una, las líneas de esa factura', async () => {
    await abrirVinculo('/maestros/proyectos/1/facturacion', ['finanzas'])
    const { supabaseFalso } = await import('@/__tests__/apoyo/supabaseFalso')
    const constructorDe = (tabla: string) =>
      supabaseFalso.from.mock.results[supabaseFalso.from.mock.calls.findIndex((c) => c[0] === tabla)]?.value as Record<string, ReturnType<typeof vi.fn>> | undefined
    expect(constructorDe('v_facturas_listado')?.eq).toHaveBeenCalledWith('cliente_id', 1)
    expect(constructorDe('v_factura_lineas')).toBeUndefined()
    await elegirFactura(3888)
    expect(constructorDe('v_factura_lineas')?.eq).toHaveBeenCalledWith('factura_id', 3)
  })

  it('un proyecto inexistente muestra «El proyecto ya no existe»', async () => {
    await abrirVinculo('/maestros/proyectos/99/facturacion', ['finanzas'])
    expect(panel()).toContain('El proyecto ya no existe')
  })

  it('con un contrato, ofrece asignar al contrato', async () => {
    await abrirVinculo('/maestros/contratos/1/facturacion', ['admin'])
    await elegirFactura(3889)
    expect(panel()).toContain('Facturación · CTR-007')
    await marcar('Seleccionar la línea 1 de la factura 3889')
    expect(boton('Cargar a CTR-007 (1 · $1,500.00)')).toBeDefined()
  })
})

describe('lista de facturas', () => {
  it('muestra las facturas del cliente de la más reciente a la más antigua y aún no las líneas', async () => {
    await abrirVinculo('/maestros/proyectos/1/facturacion', ['finanzas'])
    expect(panel()).toContain('① Elige la factura')
    expect(filasFacturas()).toEqual(['3889', '3888', '3884', '3870'])
    expect(panel()).not.toContain('② Líneas de la factura')
  })

  it('al elegir una factura se resalta y debajo aparecen sus líneas', async () => {
    await abrirVinculo('/maestros/proyectos/1/facturacion', ['finanzas'])
    await elegirFactura(3889)
    expect(panel()).toContain('② Líneas de la factura 3889')
    expect(document.querySelector('#vinc-facturas tbody tr.hl')?.textContent).toContain('3889')
  })

  it('filtra por rango de fechas y por pago, y «Limpiar filtros» los quita', async () => {
    await abrirVinculo('/maestros/proyectos/1/facturacion', ['finanzas'])
    await escribir('#vinc-desde', '2026-11-21')
    await escribir('#vinc-hasta', '2026-11-30')
    expect(filasFacturas()).toEqual(['3889', '3888'])
    await escribir('#vinc-desde', '')
    await escribir('#vinc-hasta', '')
    await escribir('#vinc-pago', 'pagadas')
    expect(filasFacturas()).toEqual(['3884', '3870'])
    expect(panel()).toContain('Pagada')
    await clic('Limpiar filtros')
    expect(filasFacturas()).toHaveLength(4)
  })

  it('sin resultados con filtros sugiere cambiarlos', async () => {
    await abrirVinculo('/maestros/proyectos/1/facturacion', ['finanzas'])
    await escribir('#vinc-desde', '2027-01-01')
    expect(panel()).toContain('No hay facturas con estos filtros')
  })

  it('una factura de mes cerrado avisa que sus líneas no se pueden cambiar', async () => {
    await abrirVinculo('/maestros/proyectos/1/facturacion', ['finanzas'])
    await elegirFactura(3870)
    expect(panel()).toContain('Esta factura es de un mes cerrado')
  })
})

describe('asignar', () => {
  it('asignar dos líneas llama a la RPC con esos ids y avisa', async () => {
    await abrirVinculo('/maestros/proyectos/1/facturacion', ['finanzas'])
    await elegirFactura(3889)
    await marcar('Seleccionar la línea 1 de la factura 3889')
    await marcar('Seleccionar la línea 2 de la factura 3889')
    await clic('Cargar a PRY-1287 (2 · $2,000.00)')
    expect(llamadas('asignar_lineas_factura')).toEqual([['asignar_lineas_factura', { p_ids: [11, 12], p_proyecto_id: 1, p_contrato_id: null }]])
    expect(avisoActual()).toContain('2 líneas asignadas a PRY-1287.')
  })

  it('un error del servidor se muestra traducido y la selección se conserva', async () => {
    responderRpc('asignar_lineas_factura', null, { code: 'P0001', message: 'LINEA_YA_ASIGNADA', details: '3889-1 → PRY-1200' })
    await abrirVinculo('/maestros/proyectos/1/facturacion', ['finanzas'])
    await elegirFactura(3889)
    await marcar('Seleccionar la línea 1 de la factura 3889')
    await clic('Cargar a PRY-1287 (1 · $1,500.00)')
    expect(panel()).toContain('Ya están asignadas: 3889-1 → PRY-1200.')
    expect(boton('Cargar a PRY-1287 (1 · $1,500.00)')).toBeDefined()
  })
})

describe('quitar', () => {
  it('quitar una propia pide motivo (mínimo 5 caracteres) y llama a la RPC con él', async () => {
    await abrirVinculo('/maestros/proyectos/1/facturacion', ['finanzas'])
    await elegirFactura(3889)
    await marcar('Seleccionar la línea 1 de la factura 3888')
    await clic('Quitar de PRY-1287 (1 · $800.00)')
    expect(boton('Confirmar quitar')?.disabled).toBe(true)
    await escribir('#vinc-motivo', 'abc')
    expect(boton('Confirmar quitar')?.disabled).toBe(true)
    await escribir('#vinc-motivo', 'Va a otro proyecto')
    await clic('Confirmar quitar')
    expect(llamadas('quitar_lineas_factura')).toEqual([['quitar_lineas_factura', { p_ids: [13], p_motivo: 'Va a otro proyecto' }]])
    expect(avisoActual()).toContain('1 línea quitada.')
  })

  it('cancelar vuelve a las acciones sin llamar a la base', async () => {
    await abrirVinculo('/maestros/proyectos/1/facturacion', ['finanzas'])
    await elegirFactura(3889)
    await marcar('Seleccionar la línea 1 de la factura 3888')
    await clic('Quitar de PRY-1287 (1 · $800.00)')
    await clic('Cancelar')
    expect(llamadas('quitar_lineas_factura')).toHaveLength(0)
    expect(boton('Quitar de PRY-1287 (1 · $800.00)')).toBeDefined()
  })
})

describe('permisos', () => {
  it('admin ve las casillas y los botones', async () => {
    await abrirVinculo('/maestros/proyectos/1/facturacion', ['admin'])
    await elegirFactura(3889)
    expect(casillas()).toHaveLength(3)
  })

  it.each(['operaciones', 'gerencia', 'consulta'])('el rol %s no entra al panel (la guardia lo manda a «sin permiso»)', async (rol) => {
    const { router } = await abrirVinculo('/maestros/proyectos/1/facturacion', [rol])
    expect(router.currentRoute.value.name).toBe('sin-permiso')
  })
})
