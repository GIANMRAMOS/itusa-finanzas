/**
 * Pantalla Horas y tickets (solo lectura): subtítulo, ausencia de acciones de registro y facturación, columnas del
 * registro, costo hora del subcontratado (CP-03.2.6), búsqueda y errores de lectura.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper, type VueWrapper } from '@vue/test-utils'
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

const filas = (w: VueWrapper, seccion: string): string[] => w.findAll(`${seccion} tbody tr`).map((f) => f.text())
const pie = (w: VueWrapper, seccion: string): string => w.find(`${seccion} tfoot`).text()

describe('Horas: encabezado y acciones', () => {
  it('el subtítulo avisa que las horas llegarán por NinjaOne', async () => {
    const { w } = await abrirHoras('/horas', ['finanzas'])
    expect(w.text()).toContain('Las horas llegarán por la carga de NinjaOne.')
  })

  it.each(['finanzas', 'gerencia', 'admin'])(
    'el rol %s solo ve el registro: sin "Registrar horas", sin "Facturar" y sin secciones de cobro',
    async (rol) => {
      const { w } = await abrirHoras('/horas', [rol])
      expect(textosDeAcciones()).not.toContain('Registrar horas')
      expect(textosDeAcciones()).not.toContain('Facturar')
      expect(w.text()).not.toContain('A demanda sin facturar')
      expect(w.text()).not.toContain('Bolsas de horas')
      expect(w.text()).toContain('Registro de horas')
      expect(filas(w, '#hor-registro')).toHaveLength(Math.min(25, FILAS_TICKETS.length))
    },
  )
})

describe('Horas: registro de tickets', () => {
  it('trae solo las columnas de lectura, sin cobro, tarifa, valor, margen ni facturación', async () => {
    const { w } = await abrirHoras('/horas', ['finanzas'])
    const encabezados = w.findAll('#hor-registro thead th').map((th) => th.text().replace(/[↑↓]/g, ''))
    expect(encabezados).toEqual([
      'Ticket', 'Fecha', 'Origen', 'Técnico', 'Cliente', 'Referencia', 'Servicio', 'Línea de servicio', 'Segmento',
      'Descripción', 'Invertidas', 'Costo hora', 'Costo',
    ])
  })

  it('el técnico subcontratado muestra "vía egresos" como costo hora (CP-03.2.6)', async () => {
    const { w } = await abrirHoras('/horas', ['finanzas'])
    await new DOMWrapper(w.find('#hor-registro input[type="search"]').element).setValue('NJ-48210')
    const f = filas(w, '#hor-registro')
    expect(f).toHaveLength(1)
    expect(f[0]).toContain('vía egresos')
    expect(f[0]).toContain('Pedro Soto')
    expect(f[0]).toContain('PRY-1287')
    expect(f[0]).toContain('Proyecto')
  })

  it('la búsqueda filtra por ticket, cliente, técnico o descripción sin tildes y el pie suma lo visible', async () => {
    const { w } = await abrirHoras('/horas', ['finanzas'])
    const buscador = new DOMWrapper(w.find('#hor-registro input[type="search"]').element)
    await buscador.setValue('kendall')
    expect(filas(w, '#hor-registro')).toHaveLength(2)
    expect(pie(w, '#hor-registro')).toContain('2.30')
    expect(pie(w, '#hor-registro')).toContain('$79.81')
    await buscador.setValue('migracion')
    expect(filas(w, '#hor-registro')).toHaveLength(1)
    expect(filas(w, '#hor-registro')[0]).toContain('NJ-48190')
  })

  it('con búsqueda sin resultados muestra "No hay tickets registrados"', async () => {
    const { w } = await abrirHoras('/horas', ['finanzas'])
    await new DOMWrapper(w.find('#hor-registro input[type="search"]').element).setValue('zzzz')
    expect(w.find('#hor-registro').text()).toContain('No hay tickets registrados')
  })

  it('lee más de 1,000 tickets pidiendo la segunda página', async () => {
    const primera = Array.from({ length: 1000 }, (_, i) => ({ ...FILAS_TICKETS[0]!, id: 1000 + i, codigo: `NJ-${i}` }))
    responderTablaPaginada('v_tickets_listado', [primera, [{ ...FILAS_TICKETS[0]!, id: 9999, codigo: 'NJ-ULTIMO' }]])
    const { w } = await abrirHoras('/horas', ['finanzas'])
    expect(w.find('#hor-registro').text()).toContain('1,001 tickets')
  })

  it('un error de red al cargar se muestra con el mensaje traducido', async () => {
    responderTabla('v_tickets_listado', null, { message: 'Failed to fetch' })
    const { w } = await abrirHoras('/horas', ['finanzas'])
    expect(w.find('[role="alert"]').text()).toContain('No se pudo conectar con el servidor')
  })
})
