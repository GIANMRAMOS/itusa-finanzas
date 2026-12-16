import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { LINEAS_CLIENTE } from '@/__tests__/apoyo/montarVinculoLineas'
import { CONTRATOS, FACTURAS, PROYECTOS } from '@/__tests__/apoyo/montarFacturacion'
import { reiniciarSupabaseFalso, responderRpc, responderTabla, supabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import type { DestinoLineas } from '@/dominio/factura'
import { useVinculoLineasStore } from '../vinculoLineas'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

const PROYECTO: DestinoLineas = { tipo: 'proyecto', id: 1, codigo: 'PRY-1287' }
const tablasConsultadas = (): string[] => supabaseFalso.from.mock.calls.map((c) => c[0] as string)
const linea = (id: number) => LINEAS_CLIENTE.find((l) => l.id === id)!

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  responderTabla('v_facturas_listado', FACTURAS)
  responderTabla('v_factura_lineas', LINEAS_CLIENTE)
  responderTabla('v_proyectos', PROYECTOS)
  responderTabla('v_contratos', CONTRATOS)
  responderRpc('asignar_lineas_factura', 2)
  responderRpc('quitar_lineas_factura', 1)
})

describe('cargar', () => {
  it('trae las líneas del cliente y deja la selección vacía', async () => {
    const store = useVinculoLineasStore()
    await store.cargar(1, PROYECTO)
    await store.elegirFactura(5)
    expect(store.estado).toBe('lista')
    expect(store.lineas).toHaveLength(5)
    expect(store.seleccion.size).toBe(0)
    expect(store.destino).toEqual(PROYECTO)
  })

  it('un error al leer las facturas deja el estado en error con el mensaje traducido', async () => {
    responderTabla('v_facturas_listado', null, { code: '42501' })
    const store = useVinculoLineasStore()
    await store.cargar(1, PROYECTO)
    expect(store.estado).toBe('error')
    expect(store.error).toBe('No tienes permiso para esta acción.')
  })

  it('cargar trae las facturas del cliente sin ninguna elegida ni líneas', async () => {
    const store = useVinculoLineasStore()
    await store.cargar(1, PROYECTO)
    expect(store.facturas).toHaveLength(4)
    expect(store.factura).toBeNull()
    expect(store.lineas).toEqual([])
  })

  it('un error al leer las líneas de la factura elegida deja las líneas en error', async () => {
    responderTabla('v_factura_lineas', null, { code: '42501' })
    const store = useVinculoLineasStore()
    await store.cargar(1, PROYECTO)
    await store.elegirFactura(5)
    expect(store.estado).toBe('lista')
    expect(store.estadoLineas).toBe('error')
    expect(store.lineas).toEqual([])
    expect(store.error).toBe('No tienes permiso para esta acción.')
  })
})

describe('estado de cada línea frente al destino', () => {
  it('libre, propia y ajena (de otro proyecto o de un contrato)', async () => {
    const store = useVinculoLineasStore()
    await store.cargar(1, PROYECTO)
    await store.elegirFactura(5)
    expect([11, 13, 14, 15].map((id) => store.estadoDe(linea(id)))).toEqual(['libre', 'propia', 'ajena', 'ajena'])
  })
})

describe('selección', () => {
  it('solo se pueden elegir las libres y las propias; elegir dos veces la quita', async () => {
    const store = useVinculoLineasStore()
    await store.cargar(1, PROYECTO)
    await store.elegirFactura(5)
    store.alternar(linea(11))
    store.alternar(linea(13))
    store.alternar(linea(14))
    store.alternar(linea(15))
    expect([...store.seleccion].sort()).toEqual([11, 13])
    store.alternar(linea(11))
    expect([...store.seleccion]).toEqual([13])
  })

  it('reparte la selección en asignables y quitables y suma sus subtotales', async () => {
    const store = useVinculoLineasStore()
    await store.cargar(1, PROYECTO)
    await store.elegirFactura(5)
    for (const id of [11, 12, 13]) store.alternar(linea(id))
    expect(store.division.asignables.map((l) => l.id)).toEqual([11, 12])
    expect(store.division.quitables.map((l) => l.id)).toEqual([13])
    expect(store.totalAsignar).toBe(2000)
    expect(store.totalQuitar).toBe(800)
  })

  it('limpiarSeleccion vacía la selección', async () => {
    const store = useVinculoLineasStore()
    await store.cargar(1, PROYECTO)
    await store.elegirFactura(5)
    store.alternar(linea(11))
    store.limpiarSeleccion()
    expect(store.seleccion.size).toBe(0)
  })
})

