/**
 * CP-09.1.3: cada una de las 8 tarjetas de Inicio lleva a su listado con el filtro ya aplicado.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { abrirInicio, datosDeInicio, desmontar } from '@/__tests__/apoyo/montarInicio'
import { reiniciarSupabaseFalso } from '@/__tests__/apoyo/supabaseFalso'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeInicio()
})
afterEach(desmontar)

/** [posición de la tarjeta, ruta destino, chip activo esperado en el listado (o null si no tiene filtro)] */
const DESTINOS: Array<[number, string, string | null]> = [
  [0, 'egresos', 'Por aprobar'],
  [1, 'facturacion', 'Borrador'],
  [2, 'egresos', 'Directos sin vínculo en meses abiertos'],
  [3, 'horas', null],
  [4, 'contratos', 'Requieren atención'],
  [5, 'proyectos', 'Sin presupuesto'],
  [6, 'personal', null],
  [7, 'clientes', 'Posibles duplicados'],
]

describe('Inicio: las tarjetas abren su listado filtrado (CP-09.1.3)', () => {
  it.each(DESTINOS)('la tarjeta %i lleva a %s con el chip %s', async (posicion, ruta, chip) => {
    const { w, router } = await abrirInicio('/', ['analista'])
    await w.findAll('.app-pcard')[posicion]!.get('a').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe(ruta)
    if (chip) {
      const activos = w.findAll('.itu-chip--on').map((c) => c.text())
      expect(activos).toContain(chip)
    }
  })

  it('Facturación abre con el año "Todos"', async () => {
    const { w, router } = await abrirInicio('/', ['analista'])
    await w.findAll('.app-pcard')[1]!.get('a').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query.anio).toBe('Todos')
  })

  it('Egresos abre con el chip en la ruta', async () => {
    const { w, router } = await abrirInicio('/', ['analista'])
    await w.findAll('.app-pcard')[0]!.get('a').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query.chip).toBe('Por aprobar')
  })
})
