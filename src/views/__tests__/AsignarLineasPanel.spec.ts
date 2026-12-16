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
const casillas = (): string[] => Array.from(document.querySelectorAll('.app-drawer input[type="checkbox"]')).map((c) => c.getAttribute('aria-label') ?? '')

describe('contenido del panel', () => {
  it('muestra las líneas del cliente con su destino y el título del proyecto', async () => {
    await abrirVinculo('/maestros/proyectos/1/facturacion', ['finanzas'])
    expect(panel()).toContain('Facturación · PRY-1287')
    expect(panel()).toContain('Soporte mensual')
    expect(panel()).toContain('Sin asignar')
    expect(panel()).toContain('Asignada a PRY-1287')
  })

  it('las líneas de otro destino se ven bloqueadas con «Asignada a …» y sin casilla', async () => {
    await abrirVinculo('/maestros/proyectos/1/facturacion', ['finanzas'])
    expect(panel()).toContain('Asignada a PRY-1200')
    expect(panel()).toContain('Asignada a CTR-007')
    expect(casillas()).toEqual([
      'Seleccionar la línea 1 de la factura 3889',
      'Seleccionar la línea 2 de la factura 3889',
      'Seleccionar la línea 1 de la factura 3888',
    ])
  })

  it('pide solo las líneas emitidas del cliente del proyecto en meses abiertos', async () => {
    await abrirVinculo('/maestros/proyectos/1/facturacion', ['finanzas'])
    const { supabaseFalso } = await import('@/__tests__/apoyo/supabaseFalso')
    const constructor = supabaseFalso.from.mock.results[supabaseFalso.from.mock.calls.findIndex((c) => c[0] === 'v_factura_lineas')]?.value as Record<string, ReturnType<typeof vi.fn>>
    expect(constructor.eq).toHaveBeenCalledWith('cliente_id', 1)
    expect(constructor.eq).toHaveBeenCalledWith('mes_cerrado', false)
  })

  it('un proyecto inexistente muestra «El proyecto ya no existe»', async () => {
    await abrirVinculo('/maestros/proyectos/99/facturacion', ['finanzas'])
    expect(panel()).toContain('El proyecto ya no existe')
  })

  it('con un contrato, ofrece asignar al contrato', async () => {
    await abrirVinculo('/maestros/contratos/1/facturacion', ['admin'])
    expect(panel()).toContain('Facturación · CTR-007')
    await marcar('Seleccionar la línea 1 de la factura 3889')
    expect(boton('Asignar a CTR-007 (1 · $1,500.00)')).toBeDefined()
  })
})

describe('asignar', () => {
  it('asignar dos líneas llama a la RPC con esos ids y avisa', async () => {
    await abrirVinculo('/maestros/proyectos/1/facturacion', ['finanzas'])
    await marcar('Seleccionar la línea 1 de la factura 3889')
    await marcar('Seleccionar la línea 2 de la factura 3889')
    await clic('Asignar a PRY-1287 (2 · $2,000.00)')
    expect(llamadas('asignar_lineas_factura')).toEqual([['asignar_lineas_factura', { p_ids: [11, 12], p_proyecto_id: 1, p_contrato_id: null }]])
    expect(avisoActual()).toContain('2 líneas asignadas a PRY-1287.')
  })

  it('un error del servidor se muestra traducido y la selección se conserva', async () => {
    responderRpc('asignar_lineas_factura', null, { code: 'P0001', message: 'LINEA_YA_ASIGNADA', details: '3889-1 → PRY-1200' })
    await abrirVinculo('/maestros/proyectos/1/facturacion', ['finanzas'])
    await marcar('Seleccionar la línea 1 de la factura 3889')
    await clic('Asignar a PRY-1287 (1 · $1,500.00)')
    expect(panel()).toContain('Ya están asignadas: 3889-1 → PRY-1200.')
    expect(boton('Asignar a PRY-1287 (1 · $1,500.00)')).toBeDefined()
  })
})

describe('quitar', () => {
  it('quitar una propia pide motivo (mínimo 5 caracteres) y llama a la RPC con él', async () => {
    await abrirVinculo('/maestros/proyectos/1/facturacion', ['finanzas'])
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
    expect(casillas()).toHaveLength(3)
  })

  it.each(['operaciones', 'gerencia', 'consulta'])('el rol %s no entra al panel (la guardia lo manda a «sin permiso»)', async (rol) => {
    const { router } = await abrirVinculo('/maestros/proyectos/1/facturacion', [rol])
    expect(router.currentRoute.value.name).toBe('sin-permiso')
  })
})