describe('asignar', () => {
  it('envía solo las libres de la selección, recarga líneas, proyectos y contratos y limpia la selección', async () => {
    const store = useVinculoLineasStore()
    await store.cargar(1, PROYECTO)
    await store.elegirFactura(5)
    for (const id of [11, 12, 13]) store.alternar(linea(id))
    supabaseFalso.from.mockClear()
    expect(await store.asignar()).toBe(2)
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('asignar_lineas_factura', { p_ids: [11, 12], p_proyecto_id: 1, p_contrato_id: null })
    expect(tablasConsultadas()).toEqual(expect.arrayContaining(['v_factura_lineas', 'v_proyectos', 'v_contratos']))
    expect(store.seleccion.size).toBe(0)
  })

  it('con un contrato como destino envía p_contrato_id', async () => {
    const store = useVinculoLineasStore()
    await store.cargar(1, { tipo: 'contrato', id: 1, codigo: 'CTR-007' })
    await store.elegirFactura(5)
    store.alternar(linea(11))
    await store.asignar()
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('asignar_lineas_factura', { p_ids: [11], p_proyecto_id: null, p_contrato_id: 1 })
  })

  it('sin libres seleccionadas no llama a la base y devuelve 0', async () => {
    const store = useVinculoLineasStore()
    await store.cargar(1, PROYECTO)
    await store.elegirFactura(5)
    store.alternar(linea(13))
    expect(await store.asignar()).toBe(0)
    expect(supabaseFalso.rpc).not.toHaveBeenCalled()
  })

  it('un error (LINEA_YA_ASIGNADA) se relanza y la selección no se limpia', async () => {
    responderRpc('asignar_lineas_factura', null, { code: 'P0001', message: 'LINEA_YA_ASIGNADA', details: '3888-2 → PRY-1200' })
    const store = useVinculoLineasStore()
    await store.cargar(1, PROYECTO)
    await store.elegirFactura(5)
    store.alternar(linea(11))
    await expect(store.asignar()).rejects.toMatchObject({ message: 'LINEA_YA_ASIGNADA' })
    expect([...store.seleccion]).toEqual([11])
  })
})

describe('quitar', () => {
  it('envía solo las propias con el motivo, recarga y limpia la selección', async () => {
    const store = useVinculoLineasStore()
    await store.cargar(1, PROYECTO)
    await store.elegirFactura(5)
    store.alternar(linea(11))
    store.alternar(linea(13))
    expect(await store.quitar('Va a otro proyecto')).toBe(1)
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('quitar_lineas_factura', { p_ids: [13], p_motivo: 'Va a otro proyecto' })
    expect(store.seleccion.size).toBe(0)
  })

  it('sin propias seleccionadas no llama a la base', async () => {
    const store = useVinculoLineasStore()
    await store.cargar(1, PROYECTO)
    await store.elegirFactura(5)
    store.alternar(linea(11))
    expect(await store.quitar('Motivo suficiente')).toBe(0)
    expect(supabaseFalso.rpc).not.toHaveBeenCalled()
  })

  it('un error se relanza y la selección se conserva', async () => {
    responderRpc('quitar_lineas_factura', null, { code: 'P0001', message: 'MES_CERRADO', details: '3888/2026-09' })
    const store = useVinculoLineasStore()
    await store.cargar(1, PROYECTO)
    await store.elegirFactura(5)
    store.alternar(linea(13))
    await expect(store.quitar('Motivo suficiente')).rejects.toMatchObject({ message: 'MES_CERRADO' })
    expect([...store.seleccion]).toEqual([13])
  })
})
