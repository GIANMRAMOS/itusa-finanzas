import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { reiniciarSupabaseFalso, responderRpc, responderTabla, supabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import type { FilaBolsa, FilaTicket } from '@/servicios/tickets'
import { useFacturacionStore } from '../facturacion'
import { useHorasStore } from '../horas'
import { useProyectosStore } from '../maestros/proyectos'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

const ticket = (extra: Partial<FilaTicket>): FilaTicket =>
  ({
    id: 1,
    codigo: 'NJ-48201',
    fecha: '2026-12-01',
    tecnico_id: 1,
    contrato_id: null,
    horas: 1,
    horas_cobrar: 1,
    valor: 65,
    costo: 34.7,
    descripcion: 'Impresora sin conexión',
    cliente_efectivo_nombre: 'Wynwood Design',
    tecnico_nombre: 'Carlos Medina',
    ...extra,
  }) as FilaTicket

const bolsa = (extra: Partial<FilaBolsa>): FilaBolsa =>
  ({ contrato_id: 1, contrato_codigo: 'CTR-007', mes: '2026-11-01', excedente: 3.5, facturado: false, ...extra }) as FilaBolsa

const registro = [
  ticket({ id: 1, codigo: 'NJ-48201' }),
  ticket({ id: 2, codigo: 'NJ-48202', fecha: '2026-12-04', cliente_efectivo_nombre: 'Kendall Builders', horas: 2, horas_cobrar: 2, valor: 130, costo: 69.4 }),
]
const demanda = [
  { cliente_efectivo_id: 3, cliente_efectivo_nombre: 'Wynwood Design', tickets: 3, horas_cobrar: 4.5, monto: 292.5, ticket_ids: [1, 3, 4] },
  { cliente_efectivo_id: 2, cliente_efectivo_nombre: 'Kendall Builders', tickets: 1, horas_cobrar: 2, monto: 130, ticket_ids: [2] },
]
const bolsas = [bolsa({ contrato_id: 1, mes: '2026-11-01' }), bolsa({ contrato_id: 1, mes: '2026-10-01', excedente: 0 })]

const datos = {
  codigo: 'NJ-48213',
  fecha: '2026-12-05',
  tecnico_id: 1,
  cliente_id: 1,
  contrato_id: 1,
  proyecto_id: null,
  servicio_codigo: 'MI:HD:LA',
  horas: '5.25',
  ajuste: null,
  descripcion: null,
  linea_factura: null,
}

const tablasConsultadas = (): string[] => supabaseFalso.from.mock.calls.map((c) => c[0] as string)
const veces = (tabla: string): number => tablasConsultadas().filter((t) => t === tabla).length

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  responderTabla('v_tickets_listado', registro)
  responderTabla('v_horas_a_demanda', demanda)
  responderTabla('v_bolsas_mes', bolsas)
  responderTabla('v_facturas_listado', [])
  responderTabla('v_proyectos', [])
})

describe('cargar', () => {
  it('trae tickets, horas a demanda y bolsas, y no recarga sin forzar', async () => {
    const store = useHorasStore()
    await store.cargar()
    await store.cargar()
    expect(store.estado).toBe('lista')
    expect(store.filas).toHaveLength(2)
    expect(store.aDemanda).toHaveLength(2)
    expect(store.bolsas).toHaveLength(2)
    expect(veces('v_tickets_listado')).toBe(1)
    expect(veces('v_horas_a_demanda')).toBe(1)
    expect(veces('v_bolsas_mes')).toBe(1)
  })

  it('forzar vuelve a pedir los datos', async () => {
    const store = useHorasStore()
    await store.cargar()
    await store.cargar(true)
    expect(veces('v_tickets_listado')).toBe(2)
  })

  it('un error de cualquiera de las tres lecturas deja el estado en error con el mensaje traducido', async () => {
    responderTabla('v_bolsas_mes', null, { code: 'PGRST301', message: 'jwt expired' })
    const store = useHorasStore()
    await store.cargar()
    expect(store.estado).toBe('error')
    expect(store.error).toBe('Tu sesión expiró. Vuelve a ingresar.')
  })

  it('un fallo de red se muestra como falta de conexión', async () => {
    responderTabla('v_tickets_listado', null, new TypeError('Failed to fetch'))
    const store = useHorasStore()
    await store.cargar()
    expect(store.error).toBe('No se pudo conectar con el servidor. Revisa tu conexión.')
  })
})

describe('derivados', () => {
  it('visibles filtra por la búsqueda y ordena por fecha descendente', async () => {
    const store = useHorasStore()
    await store.cargar()
    expect(store.visibles.map((f) => f.codigo)).toEqual(['NJ-48202', 'NJ-48201'])
    store.busqueda = 'kendall'
    expect(store.visibles.map((f) => f.codigo)).toEqual(['NJ-48202'])
  })

  it('totales suma lo visible y totalADemanda suma las filas a demanda', async () => {
    const store = useHorasStore()
    await store.cargar()
    expect(store.totales).toEqual({ horas: 3, horasCobrar: 3, valor: 195, costo: 104.1, margen: 90.9 })
    store.busqueda = 'wynwood'
    expect(store.totales.horas).toBe(1)
    expect(store.totalADemanda).toEqual({ tickets: 4, horasCobrar: 6.5, monto: 422.5 })
  })
})

