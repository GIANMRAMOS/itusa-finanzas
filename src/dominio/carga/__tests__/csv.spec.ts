import { describe, expect, it } from 'vitest'
import { parsearCsv } from '../csv'

describe('parsearCsv', () => {
  it('lee filas simples con LF', () => {
    expect(parsearCsv('a,b,c\n1,2,3')).toEqual([['a', 'b', 'c'], ['1', '2', '3']])
  })

  it('acepta CRLF, LF y CR como fin de línea', () => {
    expect(parsearCsv('a,b\r\n1,2\r\n')).toEqual([['a', 'b'], ['1', '2']])
    expect(parsearCsv('a,b\r1,2')).toEqual([['a', 'b'], ['1', '2']])
  })

  it('quita el BOM de UTF-8 al inicio', () => {
    const filas = parsearCsv('﻿Empresa,x\n1,2')
    expect(filas[0]![0]).toBe('Empresa')
  })

  it('respeta comas dentro de comillas (montos con miles)', () => {
    expect(parsearCsv('a,"1,250.00",c')).toEqual([['a', '1,250.00', 'c']])
  })

  it('respeta comillas escapadas con ""', () => {
    expect(parsearCsv('"Dijo ""hola""",x')).toEqual([['Dijo "hola"', 'x']])
  })

  it('conserva saltos de línea (LF y CRLF) dentro de comillas', () => {
    expect(parsearCsv('"línea1\nlínea2",x\r\n"a\r\nb",y')).toEqual([['línea1\nlínea2', 'x'], ['a\r\nb', 'y']])
  })

  it('una línea en blanco da la fila [""] y las filas pueden tener distinto largo', () => {
    expect(parsearCsv('a,b,c\n\nx')).toEqual([['a', 'b', 'c'], [''], ['x']])
  })

  it('la última fila sin salto de línea se conserva y un texto vacío no da filas', () => {
    expect(parsearCsv('a,b\n1,')).toEqual([['a', 'b'], ['1', '']])
    expect(parsearCsv('')).toEqual([])
  })

  it('campos vacíos consecutivos', () => {
    expect(parsearCsv(',,x,')).toEqual([['', '', 'x', '']])
  })
})
