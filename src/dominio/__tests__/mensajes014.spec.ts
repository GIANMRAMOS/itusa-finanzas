import { describe, expect, it } from 'vitest'
import { MENSAJES_NEGOCIO, traducirError } from '../errores'
import sql014 from '../../../supabase/migrations/20261212120000_correcciones_qa.sql?raw'

/*
 * Invariante QA-FUN-06: todo código de negocio que la 014 puede lanzar hacia el front tiene mensaje en español.
 * Los de precondición de la migración (CORRECCIONES_*) no llegan al front y se excluyen.
 */
describe('códigos de la migración 014 y MENSAJES_NEGOCIO', () => {
  const codigos = Array.from(new Set(Array.from(sql014.matchAll(/raise exception '([A-Z][A-Z0-9_]+)'/g), (m) => m[1]!)))
    .filter((c) => !c.startsWith('CORRECCIONES_'))

  it('la lectura del SQL encuentra los códigos esperados (la prueba no es vacía)', () => {
    expect(codigos.length).toBeGreaterThan(20)
    expect(codigos).toContain('FECHA_ANTERIOR_A_SISTEMA')
    expect(codigos).toContain('CLIENTE_ES_ALIAS_DE_OTRO')
  })

  it.each(codigos)('%s tiene mensaje y traducirError no devuelve el código', (codigo) => {
    expect(MENSAJES_NEGOCIO).toHaveProperty(codigo)
    const texto = traducirError({ code: 'P0001', message: codigo, details: '' })
    expect(texto).not.toContain(codigo)
    expect(texto.length).toBeGreaterThan(5)
  })
})
