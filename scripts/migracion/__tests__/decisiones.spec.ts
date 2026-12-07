// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { aplicarCorrecciones, decidirEnBloque, escribirCsv, generarPlantillaD14, leerCsv, MOTIVO_EN_BLOQUE, validarD14 } from '../decisiones.ts'
import { OPCIONES_POR_DEFECTO, validarFuente } from '../validar.ts'
import { datosSinteticos } from './fixtures/datos-sinteticos.ts'
import { codigos, fuenteDe } from './apoyo/ayudas.ts'

function notApproved() {
  const fuente = fuenteDe(datosSinteticos())
  const previa = validarFuente(fuente, { ...OPCIONES_POR_DEFECTO, decisionesD14: null })
  return { fuente, esperados: previa.notApprovedEnRango }
}

/** Completa la plantilla generada: devuelve el CSV con la decisión de cada fila. */
function completar(plantilla: string, decisiones: { decision: string; motivo?: string }[]): string {
  const filas = leerCsv(plantilla)
  const [encabezado, ...datos] = filas
  const salida = datos.map((f, i) => {
    const copia = [...f]
    copia[6] = decisiones[i]!.decision
    copia[7] = decisiones[i]!.motivo ?? ''
    copia[8] = 'Revisor'
    return copia
  })
  return escribirCsv(encabezado!, salida)
}

describe('CSV', () => {
  it('escribe y lee comillas, comas, saltos de línea y acentos', () => {
    const csv = escribirCsv(['a', 'b'], [['uno, dos', 'dice "hola"\nlínea 2'], ['ñandú', null]])
    expect(csv.startsWith('﻿')).toBe(true)
    expect(leerCsv(csv)).toEqual([['a', 'b'], ['uno, dos', 'dice "hola"\nlínea 2'], ['ñandú', '']])
  })

  it('lee punto y coma (Excel en configuración regional) y fin de línea CRLF', () => {
    expect(leerCsv('a;b\r\n1;2\r\n')).toEqual([['a', 'b'], ['1', '2']])
  })

  it('falla si quedan comillas sin cerrar', () => {
    expect(() => leerCsv('a,b\n"x,y')).toThrow(/comillas/)
  })
})

describe('plantilla D14', () => {
  it('trae solo los «NOT approved» del rango, con las columnas de decisión vacías', () => {
    const { esperados } = notApproved()
    const filas = leerCsv(generarPlantillaD14(esperados))
    expect(filas[0]).toEqual(['fila', 'fecha', 'proveedor', 'subcategoria', 'monto', 'descripcion', 'decision', 'motivo', 'decidido_por'])
    expect(filas).toHaveLength(3)
    expect(filas[1]!.slice(1, 5)).toEqual(['2025-08-02', 'Pendiente de revisión A', 'Otros', '70.00'])
    expect(filas[1]!.slice(6)).toEqual(['', '', ''])
  })
})

describe('validarD14', () => {
  it('acepta decisiones completas y conserva el motivo y quién decidió', () => {
    const { esperados } = notApproved()
    const csv = completar(generarPlantillaD14(esperados), [{ decision: 'aprobado' }, { decision: 'rechazado', motivo: 'Gasto duplicado' }])
    const r = validarD14(esperados, csv)
    expect(r.hallazgos).toEqual([])
    expect(r.decisiones.get(esperados[1]!.fila)).toMatchObject({ decision: 'rechazado', motivo: 'Gasto duplicado', decididoPor: 'Revisor' })
  })

  it('una decisión faltante bloquea y nombra la fila', () => {
    const { esperados } = notApproved()
    const csv = completar(generarPlantillaD14(esperados), [{ decision: 'aprobado' }, { decision: '' }])
    const r = validarD14(esperados, csv)
    expect(r.hallazgos.map((h) => h.codigo)).toEqual(['E-D14-DECISION-FALTA'])
    expect(r.hallazgos[0]!.mensaje).toContain(String(esperados[1]!.fila))
  })

  it('una fila que falta en el CSV bloquea', () => {
    const { esperados } = notApproved()
    const completo = completar(generarPlantillaD14(esperados), [{ decision: 'aprobado' }, { decision: 'aprobado' }])
    const sinUltima = completo.split('\r\n').slice(0, 2).join('\r\n') + '\r\n'
    expect(validarD14(esperados, sinUltima).hallazgos.map((h) => h.codigo)).toEqual(['E-D14-DECISION-FALTA'])
  })

  it('si el monto del CSV no coincide con el Excel es error de identidad', () => {
    const { esperados } = notApproved()
    const csv = completar(generarPlantillaD14(esperados), [{ decision: 'aprobado' }, { decision: 'aprobado' }]).replace('70.00', '71.00')
    expect(validarD14(esperados, csv).hallazgos.map((h) => h.codigo)).toEqual(['E-D14-IDENTIDAD'])
  })

  it('un rechazo sin motivo o con menos de 5 caracteres es error', () => {
    const { esperados } = notApproved()
    const csv = completar(generarPlantillaD14(esperados), [{ decision: 'rechazado' }, { decision: 'rechazado', motivo: 'no' }])
    expect(validarD14(esperados, csv).hallazgos.map((h) => h.codigo)).toEqual(['E-D14-MOTIVO', 'E-D14-MOTIVO'])
  })

  it('una decisión distinta de aprobado o rechazado cuenta como faltante', () => {
    const { esperados } = notApproved()
    const csv = completar(generarPlantillaD14(esperados), [{ decision: 'quizás' }, { decision: 'aprobado' }])
    expect(validarD14(esperados, csv).hallazgos.map((h) => h.codigo)).toEqual(['E-D14-DECISION-FALTA'])
  })

  it('una fila repetida o desconocida es error', () => {
    const { esperados } = notApproved()
    const plantilla = completar(generarPlantillaD14(esperados), [{ decision: 'aprobado' }, { decision: 'aprobado' }])
    const lineas = plantilla.trimEnd().split('\r\n')
    const repetida = [...lineas, lineas[1]!].join('\r\n')
    expect(validarD14(esperados, repetida).hallazgos.map((h) => h.codigo)).toContain('E-D14-FILA-REPETIDA')
    const desconocida = [...lineas, '9999,2025-08-02,X,Y,1.00,,aprobado,,'].join('\r\n')
    expect(validarD14(esperados, desconocida).hallazgos.map((h) => h.codigo)).toContain('E-D14-FILA-DESCONOCIDA')
  })

  it('falla si faltan columnas requeridas', () => {
    const { esperados } = notApproved()
    expect(() => validarD14(esperados, 'fila,fecha\n1,2')).toThrow(/faltan las columnas/)
  })
})

