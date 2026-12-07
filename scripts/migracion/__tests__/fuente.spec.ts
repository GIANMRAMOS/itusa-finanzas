// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { leerFuente } from '../fuente.ts'
import { construirLibro, datosSinteticos, libroSintetico } from './fixtures/datos-sinteticos.ts'

describe('leerFuente', () => {
  it('lee los registros del libro sintético con su número de fila y descarta el relleno', () => {
    const f = leerFuente(libroSintetico())
    expect(f.clientes).toHaveLength(6)
    expect(f.servicios).toHaveLength(6)
    expect(f.categorias).toHaveLength(6)
    expect(f.tecnicos).toHaveLength(2)
    expect(f.contratos).toHaveLength(2)
    expect(f.proyectos).toHaveLength(4)
    expect(f.lineas).toHaveLength(14)
    expect(f.egresos).toHaveLength(14)
    expect(f.clientes[0]).toMatchObject({ fila: 4, nombre: 'Alfa Servicios SA', tipo: 'Recurrente' })
    expect(f.filasIgnoradas['Clientes']).toBe(1)
    expect(f.filasIgnoradas['Facturas']).toBe(1)
    expect(f.filasIgnoradas['Costos']).toBe(1)
    expect(f.filasIgnoradas['Categorias_Gasto']).toBe(1) // la fila TOTAL
  })

  it('encuentra los encabezados en la fila 3 y convierte las fechas de serial a AAAA-MM-DD', () => {
    const f = leerFuente(libroSintetico())
    expect(f.filaEncabezados['Facturas']).toBe(3)
    expect(f.lineas[0]).toMatchObject({ factura: 1001, linea: 1, idLinea: '1001-1', fecha: '2025-01-31', referencia: 'CTR-001', cantidad: 1, subtotal: 500 })
    expect(f.contratos[0]).toMatchObject({ id: 'CTR-001', inicio: '2025-01-01', fin: null, fee: 500 })
    expect(f.fechaCorte).toBe('2026-10-30')
    expect(f.resumenIngresos).toEqual({ anio: 2026, mesDesde: 1, mesHasta: 10, total: 1560 })
  })

  it('trata los textos vacíos de fórmulas como vacío', () => {
    const f = leerFuente(libroSintetico())
    const sinAprobacion = f.egresos.find((e) => e.proveedor === 'Banco')!
    expect(sinAprobacion.qboAprobacion).toBeNull()
  })

  it('falla nombrando la columna cuando un encabezado cambió', () => {
    const datos = datosSinteticos()
    datos['Facturas']![2]![10] = 'Precio'
    expect(() => leerFuente(construirLibro(datos))).toThrow(/Hoja «Facturas».*«Precio unitario \(USD\)»/)
  })

  it('falla con el nombre de la hoja cuando falta', () => {
    const datos = datosSinteticos()
    delete datos['Costos']
    expect(() => leerFuente(construirLibro(datos))).toThrow(/Falta la hoja «Costos»/)
  })
})
