/**
 * Botones «Registrar egreso» y «Facturación» en la ficha del proyecto y en el contrato (solo edición), según permisos.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { abrirVinculo, datosDeVinculo, desmontarVinculo, textosDeAcciones } from '@/__tests__/apoyo/montarVinculoLineas'
import { EGRESOS } from '@/__tests__/apoyo/montarEgresos'
import { LINEAS_CLIENTE } from '@/__tests__/apoyo/montarVinculoLineas'
import { reiniciarSupabaseFalso, responderTabla, supabaseFalso } from '@/__tests__/apoyo/supabaseFalso'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeVinculo()
})
afterEach(desmontarVinculo)

const enlace = (texto: string): HTMLAnchorElement | undefined =>
  Array.from(document.body.querySelectorAll<HTMLAnchorElement>('.app-acts a')).find((a) => (a.textContent ?? '').trim() === texto)

describe('ficha del proyecto', () => {
  it('finanzas ve «Registrar egreso» (con el proyecto en la consulta) y «Facturación»', async () => {
    await abrirVinculo('/maestros/proyectos/1', ['finanzas'])
    expect(enlace('Registrar egreso')?.getAttribute('href')).toBe('/egresos/nuevo?proyecto=PRY-1287')
    expect(enlace('Facturación')?.getAttribute('href')).toBe('/maestros/proyectos/1/facturacion')
    expect(textosDeAcciones()).not.toContain('Editar proyecto')
  })

  it('operaciones solo ve «Editar proyecto»: ni egreso ni facturación', async () => {
    await abrirVinculo('/maestros/proyectos/1', ['operaciones'])
    expect(textosDeAcciones()).toContain('Editar proyecto')
    expect(textosDeAcciones()).not.toContain('Registrar egreso')
    expect(textosDeAcciones()).not.toContain('Facturación')
  })

  it('admin ve los tres botones', async () => {
    await abrirVinculo('/maestros/proyectos/1', ['admin'])
    for (const texto of ['Editar proyecto', 'Registrar egreso', 'Facturación']) expect(textosDeAcciones()).toContain(texto)
  })

  it('gerencia no ve ninguno de los dos', async () => {
    await abrirVinculo('/maestros/proyectos/1', ['gerencia'])
    expect(textosDeAcciones()).not.toContain('Registrar egreso')
    expect(textosDeAcciones()).not.toContain('Facturación')
  })
})

describe('contrato', () => {
  it('en edición, finanzas ve «Registrar egreso» (con el contrato en la consulta) y «Facturación»', async () => {
    await abrirVinculo('/maestros/contratos/1', ['finanzas'])
    expect(enlace('Registrar egreso')?.getAttribute('href')).toBe('/egresos/nuevo?contrato=CTR-007')
    expect(enlace('Facturación')?.getAttribute('href')).toBe('/maestros/contratos/1/facturacion')
  })

  it('operaciones (edita contratos) no ve los botones de egreso ni facturación', async () => {
    await abrirVinculo('/maestros/contratos/1', ['operaciones'])
    expect(textosDeAcciones()).not.toContain('Registrar egreso')
    expect(textosDeAcciones()).not.toContain('Facturación')
  })
})

describe('egresos vinculados en la ficha', () => {
  const seccion = (): string => document.querySelector('[aria-labelledby="egresos-origen-titulo"]')?.textContent ?? ''
  const filtrosPedidos = (): unknown[][] =>
    supabaseFalso.from.mock.results
      .filter((_, i) => supabaseFalso.from.mock.calls[i]?.[0] === 'v_egresos_listado')
      .flatMap((r) => (r.value as { eq: { mock: { calls: unknown[][] } } }).eq.mock.calls)

  it('el proyecto lista sus egresos, cuenta cuántos son y suma solo los aprobados', async () => {
    responderTabla('v_egresos_listado', [EGRESOS[0], EGRESOS[1]])
    await abrirVinculo('/maestros/proyectos/1', ['finanzas'])
    expect(seccion()).toContain('Egresos del proyecto')
    expect(seccion()).toContain('2 egresos')
    expect(seccion()).toContain('E-00001')
    expect(seccion()).toContain('E-00002')
    expect(seccion()).toContain('Total aprobado')
    expect(seccion()).toContain('$186.50')
    expect(filtrosPedidos()).toContainEqual(['proyecto_id', 1])
  })

  it('sin egresos muestra el vacío con la pista de «Registrar egreso»', async () => {
    responderTabla('v_egresos_listado', [])
    await abrirVinculo('/maestros/proyectos/1', ['finanzas'])
    expect(seccion()).toContain('Todavía no hay egresos vinculados')
    expect(seccion()).not.toContain('Total aprobado')
  })

  it('si la lectura falla avisa con un error y no rompe la ficha', async () => {
    responderTabla('v_egresos_listado', null, { message: 'caída' })
    await abrirVinculo('/maestros/proyectos/1', ['finanzas'])
    expect(document.querySelector('[aria-labelledby="egresos-origen-titulo"] .itu-note--error')).not.toBeNull()
    expect(document.body.textContent).toContain('Presupuesto contra real')
  })

  it('el contrato en edición filtra por contrato_id; el contrato nuevo no muestra la sección', async () => {
    responderTabla('v_egresos_listado', [EGRESOS[0]])
    await abrirVinculo('/maestros/contratos/1', ['finanzas'])
    expect(seccion()).toContain('Egresos del contrato')
    expect(seccion()).toContain('1 egreso')
    expect(filtrosPedidos()).toContainEqual(['contrato_id', 1])
    desmontarVinculo()
    await abrirVinculo('/maestros/contratos/nuevo', ['finanzas'])
    expect(seccion()).toBe('')
  })
})

describe('facturas vinculadas en la ficha', () => {
  const seccion = (): string => document.querySelector('[aria-labelledby="facturas-origen-titulo"]')?.textContent ?? ''
  const filtrosLineas = (): unknown[][] =>
    supabaseFalso.from.mock.results
      .filter((_, i) => supabaseFalso.from.mock.calls[i]?.[0] === 'v_factura_lineas')
      .flatMap((r) => (r.value as { eq: { mock: { calls: unknown[][] } } }).eq.mock.calls)
  const propias = LINEAS_CLIENTE.filter((l) => l.proyecto_id === 1)

  it('el proyecto muestra la factura y la línea asignadas, con cuántas son y el total facturado', async () => {
    responderTabla('v_factura_lineas', propias)
    await abrirVinculo('/maestros/proyectos/1', ['finanzas'])
    expect(seccion()).toContain('Facturas del proyecto')
    expect(seccion()).toContain('1 factura · 1 línea')
    expect(seccion()).toContain('3888')
    expect(seccion()).toContain('Migración fase 1')
    expect(seccion()).toContain('Total facturado')
    expect(seccion()).toContain('$800.00')
    expect(filtrosLineas()).toContainEqual(['proyecto_id', 1])
  })

  it('sin líneas sugiere usar «Facturación»', async () => {
    responderTabla('v_factura_lineas', [])
    await abrirVinculo('/maestros/proyectos/1', ['finanzas'])
    expect(seccion()).toContain('Todavía no hay líneas de factura')
  })

  it('si la lectura falla avisa sin romper la ficha', async () => {
    responderTabla('v_factura_lineas', null, { message: 'caída' })
    await abrirVinculo('/maestros/proyectos/1', ['finanzas'])
    expect(document.querySelector('[aria-labelledby="facturas-origen-titulo"] .itu-note--error')).not.toBeNull()
    expect(document.body.textContent).toContain('Composición del costo')
  })

  it('el contrato en edición filtra por contrato_id', async () => {
    responderTabla('v_factura_lineas', LINEAS_CLIENTE.filter((l) => l.contrato_id === 1))
    await abrirVinculo('/maestros/contratos/1', ['finanzas'])
    expect(seccion()).toContain('Facturas del contrato')
    expect(seccion()).toContain('3884')
    expect(filtrosLineas()).toContainEqual(['contrato_id', 1])
  })
})
