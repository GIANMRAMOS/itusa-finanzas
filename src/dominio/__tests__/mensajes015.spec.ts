import { describe, expect, it } from 'vitest'
import { MENSAJES_NEGOCIO, traducirError } from '../errores'
import sql015 from '../../../supabase/migrations/20261212180000_cobro_facturas.sql?raw'

/*
 * Invariante QA-FUN-06 para la 015: todo código de negocio que puede llegar al front tiene mensaje en español.
 * COBRO_YA_APLICADO es una precondición de la migración y no llega al front.
 */
describe('códigos de la migración 015 y MENSAJES_NEGOCIO', () => {
  const codigos = Array.from(new Set(Array.from(sql015.matchAll(/raise exception '([A-Z][A-Z0-9_]+)'/g), (m) => m[1]!)))
    .filter((c) => c !== 'COBRO_YA_APLICADO')

  it('la lectura del SQL encuentra los códigos esperados (la prueba no es vacía)', () => {
    expect(codigos).toContain('FACTURA_YA_COBRADA')
    expect(codigos).toContain('COBRO_ANTES_DE_FACTURA')
    expect(codigos).toContain('MES_CERRADO')
  })

  it.each(codigos)('%s tiene mensaje y traducirError no devuelve el código', (codigo) => {
    expect(MENSAJES_NEGOCIO).toHaveProperty(codigo)
    const texto = traducirError({ code: 'P0001', message: codigo, details: '' })
    expect(texto).not.toContain(codigo)
    expect(texto.length).toBeGreaterThan(5)
  })
})
