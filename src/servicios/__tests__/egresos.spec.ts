/** Cubre el acceso a datos de egresos: lectura paginada, payload de las RPC y propagación de errores. */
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
  anularEgreso,
  aprobarEgreso,
  eliminarEgreso,
  buscarFacturaParaVinculo,
  listarEgresos,
  quitarVinculoEgreso,
  rechazarEgreso,
  registrarEgreso,
  vincularEgreso,
  type DatosEgresoRpc,
} from '../egresos'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

const constructorDe = (indice = 0) => supabaseFalso.from.mock.results[indice]?.value as Record<string, ReturnType<typeof vi.fn>>

const datos: DatosEgresoRpc = {
  fecha: '2026-12-05',
  proveedor_id: 1,
  descripcion: '',
  monto: ' 186,50 ',
  devolucion: false,
  subcategoria_id: 7,
  categoria: '',
}

beforeEach(() => reiniciarSupabaseFalso())

describe('listarEgresos', () => {
  it('lee v_egresos_listado por fecha e id descendentes con range', async () => {
    responderTabla('v_egresos_listado', [{ id: 2 }, { id: 1 }])
    expect(await listarEgresos()).toEqual([{ id: 2 }, { id: 1 }])
    expect(supabaseFalso.from).toHaveBeenCalledWith('v_egresos_listado')
    const constructor = constructorDe()
    expect(constructor.order).toHaveBeenNthCalledWith(1, 'fecha', { ascending: false })
    expect(constructor.order).toHaveBeenNthCalledWith(2, 'id', { ascending: false })
    expect(constructor.range).toHaveBeenCalledWith(0, 999)
  })

  it('pide la segunda página cuando la primera trae 1,000 filas y junta las dos (H-E1)', async () => {
    const primera = Array.from({ length: 1000 }, (_, i) => ({ id: 2000 - i }))
    responderTablaPaginada('v_egresos_listado', [primera, [{ id: 1000 }, { id: 999 }]])
    const filas = await listarEgresos()
    expect(filas).toHaveLength(1002)
    expect(constructorDe(0).range).toHaveBeenCalledWith(0, 999)
    expect(constructorDe(1).range).toHaveBeenCalledWith(1000, 1999)
  })

  it('data null devuelve lista vacía y un error se propaga', async () => {
    responderTabla('v_egresos_listado', null)
    expect(await listarEgresos()).toEqual([])
    responderTabla('v_egresos_listado', null, { code: 'PGRST301', message: 'jwt expired' })
    await expect(listarEgresos()).rejects.toMatchObject({ code: 'PGRST301' })
  })
})

