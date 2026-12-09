import { describe, expect, it } from 'vitest'
import { parsearCsv } from '../csv'
import { leerReporteQbo } from '../quickbooks/reporte'
import { armarCsv, ENCABEZADO, leerCsv } from './fixtures'

const UNO = [{ cliente: 'Cliente Uno SA', filas: [{ num: 9001, monto: '100.00' }] }]

function error(texto: string) {
  const r = leerCsv(texto)
  if (!('error' in r)) throw new Error('se esperaba un error')
  return r.error
}

describe('leerReporteQbo · archivo válido (Esc. 1)', () => {
  it('lee empresa, rango, clientes, filas y total', () => {
    const r = leerCsv(armarCsv(UNO))
    if (!('reporte' in r)) throw new Error(r.error.mensaje)
    expect(r.reporte.empresa).toBe('Empresa de Prueba')
    expect(r.reporte.periodoTexto).toBe('December 1-8, 2026')
    expect(r.reporte.rango).toEqual({ desde: '2026-12-01', hasta: '2026-12-08' })
    expect(r.reporte.base).toBe('accrual')
    expect(r.reporte.clientes).toEqual(['Cliente Uno SA'])
    expect(r.reporte.totalGeneral).toBe(100)
    expect(r.reporte.filas[0]).toMatchObject({ numTexto: '9001', productoQbo: 'BI:OI:HW', cantidad: 1, precio: 100, monto: 100, filaArchivo: 6 })
  })

  it('lee montos con coma de miles entre comillas y negativos', () => {
    const r = leerCsv(
      armarCsv([
        {
          cliente: 'Cliente Uno SA',
          filas: [
            { num: 1, monto: '1,250.00', precio: '1,250.00' },
            { num: 2, tipo: 'Credit Memo', cantidad: '-1', precio: '250.00', monto: '-250.00' },
          ],
        },
      ]),
    )
    if (!('reporte' in r)) throw new Error(r.error.mensaje)
    expect(r.reporte.filas.map((f) => f.monto)).toEqual([1250, -250])
    expect(r.reporte.totalGeneral).toBe(1000)
  })

  it('acepta BOM, CRLF, comillas escapadas y saltos de línea dentro de la descripción', () => {
    const texto = '﻿' + armarCsv([{ cliente: 'Cliente "Uno", SA', filas: [{ num: 1, monto: '10.00', descripcion: 'Línea 1\nLínea 2 "x"' }] }]).replace(/\n/g, '\r\n')
    const r = leerReporteQbo(parsearCsv(texto))
    if (!('reporte' in r)) throw new Error(r.error.mensaje)
    expect(r.reporte.clientes).toEqual(['Cliente "Uno", SA'])
    expect(r.reporte.filas[0]!.descripcion).toBe("Línea 1\r\nLínea 2 \"x\"")
  })

  it('ubica las columnas por nombre aunque vengan en otro orden y con columnas extra', () => {
    const encabezado = ',Balance,Amount,Sales price,Quantity,Description,Product/Service full name,Num,Transaction type,Transaction date,Extra'
    const texto = [
      'Empresa',
      'Sales by Customer Detail',
      'December 1-8, 2026',
      encabezado,
      'Cliente Uno SA,,,,,,,,,,',
      ',,100.00,100.00,1,Equipo,BI:OI:HW,9001,Invoice,12/02/2026,zzz',
      'Total for Cliente Uno SA,,100.00,,,,,,,,',
      'TOTAL,,100.00,,,,,,,,',
      'Accrual Basis Tuesday',
    ].join('\n')
    const r = leerCsv(texto)
    if (!('reporte' in r)) throw new Error(r.error.mensaje)
    expect(r.reporte.filas[0]).toMatchObject({ numTexto: '9001', fechaTexto: '12/02/2026', tipoQbo: 'Invoice', monto: 100 })
  })

  it('celdas vacías de cantidad y precio quedan en null; «All Dates» deja el rango en null con motivo', () => {
    const r = leerCsv(armarCsv([{ cliente: 'Cliente Uno SA', filas: [{ num: 1, cantidad: '', precio: '', monto: '30.00' }] }], { periodo: 'All Dates' }))
    if (!('reporte' in r)) throw new Error(r.error.mensaje)
    expect(r.reporte.filas[0]).toMatchObject({ cantidad: null, precio: null, monto: 30 })
    expect(r.reporte.rango).toBeNull()
    expect(r.reporte.motivoSinRango).toContain('All Dates')
  })
})

