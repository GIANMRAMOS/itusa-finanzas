/** Cubre el acceso a datos de facturación: lecturas de vistas, payload de las 4 RPC y propagación de errores. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  reiniciarSupabaseFalso,
  responderRpc,
  responderTabla,
  responderTablaPaginada,
  supabaseFalso,
} from '@/__tests__/apoyo/supabaseFalso'
import { traducirError } from '@/dominio/errores'
import {
  anularFactura,
  eliminarBorrador,
  emitirFactura,
  guardarBorrador,
  listarEgresosVinculados,
  listarFacturas,
  listarLineas,
  type DatosFacturaRpc,
  type LineaFacturaRpc,
} from '../facturas'
import { listarPeriodos } from '../periodos'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

const constructorDe = (indice = 0) => supabaseFalso.from.mock.results[indice]?.value as Record<string, ReturnType<typeof vi.fn>>

const datos: DatosFacturaRpc = {
  num: ' 3891 ',
  fecha: '2026-12-05',
  cliente_id: 1,
  contrato_id: 7,
  proyecto_id: null,
  desde: '',
  hasta: null,
}

const lineas: LineaFacturaRpc[] = [
  { servicio_codigo: 'MI:MS:LA', descripcion: 'Servicio administrado', cantidad: '1', precio: '1850' },
  { servicio_codigo: '', descripcion: '', cantidad: '', precio: '  ' },
]

const lineasEsperadas = [
  { servicio_codigo: 'MI:MS:LA', descripcion: 'Servicio administrado', cantidad: '1', precio: '1850' },
  { servicio_codigo: null, descripcion: '', cantidad: null, precio: null },
]

beforeEach(() => reiniciarSupabaseFalso())

describe('lecturas', () => {
  it('listarFacturas lee v_facturas_listado ordenado por número descendente', async () => {
    responderTabla('v_facturas_listado', [{ id: 1, num: 3884 }])
    expect(await listarFacturas()).toEqual([{ id: 1, num: 3884 }])
    expect(supabaseFalso.from).toHaveBeenCalledWith('v_facturas_listado')
    expect(constructorDe().order).toHaveBeenCalledWith('num', { ascending: false })
  })

  it('listarFacturas pide la segunda página cuando la primera trae 1,000 filas (H-E1)', async () => {
    const primera = Array.from({ length: 1000 }, (_, i) => ({ id: i + 1, num: 5000 - i }))
    responderTablaPaginada('v_facturas_listado', [primera, [{ id: 1001, num: 3000 }]])
    const filas = await listarFacturas()
    expect(filas).toHaveLength(1001)
    expect(constructorDe(0).range).toHaveBeenCalledWith(0, 999)
    expect(constructorDe(1).range).toHaveBeenCalledWith(1000, 1999)
    expect(supabaseFalso.from).toHaveBeenCalledTimes(2)
  })

  it('listarFacturas con una sola página incompleta no pide más', async () => {
    responderTabla('v_facturas_listado', [{ id: 1, num: 3884 }])
    await listarFacturas()
    expect(supabaseFalso.from).toHaveBeenCalledTimes(1)
    expect(constructorDe().range).toHaveBeenCalledWith(0, 999)
  })

  it('listarFacturas con data null devuelve lista vacía', async () => {
    responderTabla('v_facturas_listado', null)
    expect(await listarFacturas()).toEqual([])
  })

  it('listarLineas filtra por factura_id y ordena por n', async () => {
    responderTabla('v_factura_lineas', [{ id: 5, n: 1 }])
    expect(await listarLineas(9)).toEqual([{ id: 5, n: 1 }])
    expect(supabaseFalso.from).toHaveBeenCalledWith('v_factura_lineas')
    expect(constructorDe().eq).toHaveBeenCalledWith('factura_id', 9)
    expect(constructorDe().order).toHaveBeenCalledWith('n')
  })

  it('listarEgresosVinculados usa in y excluye los rechazados', async () => {
    responderTabla('v_egresos', [{ id: 1 }])
    expect(await listarEgresosVinculados([5, 6])).toEqual([{ id: 1 }])
    expect(supabaseFalso.from).toHaveBeenCalledWith('v_egresos')
    expect(constructorDe().in).toHaveBeenCalledWith('factura_linea_id', [5, 6])
    expect(constructorDe().neq).toHaveBeenCalledWith('estado', 'rechazado')
  })

  it('listarEgresosVinculados sin líneas no consulta', async () => {
    expect(await listarEgresosVinculados([])).toEqual([])
    expect(supabaseFalso.from).not.toHaveBeenCalled()
  })

  it('un error de lectura se propaga', async () => {
    responderTabla('v_facturas_listado', null, { code: 'PGRST301', message: 'jwt expired' })
    await expect(listarFacturas()).rejects.toMatchObject({ code: 'PGRST301' })
  })

  it('listarPeriodos lee la tabla periodos ordenada por mes', async () => {
    responderTabla('periodos', [{ mes: '2026-09-01', estado: 'cerrado' }])
    expect(await listarPeriodos()).toEqual([{ mes: '2026-09-01', estado: 'cerrado' }])
    expect(constructorDe().order).toHaveBeenCalledWith('mes')
  })
})

describe('RPC de escritura', () => {
  it('guardarBorrador envía p_id, p_datos, p_lineas y p_advertencias con "" convertido a null', async () => {
    responderRpc('guardar_borrador', 77)
    expect(await guardarBorrador(null, datos, lineas, ['Posible duplicado'])).toBe(77)
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('guardar_borrador', {
      p_id: null,
      p_datos: { ...datos, num: '3891', desde: null, hasta: null },
      p_lineas: lineasEsperadas,
      p_advertencias: ['Posible duplicado'],
    })
  })

  it('cantidad y precio con coma decimal se envían con punto: el formulario los acepta y la BD solo entiende el punto', async () => {
    responderRpc('emitir_factura', 5)
    await emitirFactura(null, datos, [{ servicio_codigo: 'MI:MS:LA', descripcion: 'x', cantidad: ' 2,5 ', precio: '33,33' }], [])
    const enviado = supabaseFalso.rpc.mock.calls[0]?.[1] as { p_lineas: LineaFacturaRpc[] }
    expect(enviado.p_lineas).toEqual([{ servicio_codigo: 'MI:MS:LA', descripcion: 'x', cantidad: '2.5', precio: '33.33' }])
  })

  it('emitirFactura sobre un borrador envía su id', async () => {
    responderRpc('emitir_factura', 3890)
    expect(await emitirFactura(3890, datos, lineas, [])).toBe(3890)
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('emitir_factura', {
      p_id: 3890,
      p_datos: { ...datos, num: '3891', desde: null, hasta: null },
      p_lineas: lineasEsperadas,
      p_advertencias: [],
    })
  })

  it('sin tickets ni excedente el payload es idéntico al de EP-01, sin claves nuevas', async () => {
    responderRpc('emitir_factura', 5)
    await emitirFactura(null, { ...datos, excedente: null }, [{ ...lineas[0]!, tickets: [] }], [])
    const enviado = supabaseFalso.rpc.mock.calls[0]?.[1] as { p_datos: object; p_lineas: object[] }
    expect(Object.keys(enviado.p_datos)).not.toContain('excedente')
    expect(Object.keys(enviado.p_lineas[0]!)).not.toContain('tickets')
    expect(enviado.p_lineas[0]).toStrictEqual(lineasEsperadas[0])
  })

  it('con tickets agrega la clave tickets solo en las líneas que los traen', async () => {
    responderRpc('emitir_factura', 5)
    await emitirFactura(null, datos, [{ ...lineas[0]!, tickets: [12, 13] }, lineas[1]!], [])
    const enviado = supabaseFalso.rpc.mock.calls[0]?.[1] as { p_lineas: object[] }
    expect(enviado.p_lineas).toStrictEqual([{ ...lineasEsperadas[0]!, tickets: [12, 13] }, lineasEsperadas[1]])
  })

  it('con excedente agrega p_datos.excedente con contrato y mes', async () => {
    responderRpc('emitir_factura', 5)
    await emitirFactura(null, { ...datos, excedente: { contrato_id: 1, mes: '2026-11' } }, lineas, [])
    const enviado = supabaseFalso.rpc.mock.calls[0]?.[1] as { p_datos: unknown }
    expect(enviado.p_datos).toStrictEqual({
      ...datos,
      num: '3891',
      desde: null,
      hasta: null,
      excedente: { contrato_id: 1, mes: '2026-11' },
    })
  })

  it('eliminarBorrador y anularFactura envían sus parámetros', async () => {
    responderRpc('eliminar_borrador', null)
    responderRpc('anular_factura', null)
    await eliminarBorrador(12)
    await anularFactura(13, 'Error de cliente')
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('eliminar_borrador', { p_id: 12 })
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('anular_factura', { p_id: 13, p_motivo: 'Error de cliente' })
  })

  it.each([
    ['guardar_borrador', () => guardarBorrador(null, datos, lineas, [])],
    ['emitir_factura', () => emitirFactura(null, datos, lineas, [])],
    ['eliminar_borrador', () => eliminarBorrador(1)],
    ['anular_factura', () => anularFactura(1, 'motivo largo')],
  ])('%s propaga el error P0001 y se traduce', async (rpc, llamar) => {
    responderRpc(rpc, null, { code: 'P0001', message: 'FACTURA_DUPLICADA', details: '3891' })
    const e = await llamar().catch((x: unknown) => x)
    expect(traducirError(e)).toBe('La factura 3891 ya existe.')
  })
})

describe('emitirFactura de horas: tickets y excedente a la vez', () => {
  it('envía tickets por línea y excedente en el mismo payload, sin tocar el resto', async () => {
    responderRpc('emitir_factura', 7)
    await emitirFactura(
      null,
      { ...datos, excedente: { contrato_id: 1, mes: '2026-11' } },
      [{ ...lineas[0]!, tickets: [5] }, lineas[1]!],
      ['revisada'],
    )
    const enviado = supabaseFalso.rpc.mock.calls[0]?.[1] as {
      p_datos: Record<string, unknown>
      p_lineas: Record<string, unknown>[]
      p_advertencias: string[]
    }
    expect(enviado.p_datos.excedente).toStrictEqual({ contrato_id: 1, mes: '2026-11' })
    expect(enviado.p_lineas[0]!.tickets).toStrictEqual([5])
    expect('tickets' in enviado.p_lineas[1]!).toBe(false)
    expect(enviado.p_advertencias).toEqual(['revisada'])
  })
})
