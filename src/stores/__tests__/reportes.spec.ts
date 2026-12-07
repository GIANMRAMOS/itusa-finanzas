import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import * as servicio from '@/servicios/reportes'
import { useContratosStore } from '../maestros/contratos'
import { useParametrosStore } from '../maestros/parametros'
import { useTecnicosStore } from '../maestros/tecnicos'
import { usePeriodosStore } from '../periodos'
import { useReportesStore } from '../reportes'

vi.mock('@/servicios/reportes')
vi.mock('@/dominio/reportes/pestanas', () => ({
  armarPestana: vi.fn((pestana: string) => ({ tablas: [], notas: [], pestana })),
}))

const lecturas = vi.mocked(servicio)

/** Promesa que se resuelve a mano, para simular respuestas que llegan tarde. */
function diferida<T>() {
  let resolver!: (v: T) => void
  const promesa = new Promise<T>((r) => (resolver = r))
  return { promesa, resolver }
}

function preparar() {
  const parametros = useParametrosStore()
  parametros.hoy = '2026-12-05'
  vi.spyOn(parametros, 'cargar').mockResolvedValue()
  vi.spyOn(usePeriodosStore(), 'cargar').mockResolvedValue()
  const tecnicos = useTecnicosStore()
  const contratos = useContratosStore()
  vi.spyOn(tecnicos, 'cargar').mockResolvedValue()
  vi.spyOn(contratos, 'cargar').mockResolvedValue()
  return { tecnicos, contratos }
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  for (const leer of Object.values(lecturas) as Array<{ mockResolvedValue: (v: never) => unknown }>) {
    leer.mockResolvedValue([] as never)
  }
})

describe('inicializar y periodo', () => {
  it('fija el periodo por defecto con "hoy" y no lo pisa en una segunda llamada', async () => {
    preparar()
    const store = useReportesStore()
    await store.inicializar()
    expect(store.anio).toBe('2026')
    expect(store.desde).toBe('01')
    expect(store.hasta).toBe('12')
    store.cambiarDesde('03')
    await store.inicializar()
    expect(store.desde).toBe('03')
  })

  it('los años disponibles salen de los periodos y de "hoy", del más reciente al más antiguo', async () => {
    preparar()
    usePeriodosStore().filas = [
      { mes: '2025-01-01', estado: 'cerrado' },
      { mes: '2026-01-01', estado: 'abierto' },
    ]
    const store = useReportesStore()
    await store.inicializar()
    expect(store.aniosDisponibles).toEqual(['2026', '2025'])
  })

  it('cambiar el mes desde después del hasta mueve el otro selector', async () => {
    preparar()
    const store = useReportesStore()
    await store.inicializar()
    store.cambiarHasta('04')
    store.cambiarDesde('08')
    expect([store.desde, store.hasta]).toEqual(['08', '08'])
    store.cambiarHasta('02')
    expect([store.desde, store.hasta]).toEqual(['02', '02'])
  })

  it('el rango se calcula con el año y los meses', async () => {
    preparar()
    const store = useReportesStore()
    await store.inicializar()
    store.cambiarDesde('07')
    store.cambiarHasta('09')
    expect(store.rango).toMatchObject({ desde: '2026-07-01', hasta: '2026-09-01', meses: 3 })
    store.cambiarAnio('2025')
    expect(store.rango.desde).toBe('2025-07-01')
  })
})

