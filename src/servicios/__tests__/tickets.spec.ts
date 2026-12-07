/** Cubre el acceso a datos de horas: lecturas de vistas, paginación, payload de registrar_horas y errores. */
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
  listarADemanda,
  listarBolsas,
  listarTickets,
  registrarHoras,
  ticketsPorId,
  type DatosTicketRpc,
} from '../tickets'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

const constructorDe = (indice = 0) => supabaseFalso.from.mock.results[indice]?.value as Record<string, ReturnType<typeof vi.fn>>

const datos: DatosTicketRpc = {
  codigo: ' NJ-48213 ',
  fecha: '2026-12-05',
  tecnico_id: 1,
  cliente_id: 12,
  contrato_id: 7,
  proyecto_id: null,
  servicio_codigo: 'MI:HD:LA',
  horas: ' 5,25 ',
  ajuste: '',
  descripcion: '  ',
  linea_factura: ' ',
}

beforeEach(() => reiniciarSupabaseFalso())

describe('lecturas', () => {
  it('listarTickets lee v_tickets_listado por fecha descendente y código', async () => {
    responderTabla('v_tickets_listado', [{ id: 1, codigo: 'NJ-1' }])
    expect(await listarTickets()).toEqual([{ id: 1, codigo: 'NJ-1' }])
    expect(supabaseFalso.from).toHaveBeenCalledWith('v_tickets_listado')
    expect(constructorDe().order).toHaveBeenNthCalledWith(1, 'fecha', { ascending: false })
    expect(constructorDe().order).toHaveBeenNthCalledWith(2, 'codigo')
  })

  it('listarTickets pide la segunda página cuando la primera trae 1,000 filas (H-E1)', async () => {
    const primera = Array.from({ length: 1000 }, (_, i) => ({ id: i + 1 }))
    responderTablaPaginada('v_tickets_listado', [primera, [{ id: 1001 }]])
    expect(await listarTickets()).toHaveLength(1001)
    expect(constructorDe(0).range).toHaveBeenCalledWith(0, 999)
    expect(constructorDe(1).range).toHaveBeenCalledWith(1000, 1999)
  })

  it('ticketsPorId sin ids no consulta', async () => {
    expect(await ticketsPorId([])).toEqual([])
    expect(supabaseFalso.from).not.toHaveBeenCalled()
  })

  it('ticketsPorId filtra por los ids pedidos', async () => {
    responderTabla('v_tickets_listado', [{ id: 12 }, { id: 13 }])
    expect(await ticketsPorId([12, 13])).toEqual([{ id: 12 }, { id: 13 }])
    expect(constructorDe().in).toHaveBeenCalledWith('id', [12, 13])
  })

  it('listarADemanda lee v_horas_a_demanda ordenada por cliente', async () => {
    responderTabla('v_horas_a_demanda', [{ cliente_efectivo_id: 3 }])
    expect(await listarADemanda()).toEqual([{ cliente_efectivo_id: 3 }])
    expect(constructorDe().order).toHaveBeenCalledWith('cliente_efectivo_nombre')
  })

  it('listarBolsas lee v_bolsas_mes por mes descendente y contrato', async () => {
    responderTabla('v_bolsas_mes', [{ contrato_id: 1 }])
    expect(await listarBolsas()).toEqual([{ contrato_id: 1 }])
    expect(constructorDe().order).toHaveBeenNthCalledWith(1, 'mes', { ascending: false })
    expect(constructorDe().order).toHaveBeenNthCalledWith(2, 'contrato_codigo')
  })

  it.each([
    ['listarTickets', () => listarTickets()],
    ['ticketsPorId', () => ticketsPorId([1])],
    ['listarADemanda', () => listarADemanda()],
    ['listarBolsas', () => listarBolsas()],
  ])('%s propaga el error de la lectura', async (_nombre, leer) => {
    for (const vista of ['v_tickets_listado', 'v_horas_a_demanda', 'v_bolsas_mes']) {
      responderTabla(vista, null, { code: 'PGRST301', message: 'jwt expired' })
    }
    await expect(leer()).rejects.toMatchObject({ code: 'PGRST301' })
  })
})

describe('registrarHoras', () => {
  it('envía p_datos y p_advertencias con vacíos en null, coma en punto y espacios recortados', async () => {
    responderRpc('registrar_horas', 99)
    expect(await registrarHoras(datos, ['Carlos pasaría de 16 h'])).toBe(99)
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('registrar_horas', {
      p_datos: {
        codigo: 'NJ-48213',
        fecha: '2026-12-05',
        tecnico_id: 1,
        cliente_id: 12,
        contrato_id: 7,
        proyecto_id: null,
        servicio_codigo: 'MI:HD:LA',
        horas: '5.25',
        ajuste: null,
        descripcion: null,
        linea_factura: null,
      },
      p_advertencias: ['Carlos pasaría de 16 h'],
    })
  })

  it('el ajuste con coma viaja con punto y la línea de factura se recorta', async () => {
    responderRpc('registrar_horas', 1)
    await registrarHoras({ ...datos, ajuste: '2,5', linea_factura: ' 3886-1 ', descripcion: 'Impresora' }, [])
    const enviado = supabaseFalso.rpc.mock.calls[0]?.[1] as { p_datos: DatosTicketRpc; p_advertencias: string[] }
    expect(enviado.p_datos).toMatchObject({ ajuste: '2.5', linea_factura: '3886-1', descripcion: 'Impresora' })
    expect(enviado.p_advertencias).toEqual([])
  })

  it('propaga el error de la RPC y se traduce a español', async () => {
    responderRpc('registrar_horas', null, { code: 'P0001', message: 'TICKET_DUPLICADO', details: 'NJ-48213' })
    const error: unknown = await registrarHoras(datos, []).catch((e: unknown) => e)
    expect(traducirError(error)).toBe('El ticket NJ-48213 ya está registrado.')
  })
})
