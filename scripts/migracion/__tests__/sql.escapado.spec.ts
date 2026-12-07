// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { generarSql, literal } from '../sql.ts'
import { datosSinteticos } from './fixtures/datos-sinteticos.ts'
import { destinoDe } from './apoyo/ayudas.ts'

/** Quita los textos entre comillas y los comentarios: lo que queda es el SQL «estructural». */
function sinTextos(sql: string): string {
  return sql.replace(/'(?:[^']|'')*'/g, "''").replace(/^--.*$/gm, '')
}

describe('escapado de textos de la fuente en el SQL generado', () => {
  it('literal conserva ; \\ $$ y saltos de línea dentro de las comillas, y solo duplica la comilla simple', () => {
    expect(literal("a'b;c\\d$$e\nf\r\ng")).toBe("'a''b;c\\d$$e\nf\r\ng'")
    expect(literal("''")).toBe("''''''")
  })

  it('un cliente, proveedor y descripción con comilla, barra, punto y coma, $$ y salto de línea no rompen la estructura', () => {
    const d = destinoDe(datosSinteticos())
    const cliente = "Cliente' ; \\ $$ x\n'); drop table public.clientes; --"
    d.clientes[0]!.nombre = cliente
    d.egresos[0]!.proveedor = "Prov'; delete from public.egresos;\n--"
    d.egresos[1]!.descripcion = 'línea 1\nlínea 2 $$ ; \\n'
    const sql = generarSql(d, 'carga')
    expect(sql).toContain(literal(cliente))
    expect(sql).toContain(literal("Prov'; delete from public.egresos;\n--"))
    expect(sql).toContain(literal('línea 1\nlínea 2 $$ ; \\n'))
    const estructura = sinTextos(sql)
    expect(estructura).not.toMatch(/drop table|delete from/i)
    expect(estructura).not.toContain('$$')
    // Sigue habiendo una sola transacción con un solo commit.
    expect(estructura.match(/^commit;$/gm)).toHaveLength(1)
  })

  it('el nombre del archivo con saltos de línea no escapa del comentario de cabecera', () => {
    const d = destinoDe(datosSinteticos())
    d.meta.nombreArchivo = 'libro.xlsx\ndrop table public.facturas;\r\nselect 1;'
    const sql = generarSql(d, 'ensayo')
    expect(sinTextos(sql)).not.toMatch(/drop table/i)
    expect(sinTextos(sql)).not.toMatch(/^select 1;$/m)
  })

  it('un texto con el carácter nulo aborta la generación en vez de truncarse', () => {
    const d = destinoDe(datosSinteticos())
    d.clientes[0]!.nombre = 'Ca\0so'
    expect(() => generarSql(d, 'carga')).toThrow(/NUL/)
  })
})
