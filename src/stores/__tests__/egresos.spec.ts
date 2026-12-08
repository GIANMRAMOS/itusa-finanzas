import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { reiniciarSupabaseFalso, responderRpc, responderTabla, supabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import type { FilaEgreso } from '@/servicios/egresos'
import { useFacturacionStore } from '../facturacion'
import { useEgresosStore } from '../egresos'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

const egreso = (extra: Partial<FilaEgreso>): FilaEgreso =>
  ({
    id: 1,
    codigo: 'E-00001',
    fecha: '2026-12-03',
    proveedor: 'CDW',
    descripcion: null,
    monto: 186.5,
    subcategoria: 'Hardware',
    naturaleza: 'directo',
    estado: 'aprobado',
    motivo_rechazo: null,
    origen: 'sistema',
    mes_cerrado: false,
    vinculo: '3884-1',
    registrado_por_nombre: 'Ana Pérez',
    aprobado_por_nombre: null,
    ...extra,
  }) as FilaEgreso

const listado = [
  egreso({ id: 1 }),
  egreso({ id: 2, codigo: 'E-00002', proveedor: 'Pax8', estado: 'pendiente', monto: 2310, fecha: '2026-12-04' }),
  egreso({ id: 3, codigo: 'E-00003', proveedor: 'Graybar', vinculo: null, monto: 100, fecha: '2026-11-20' }),
  egreso({ id: 4, codigo: 'E-00004', proveedor: 'Office Depot', estado: 'rechazado', naturaleza: 'general', vinculo: null }),
]

const datos = {
  fecha: '2026-12-05',
  proveedor_id: 1,
  descripcion: null,
  monto: '186.50',
  devolucion: false,
  subcategoria_id: 1,
  categoria: null,
}

const tablasConsultadas = (): string[] => supabaseFalso.from.mock.calls.map((c) => c[0] as string)

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  responderTabla('v_egresos_listado', listado)
  responderTabla('v_facturas_listado', [])
  responderTabla('v_proyectos', [])
})

describe('cargar', () => {
  it('lleva el estado a lista y no recarga sin forzar', async () => {
    const store = useEgresosStore()
    await store.cargar()
    await store.cargar()
    expect(store.estado).toBe('lista')
    expect(store.filas).toHaveLength(4)
    expect(tablasConsultadas().filter((t) => t === 'v_egresos_listado')).toHaveLength(1)
  })

  it('un error deja el estado en error con el mensaje traducido', async () => {
    responderTabla('v_egresos_listado', null, { code: 'PGRST301', message: 'jwt expired' })
    const store = useEgresosStore()
    await store.cargar()
    expect(store.estado).toBe('error')
    expect(store.error).toBe('Tu sesión expiró. Vuelve a ingresar.')
  })

  it('un fallo de red se muestra como falta de conexión', async () => {
    responderTabla('v_egresos_listado', null, new TypeError('Failed to fetch'))
    const store = useEgresosStore()
    await store.cargar()
    expect(store.error).toBe('No se pudo conectar con el servidor. Revisa tu conexión.')
  })
})

describe('derivados', () => {
  it('porAprobar cuenta solo los pendientes', async () => {
    const store = useEgresosStore()
    await store.cargar()
    expect(store.porAprobar.map((f) => f.id)).toEqual([2])
  })

  it('visibles reacciona al chip, la naturaleza y la búsqueda; el total cuenta solo aprobados', async () => {
    const store = useEgresosStore()
    await store.cargar()
    expect(store.visibles.map((f) => f.id)).toEqual([2, 4, 1, 3])
    expect(store.totalAprobado).toBe(286.5)
    store.chip = 'Directos sin vínculo en meses abiertos'
    expect(store.visibles.map((f) => f.id)).toEqual([3])
    expect(store.totalAprobado).toBe(100)
    store.chip = 'Todos'
    store.naturaleza = 'General'
    expect(store.visibles.map((f) => f.id)).toEqual([4])
    store.naturaleza = 'Todas'
    store.busqueda = 'pax8'
    expect(store.visibles.map((f) => f.id)).toEqual([2])
  })
})

describe('contextoValidacion', () => {
  it('es null hasta conocer el "hoy" y el umbral, y luego reúne los datos de apoyo', async () => {
    const store = useEgresosStore()
    expect(store.contextoValidacion(null)).toBeNull()
    for (const t of ['v_categorias', 'v_proveedores', 'v_clientes_listado', 'v_contratos', 'v_periodos']) responderTabla(t, [])
    responderTabla('parametros', { umbral: 1000, alerta_dias: 30 })
    responderRpc('fecha_hoy', '2026-12-05')
    await store.cargar()
    await store.cargarApoyo()
    const factura = { buscada: '3884', fila: null, lineas: [] }
    const contexto = store.contextoValidacion(factura)
    expect(contexto).toMatchObject({ hoy: '2026-12-05', umbral: 1000, factura })
    expect(contexto?.egresos).toHaveLength(4)
    expect(contexto?.proveedores).toEqual([])
    expect(tablasConsultadas()).toContain('v_proveedores')
  })
})

