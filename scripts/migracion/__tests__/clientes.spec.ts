// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { contarUnificados, resolverClientes } from '../clientes.ts'
import type { Cliente, LineaFactura } from '../fuente.ts'

const cliente = (fila: number, nombre: string | null): Cliente => ({ fila, nombre, tipo: 'Nuevo', industria: null, contacto: null, notas: null }) as Cliente
const linea = (factura: number, clienteNombre: string): LineaFactura => ({ fila: factura, factura, cliente: clienteNombre }) as LineaFactura

describe('resolverClientes (D31)', () => {
  it('sin repetidos devuelve a cada cliente en orden de fila y sin unificados', () => {
    const r = resolverClientes([cliente(5, 'Beta'), cliente(4, 'Alfa')], [])
    expect(r.map((x) => x.cliente.nombre)).toEqual(['Alfa', 'Beta'])
    expect(contarUnificados(r)).toBe(0)
  })

  it('tres grafías del mismo nombre: gana la de más facturas y las otras dos quedan unificadas en orden de fila', () => {
    const clientes = [cliente(4, 'Épsilon Industrial'), cliente(5, 'EPSILON  INDUSTRIAL'), cliente(6, 'epsilon industrial')]
    const lineas = [linea(1, 'epsilon industrial'), linea(2, 'epsilon industrial'), linea(3, 'EPSILON  INDUSTRIAL'), linea(3, 'EPSILON  INDUSTRIAL')]
    const r = resolverClientes(clientes, lineas)
    expect(r).toHaveLength(1)
    expect(r[0]!.cliente.nombre).toBe('epsilon industrial')
    expect(r[0]!.unificados.map((u) => u.nombre)).toEqual(['Épsilon Industrial', 'EPSILON  INDUSTRIAL'])
    expect(contarUnificados(r)).toBe(2)
  })

  it('cuenta facturas distintas, no líneas', () => {
    const clientes = [cliente(4, 'Alfa'), cliente(5, 'ALFA')]
    const lineas = [linea(1, 'Alfa'), linea(1, 'Alfa'), linea(1, 'Alfa'), linea(2, 'ALFA'), linea(3, 'ALFA')]
    expect(resolverClientes(clientes, lineas)[0]!.cliente.nombre).toBe('ALFA')
  })

  it('con empate de facturas, o sin ninguna, gana la fila menor', () => {
    const clientes = [cliente(9, 'alfa'), cliente(4, 'ALFA')]
    expect(resolverClientes(clientes, [])[0]!.cliente.fila).toBe(4)
    expect(resolverClientes(clientes, [linea(1, 'alfa'), linea(2, 'ALFA')])[0]!.cliente.fila).toBe(4)
  })

  it('ignora filas sin nombre y líneas sin factura o sin cliente', () => {
    const sinFactura = { fila: 1, factura: null, cliente: 'Alfa' } as LineaFactura
    const sinCliente = { fila: 2, factura: 7, cliente: null } as LineaFactura
    const r = resolverClientes([cliente(4, null), cliente(5, 'Alfa')], [sinFactura, sinCliente])
    expect(r.map((x) => x.cliente.fila)).toEqual([5])
  })
})
