/**
 * Store de reportes · pestaña Cuadre de migración (EP-10): se lee una sola vez, no depende del rango,
 * se puede forzar y el error queda traducido sin lanzarse.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import * as migracion from '@/servicios/migracion'
import * as servicio from '@/servicios/reportes'
import { useReportesStore } from '../reportes'

vi.mock('@/servicios/reportes')
vi.mock('@/servicios/migracion')

const lecturasCuadre = vi.mocked(migracion)
const control = { orden: 1, grupo: 'facturas', clave: 'facturas_n', descripcion: 'Facturas', tipo: 'conteo', valor_fuente: 3, valor_sistema: 3, diferencia: 0, estado: 'cuadra' } as never

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  for (const leer of Object.values(vi.mocked(servicio)) as unknown as Array<{ mockResolvedValue: (v: never) => unknown }>) leer.mockResolvedValue([] as never)
  lecturasCuadre.listarCuadre.mockResolvedValue([control])
  lecturasCuadre.listarMovimientosOrigen.mockResolvedValue([])
  lecturasCuadre.listarNotApproved.mockResolvedValue([])
})

describe('cargar(cuadre)', () => {
  it('lee las tres listas, deja la pestaña en «lista» y no toca las vistas del rango', async () => {
    const store = useReportesStore()
    await store.cargar('cuadre')
    expect(store.estado).toBe('lista')
    expect(store.cuadre.controles).toEqual([control])
    expect(lecturasCuadre.listarCuadre).toHaveBeenCalledTimes(1)
    expect(lecturasCuadre.listarMovimientosOrigen).toHaveBeenCalledTimes(1)
    expect(lecturasCuadre.listarNotApproved).toHaveBeenCalledTimes(1)
    expect(servicio.listarResultadoRango).not.toHaveBeenCalled()
  })

  it('volver a abrirla no relee, ni siquiera cambiando el rango; forzar sí relee', async () => {
    const store = useReportesStore()
    await store.cargar('cuadre')
    store.anio = '2025'
    await store.cargar('cuadre')
    expect(lecturasCuadre.listarCuadre).toHaveBeenCalledTimes(1)
    await store.cargar('cuadre', true)
    expect(lecturasCuadre.listarCuadre).toHaveBeenCalledTimes(2)
    expect(lecturasCuadre.listarNotApproved).toHaveBeenCalledTimes(2)
  })

  it('una lectura en curso no se duplica', async () => {
    const store = useReportesStore()
    await Promise.all([store.cargar('cuadre'), store.cargar('cuadre')])
    expect(lecturasCuadre.listarCuadre).toHaveBeenCalledTimes(1)
  })

  it('si una lectura falla, la pestaña queda en «error» con el mensaje traducido, no lanza y se puede reintentar', async () => {
    lecturasCuadre.listarMovimientosOrigen.mockRejectedValueOnce({ message: 'Failed to fetch' })
    const store = useReportesStore()
    await expect(store.cargar('cuadre')).resolves.toBeUndefined()
    expect(store.estado).toBe('error')
    expect(store.error).toBeTruthy()
    await store.cargar('cuadre')
    expect(store.estado).toBe('lista')
    expect(store.error).toBeNull()
  })
})
