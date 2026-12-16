/**
 * «Registrar egreso» abierto desde un proyecto o contrato (?proyecto=… / ?contrato=…): vínculo fijo, solo costos directos
 * y regreso a la ficha de origen.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { boton, clic, el, escribir, panel } from '@/__tests__/apoyo/interaccion'
import { abrirEgresos, datosDeEgresos, desmontar } from '@/__tests__/apoyo/montarEgresos'
import { reiniciarSupabaseFalso } from '@/__tests__/apoyo/supabaseFalso'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeEgresos()
})
afterEach(desmontar)

const opciones = (selector: string): string[] => Array.from(el<HTMLSelectElement>(selector).options).map((o) => o.text)

describe('desde un proyecto', () => {
  it('?proyecto=PRY-1287 fija el vínculo (solo lectura) y avisa que solo se registran costos directos', async () => {
    await abrirEgresos('/egresos/nuevo?proyecto=PRY-1287', ['finanzas'])
    expect(panel()).toContain('Desde un proyecto solo se registran costos directos')
    await escribir('#egr-categoria', 'Gastos de Proyectos')
    await escribir('#egr-subcategoria', '2')
    expect(panel()).toContain('Contrato o proyecto')
    expect(panel()).toContain('PRY-1287')
    expect(panel()).toContain('Fijo: viene de la ficha')
    expect(document.querySelector('#egr-referencia')).toBeNull()
    expect(document.querySelector('#egr-cliente')).toBeNull()
  })

  it('solo ofrece categorías y subcategorías de costo directo', async () => {
    await abrirEgresos('/egresos/nuevo?proyecto=PRY-1287', ['finanzas'])
    expect(opciones('#egr-categoria')).toEqual(['Elige una categoría', 'Gastos de Proyectos'])
    await escribir('#egr-categoria', 'Gastos de Proyectos')
    expect(opciones('#egr-subcategoria')).toEqual(['Elige una subcategoría', 'Hardware', 'Licencias', 'Subcontratistas'])
  })

  it('sin origen siguen todas las categorías', async () => {
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    expect(opciones('#egr-categoria')).toContain('Gastos Administrativos')
    expect(panel()).not.toContain('solo se registran costos directos')
  })

  it('cancelar vuelve a la ficha del proyecto', async () => {
    const { router } = await abrirEgresos('/egresos/nuevo?proyecto=PRY-1287', ['finanzas'])
    await clic('Cancelar')
    expect(router.currentRoute.value.name).toBe('proyectos-detalle')
    expect(router.currentRoute.value.params.id).toBe('1')
  })
})

describe('desde un contrato', () => {
  it('?contrato=CTR-007 fija el contrato y vuelve a su ficha al cancelar', async () => {
    const { router } = await abrirEgresos('/egresos/nuevo?contrato=CTR-007', ['finanzas'])
    expect(panel()).toContain('Desde un contrato solo se registran costos directos')
    expect(panel()).toContain('CTR-007')
    await clic('Cancelar')
    expect(router.currentRoute.value.name).toBe('contratos-detalle')
    expect(router.currentRoute.value.params.id).toBe('1')
  })
})

describe('referencia inexistente', () => {
  it('avisa, abre el formulario normal y Cancelar vuelve al listado de egresos', async () => {
    const { router } = await abrirEgresos('/egresos/nuevo?proyecto=PRY-9999', ['finanzas'])
    expect(panel()).toContain('No se encontró PRY-9999: elige el vínculo manualmente.')
    expect(opciones('#egr-categoria')).toContain('Gastos Administrativos')
    await escribir('#egr-categoria', 'Gastos de Proyectos')
    await escribir('#egr-subcategoria', '2')
    expect(document.querySelector('#egr-referencia')).not.toBeNull()
    expect(boton('Cancelar')).toBeDefined()
    await clic('Cancelar')
    expect(router.currentRoute.value.name).toBe('egresos')
  })
})
