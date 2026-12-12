import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { reiniciarSupabaseFalso, responderRpc, responderTabla, responderTablaPaginada, supabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import type { FilaFactura } from '@/servicios/facturas'
import { useParametrosStore } from '../maestros/parametros'
import { useFacturacionStore } from '../facturacion'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

const factura = (extra: Partial<FilaFactura>): FilaFactura =>
  ({
    id: 1,
    num: 3884,
    fecha: '2026-11-20',
    cliente_id: 1,
    origen: 'sistema',
    lote_codigo: null,
    cliente_efectivo_nombre: 'Brickell Dental Group',
    descripciones: 'Servicio administrado',
    total: 1000,
    mes_cerrado: false,
    cobrada_el: null,
    ...extra,
  }) as FilaFactura

const listado = [
  factura({ id: 1, num: 3884 }),
  factura({ id: 2, num: 3890, cliente_efectivo_nombre: 'Doral Logistics', total: 500 }),
  factura({ id: 3, num: 3700, fecha: '2025-12-01' }),
]

/** 3884 pagada y 3890 y 3891 pendientes (todas de 2026). */
const listadoConPagos = [
  factura({ id: 1, num: 3884, cobrada_el: '2026-11-28' }),
  factura({ id: 2, num: 3890 }),
  factura({ id: 4, num: 3891 }),
]

const tablasConsultadas = (): string[] => supabaseFalso.from.mock.calls.map((c) => c[0] as string)

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  responderTabla('v_facturas_listado', listado)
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

  it('forzar vuelve a pedir las facturas', async () => {
    const store = useFacturacionStore()
    await store.cargar()
    await store.cargar(true)
    expect(tablasConsultadas().filter((t) => t === 'v_facturas_listado')).toHaveLength(2)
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
  it('visibles reacciona a año y búsqueda; los totales suman lo visible', async () => {
    const store = useFacturacionStore()
    await store.cargar()
    store.anio = '2026'
    expect(store.visibles.map((f) => f.num)).toEqual([3890, 3884])
    expect(store.totales).toEqual({ n: 2, total: 1500, pendientes: 2, pagadas: 0 })
    store.busqueda = 'doral'
    expect(store.visibles.map((f) => f.num)).toEqual([3890])
    store.busqueda = ''
    store.anio = 'Todos'
    expect(store.visibles).toHaveLength(3)
  })

  it('el año por defecto es el del "hoy" del servidor, o 2026 mientras no se conozca', async () => {
    const store = useFacturacionStore()
    expect(store.anio).toBe('2026')
    responderTabla('parametros', { umbral: 1000, alerta_dias: 30 })
    responderRpc('fecha_hoy', '2027-01-10')
    await useParametrosStore().cargar()
    expect(store.anio).toBe('2027')
    expect(store.aniosDisponibles).toContain('2027')
  })
})

describe('cargarDetalle', () => {
  it('trae solo las líneas de la factura', async () => {
    responderTabla('v_factura_lineas', [{ id: 5, n: 1 }, { id: 6, n: 2 }])
    const store = useFacturacionStore()
    const detalle = await store.cargarDetalle(1)
    expect(detalle).toEqual({ lineas: [{ id: 5, n: 1 }, { id: 6, n: 2 }] })
    expect(tablasConsultadas()).toEqual(['v_factura_lineas'])
  })
})

describe('selección y acciones de pago (F11)', () => {
  const abrir = async () => {
    responderTabla('v_facturas_listado', listadoConPagos)
    const store = useFacturacionStore()
    await store.cargar()
    store.anio = '2026'
    return store
  }

  it('alternar agrega y quita; limpiarSeleccion vacía', async () => {
    const store = await abrir()
    store.alternar(1)
    store.alternar(2)
    expect([...store.seleccion].sort()).toEqual([1, 2])
    store.alternar(1)
    expect([...store.seleccion]).toEqual([2])
    store.limpiarSeleccion()
    expect(store.seleccion.size).toBe(0)
  })

  it('seleccionarFiltradas toma las filas visibles y la división separa pendientes de pagadas', async () => {
    const store = await abrir()
    store.seleccionarFiltradas()
    expect(store.seleccionadas.map((f) => f.num)).toEqual([3891, 3890, 3884])
    expect(store.division.marcables.map((f) => f.num)).toEqual([3891, 3890])
    expect(store.division.quitables.map((f) => f.num)).toEqual([3884])
  })

  it('seleccionarFiltradas no hace nada si las filtradas superan el tope de 1000', async () => {
    const todas = Array.from({ length: 1001 }, (_, i) => factura({ id: i + 1, num: 5000 + i }))
    responderTablaPaginada('v_facturas_listado', [todas.slice(0, 1000), todas.slice(1000)])
    const store = useFacturacionStore()
    await store.cargar()
    store.anio = '2026'
    expect(store.puedeSeleccionarTodas).toBe(false)
    store.seleccionarFiltradas()
    expect(store.seleccion.size).toBe(0)
  })

  it.each([
    ['el año', (s: ReturnType<typeof useFacturacionStore>) => { s.anio = 'Todos' }],
    ['la búsqueda', (s: ReturnType<typeof useFacturacionStore>) => { s.busqueda = 'brickell' }],
    ['el filtro de pago', (s: ReturnType<typeof useFacturacionStore>) => { s.filtroCobro = 'pendientes' }],
  ])('cambiar %s limpia la selección', async (_nombre, cambiar) => {
    const store = await abrir()
    store.seleccionarFiltradas()
    expect(store.seleccion.size).toBe(3)
    cambiar(store)
    await nextTick()
    expect(store.seleccion.size).toBe(0)
  })

  it('el filtro de pago afecta a visibles y a los totales', async () => {
    const store = await abrir()
    store.filtroCobro = 'pagadas'
    expect(store.visibles.map((f) => f.num)).toEqual([3884])
    expect(store.totales).toMatchObject({ n: 1, pendientes: 0, pagadas: 1 })
  })

  it('marcarPagadas envía solo los ids pendientes de la selección, recarga y limpia', async () => {
    const store = await abrir()
    store.seleccionarFiltradas()
    responderRpc('marcar_facturas_cobradas', 2)
    expect(await store.marcarPagadas('2026-12-05')).toBe(2)
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('marcar_facturas_cobradas', { p_ids: [4, 2], p_fecha: '2026-12-05' })
    expect(tablasConsultadas().filter((t) => t === 'v_facturas_listado')).toHaveLength(2)
    expect(store.seleccion.size).toBe(0)
  })

  it('quitarPagada envía solo los ids pagados de la selección', async () => {
    const store = await abrir()
    store.seleccionarFiltradas()
    responderRpc('quitar_cobro_facturas', 1)
    expect(await store.quitarPagada('Pago rechazado por el banco')).toBe(1)
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('quitar_cobro_facturas', { p_ids: [1], p_motivo: 'Pago rechazado por el banco' })
    expect(store.seleccion.size).toBe(0)
  })

  it('sin facturas sobre las que actuar no llama a la base', async () => {
    const store = await abrir()
    store.alternar(1)
    expect(await store.marcarPagadas('2026-12-05')).toBe(0)
    store.limpiarSeleccion()
    store.alternar(2)
    expect(await store.quitarPagada('Motivo suficiente')).toBe(0)
    expect(supabaseFalso.rpc).not.toHaveBeenCalledWith('marcar_facturas_cobradas', expect.anything())
    expect(supabaseFalso.rpc).not.toHaveBeenCalledWith('quitar_cobro_facturas', expect.anything())
  })

  it('si el servicio falla relanza el error, no recarga y conserva la selección', async () => {
    const store = await abrir()
    store.seleccionarFiltradas()
    responderRpc('marcar_facturas_cobradas', null, { code: 'P0001', message: 'FACTURA_YA_COBRADA', details: '3884' })
    await expect(store.marcarPagadas('2026-12-05')).rejects.toMatchObject({ message: 'FACTURA_YA_COBRADA' })
    expect(store.seleccion.size).toBe(3)
    expect(tablasConsultadas().filter((t) => t === 'v_facturas_listado')).toHaveLength(1)
  })
})

describe('selección y pago: bordes adicionales (F11)', () => {
  const abrirConPagos = async () => {
    responderTabla('v_facturas_listado', listadoConPagos)
    const store = useFacturacionStore()
    await store.cargar()
    store.anio = '2026'
    return store
  }

  it('con exactamente 1000 filtradas sí se puede seleccionar todas', async () => {
    const todas = Array.from({ length: 1000 }, (_, i) => factura({ id: i + 1, num: 5000 + i }))
    responderTablaPaginada('v_facturas_listado', [todas])
    const store = useFacturacionStore()
    await store.cargar()
    store.anio = '2026'
    expect(store.puedeSeleccionarTodas).toBe(true)
    store.seleccionarFiltradas()
    expect(store.seleccion.size).toBe(1000)
  })

  it('sin filas visibles no se puede seleccionar todas', async () => {
    const store = await abrirConPagos()
    store.busqueda = 'no-existe-este-texto'
    await nextTick()
    expect(store.puedeSeleccionarTodas).toBe(false)
    store.seleccionarFiltradas()
    expect(store.seleccion.size).toBe(0)
  })

  it('quitarPagada: si el servicio falla relanza el error, no recarga y conserva la selección', async () => {
    const store = await abrirConPagos()
    store.alternar(1)
    responderRpc('quitar_cobro_facturas', null, { code: 'P0001', message: 'FACTURA_NO_COBRADA', details: '3890' })
    await expect(store.quitarPagada('Motivo suficiente')).rejects.toMatchObject({ message: 'FACTURA_NO_COBRADA' })
    expect(store.seleccion.has(1)).toBe(true)
    expect(tablasConsultadas().filter((t) => t === 'v_facturas_listado')).toHaveLength(1)
  })

  it('tras marcar con éxito la recarga trae el estado nuevo y la selección queda vacía', async () => {
    const store = await abrirConPagos()
    store.alternar(2)
    responderRpc('marcar_facturas_cobradas', 1)
    responderTabla('v_facturas_listado', [
      factura({ id: 1, num: 3884, cobrada_el: '2026-11-28' }),
      factura({ id: 2, num: 3890, cobrada_el: '2026-12-05' }),
      factura({ id: 4, num: 3891 }),
    ])
    await store.marcarPagadas('2026-12-05')
    expect(store.filas.find((f) => f.id === 2)?.cobrada_el).toBe('2026-12-05')
    expect(store.totales).toMatchObject({ pendientes: 1, pagadas: 2 })
    expect(store.seleccion.size).toBe(0)
  })

  it('una selección que quedó fuera del filtro no cuenta en seleccionadas ni en la división', async () => {
    const store = await abrirConPagos()
    store.alternar(1)
    store.alternar(2)
    // Se fuerza la selección sin pasar por el watch: solo cuentan las visibles.
    store.filtroCobro = 'pendientes'
    store.seleccion = new Set([1, 2])
    expect(store.seleccionadas.map((f) => f.id)).toEqual([2])
    expect(store.division.quitables).toEqual([])
    expect(store.division.marcables.map((f) => f.id)).toEqual([2])
  })

  it('alternar dos veces la misma factura la deja sin seleccionar', async () => {
    const store = await abrirConPagos()
    store.alternar(2)
    store.alternar(2)
    expect(store.seleccion.size).toBe(0)
  })
})
