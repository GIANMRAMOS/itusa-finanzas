import { describe, expect, it } from 'vitest'
import { armarPayload, type ArchivoCarga } from '../quickbooks/payload'
import { validarCarga } from '../quickbooks/validacion'
import type { BloqueCsv } from './fixtures'
import type { DecisionesCarga } from '../quickbooks/tipos'
import { SERVICIO_HW, SIN_DECISIONES, contexto, documentosDe, existente } from './fixtures'

const ARCHIVO: ArchivoCarga = { nombre: 'reporte.csv', hash: 'a'.repeat(64), periodoReporte: 'December 1-8, 2026' }

function payload(bloques: BloqueCsv[], ctx = contexto(), dec: Partial<DecisionesCarga> = {}) {
  const { reporte, documentos } = documentosDe(bloques)
  const decisiones = { ...SIN_DECISIONES, ...dec }
  return armarPayload(validarCarga(documentos, ctx, decisiones, reporte), decisiones, ARCHIVO)
}

describe('armarPayload', () => {
  it('Esc. 18: arma el lote y envía facturas y notas (en positivo) nuevas', () => {
    const p = payload([
      {
        cliente: 'Cliente Uno SA',
        filas: [
          { num: 9001, monto: '100.00', cantidad: '2', precio: '50.00' },
          { tipo: 'Credit Memo', num: 9003, cantidad: '-1', precio: '40.00', monto: '-40.00' },
        ],
      },
    ])
    expect(p.p_lote).toEqual({ archivo: 'reporte.csv', hash: 'a'.repeat(64), periodo_reporte: 'December 1-8, 2026', base: 'accrual', filas: 2, rechazadas: 0 })
    expect(p.p_documentos).toEqual([
      {
        tipo: 'factura', num: 9001, accion: 'crear', fecha: '2026-12-02', cliente_id: 7, cliente_qbo: 'Cliente Uno SA', contrato_id: null, proyecto_id: null,
        lineas: [{ servicio_codigo: 'BI:OI:HW', servicio_qbo: 'BI:OI:HW', descripcion: 'Equipo', cantidad: 2, precio: 50, monto: 100 }],
      },
      {
        tipo: 'nota_credito', num: 9003, accion: 'crear', fecha: '2026-12-02', cliente_id: 7, cliente_qbo: 'Cliente Uno SA', factura_origen_num: null,
        lineas: [{ servicio_codigo: 'BI:OI:HW', servicio_qbo: 'BI:OI:HW', descripcion: 'Equipo', cantidad: 1, precio: 40, monto: 40 }],
      },
    ])
  })

  it('solo viaja lo nuevo y lo confirmado: idénticos, sin confirmar, errores y rechazados quedan fuera', () => {
    const bloques: BloqueCsv[] = [
      {
        cliente: 'Cliente Uno SA',
        filas: [
          { num: 1, monto: '10.00' }, // nuevo
          { num: 2, monto: '20.00' }, // idéntico
          { num: 3, monto: '30.00' }, // con cambios confirmado
          { num: 4, monto: '40.00' }, // con cambios sin confirmar
          { tipo: 'Payment', num: 5, monto: '1.00' }, // rechazado
        ],
      },
      { cliente: 'Desconocido', filas: [{ num: 6, monto: '6.00' }] }, // error
    ]
    const linea = (precio: number) => [{ servicio_codigo: 'BI:OI:HW', descripcion: 'Equipo', cantidad: 1, precio }]
    const ctx = contexto({
      facturasExistentes: [
        existente({ num: 2, lineas: linea(20) }),
        existente({ num: 3, lineas: linea(99), fecha: '2026-12-02' }),
        existente({ num: 4, lineas: linea(99) }),
      ],
    })
    const p = payload(bloques, ctx, { actualizar: new Set(['F:3']) })
    expect(p.p_documentos.map((d) => [d.num, d.accion])).toEqual([[1, 'crear'], [3, 'actualizar']])
    expect(p.p_lote).toMatchObject({ filas: 6, rechazadas: 2 })
  })

  it('las referencias de contrato o proyecto viajan solo en facturas', () => {
    const p = payload(
      [{ cliente: 'Cliente Uno SA', filas: [{ num: 1, monto: '10.00' }] }],
      contexto(),
      { referencias: { 'F:1': { contratoId: 3, proyectoId: null } } },
    )
    expect(p.p_documentos[0]).toMatchObject({ contrato_id: 3, proyecto_id: null })
  })

  it('p_alias solo trae las correspondencias elegidas por el usuario, no las automáticas', () => {
    const p = payload(
      [{ cliente: 'Desconocido', filas: [{ num: 1, producto: 'Texto libre', monto: '10.00' }, { num: 1, producto: 'BI:OI:HW', monto: '5.00' }] }],
      contexto({ servicios: [SERVICIO_HW] }),
      { clientes: { Desconocido: 7 }, servicios: { 'Texto libre': 'BI:OI:HW' } },
    )
    expect(p.p_alias).toEqual({ clientes: [{ alias: 'Desconocido', cliente_id: 7 }], servicios: [{ alias: 'Texto libre', servicio_codigo: 'BI:OI:HW' }] })
    expect(p.p_documentos).toHaveLength(1)
  })

  it('sin nada que enviar, p_documentos queda vacío', () => {
    const p = payload([{ cliente: 'Cliente Uno SA', filas: [{ num: 2, monto: '20.00' }] }], contexto({ facturasExistentes: [existente({ num: 2, lineas: [{ servicio_codigo: 'BI:OI:HW', descripcion: 'Equipo', cantidad: 1, precio: 20 }] })] }))
    expect(p.p_documentos).toEqual([])
    expect(p.p_alias).toEqual({ clientes: [], servicios: [] })
  })
})