describe('RPC de escritura', () => {
  it('registrarEgreso envía p_datos, p_vinculo y p_advertencias con "" a null y la coma a punto', async () => {
    responderRpc('registrar_egreso', 41)
    const vinculo = { modo: 'factura', factura_num: ' 3884 ', linea_n: 2 } as const
    expect(await registrarEgreso(datos, vinculo, ['Posible duplicado'])).toBe(41)
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('registrar_egreso', {
      p_datos: { ...datos, descripcion: null, monto: '186.50', categoria: null },
      p_vinculo: { modo: 'factura', factura_num: '3884', linea_n: 2 },
      p_advertencias: ['Posible duplicado'],
    })
  })

  it('registrarEgreso envía el vínculo por referencia o ninguno sin cambios', async () => {
    responderRpc('registrar_egreso', 42)
    const referencia = { modo: 'referencia', cliente_id: 1, contrato_id: 7, proyecto_id: null } as const
    await registrarEgreso({ ...datos, descripcion: 'Switch', categoria: 'Gastos de Proyectos' }, referencia, [])
    await registrarEgreso(datos, { modo: 'ninguno' }, [])
    const [primera, segunda] = supabaseFalso.rpc.mock.calls
    expect(primera?.[1]).toMatchObject({
      p_datos: { descripcion: 'Switch', categoria: 'Gastos de Proyectos' },
      p_vinculo: referencia,
      p_advertencias: [],
    })
    expect(segunda?.[1]).toMatchObject({ p_vinculo: { modo: 'ninguno' } })
  })

  it('aprobar, rechazar y vincular envían sus parámetros', async () => {
    responderRpc('aprobar_egreso', null)
    responderRpc('rechazar_egreso', null)
    responderRpc('vincular_egreso', null)
    await aprobarEgreso(5)
    await rechazarEgreso(6, 'Duplicado de E-00004')
    await vincularEgreso(7, { modo: 'factura', factura_num: '3884', linea_n: 2 })
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('aprobar_egreso', { p_id: 5 })
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('rechazar_egreso', { p_id: 6, p_motivo: 'Duplicado de E-00004' })
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('vincular_egreso', {
      p_id: 7,
      p_vinculo: { modo: 'factura', factura_num: '3884', linea_n: 2 },
    })
  })

  it('eliminarEgreso y anularEgreso envían sus parámetros', async () => {
    responderRpc('eliminar_egreso', null)
    responderRpc('anular_egreso', null)
    await eliminarEgreso(9)
    await anularEgreso(10, 'Registrado dos veces')
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('eliminar_egreso', { p_id: 9 })
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('anular_egreso', { p_id: 10, p_motivo: 'Registrado dos veces' })
  })

  it('quitarVinculoEgreso es vincular_egreso con modo ninguno', async () => {
    responderRpc('vincular_egreso', null)
    await quitarVinculoEgreso(8)
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('vincular_egreso', { p_id: 8, p_vinculo: { modo: 'ninguno' } })
  })

  it.each([
    ['registrar_egreso', () => registrarEgreso(datos, { modo: 'ninguno' }, [])],
    ['aprobar_egreso', () => aprobarEgreso(1)],
    ['rechazar_egreso', () => rechazarEgreso(1, 'motivo largo')],
    ['eliminar_egreso', () => eliminarEgreso(1)],
    ['anular_egreso', () => anularEgreso(1, 'motivo largo')],
    ['vincular_egreso', () => vincularEgreso(1, { modo: 'ninguno' })],
    ['vincular_egreso', () => quitarVinculoEgreso(1)],
  ])('%s propaga el error P0001 y se traduce', async (rpc, llamar) => {
    responderRpc(rpc, null, { code: 'P0001', message: 'EGRESO_NO_PENDIENTE' })
    const e = await llamar().catch((x: unknown) => x)
    expect(traducirError(e)).toBe('El egreso ya no está pendiente. Recarga la lista.')
  })
})

describe('buscarFacturaParaVinculo', () => {
  it('vacío o no numérico devuelve null sin consultar', async () => {
    expect(await buscarFacturaParaVinculo('')).toBeNull()
    expect(await buscarFacturaParaVinculo('  ')).toBeNull()
    expect(await buscarFacturaParaVinculo('38a4')).toBeNull()
    expect(await buscarFacturaParaVinculo('1234567890')).toBeNull()
    expect(supabaseFalso.from).not.toHaveBeenCalled()
  })

  it('con un número consulta v_facturas_listado por num', async () => {
    responderTabla('v_facturas_listado', { id: 1, num: 3884 })
    expect(await buscarFacturaParaVinculo(' 3884 ')).toEqual({ id: 1, num: 3884 })
    expect(supabaseFalso.from).toHaveBeenCalledWith('v_facturas_listado')
    expect(constructorDe().eq).toHaveBeenCalledWith('num', 3884)
    expect(constructorDe().maybeSingle).toHaveBeenCalled()
  })

  it('una factura que no existe da null y un error se propaga', async () => {
    responderTabla('v_facturas_listado', null)
    expect(await buscarFacturaParaVinculo('99999')).toBeNull()
    responderTabla('v_facturas_listado', null, { code: 'PGRST301', message: 'jwt expired' })
    await expect(buscarFacturaParaVinculo('3884')).rejects.toMatchObject({ code: 'PGRST301' })
  })
})
