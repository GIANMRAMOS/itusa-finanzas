import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { reiniciarSupabaseFalso, responderRpc, responderTabla, supabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import type { FilaFactura } from '@/servicios/facturas'
import { useFacturacionStore } from '../facturacion'
import { useHorasStore } from '../horas'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

const factura = (extra: Partial<FilaFactura>): FilaFactura =>
  ({
    id: 1,
    num: 3884,
    fecha: '2026-11-20',
    cliente_id: 1,
    estado: 'emitida',
    origen: 'sistema',
    lote_codigo: null,
    cliente_efectivo_nombre: 'Brickell Dental Group',
    descripciones: 'Servicio administrado',
    total: 1000,
    costo_vinculado: 400,
    mes_cerrado: false,
    egresos_vinculados: 0,
    ...extra,
  }) as FilaFactura

const listado = [
  factura({ id: 1, num: 3884 }),
  factura({ id: 2, num: 3890, estado: 'borrador', cliente_efectivo_nombre: 'Doral Logistics' }),
  factura({ id: 3, num: 3700, fecha: '2025-12-01' }),
]

const datos = { num: '3891', fecha: '2026-12-05', cliente_id: 1, contrato_id: null, proyecto_id: null, desde: null, hasta: null }
const lineas = [{ servicio_codigo: 'MI:MS:LA', descripcion: 'x', cantidad: '1', precio: '10' }]

const tablasConsultadas = (): string[] => supabaseFalso.from.mock.calls.map((c) => c[0] as string)

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  responderTabla('v_facturas_listado', listado)
  responderTabla('v_proyectos', [])
  responderTabla('v_clientes_listado', [])
  responderTabla('v_tickets_listado', [])
  responderTabla('v_horas_a_demanda', [])
  responderTabla('v_bolsas_mes', [])
})

describe('cargar', () => {
  it('lleva el estado a lista y no recarga sin forzar', async () => {
    const store = useFacturacionStore()
    await store.cargar()
    await store.cargar()
    expect(store.estado).toBe('lista')
    expect(store.filas).toHaveLength(3)
    expect(tablasConsultadas().filter((t) => t === 'v_facturas_listado')).toHaveLength(1)
  })

  it('un error deja el estado en error con el mensaje traducido', async () => {
    responderTabla('v_facturas_listado', null, { code: 'PGRST301', message: 'jwt expired' })
    const store = useFacturacionStore()
    await store.cargar()
    expect(store.estado).toBe('error')
    expect(store.error).toBe('Tu sesión expiró. Vuelve a ingresar.')
  })
})

describe('filtros y derivados', () => {
  it('visibles reacciona a año, chip y búsqueda; los totales cuentan solo emitidas', async () => {
    const store = useFacturacionStore()
    await store.cargar()
    store.anio = '2026'
    expect(store.visibles.map((f) => f.num)).toEqual([3890, 3884])
    expect(store.totales).toMatchObject({ n: 2, emitidas: 1, total: 1000 })
    store.chip = 'Borrador'
    expect(store.visibles.map((f) => f.num)).toEqual([3890])
    store.chip = 'Todas'
    store.busqueda = 'doral'
    expect(store.visibles.map((f) => f.num)).toEqual([3890])
    store.busqueda = ''
    store.anio = 'Todos'
    expect(store.visibles).toHaveLength(3)
  })

  it('el año por defecto es el del "hoy" del servidor, o 2026 mientras no se conozca', async () => {
    const store = useFacturacionStore()
    expect(store.anio).toBe('2026')
    responderTabla('parametros', { alerta_dias: 30 })
    responderRpc('fecha_hoy', '2027-01-10')
    await store.cargarApoyo()
    expect(store.anio).toBe('2027')
    expect(store.aniosDisponibles).toContain('2027')
  })

  it('numeroSugerido es el máximo + 1', async () => {
    const store = useFacturacionStore()
    await store.cargar()
    expect(store.numeroSugerido).toBe(3891)
  })
})

describe('contextoValidacion', () => {
  it('es null hasta conocer el "hoy" y luego reúne los datos de apoyo', async () => {
    const store = useFacturacionStore()
    expect(store.contextoValidacion(null)).toBeNull()
    for (const t of ['clientes', 'servicios', 'contratos', 'v_periodos']) responderTabla(t, [])
    responderTabla('v_clientes_listado', [])
    responderTabla('v_contratos', [])
    responderTabla('parametros', { alerta_dias: 30 })
    responderRpc('fecha_hoy', '2026-12-05')
    await store.cargar()
    await store.cargarApoyo()
    const contexto = store.contextoValidacion(7)
    expect(contexto).toMatchObject({ hoy: '2026-12-05', idEdicion: 7 })
    expect(contexto?.facturas).toHaveLength(3)
  })
})

