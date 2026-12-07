/**
 * Pantalla Horas y tickets: subtítulo, botones según rol, "A demanda sin facturar", bolsas del mes y registro
 * (CP-03.2.6, CP-03.3.1, CP-03.4.1, CP-03.4.2, CP-03.4.4 y permisos por rol).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper, flushPromises, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { reiniciarSupabaseFalso, responderTabla, responderTablaPaginada } from '@/__tests__/apoyo/supabaseFalso'
import { abrirHoras, datosDeHoras, desmontar, FILAS_TICKETS, textosDeAcciones } from '@/__tests__/apoyo/montarHoras'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeHoras()
})
afterEach(desmontar)

const ROLES_SIN_ACCION = ['gerencia', 'aprobador', 'cierre', 'maestros', 'admin']
const botonRegistrar = (w: VueWrapper) => w.findAll('a').find((a) => a.text() === 'Registrar horas')
const filas = (w: VueWrapper, seccion: string): string[] => w.findAll(`${seccion} tbody tr`).map((f) => f.text())
const pie = (w: VueWrapper, seccion: string): string => w.find(`${seccion} tfoot`).text()

describe('Horas: encabezado y botón "Registrar horas" según rol', () => {
  it('el subtítulo explica el redondeo con los parámetros', async () => {
    const { w } = await abrirHoras('/horas', ['analista'])
    expect(w.text()).toContain('Horas a cobrar = máx(0.50 h; horas redondeadas hacia arriba a 0.25 h). Tarifa estándar $65.00/h.')
  })

  it('analista ve el botón y apunta al panel', async () => {
    const { w } = await abrirHoras('/horas', ['analista'])
    expect(botonRegistrar(w)?.attributes('href')).toBe('/horas/nuevo')
  })

  it.each(ROLES_SIN_ACCION)('el rol %s ve las tres secciones pero ni "Registrar horas" ni "Facturar"', async (rol) => {
    const { w } = await abrirHoras('/horas', [rol])
    expect(botonRegistrar(w)).toBeUndefined()
    expect(textosDeAcciones()).not.toContain('Facturar')
    expect(w.text()).toContain('A demanda sin facturar')
    expect(w.text()).toContain('Bolsas de horas del mes')
    expect(w.text()).toContain('Registro de horas')
    expect(filas(w, '#hor-registro')).toHaveLength(Math.min(25, FILAS_TICKETS.length))
  })

  it.each(ROLES_SIN_ACCION)('el rol %s no navega al hacer clic en un cliente ni en una bolsa', async (rol) => {
    const { w, router } = await abrirHoras('/horas', [rol])
    await w.findAll('#hor-a-demanda tbody tr')[0]!.trigger('click')
    await w.findAll('#hor-bolsas tbody tr')[0]!.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('horas')
  })
})

describe('Horas: "A demanda sin facturar" (CP-03.3.1)', () => {
  it('lleva la clase attn, una fila por cliente con tickets, horas y monto, y el pie con el total', async () => {
    const { w } = await abrirHoras('/horas', ['analista'])
    expect(w.find('#hor-a-demanda').classes()).toContain('attn')
    const f = filas(w, '#hor-a-demanda')
    expect(f).toHaveLength(2)
    expect(f[0]).toContain('Wynwood Design')
    expect(f[0]).toContain('4.50')
    expect(f[0]).toContain('$292.50')
    expect(f[1]).toContain('Kendall Builders')
    expect(pie(w, '#hor-a-demanda')).toContain('Total')
    expect(pie(w, '#hor-a-demanda')).toContain('5')
    expect(pie(w, '#hor-a-demanda')).toContain('7.00')
    expect(pie(w, '#hor-a-demanda')).toContain('$455.00')
  })

  it('el clic en el cliente abre la factura con los tickets y volver=horas', async () => {
    const { w, router } = await abrirHoras('/horas', ['analista'])
    await w.findAll('#hor-a-demanda tbody tr')[0]!.find('button.app-lnk').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('facturacion-nueva')
    expect(router.currentRoute.value.query).toEqual({ tickets: '11,12,13', volver: 'horas' })
  })

  it('el botón "Facturar" de la fila hace lo mismo', async () => {
    const { w, router } = await abrirHoras('/horas', ['analista'])
    await w.findAll('#hor-a-demanda tbody tr')[1]!.findAll('button').find((b) => b.text() === 'Facturar')!.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ tickets: '14,15', volver: 'horas' })
  })

  it('sin pendientes muestra "Al día" y la sección ya no lleva attn (HU-03.3, escenario 4)', async () => {
    responderTabla('v_horas_a_demanda', [])
    const { w } = await abrirHoras('/horas', ['analista'])
    expect(w.find('#hor-a-demanda').classes()).not.toContain('attn')
    expect(w.find('#hor-a-demanda').text()).toContain('Al día')
    expect(w.find('#hor-a-demanda').text()).toContain('No hay horas a demanda pendientes de facturar.')
  })
})

describe('Horas: bolsas del mes (CP-03.4.1, CP-03.4.2 y CP-03.4.4)', () => {
  it('muestra incluidas, consumidas, excedente en rojo, monto por facturar, "facturado" y "—"', async () => {
    const { w } = await abrirHoras('/horas', ['analista'])
    const f = filas(w, '#hor-bolsas')
    expect(f).toHaveLength(3)
    expect(f[0]).toContain('Nov 2026')
    expect(f[0]).toContain('CTR-007')
    expect(f[0]).toContain('10.00')
    expect(f[0]).toContain('13.50')
    expect(f[0]).toContain('3.50 h')
    expect(f[0]).toContain('$245.00')
    expect(w.findAll('#hor-bolsas tbody tr')[0]!.findAll('td.neg')).toHaveLength(2)
    expect(f[1]).toContain('0.00')
    expect(f[1]).toContain('—')
    expect(w.findAll('#hor-bolsas tbody tr')[1]!.findAll('td.neg')).toHaveLength(0)
    expect(f[2]).toContain('facturado')
  })

  it('el clic en una fila con excedente sin facturar abre la factura del excedente', async () => {
    const { w, router } = await abrirHoras('/horas', ['analista'])
    await w.findAll('#hor-bolsas tbody tr')[0]!.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('facturacion-nueva')
    expect(router.currentRoute.value.query).toEqual({ excedente: '1:2026-11', volver: 'horas' })
  })

  it('el clic en una fila sin excedente o ya facturada no hace nada', async () => {
    const { w, router } = await abrirHoras('/horas', ['analista'])
    await w.findAll('#hor-bolsas tbody tr')[1]!.trigger('click')
    await w.findAll('#hor-bolsas tbody tr')[2]!.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('horas')
  })

  it('sin bolsas muestra "Sin contratos con bolsa"', async () => {
    responderTabla('v_bolsas_mes', [])
    const { w } = await abrirHoras('/horas', ['analista'])
    expect(w.find('#hor-bolsas').text()).toContain('Sin contratos con bolsa')
  })
})

describe('Horas: registro de tickets', () => {
  it('trae las 19 columnas del prototipo', async () => {
    const { w } = await abrirHoras('/horas', ['analista'])
    const encabezados = w.findAll('#hor-registro thead th').map((th) => th.text().replace(/[↑↓]/g, ''))
    expect(encabezados).toEqual([
      'Ticket', 'Fecha', 'Origen', 'Técnico', 'Cliente', 'Referencia', 'Línea de factura', 'Servicio', 'Línea de servicio', 'Segmento',
      'Descripción', 'Invertidas', 'A cobrar', 'Tarifa', 'Valor a cobrar', 'Costo hora', 'Costo', 'Margen del ticket', 'Facturado',
    ])
  })

  it('el técnico subcontratado muestra "vía egresos" como costo hora (CP-03.2.6)', async () => {
    const { w } = await abrirHoras('/horas', ['analista'])
    await new DOMWrapper(w.find('#hor-registro input[type="search"]').element).setValue('NJ-48210')
    const f = filas(w, '#hor-registro')
    expect(f).toHaveLength(1)
    expect(f[0]).toContain('vía egresos')
    expect(f[0]).toContain('Pedro Soto')
    expect(f[0]).toContain('PRY-1287')
    expect(f[0]).toContain('Proyecto')
  })

  it('la columna Facturado muestra sí, no y bolsa, y el ticket facturado su línea', async () => {
    const { w } = await abrirHoras('/horas', ['analista'])
    const etiquetas = w.findAll('#hor-registro tbody .itu-tag').map((t) => t.text())
    expect(etiquetas).toContain('sí')
    expect(etiquetas).toContain('no')
    expect(etiquetas).toContain('bolsa')
    const facturado = filas(w, '#hor-registro').find((f) => f.includes('NJ-48188'))
    expect(facturado).toContain('3886-1')
  })

  it('la búsqueda filtra por ticket, cliente, técnico o descripción sin tildes y el pie suma lo visible', async () => {
    const { w } = await abrirHoras('/horas', ['analista'])
    const buscador = new DOMWrapper(w.find('#hor-registro input[type="search"]').element)
    await buscador.setValue('kendall')
    expect(filas(w, '#hor-registro')).toHaveLength(2)
    expect(pie(w, '#hor-registro')).toContain('2.50')
    expect(pie(w, '#hor-registro')).toContain('$162.50')
    await buscador.setValue('migracion')
    expect(filas(w, '#hor-registro')).toHaveLength(1)
    expect(filas(w, '#hor-registro')[0]).toContain('NJ-48190')
  })

  it('con búsqueda sin resultados muestra "No hay tickets registrados"', async () => {
    const { w } = await abrirHoras('/horas', ['analista'])
    await new DOMWrapper(w.find('#hor-registro input[type="search"]').element).setValue('zzzz')
    expect(w.find('#hor-registro').text()).toContain('No hay tickets registrados')
  })

  it('lee más de 1,000 tickets pidiendo la segunda página', async () => {
    const primera = Array.from({ length: 1000 }, (_, i) => ({ ...FILAS_TICKETS[0]!, id: 1000 + i, codigo: `NJ-${i}` }))
    responderTablaPaginada('v_tickets_listado', [primera, [{ ...FILAS_TICKETS[0]!, id: 9999, codigo: 'NJ-ULTIMO' }]])
    const { w } = await abrirHoras('/horas', ['analista'])
    expect(w.find('#hor-registro').text()).toContain('1,001 tickets')
  })

  it('un error de red al cargar se muestra con el mensaje traducido', async () => {
    responderTabla('v_tickets_listado', null, { message: 'Failed to fetch' })
    const { w } = await abrirHoras('/horas', ['analista'])
    expect(w.find('[role="alert"]').text()).toContain('No se pudo conectar con el servidor')
  })
})
