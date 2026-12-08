// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { CODIGO_D14_PENDIENTE } from '../validar.ts'
import { datosSinteticos } from './fixtures/datos-sinteticos.ts'
import { destinoDe, destinoMaestrosDe, filaDe, validarDatos } from './apoyo/ayudas.ts'
import { transformarMaestros } from '../transformar.ts'

describe('transformarMaestros', () => {
  it('arma los maestros sin decisiones D14 aunque la validación las dé por pendientes', () => {
    const { resultado } = validarDatos(datosSinteticos(), null)
    expect(resultado.hallazgos.some((h) => h.codigo === CODIGO_D14_PENDIENTE)).toBe(true)
    const m = destinoMaestrosDe(datosSinteticos())
    expect(m.clientes).toHaveLength(5)
    expect(m.clientes.find((c) => c.alias === 'Épsilon Industrial')?.nombre).toBe('EPSILON INDUSTRIAL')
    expect(m.categorias).toHaveLength(6)
    expect(m.categorias.map((c) => c.subcategoria)).toContain('Otros (Gastos de Proyectos)')
    expect(m.proveedores).toHaveLength(11)
    expect(m.meta).toEqual({ nombreArchivo: 'prueba.xlsx', sha256: 'abc123' })
  })

  it('da los mismos clientes, categorías y proveedores que la carga completa con D14', () => {
    const maestros = destinoMaestrosDe(datosSinteticos())
    const completo = destinoDe(datosSinteticos())
    expect(maestros.clientes).toEqual(completo.clientes)
    expect(maestros.categorias).toEqual(completo.categorias)
    expect(maestros.proveedores).toEqual(completo.proveedores)
  })

  it('falla si la validación tiene un error distinto del pendiente D14', () => {
    const datos = datosSinteticos()
    filaDe(datos, 'Categorias_Gasto', 'k1')[4] = null
    const { fuente, resultado } = validarDatos(datos, null)
    expect(resultado.hallazgos.some((h) => h.severidad === 'error' && h.codigo !== CODIGO_D14_PENDIENTE)).toBe(true)
    expect(() => transformarMaestros({ fuente, validacion: resultado, nombreArchivo: 'prueba.xlsx', sha256: 'abc123' })).toThrow(/No se puede transformar/)
  })
})
