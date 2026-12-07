import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  reiniciarSupabaseFalso,
  responderTabla,
  responderTablaPaginada,
  supabaseFalso,
} from '@/__tests__/apoyo/supabaseFalso'
import {
  listarCategoriasMes,
  listarClientesMes,
  listarContratosMes,
  listarResultadoRango,
  listarSegmentosMes,
  listarServiciosMes,
  listarTecnicosMes,
} from '../reportes'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

const rango = { desde: '2026-07-01', hasta: '2026-09-01' }
type Constructor = Record<string, ReturnType<typeof vi.fn>>
const constructorDe = (i: number) => supabaseFalso.from.mock.results[i]?.value as Constructor

beforeEach(() => reiniciarSupabaseFalso())

describe('listarResultadoRango', () => {
  it('lee v_resultado_mes filtrado por el rango y ordenado por mes', async () => {
    responderTabla('v_resultado_mes', [{ mes: '2026-07-01', ingresos: 100 }])
    const filas = await listarResultadoRango(rango)
    expect(filas).toEqual([{ mes: '2026-07-01', ingresos: 100 }])
    const c = constructorDe(0)!
    expect(supabaseFalso.from).toHaveBeenCalledWith('v_resultado_mes')
    expect(c.select).toHaveBeenCalledWith('*')
    expect(c.gte).toHaveBeenCalledWith('mes', '2026-07-01')
    expect(c.lte).toHaveBeenCalledWith('mes', '2026-09-01')
    expect(c.order).toHaveBeenCalledWith('mes')
  })

  it('devuelve lista vacía si no hay datos y propaga el error', async () => {
    responderTabla('v_resultado_mes', null)
    expect(await listarResultadoRango(rango)).toEqual([])
    responderTabla('v_resultado_mes', null, { message: 'falló' })
    await expect(listarResultadoRango(rango)).rejects.toMatchObject({ message: 'falló' })
  })
})

describe('listarSegmentosMes', () => {
  it('lee v_reporte_segmentos_mes con el filtro del rango', async () => {
    responderTabla('v_reporte_segmentos_mes', [{ mes: '2026-07-01', segmento: null }])
    expect(await listarSegmentosMes(rango)).toHaveLength(1)
    const c = constructorDe(0)!
    expect(supabaseFalso.from).toHaveBeenCalledWith('v_reporte_segmentos_mes')
    expect(c.gte).toHaveBeenCalledWith('mes', '2026-07-01')
    expect(c.lte).toHaveBeenCalledWith('mes', '2026-09-01')
    expect(c.order).toHaveBeenCalledWith('segmento', { nullsFirst: true })
  })

  it('propaga el error', async () => {
    responderTabla('v_reporte_segmentos_mes', null, { message: 'sin permiso' })
    await expect(listarSegmentosMes(rango)).rejects.toMatchObject({ message: 'sin permiso' })
  })
})

const PAGINADAS = [
  ['v_reporte_servicios_mes', listarServiciosMes],
  ['v_reporte_categorias_mes', listarCategoriasMes],
  ['v_reporte_contratos_mes', listarContratosMes],
  ['v_reporte_tecnicos_mes', listarTecnicosMes],
  ['v_reporte_clientes_mes', listarClientesMes],
] as const

describe.each(PAGINADAS)('%s (paginada)', (vista, leer) => {
  it('lee todas las páginas con el filtro del rango', async () => {
    const pagina = (n: number) => Array.from({ length: n }, (_, i) => ({ mes: '2026-07-01', i }))
    responderTablaPaginada(vista, [pagina(1000), pagina(5)])
    const filas = await leer(rango)
    expect(filas).toHaveLength(1005)
    expect(supabaseFalso.from).toHaveBeenCalledTimes(2)
    const c = constructorDe(1)!
    expect(supabaseFalso.from).toHaveBeenCalledWith(vista)
    expect(c.gte).toHaveBeenCalledWith('mes', '2026-07-01')
    expect(c.lte).toHaveBeenCalledWith('mes', '2026-09-01')
    expect(c.range).toHaveBeenCalledWith(1000, 1999)
  })

  it('propaga el error', async () => {
    responderTabla(vista, null, { message: 'falló' })
    await expect(leer(rango)).rejects.toMatchObject({ message: 'falló' })
  })
})

describe('orden de las lecturas paginadas', () => {
  it('servicios ordena por mes y código con nulos primero', async () => {
    responderTablaPaginada('v_reporte_servicios_mes', [[]])
    await listarServiciosMes(rango)
    const c = constructorDe(0)!
    expect(c.order).toHaveBeenNthCalledWith(1, 'mes')
    expect(c.order).toHaveBeenNthCalledWith(2, 'servicio_codigo', { nullsFirst: true })
  })

  it('contratos ordena por mes y contrato', async () => {
    responderTablaPaginada('v_reporte_contratos_mes', [[]])
    await listarContratosMes(rango)
    const c = constructorDe(0)!
    expect(c.order).toHaveBeenNthCalledWith(2, 'contrato_id')
  })
})