describe('leerReporteQbo · errores bloqueantes', () => {
  it('Esc. 2: base Cash', () => {
    const e = error(armarCsv(UNO, { base: 'Cash Basis' }))
    expect(e.codigo).toBe('BASE_CASH')
    expect(e.mensaje).toContain('Accrual')
  })

  it('Esc. 3: sin pie de base', () => {
    expect(error(armarCsv(UNO, { base: null })).codigo).toBe('BASE_DESCONOCIDA')
  })

  it('Esc. 3: otro reporte', () => {
    expect(error(armarCsv(UNO, { titulo: 'Profit and Loss' })).codigo).toBe('ARCHIVO_NO_ES_REPORTE')
  })

  it('archivo vacío o solo líneas en blanco', () => {
    expect(error('').codigo).toBe('ARCHIVO_VACIO')
    expect(error('\n\n,,\n').codigo).toBe('ARCHIVO_VACIO')
  })

  it('Esc. 3: faltan columnas y se nombran', () => {
    const e = error(armarCsv(UNO, { encabezado: ',Transaction date,Transaction type,Num,Description,Quantity,Sales price,Balance' }))
    expect(e.codigo).toBe('FALTAN_COLUMNAS')
    expect(e.mensaje).toContain('Product/Service full name')
    expect(e.mensaje).toContain('Amount')
  })

  it('sin fila de encabezado: faltan columnas', () => {
    const texto = 'Empresa\nSales by Customer Detail\nDecember 1-8, 2026\nAccrual Basis x'
    expect(error(texto).codigo).toBe('FALTAN_COLUMNAS')
  })

  it('Esc. 4: el total de un cliente no cuadra, con fila, esperado y calculado', () => {
    const e = error(armarCsv([{ cliente: 'Cliente Uno SA', filas: [{ num: 1, monto: '100.00' }], totalDeclarado: '99.00' }], { totalGeneral: '100.00' }))
    expect(e.codigo).toBe('TOTAL_CLIENTE_NO_CUADRA')
    expect(e.fila).toBe(7)
    expect(e.mensaje).toContain('$99.00')
    expect(e.mensaje).toContain('$100.00')
  })

  it('Esc. 4: el total general no cuadra', () => {
    const e = error(armarCsv(UNO, { totalGeneral: '150.00' }))
    expect(e.codigo).toBe('TOTAL_GENERAL_NO_CUADRA')
  })

  it('archivo incompleto: sin fila TOTAL', () => {
    expect(error(armarCsv(UNO, { sinTotal: true })).codigo).toBe('ARCHIVO_INCOMPLETO')
  })

  it('valor no numérico en monto, con fila y columna', () => {
    const e = error(armarCsv([{ cliente: 'Cliente Uno SA', filas: [{ num: 1, precio: '1', monto: 'cien' }], totalDeclarado: '0' }], { totalGeneral: '0' }))
    expect(e.codigo).toBe('VALOR_NO_NUMERICO')
    expect(e.mensaje).toContain('Amount')
    expect(e.mensaje).toContain('cien')
    expect(e.fila).toBe(6)
  })

  it('detalle fuera del bloque de un cliente', () => {
    const texto = [
      'E', 'Sales by Customer Detail', 'December 1-8, 2026', ENCABEZADO,
      ',12/02/2026,Invoice,1,BI:OI:HW,x,1,10,10,',
      'TOTAL,,,,,,,,10,', 'Accrual Basis',
    ].join('\n')
    expect(error(texto).codigo).toBe('FILA_FUERA_DE_BLOQUE')
  })

  it('cliente sin su «Total for»', () => {
    const texto = [
      'E', 'Sales by Customer Detail', 'December 1-8, 2026', ENCABEZADO,
      'Cliente Uno SA,,,,,,,,,',
      ',12/02/2026,Invoice,1,BI:OI:HW,x,1,10,10,',
      'TOTAL,,,,,,,,10,', 'Accrual Basis',
    ].join('\n')
    expect(error(texto).codigo).toBe('CLIENTE_SIN_TOTAL')
  })

  it('un «Total for» de otro cliente es fila fuera de bloque', () => {
    const texto = armarCsv(UNO).replace('Total for Cliente Uno SA', 'Total for Otro')
    expect(error(texto).codigo).toBe('FILA_FUERA_DE_BLOQUE')
  })
})
