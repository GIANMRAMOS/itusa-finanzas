import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { reiniciarSupabaseFalso, responderRpc, responderTabla, supabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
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
    ...extra,
  }) as FilaFactura

const listado = [
  factura({ id: 1, num: 3884 }),
  factura({ id: 2, num: 3890, cliente_efectivo_nombre: 'Doral Logistics', total: 500 }),
  factura({ id: 3, num: 3700, fecha: '2025-12-01' }),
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
    expect(store.totales).toEqual({ n: 2, total: 1500 })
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