describe('acciones', () => {
  it('emitir llama a la RPC, recarga la lista, los proyectos y los clientes y devuelve el id', async () => {
    responderRpc('emitir_factura', 55)
    const store = useFacturacionStore()
    expect(await store.emitir(null, datos, lineas, [])).toBe(55)
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('emitir_factura', expect.objectContaining({ p_id: null }))
    expect(tablasConsultadas()).toEqual(expect.arrayContaining(['v_facturas_listado', 'v_proyectos', 'v_clientes_listado']))
  })

  it('emitir y anular recargan Horas si ya estaba cargada', async () => {
    responderRpc('emitir_factura', 55)
    responderRpc('anular_factura', null)
    const store = useFacturacionStore()
    await useHorasStore().cargar()
    supabaseFalso.from.mockClear()
    await store.emitir(null, datos, lineas, [])
    expect(tablasConsultadas()).toEqual(expect.arrayContaining(['v_tickets_listado', 'v_horas_a_demanda', 'v_bolsas_mes']))
    supabaseFalso.from.mockClear()
    await store.anular(1, 'Error de cliente')
    expect(tablasConsultadas()).toEqual(expect.arrayContaining(['v_tickets_listado', 'v_horas_a_demanda', 'v_bolsas_mes']))
  })

  it('emitir y anular no cargan Horas si nadie la había abierto', async () => {
    responderRpc('emitir_factura', 55)
    responderRpc('anular_factura', null)
    const store = useFacturacionStore()
    await store.emitir(null, datos, lineas, [])
    await store.anular(1, 'Error de cliente')
    expect(tablasConsultadas()).not.toContain('v_tickets_listado')
    expect(useHorasStore().estado).toBe('inicial')
  })

  it('guardarBorrador y eliminarBorrador recargan la lista', async () => {
    responderRpc('guardar_borrador', 56)
    responderRpc('eliminar_borrador', null)
    const store = useFacturacionStore()
    expect(await store.guardarBorrador(null, datos, lineas, [])).toBe(56)
    await store.eliminarBorrador(56)
    expect(tablasConsultadas().filter((t) => t === 'v_facturas_listado')).toHaveLength(2)
  })

  it('anular llama a la RPC con el motivo y recarga lista, proyectos y clientes', async () => {
    responderRpc('anular_factura', null)
    const store = useFacturacionStore()
    await store.anular(1, 'Error de cliente')
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('anular_factura', { p_id: 1, p_motivo: 'Error de cliente' })
    expect(tablasConsultadas()).toEqual(expect.arrayContaining(['v_facturas_listado', 'v_proyectos', 'v_clientes_listado']))
  })

  it.each([
    ['emitir', (s: ReturnType<typeof useFacturacionStore>) => s.emitir(null, datos, lineas, [])],
    ['guardarBorrador', (s: ReturnType<typeof useFacturacionStore>) => s.guardarBorrador(null, datos, lineas, [])],
    ['eliminarBorrador', (s: ReturnType<typeof useFacturacionStore>) => s.eliminarBorrador(1)],
    ['anular', (s: ReturnType<typeof useFacturacionStore>) => s.anular(1, 'motivo largo')],
  ])('%s: si la RPC falla, el error se propaga y no se recarga', async (_nombre, accion) => {
    for (const rpc of ['emitir_factura', 'guardar_borrador', 'eliminar_borrador', 'anular_factura']) {
      responderRpc(rpc, null, { code: 'P0001', message: 'MES_CERRADO', details: 'facturas: el mes 2026-09 está cerrado.' })
    }
    const store = useFacturacionStore()
    await expect(accion(store)).rejects.toMatchObject({ message: 'MES_CERRADO' })
    expect(tablasConsultadas()).not.toContain('v_facturas_listado')
  })
})

describe('cargarDetalle', () => {
  it('trae las líneas y los egresos vinculados a ellas', async () => {
    responderTabla('v_factura_lineas', [{ id: 5, n: 1 }, { id: 6, n: 2 }])
    responderTabla('v_egresos', [{ id: 9, factura_linea_id: 5 }])
    const store = useFacturacionStore()
    const detalle = await store.cargarDetalle(1)
    expect(detalle.lineas).toHaveLength(2)
    expect(detalle.egresos).toEqual([{ id: 9, factura_linea_id: 5 }])
  })

  it('sin líneas no consulta egresos', async () => {
    responderTabla('v_factura_lineas', [])
    const store = useFacturacionStore()
    expect(await store.cargarDetalle(1)).toEqual({ lineas: [], egresos: [] })
    expect(tablasConsultadas()).not.toContain('v_egresos')
  })
})
