/**
 * Reportes · Cuadre de migración (EP-10, HU-10.2): controles, movimientos por origen y «NOT approved»,
 * sin filtro de periodo (D-5).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { abrirReportes, datosDeReportes, desmontar, simularDescarga } from '@/__tests__/apoyo/montarReportes'
import { clic } from '@/__tests__/apoyo/interaccion'
import { reiniciarSupabaseFalso, responderTabla, supabaseFalso } from '@/__tests__/apoyo/supabaseFalso'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeReportes()
})
afterEach(desmontar)

const lecturas = (vista: string): number => supabaseFalso.from.mock.calls.filter((c) => c[0] === vista).length

describe('Cuadre de migración', () => {
  it('muestra controles con el valor del Excel y el del sistema, el resumen y los estados', async () => {
    const { w } = await abrirReportes('/reportes/cuadre', ['gerencia'])
    const controles = w.find('#rep-controles').text()
    expect(controles).toContain('Facturas (N° distintos)')
    expect(controles).toContain('1,189')
    expect(controles).toContain('$1,673,913.02')
    expect(controles).toContain('Cuadra')
    expect(controles).toContain('Diferencia')
    expect(controles).toContain('Informativo')
    expect(w.find('#rep-cuadre-resumen').text()).toContain('1 control con diferencia')
  })

  it('muestra los movimientos por origen con Histórico, Sistema y el lote', async () => {
    const { w } = await abrirReportes('/reportes/cuadre', ['gerencia'])
    const origenes = w.find('#rep-origenes').text()
    expect(origenes).toContain('Histórico')
    expect(origenes).toContain('Sistema')
    expect(origenes).toContain('L-001')
    expect(origenes).toContain('Total')
  })

  it('lista los «NOT approved» con su decisión y la nota de los excluidos por rango', async () => {
    const { w } = await abrirReportes('/reportes/cuadre', ['gerencia'])
    const lista = w.find('#rep-not-approved').text()
    expect(lista).toContain('E-00010')
    expect(lista).toContain('Aprobado')
    expect(lista).toContain('Rechazado')
    expect(lista).toContain('Los rechazados no suman al resultado.')
    expect(lista).toContain('6 egresos «NOT approved» de oct–dic 2024 quedaron fuera por rango.')
  })

  it('no muestra los selectores de periodo ni la nota de fuente incompleta, y lee una sola vez', async () => {
    const { w, router } = await abrirReportes('/reportes/cuadre', ['gerencia'])
    expect(w.findAll('.itu-filters select')).toHaveLength(0)
    expect(w.find('.itu-page-sub').text()).not.toContain('Ene 2026')
    expect(lecturas('v_cuadre_migracion')).toBe(1)
    await router.push('/reportes/contratos')
    await flushPromises()
    await router.push('/reportes/cuadre')
    await flushPromises()
    expect(lecturas('v_cuadre_migracion')).toBe(1)
  })

  it('sin migración ejecutada muestra el aviso y no falla', async () => {
    responderTabla('v_cuadre_migracion', [])
    responderTabla('v_movimientos_origen', [])
    const { w } = await abrirReportes('/reportes/cuadre', ['gerencia'])
    expect(w.find('#rep-cuadre-resumen').text()).toContain('La migración del histórico aún no se ejecutó.')
    expect(w.find('.itu-note--error').exists()).toBe(false)
  })

  it('un error de lectura se muestra en una nota', async () => {
    responderTabla('v_cuadre_migracion', null, { message: 'Failed to fetch' })
    const { w } = await abrirReportes('/reportes/cuadre', ['gerencia'])
    expect(w.find('.itu-note--error').text()).toContain('No se pudo conectar con el servidor')
  })

  it('el CSV se llama reporte_cuadre.csv y lleva las tres tablas', async () => {
    const descarga = simularDescarga()
    try {
      await abrirReportes('/reportes/cuadre', ['gerencia'])
      await clic('Descargar CSV')
      const [archivo] = await descarga.descargas()
      expect(archivo?.nombre).toBe('reporte_cuadre.csv')
      expect(archivo?.texto).toContain('Controles contra el Excel v3')
      expect(archivo?.texto).toContain('Movimientos por origen')
      expect(archivo?.texto).toContain('E-00010')
    } finally {
      descarga.restaurar()
    }
  })
})