describe('contextoValidacion', () => {
  it('es null hasta conocer el "hoy" y los parámetros y luego reúne los datos de apoyo', async () => {
    const store = useHorasStore()
    expect(store.contextoValidacion(null)).toBeNull()
    responderTabla('v_costo_hora', [{ id: 1, nombre: 'Carlos Medina' }])
    responderTabla('v_clientes_listado', [{ id: 1 }])
    responderTabla('v_contratos', [{ id: 1 }])
    responderTabla('servicios', [{ codigo: 'MI:HD:LA' }])
    responderTabla('v_periodos', [{ mes: '2026-09-01', estado: 'cerrado' }])
    responderTabla('parametros', { fraccion: 0.25, minimo: 0.5, tarifa: 65, umbral: 2000, alerta_dias: 30 })
    responderRpc('fecha_hoy', '2026-12-05')
    await store.cargar()
    await store.cargarApoyo()
    const contexto = store.contextoValidacion(null)
    expect(contexto).toMatchObject({
      hoy: '2026-12-05',
      parametros: { fraccion: 0.25, minimo: 0.5, tarifa: 65 },
      factura: null,
    })
    expect(contexto?.tickets).toHaveLength(2)
    expect(contexto?.tecnicos).toHaveLength(1)
    expect(contexto?.servicios).toEqual([{ codigo: 'MI:HD:LA' }])
  })
})

describe('registrar', () => {
  it('llama a la RPC, recarga el registro y devuelve el id', async () => {
    responderRpc('registrar_horas', 77)
    const store = useHorasStore()
    expect(await store.registrar(datos, ['aviso'])).toBe(77)
    expect(supabaseFalso.rpc).toHaveBeenCalledWith(
      'registrar_horas',
      expect.objectContaining({ p_advertencias: ['aviso'] }),
    )
    expect(veces('v_tickets_listado')).toBe(1)
    expect(store.estado).toBe('lista')
  })

  it('recarga facturación y proyectos solo si ya estaban cargados', async () => {
    responderRpc('registrar_horas', 77)
    const store = useHorasStore()
    await store.registrar(datos, [])
    expect(tablasConsultadas()).not.toContain('v_facturas_listado')
    expect(tablasConsultadas()).not.toContain('v_proyectos')
    await useFacturacionStore().cargar()
    await useProyectosStore().cargar()
    supabaseFalso.from.mockClear()
    await store.registrar(datos, [])
    expect(tablasConsultadas()).toEqual(expect.arrayContaining(['v_facturas_listado', 'v_proyectos', 'v_tickets_listado']))
  })

  it('si la RPC falla, el error se propaga y no se recarga', async () => {
    responderRpc('registrar_horas', null, { code: 'P0001', message: 'TICKET_DUPLICADO', details: 'NJ-48213' })
    const store = useHorasStore()
    await expect(store.registrar(datos, [])).rejects.toMatchObject({ message: 'TICKET_DUPLICADO' })
    expect(tablasConsultadas()).not.toContain('v_tickets_listado')
  })
})

describe('ticketsPorId y bolsa', () => {
  it('ticketsPorId lee los tickets con esos ids y no consulta sin ids', async () => {
    const store = useHorasStore()
    expect(await store.ticketsPorId([])).toEqual([])
    expect(supabaseFalso.from).not.toHaveBeenCalled()
    expect(await store.ticketsPorId([1, 2])).toHaveLength(2)
  })

  it('bolsa busca por contrato y mes (YYYY-MM) y carga las bolsas si hace falta', async () => {
    const store = useHorasStore()
    expect(await store.bolsa(1, '2026-11')).toMatchObject({ excedente: 3.5 })
    expect(store.estado).toBe('lista')
    expect(await store.bolsa(1, '2026-10')).toMatchObject({ excedente: 0 })
    expect(await store.bolsa(9, '2026-11')).toBeNull()
    expect(veces('v_bolsas_mes')).toBe(1)
  })
})

describe('buscarFactura', () => {
  it('una factura emitida trae sus líneas', async () => {
    responderTabla('v_facturas_listado', { id: 20, num: 3886, estado: 'emitida' })
    responderTabla('v_factura_lineas', [{ id: 200, n: 1 }])
    const r = await useHorasStore().buscarFactura(' 3886 ')
    expect(r.buscada).toBe('3886')
    expect(r.fila).toMatchObject({ num: 3886 })
    expect(r.lineas).toEqual([{ id: 200, n: 1 }])
  })

  it('un borrador no trae líneas y un número inválido no consulta', async () => {
    responderTabla('v_facturas_listado', { id: 21, num: 3890, estado: 'borrador' })
    const store = useHorasStore()
    expect((await store.buscarFactura('3890')).lineas).toEqual([])
    supabaseFalso.from.mockClear()
    expect(await store.buscarFactura('abc')).toEqual({ buscada: 'abc', fila: null, lineas: [] })
    expect(supabaseFalso.from).not.toHaveBeenCalled()
  })
})
