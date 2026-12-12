/**
 * Reportes, pestañas Por servicio, Contratos y Productividad: CP-08.2.1, CP-08.2.2, CP-08.3.1, CP-08.3.2,
 * CP-08.4.1, CP-08.4.2 y CP-08.4.3.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { abrirReportes, datosDeReportes, desmontar, esperarPestana } from '@/__tests__/apoyo/montarReportes'
import { reiniciarSupabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import { NOTA_HORAS } from '@/dominio/reportes/productividad'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeReportes()
})
afterEach(desmontar)

const monto = (texto: string): number => Number(texto.replace(/[$,]/g, ''))

type Montada = Awaited<ReturnType<typeof abrirReportes>>['w']
const filas = (w: Montada, selector: string) => w.findAll(`${selector} tbody tr`)
const textos = (fila: ReturnType<typeof filas>[number]): string[] => fila.findAll('td').map((td) => td.text())

describe('Por servicio (HU-08.2)', () => {
  it('CP-08.2.1: lista los códigos con su utilidad y marca la pérdida con neg; excluye el código nulo', async () => {
    const { w } = await abrirReportes('/reportes/servicio', ['gerencia'])
    const codigos = filas(w, '#rep-por-codigo')
    expect(codigos.map((f) => textos(f)[0])).toEqual(['BI:OS:LA', 'IN:AP:HW', 'MI:HD:LA', 'NC:CT:LA'])
    expect(textos(codigos[0]!)).toEqual(['BI:OS:LA', 'Soporte a demanda', '$2,500.00', '$200.00', '$0.00', '$2,300.00', '92.0%', '20.00', '$125.00'])
    const cableado = codigos[3]!.findAll('td')
    expect(cableado[5]!.text()).toBe('-$200.00')
    expect(cableado[5]!.classes()).toContain('neg')
    expect(codigos[0]!.findAll('td')[5]!.classes()).not.toContain('neg')
    expect(w.find('#rep-por-codigo').text()).toContain('Costos directos sin código de servicio')
    expect(w.find('#rep-por-codigo').text()).toContain('$800.00')
  })

  it('CP-08.2.2: los egresos por categoría suman el total del pie y se cumple la identidad', async () => {
    const { w } = await abrirReportes('/reportes/servicio', ['gerencia'])
    const categorias = filas(w, '#rep-egresos-categoria')
    expect(categorias).toHaveLength(5)
    const suma = categorias.reduce((total, f) => total + monto(textos(f)[3]!), 0)
    const pie = w.findAll('#rep-egresos-categoria tfoot td').map((td) => td.text())
    expect(monto(pie[3]!)).toBe(suma)
    expect(pie[3]).toBe('$4,000.00')
    expect(w.find('#rep-egresos-categoria').text()).toContain(
      'Identidad: egresos $4,000.00 = directos $2,000.00 + generales $1,500.00 + no operativos $500.00 ✓',
    )
  })

  it('la naturaleza es una etiqueta: Directo en tono ink y las demás en tono mut', async () => {
    const { w } = await abrirReportes('/reportes/servicio', ['gerencia'])
    const etiquetas = filas(w, '#rep-egresos-categoria').map((f) => {
      const tag = f.find('.itu-tag')
      return [tag.text(), tag.classes().find((c) => c.startsWith('itu-tag--') && c !== 'itu-tag--s')]
    })
    expect(etiquetas).toEqual([
      ['Directo', 'itu-tag--info'],
      ['No operativo', 'itu-tag--neutral'],
      ['General', 'itu-tag--neutral'],
      ['Directo', 'itu-tag--info'],
      ['General', 'itu-tag--neutral'],
    ])
  })
})

describe('Contratos (HU-08.3)', () => {
  it('CP-08.3.1: muestra las horas referenciales del contrato (horas × meses de vigencia) y no hay bolsa ni excedentes', async () => {
    const { w } = await abrirReportes('/reportes/contratos', ['gerencia'])
    const seccion = w.find('#rep-por-contrato')
    expect(seccion.find('p.app-txt').exists()).toBe(false)
    const encabezados = w.findAll('#rep-por-contrato thead th').map((th) => th.text().replace(/[↑↓]/g, ''))
    expect(encabezados).toContain('Horas referenciales')
    for (const quitado of ['Horas incluidas', 'Consumo bolsa', '% uso', 'Excedente', 'Por facturar']) expect(encabezados).not.toContain(quitado)
    const k1 = textos(filas(w, '#rep-por-contrato')[0]!)
    expect(k1.slice(0, 3)).toEqual(['CTR-001', 'Brickell Dental Group', '$1,850.00'])
    // Horas referenciales (10 × 12 meses de vigencia) e invertidas.
    expect(k1.slice(4, 6)).toEqual(['120.00', '12.00'])
  })

  it('CP-08.3.2: un contrato sin horas referenciales muestra "—"', async () => {
    const { w } = await abrirReportes('/reportes/contratos', ['gerencia'])
    const k2 = textos(filas(w, '#rep-por-contrato')[1]!)
    expect(k2[0]).toBe('CTR-002')
    expect(k2[4]).toBe('—')
  })
})

describe('Productividad (HU-08.4)', () => {
  it('CP-08.4.1: con 160 h disponibles en un mes y 80 h invertidas la utilización es 50.0%', async () => {
    const { w } = await abrirReportes('/reportes/productividad', ['gerencia'])
    await w.findAll('.itu-filters select')[2]!.setValue('01')
    await flushPromises()
    await esperarPestana()
    const t01 = textos(filas(w, '#rep-por-tecnico')[0]!)
    expect(t01.slice(0, 4)).toEqual(['Carlos Ruiz', 'Técnico N2', '160.00', '80.00'])
    expect(t01[6]).toBe('50.0%')
    const encabezados = w.findAll('#rep-por-tecnico thead th').map((th) => th.text().replace(/[↑↓]/g, ''))
    for (const quitado of ['A cobrar', '% facturabilidad', 'Valor a tarifa']) expect(encabezados).not.toContain(quitado)
  })

  it('CP-08.4.2: el subcontratado dice "vía egresos" y el técnico de planilla sin horas disponibles dice "falta"', async () => {
    const { w } = await abrirReportes('/reportes/productividad', ['gerencia'])
    const tecnicos = filas(w, '#rep-por-tecnico')
    const t02 = textos(tecnicos[1]!)
    expect(t02[2]).toBe('vía egresos')
    expect(t02[6]).toBe('—')
    expect(tecnicos[1]!.find('.itu-tag').exists()).toBe(false)
    const t03 = tecnicos[2]!
    expect(t03.find('.itu-tag').text()).toBe('falta')
    expect(t03.find('.itu-tag').classes()).toContain('itu-tag--warning')
    expect(textos(t03).slice(6, 7)).toEqual(['—'])
    expect(w.find('#rep-por-tecnico').text()).toContain(NOTA_HORAS)
  })

  it('"Por cliente" muestra el tipo como etiqueta y "sin tipo" cuando falta', async () => {
    const { w } = await abrirReportes('/reportes/productividad', ['gerencia'])
    const clientes = filas(w, '#rep-por-cliente')
    expect(clientes.map((f) => textos(f)[1])).toEqual(['Recurrente', 'sin tipo', 'Nuevo'])
    expect(clientes[1]!.find('.itu-tag').classes()).toContain('itu-tag--warning')
  })

  it('CP-08.4.3: ordenar por "Utilidad" deja primero al cliente con pérdida, con la celda en neg', async () => {
    const { w } = await abrirReportes('/reportes/productividad', ['gerencia'])
    const encabezado = w.findAll('#rep-por-cliente thead button').find((b) => b.text() === 'Utilidad')!
    await encabezado.trigger('click')
    const primera = filas(w, '#rep-por-cliente')[0]!
    expect(textos(primera)[0]).toBe('Cliente Deficitario')
    expect(primera.find('td.neg').text()).toBe('-$500.00')
    await encabezado.trigger('click')
    expect(textos(filas(w, '#rep-por-cliente')[0]!)[0]).toBe('Brickell Dental Group')
  })
})
