// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { datosSinteticos } from './fixtures/datos-sinteticos.ts'
import { codigos, destinoDe, validarDatos } from './apoyo/ayudas.ts'

describe('transformar · redondeo por fila half-away-from-zero', () => {
  it('un egreso de -10.005 se carga como devolución de -10.01 y uno de 10.005 como 10.01', () => {
    const datos = datosSinteticos()
    const fila = datos['Costos']!.find((f) => f[9] === 'Papelería')!
    fila[11] = -10.005
    const { egresos } = destinoDe(datos)
    expect(egresos.find((e) => e.proveedor === 'Papelería')).toMatchObject({ monto: -10.01, devolucion: true })
    expect(egresos.find((e) => e.proveedor === 'Redondeo')).toMatchObject({ monto: 10.01, devolucion: false })
  })

  it('el total cargado es la suma de las filas ya redondeadas (no el redondeo de la suma)', () => {
    const datos = datosSinteticos()
    // Tres filas de 0.005: redondeadas por fila suman 0.03; la suma sin redondear (0.015) daría 0.02.
    const molde = datos['Costos']!.find((f) => f[9] === 'Redondeo')!
    for (const proveedor of ['R1', 'R2']) {
      const copia = [...molde]
      copia[9] = proveedor
      copia[11] = 0.005
      datos['Costos']!.splice(datos['Costos']!.indexOf(molde), 0, copia)
    }
    molde[11] = 0.005
    const { resultado } = validarDatos(datos)
    expect(codigos(resultado, 'error')).toEqual([])
    const { egresos } = destinoDe(datos)
    const pequenos = egresos.filter((e) => ['R1', 'R2', 'Redondeo'].includes(e.proveedor!))
    expect(pequenos.map((e) => e.monto)).toEqual([0.01, 0.01, 0.01])
  })

  it('un monto que redondea a cero es error y no se carga', () => {
    const datos = datosSinteticos()
    datos['Costos']!.find((f) => f[9] === 'Redondeo')![11] = -0.004
    const { resultado } = validarDatos(datos)
    expect(codigos(resultado, 'error')).toContain('E-EGR-MONTO')
  })
})