describe('decisión en bloque', () => {
  it('rechazar todo deja el motivo fijo; aprobar todo no lleva motivo', () => {
    const { esperados } = notApproved()
    const rechazo = decidirEnBloque(esperados, 'rechazado')
    expect([...rechazo.decisiones.values()].every((d) => d.motivo === MOTIVO_EN_BLOQUE)).toBe(true)
    const aprobado = decidirEnBloque(esperados, 'aprobado')
    expect([...aprobado.decisiones.values()].every((d) => d.motivo === null)).toBe(true)
  })
})

describe('correcciones', () => {
  const CABECERA = 'hoja,fila,campo,valor_nuevo,motivo\n'

  it('corrige una celda y no toca la fuente original', () => {
    const fuente = fuenteDe(datosSinteticos())
    const fila = fuente.lineas[0]!.fila
    const r = aplicarCorrecciones(fuente, `${CABECERA}Facturas,${fila},Precio unitario (USD),450,Descuento acordado\n`)
    expect(r.hallazgos.map((h) => h.codigo)).toEqual(['A-COR-APLICADAS'])
    expect(r.fuente.lineas[0]!.precio).toBe(450)
    expect(fuente.lineas[0]!.precio).toBe(500)
  })

  it('asigna categoría y subcategoría con «Categoría|Subcategoría» a un egreso', () => {
    const fuente = fuenteDe(datosSinteticos())
    const egreso = fuente.egresos.find((e) => e.proveedor === 'Papelería')!
    const r = aplicarCorrecciones(fuente, `${CABECERA}Costos,${egreso.fila},Subcategoría,Gastos Financieros|Otros,Clasificación confirmada\n`)
    const corregido = r.fuente.egresos.find((e) => e.fila === egreso.fila)!
    expect([corregido.categoria, corregido.subcategoria]).toEqual(['Gastos Financieros', 'Otros'])
  })

  it('una corrección aplicada resuelve un egreso sin naturaleza', () => {
    const datos = datosSinteticos()
    const fuente = fuenteDe(datos)
    const egreso = fuente.egresos.find((e) => e.proveedor === 'Papelería')!
    egreso.categoria = null
    egreso.subcategoria = null
    expect(codigos(validarFuente(fuente, { ...OPCIONES_POR_DEFECTO, decisionesD14: null }), 'error')).toContain('E-EGR-SIN-NATURALEZA')
    const r = aplicarCorrecciones(fuente, `${CABECERA}Costos,${egreso.fila},Subcategoría,Gastos Administrativos|Otros,Asignada por negocio\n`)
    expect(codigos(validarFuente(r.fuente, { ...OPCIONES_POR_DEFECTO, decisionesD14: null }), 'error')).not.toContain('E-EGR-SIN-NATURALEZA')
  })

  it('rechaza hoja, campo o fila inexistentes, motivo corto, valor inválido y correcciones repetidas', () => {
    const fuente = fuenteDe(datosSinteticos())
    const fila = fuente.lineas[0]!.fila
    const csv =
      CABECERA +
      'Nada,1,x,1,motivo válido\n' +
      `Facturas,${fila},Columna rara,1,motivo válido\n` +
      'Facturas,9999,Cantidad,1,motivo válido\n' +
      `Facturas,${fila},Cantidad,1,no\n` +
      `Facturas,${fila},Cantidad,abc,motivo válido\n` +
      `Facturas,${fila},Cantidad,2,motivo válido\n` +
      `Facturas,${fila},Cantidad,3,motivo válido\n`
    const r = aplicarCorrecciones(fuente, csv)
    expect(r.hallazgos.map((h) => h.codigo)).toEqual(['E-COR-HOJA', 'E-COR-CAMPO', 'E-COR-FILA', 'E-COR-MOTIVO', 'E-COR-VALOR', 'E-COR-REPETIDA', 'A-COR-APLICADAS'])
  })
})