describe('acciones', () => {
  it('registrar llama a la RPC, recarga el listado y devuelve el id', async () => {
    responderRpc('registrar_egreso', 55)
    const store = useEgresosStore()
    expect(await store.registrar(datos, { modo: 'ninguno' }, [])).toBe(55)
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('registrar_egreso', expect.objectContaining({ p_advertencias: [] }))
    expect(tablasConsultadas()).toContain('v_egresos_listado')
  })

  it('eliminar y anular llaman a su RPC y recargan', async () => {
    for (const rpc of ['eliminar_egreso', 'anular_egreso']) responderRpc(rpc, null)
    const store = useEgresosStore()
    await store.eliminar(2)
    await store.anular(1, 'Registrado dos veces')
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('eliminar_egreso', { p_id: 2 })
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('anular_egreso', { p_id: 1, p_motivo: 'Registrado dos veces' })
    expect(tablasConsultadas().filter((t) => t === 'v_egresos_listado')).toHaveLength(2)
  })

  it('aprobar, rechazar, vincular y quitarVinculo llaman a su RPC y recargan', async () => {
    for (const rpc of ['aprobar_egreso', 'rechazar_egreso', 'vincular_egreso']) responderRpc(rpc, null)
    const store = useEgresosStore()
    await store.aprobar(2)
    await store.rechazar(3, 'Duplicado de E-00004')
    await store.vincular(3, { modo: 'factura', factura_num: '3884', linea_n: 1 })
    await store.quitarVinculo(1)
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('aprobar_egreso', { p_id: 2 })
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('rechazar_egreso', { p_id: 3, p_motivo: 'Duplicado de E-00004' })
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('vincular_egreso', {
      p_id: 3,
      p_vinculo: { modo: 'factura', factura_num: '3884', linea_n: 1 },
    })
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('vincular_egreso', { p_id: 1, p_vinculo: { modo: 'ninguno' } })
    expect(tablasConsultadas().filter((t) => t === 'v_egresos_listado')).toHaveLength(4)
  })

  it('recarga facturación y proyectos solo si ya estaban cargados', async () => {
    responderRpc('aprobar_egreso', null)
    const store = useEgresosStore()
    await store.aprobar(2)
    expect(tablasConsultadas()).not.toContain('v_facturas_listado')
    expect(tablasConsultadas()).not.toContain('v_proyectos')

    await useFacturacionStore().cargar()
    await store.aprobar(2)
    expect(tablasConsultadas().filter((t) => t === 'v_facturas_listado')).toHaveLength(2)
  })

  it.each([
    ['registrar', (s: ReturnType<typeof useEgresosStore>) => s.registrar(datos, { modo: 'ninguno' }, [])],
    ['aprobar', (s: ReturnType<typeof useEgresosStore>) => s.aprobar(2)],
    ['rechazar', (s: ReturnType<typeof useEgresosStore>) => s.rechazar(2, 'motivo largo')],
    ['vincular', (s: ReturnType<typeof useEgresosStore>) => s.vincular(1, { modo: 'ninguno' })],
    ['quitarVinculo', (s: ReturnType<typeof useEgresosStore>) => s.quitarVinculo(1)],
  ])('%s: si la RPC falla, el error se propaga y no se recarga', async (_nombre, accion) => {
    for (const rpc of ['registrar_egreso', 'aprobar_egreso', 'rechazar_egreso', 'vincular_egreso']) {
      responderRpc(rpc, null, { code: 'P0001', message: 'EGRESO_NO_PENDIENTE' })
    }
    const store = useEgresosStore()
    await expect(accion(store)).rejects.toMatchObject({ message: 'EGRESO_NO_PENDIENTE' })
    expect(tablasConsultadas()).not.toContain('v_egresos_listado')
  })
})

describe('buscarFactura', () => {
  it('una factura emitida trae sus líneas', async () => {
    responderTabla('v_facturas_listado', { id: 1, num: 3884, estado: 'emitida' })
    responderTabla('v_factura_lineas', [{ id: 5, n: 1 }])
    const resultado = await useEgresosStore().buscarFactura(' 3884 ')
    expect(resultado).toEqual({ buscada: '3884', fila: { id: 1, num: 3884, estado: 'emitida' }, lineas: [{ id: 5, n: 1 }] })
  })

  it('una factura en borrador no pide líneas', async () => {
    responderTabla('v_facturas_listado', { id: 2, num: 3890, estado: 'borrador' })
    const resultado = await useEgresosStore().buscarFactura('3890')
    expect(resultado.lineas).toEqual([])
    expect(tablasConsultadas()).not.toContain('v_factura_lineas')
  })

  it('una factura inexistente o un texto no numérico no piden líneas', async () => {
    responderTabla('v_facturas_listado', null)
    expect(await useEgresosStore().buscarFactura('99999')).toEqual({ buscada: '99999', fila: null, lineas: [] })
    expect(await useEgresosStore().buscarFactura('')).toEqual({ buscada: '', fila: null, lineas: [] })
    expect(tablasConsultadas()).not.toContain('v_factura_lineas')
  })
})