describe('cargar', () => {
  it('contratos lee solo la vista de contratos y el maestro de contratos', async () => {
    const { contratos, tecnicos } = preparar()
    const store = useReportesStore()
    await store.inicializar()
    await store.cargar('contratos')
    expect(lecturas.listarContratosMes).toHaveBeenCalledWith({ desde: '2026-01-01', hasta: '2026-12-01' })
    expect(lecturas.listarResultadoRango).not.toHaveBeenCalled()
    expect(lecturas.listarServiciosMes).not.toHaveBeenCalled()
    expect(lecturas.listarTecnicosMes).not.toHaveBeenCalled()
    expect(contratos.cargar).toHaveBeenCalled()
    expect(tecnicos.cargar).not.toHaveBeenCalled()
    expect(store.estado).toBe('lista')
  })

  it('resumen lee resultado, servicios, segmentos, categorías, técnicos y el maestro de técnicos', async () => {
    const { tecnicos } = preparar()
    const store = useReportesStore()
    await store.inicializar()
    await store.cargar('resumen')
    for (const leer of [
      lecturas.listarResultadoRango,
      lecturas.listarServiciosMes,
      lecturas.listarSegmentosMes,
      lecturas.listarCategoriasMes,
      lecturas.listarTecnicosMes,
    ]) {
      expect(leer).toHaveBeenCalledTimes(1)
    }
    expect(lecturas.listarClientesMes).not.toHaveBeenCalled()
    expect(tecnicos.cargar).toHaveBeenCalled()
  })

  it('productividad reutiliza técnicos ya leídos del resumen y lee clientes', async () => {
    preparar()
    const store = useReportesStore()
    await store.inicializar()
    await store.cargar('resumen')
    await store.cargar('productividad')
    expect(lecturas.listarTecnicosMes).toHaveBeenCalledTimes(1)
    expect(lecturas.listarClientesMes).toHaveBeenCalledTimes(1)
  })

  it('con el mismo rango no relee; con otro rango, sí; forzar relee', async () => {
    preparar()
    const store = useReportesStore()
    await store.inicializar()
    await store.cargar('contratos')
    await store.cargar('contratos')
    expect(lecturas.listarContratosMes).toHaveBeenCalledTimes(1)
    store.cambiarHasta('06')
    await store.cargar('contratos')
    expect(lecturas.listarContratosMes).toHaveBeenCalledTimes(2)
    expect(lecturas.listarContratosMes).toHaveBeenLastCalledWith({ desde: '2026-01-01', hasta: '2026-06-01' })
    await store.cargar('contratos', true)
    expect(lecturas.listarContratosMes).toHaveBeenCalledTimes(3)
  })

  it('guarda los datos leídos', async () => {
    preparar()
    lecturas.listarContratosMes.mockResolvedValue([{ contrato_id: 1 }] as never)
    const store = useReportesStore()
    await store.inicializar()
    await store.cargar('contratos')
    expect(store.datos.contratosMes).toEqual([{ contrato_id: 1 }])
  })

  it('descarta la respuesta de un rango anterior', async () => {
    preparar()
    const vieja = diferida<never[]>()
    lecturas.listarContratosMes.mockReturnValueOnce(vieja.promesa as never)
    lecturas.listarContratosMes.mockResolvedValueOnce([{ contrato_id: 2 }] as never)
    const store = useReportesStore()
    await store.inicializar()
    const primera = store.cargar('contratos')
    store.cambiarHasta('06')
    await store.cargar('contratos')
    expect(store.datos.contratosMes).toEqual([{ contrato_id: 2 }])
    vieja.resolver([{ contrato_id: 1 }] as never)
    await primera
    expect(store.datos.contratosMes).toEqual([{ contrato_id: 2 }])
    expect(store.estado).toBe('lista')
  })

  it('un error de lectura queda traducido en `error` y no se lanza; luego se puede reintentar', async () => {
    preparar()
    lecturas.listarContratosMes.mockRejectedValueOnce(new Error('sin red'))
    const store = useReportesStore()
    await store.inicializar()
    await expect(store.cargar('contratos')).resolves.toBeUndefined()
    expect(store.estado).toBe('error')
    expect(store.error).toEqual(expect.any(String))
    expect(store.error).not.toBeNull()
    await store.cargar('contratos')
    expect(store.estado).toBe('lista')
    expect(store.error).toBeNull()
  })

  it('el estado y el error son de cada pestaña', async () => {
    preparar()
    lecturas.listarContratosMes.mockRejectedValueOnce(new Error('sin red'))
    const store = useReportesStore()
    await store.inicializar()
    await store.cargar('contratos')
    await store.cargar('servicio')
    expect(store.estados.contratos).toBe('error')
    expect(store.estados.servicio).toBe('lista')
    expect(store.estado).toBe('lista')
  })
})

