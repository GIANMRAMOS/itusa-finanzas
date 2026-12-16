/**
 * Botones «Registrar egreso» y «Facturación» en la ficha del proyecto y en el contrato (solo edición), según permisos.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { abrirVinculo, datosDeVinculo, desmontarVinculo, textosDeAcciones } from '@/__tests__/apoyo/montarVinculoLineas'
import { reiniciarSupabaseFalso } from '@/__tests__/apoyo/supabaseFalso'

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
