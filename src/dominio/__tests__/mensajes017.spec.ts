import { describe, expect, it } from 'vitest'
import { MENSAJES_NEGOCIO, traducirError } from '../errores'
import sql017 from '../../../supabase/migrations/20261215120000_vinculo_lineas_factura.sql?raw'

/*
 * Invariante QA-FUN-06 para la 017: todo código de negocio que puede llegar al front tiene mensaje en español.
 * Los códigos VINCULO_* de la migración son precondiciones o verificaciones de la propia migración y no llegan al front.
 */
describe('códigos de la migración 017 y MENSAJES_NEGOCIO', () => {
  const codigos = Array.from(new Set(Array.from(sql017.matchAll(/raise exception '([A-Z][A-Z0-9_]+)'/g), (m) => m[1]!))).filter(
    (c) => !c.startsWith('VINCULO_'),
  )

  it('la lectura del SQL encuentra los códigos esperados (la prueba no es vacía)', () => {
    expect(codigos).toContain('LINEA_YA_ASIGNADA')
    expect(codigos).toContain('CLIENTE_DISTINTO')
    expect(codigos).toContain('FACTURA_DESTINO_DERIVADO')
    expect(codigos).toContain('MES_CERRADO')
  })

  it.each(codigos)('%s tiene mensaje y traducirError no devuelve el código', (codigo) => {
    expect(MENSAJES_NEGOCIO).toHaveProperty(codigo)
    const texto = traducirError({ code: 'P0001', message: codigo, details: '' })
    expect(texto).not.toContain(codigo)
    expect(texto.length).toBeGreaterThan(5)
  })
})

describe('mensajes con detalle de la 017', () => {
  const error = (message: string, details: string) => ({ code: 'P0001', message, details })

  it('CLIENTE_DISTINTO nombra las facturas', () => {
    expect(traducirError(error('CLIENTE_DISTINTO', '3889, 3890'))).toBe('Las facturas 3889, 3890 no son del cliente del proyecto o contrato.')
  })

  it('LINEA_YA_ASIGNADA nombra las líneas y su destino', () => {
    expect(traducirError(error('LINEA_YA_ASIGNADA', '3889-1 → PRY-1287'))).toBe('Ya están asignadas: 3889-1 → PRY-1287. Quítalas primero y vuelve a asignarlas.')
  })

  it('LINEA_SIN_ASIGNAR y SELECCION_EXCEDE_TOPE usan el detalle', () => {
    expect(traducirError(error('LINEA_SIN_ASIGNAR', '3889-2'))).toBe('Sin destino asignado: 3889-2. Recarga la lista.')
    expect(traducirError(error('SELECCION_EXCEDE_TOPE', '1001'))).toBe('Seleccionaste 1001 líneas: el máximo es 1000 por vez.')
  })

  it('MES_CERRADO con el detalle «num/mes» nombra el mes', () => {
    expect(traducirError(error('MES_CERRADO', '3889/2026-09'))).toContain('Sep 2026')
  })

  it('sin detalle usan el mensaje general', () => {
    expect(traducirError(error('CLIENTE_DISTINTO', ''))).toBe(MENSAJES_NEGOCIO.CLIENTE_DISTINTO)
    expect(traducirError(error('LINEA_YA_ASIGNADA', ''))).toBe(MENSAJES_NEGOCIO.LINEA_YA_ASIGNADA)
  })
})