describe('pestañas que comparten conjuntos de datos', () => {
  it('abrir Resumen y luego Por servicio con el mismo rango deja Por servicio en "lista" sin releer', async () => {
    preparar()
    const store = useReportesStore()
    await store.inicializar()
    await store.cargar('resumen')
    expect(store.estados.servicio).toBe('inicial')
    await store.cargar('servicio')
    expect(store.estados.servicio).toBe('lista')
    expect(store.errores.servicio).toBeNull()
    expect(store.estado).toBe('lista')
    expect(lecturas.listarServiciosMes).toHaveBeenCalledTimes(1)
    expect(lecturas.listarCategoriasMes).toHaveBeenCalledTimes(1)
  })

  it('una pestaña con error previo queda sin error cuando otra ya trajo sus datos', async () => {
    preparar()
    const store = useReportesStore()
    await store.inicializar()
    store.errores.servicio = 'viejo'
    store.estados.servicio = 'error'
    await store.cargar('resumen')
    await store.cargar('servicio')
    expect(store.estados.servicio).toBe('lista')
    expect(store.errores.servicio).toBeNull()
  })

  it('si la lectura del Resumen falló, Por servicio vuelve a leer lo que falta', async () => {
    preparar()
    lecturas.listarServiciosMes.mockRejectedValueOnce(new Error('sin red'))
    const store = useReportesStore()
    await store.inicializar()
    await store.cargar('resumen')
    expect(store.estados.resumen).toBe('error')
    await store.cargar('servicio')
    expect(store.estados.servicio).toBe('lista')
    expect(lecturas.listarServiciosMes).toHaveBeenCalledTimes(2)
    expect(lecturas.listarCategoriasMes).toHaveBeenCalledTimes(1)
  })

  it('al cambiar de rango, la pestaña con datos del rango anterior vuelve a leer', async () => {
    preparar()
    const store = useReportesStore()
    await store.inicializar()
    await store.cargar('resumen')
    store.cambiarHasta('06')
    await store.cargar('servicio')
    expect(lecturas.listarServiciosMes).toHaveBeenCalledTimes(2)
    expect(lecturas.listarServiciosMes).toHaveBeenLastCalledWith({ desde: '2026-01-01', hasta: '2026-06-01' })
  })
})

describe('respuestas viejas al cambiar rápido el rango', () => {
  it('la respuesta lenta del rango anterior no pisa los datos ni el estado del rango nuevo (resumen)', async () => {
    preparar()
    const lenta = diferida<never[]>()
    lecturas.listarResultadoRango.mockReturnValueOnce(lenta.promesa as never)
    lecturas.listarResultadoRango.mockResolvedValueOnce([{ mes: '2026-03-01' }] as never)
    const store = useReportesStore()
    await store.inicializar()
    const primera = store.cargar('resumen')
    store.cambiarHasta('03')
    await store.cargar('resumen')
    lenta.resolver([{ mes: '2026-12-01' }] as never)
    await primera
    expect(store.datos.resultados).toEqual([{ mes: '2026-03-01' }])
    expect(store.estados.resumen).toBe('lista')
  })

  it('un error tardío del rango anterior no marca error en el rango nuevo', async () => {
    preparar()
    const lenta = diferida<never[]>()
    lecturas.listarContratosMes.mockReturnValueOnce(lenta.promesa as never)
    const store = useReportesStore()
    await store.inicializar()
    const primera = store.cargar('contratos')
    store.cambiarHasta('03')
    await store.cargar('contratos')
    lenta.resolver(Promise.reject(new Error('sin red')) as never)
    await primera
    expect(store.estados.contratos).toBe('lista')
    expect(store.errores.contratos).toBeNull()
  })

  it('mientras la lectura nueva sigue en curso, la respuesta vieja no deja la pestaña en "lista"', async () => {
    preparar()
    const vieja = diferida<never[]>()
    const nueva = diferida<never[]>()
    lecturas.listarContratosMes.mockReturnValueOnce(vieja.promesa as never)
    lecturas.listarContratosMes.mockReturnValueOnce(nueva.promesa as never)
    const store = useReportesStore()
    await store.inicializar()
    const primera = store.cargar('contratos')
    store.cambiarHasta('03')
    const segunda = store.cargar('contratos')
    vieja.resolver([{ contrato_id: 1 }] as never)
    await primera
    expect(store.estados.contratos).toBe('cargando')
    expect(store.datos.contratosMes).toEqual([])
    nueva.resolver([{ contrato_id: 2 }] as never)
    await segunda
    expect(store.estados.contratos).toBe('lista')
    expect(store.datos.contratosMes).toEqual([{ contrato_id: 2 }])
  })
})

describe('armado', () => {
  it('arma la pestaña activa con los datos y el rango', async () => {
    preparar()
    const store = useReportesStore()
    await store.inicializar()
    await store.cargar('servicio')
    expect(store.armado).toMatchObject({ pestana: 'servicio' })
  })
})
