// @vitest-environment node
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { entero, FILAS_POR_BLOQUE, generarSql, literal, numero } from '../sql.ts'
import { generarSqlMuestra, RUTA_MUESTRA_EN_REPO } from '../muestra.ts'
import { datosSinteticos } from './fixtures/datos-sinteticos.ts'
import { destinoDe } from './apoyo/ayudas.ts'

/** Quita los textos entre comillas y los comentarios: lo que queda es el SQL «estructural». */
function sinTextos(sql: string): string {
  return sql.replace(/'(?:[^']|'')*'/g, "''").replace(/^--.*$/gm, '')
}

describe('escapado', () => {
  it('duplica las comillas simples y deja null como null', () => {
    expect(literal("O'Brien")).toBe("'O''Brien'")
    expect(literal(null)).toBe('null')
    expect(literal('')).toBe("''")
  })

  it('no interpreta barras invertidas ni signos de dólar (standard_conforming_strings activo)', () => {
    expect(literal('a\\b $$ c')).toBe("'a\\b $$ c'")
  })

  it('rechaza el carácter nulo, los números no finitos y los enteros con decimales', () => {
    expect(() => literal('a\0b')).toThrow(/NUL/)
    expect(() => numero(Number.NaN)).toThrow()
    expect(() => numero(Number.POSITIVE_INFINITY)).toThrow()
    expect(() => entero(1.5)).toThrow()
    expect(numero(-15)).toBe('-15.00')
    expect(entero(null)).toBe('null')
  })

  it('un texto malicioso de la fuente queda dentro de su literal y no agrega sentencias', () => {
    const d = destinoDe(datosSinteticos())
    const malicioso = "x'); drop table public.egresos; --"
    d.egresos[0]!.proveedor = malicioso
    d.egresos[1]!.descripcion = "'; delete from public.facturas; --"
    d.clientes[0]!.nombre = "Cliente'); truncate public.clientes; --"
    const sql = generarSql(d, 'carga')
    expect(sql).toContain("'x''); drop table public.egresos; --'")
    const estructura = sinTextos(sql)
    expect(estructura).not.toMatch(/drop table/i)
    expect(estructura).not.toMatch(/delete from/i)
    expect(estructura).not.toMatch(/truncate/i)
  })
})

describe('estructura del SQL generado', () => {
  const destino = destinoDe(datosSinteticos())
  const carga = generarSql(destino, 'carga')
  const ensayo = generarSql(destino, 'ensayo')

  it('es una sola transacción con la marca de migración y termina en commit (carga) o rollback (ensayo)', () => {
    expect(carga.startsWith('-- ====')).toBe(true)
    expect(carga).toContain('\\set ON_ERROR_STOP on')
    expect(carga).toContain('set standard_conforming_strings = on;')
    expect(carga.match(/^begin;$/gm)).toHaveLength(1)
    expect(carga).toContain("set local sifi.migracion = 'on';")
    expect(carga.trimEnd().endsWith('commit;')).toBe(true)
    expect(ensayo.trimEnd().endsWith('rollback;')).toBe(true)
    expect(carga.match(/^commit;$/gm)).toHaveLength(1)
    expect(sinTextos(ensayo)).not.toMatch(/^commit;/m)
  })

  it('el ensayo es idéntico a la carga salvo el cierre de la transacción', () => {
    expect(carga.replace('CARGA', 'ENSAYO (termina en rollback)').replace(/commit;\n$/, 'rollback;\n')).toBe(ensayo)
  })

  it('es determinista: los mismos datos dan el mismo texto', () => {
    expect(generarSql(destinoDe(datosSinteticos()), 'carga')).toBe(carga)
  })

  it('sigue el orden de los pasos 0 a 15', () => {
    const marcas = [
      '-- 0. Comprobaciones previas',
      '-- 0d. Maestros existentes',
      '-- 1. servicios',
      '-- 2. categorias_gasto',
      '-- 2b. proveedores',
      '-- 3. clientes',
      '-- 4. tecnicos',
      '-- 5. contratos',
      '-- 6. proyectos',
      '-- 7. facturas y líneas',
      '-- 8. egresos',
      '-- 9. valores de control',
      '-- 10. bitácora',
      '-- 11 y 12. migrado_hasta',
      '-- 13. verificación del cuadre',
      '-- 14. cuadre completo',
      '-- 15. maestros reutilizados',
      'commit;',
    ]
    const posiciones = marcas.map((m) => carga.indexOf(m))
    expect(posiciones.every((p) => p >= 0)).toBe(true)
    expect(posiciones).toEqual([...posiciones].sort((a, b) => a - b))
  })

  it('verifica el cuadre antes del commit y cierra los 21 meses en orden ascendente después de los movimientos', () => {
    expect(carga.indexOf('select interno.verificar_cuadre();')).toBeLessThan(carga.indexOf('commit;'))
    const meses = [...carga.matchAll(/insert into public\.periodos \(mes, estado, cerrado_en, cerrado_por, justificacion\) values \('(\d{4}-\d{2}-01)'/g)].map((m) => m[1]!)
    expect(meses).toHaveLength(21)
    expect(meses).toEqual([...meses].sort())
    expect(meses[0]).toBe('2025-01-01')
    expect(meses[20]).toBe('2026-09-01')
    expect(carga.indexOf('insert into public.egresos')).toBeLessThan(carga.indexOf('insert into public.periodos'))
    expect(carga).toContain("update public.parametros set migrado_hasta = '2026-09-01'::date where id = 1;")
    expect(carga.match(/select interno\.registrar\('Cerrar mes'/g)).toHaveLength(21)
  })

  it('carga contratos y proyectos con su id del Excel y ajusta la secuencia', () => {
    expect(carga.match(/overriding system value/g)).toHaveLength(2)
    expect(carga).toContain("select setval(pg_get_serial_sequence('public.contratos', 'id')")
    expect(carga).toContain("select setval(pg_get_serial_sequence('public.proyectos', 'id')")
  })

  it('comprueba antes de escribir que el histórico no esté ya cargado ni choque con lo existente', () => {
    const previa = carga.slice(carga.indexOf('-- 0.'), carga.indexOf('-- 1.'))
    for (const codigo of ['YA_MIGRADO', 'PERIODO_CERRADO_EN_RANGO', 'CHOQUE_DE_IDS', 'CHOQUE_DE_MAESTROS', 'MAESTROS_MIGRADOS_FUERA_DEL_EXCEL']) expect(previa).toContain(codigo)
  })

  it('el choque de maestros solo cuenta clientes y subcategorías creados en la app (no migrados), y servicios', () => {
    const inicio = carga.indexOf("'CHOQUE_DE_MAESTROS'")
    const bloque = carga.slice(carga.lastIndexOf('do $mig$', inicio), inicio)
    expect(bloque).toMatch(/from public\.servicios where codigo = any/)
    expect(bloque).not.toMatch(/from public\.servicios where not migrado/)
    expect(bloque).toMatch(/from public\.categorias_gasto where not migrado and subcategoria = any/)
    expect(bloque).toMatch(/from public\.clientes where not migrado and nombre_norm = any/)
  })

  it('los inserts de subcategorías, clientes y alias toleran lo que ya existe', () => {
    expect(carga).toMatch(/insert into public\.categorias_gasto[^;]*on conflict \(subcategoria\) do nothing;/)
    expect(carga).toMatch(/insert into public\.clientes \(nombre[^;]*on conflict on constraint clientes_nombre_unico do nothing;/)
    expect(carga).toMatch(/insert into public\.cliente_alias[^;]*on conflict on constraint cliente_alias_unico do nothing;/)
  })

  it('aborta con FALTA_MIGRACION_010 si la tabla de proveedores no existe, antes de cualquier otra comprobación', () => {
    const previa = carga.slice(carga.indexOf('-- 0.'), carga.indexOf('-- 1.'))
    expect(previa).toContain("to_regclass('public.proveedores') is null")
    expect(previa.indexOf('FALTA_MIGRACION_010')).toBeLessThan(previa.indexOf('YA_MIGRADO'))
  })

  it('crea los proveedores migrados reutilizando los que ya existen, y escapa las comillas', () => {
    const paso = carga.slice(carga.indexOf('-- 2b.'), carga.indexOf('-- 3.'))
    expect(paso).toContain('insert into public.proveedores (nombre, activo, migrado) values')
    expect(paso).toContain('on conflict on constraint proveedores_nombre_unico do nothing;')
    expect(paso).toContain("('Sin proveedor', false, true)")
    expect(paso).toContain("('Proveedor Uno', true, true)")
    expect(paso).not.toContain('proveedor  uno')
    const d = destinoDe(datosSinteticos())
    d.proveedores[0]!.nombre = "O'Brien SA"
    expect(generarSql(d, 'carga')).toContain("('O''Brien SA', ")
    expect(carga.indexOf('-- 2b.')).toBeGreaterThan(carga.indexOf('-- 2. categorias_gasto'))
  })

  it('enlaza cada egreso con su proveedor por nombre normalizado, conserva el texto original y comprueba PROVEEDORES_PERDIDOS', () => {
    expect(carga).toContain('join public.proveedores pv on pv.nombre_norm = interno.normalizar(v.proveedor)')
    expect(carga).toContain('insert into public.egresos (fecha, proveedor, proveedor_id,')
    expect(carga).toContain("'proveedor  uno'")
    expect(carga).toContain('PROVEEDORES_PERDIDOS')
    expect(carga).toContain(`count(distinct proveedor_id) from public.egresos where origen = 'historico') <> ${destino.proveedores.length}`)
  })

  it('suma los proveedores al resumen de la bitácora', () => {
    expect(carga).toContain(`"proveedores":${destino.proveedores.length}`)
    expect(carga).toContain("|| jsonb_build_object(\n       'maestros_existentes'")
  })

  it('escribe la bitácora «Migrar histórico» con el hash, las decisiones D14 y un «Cerrar mes» por mes', () => {
    expect(carga).toContain("select interno.registrar('Migrar histórico', 'migracion', 'EP-10'")
    expect(carga).toContain('sha256 abc123')
    expect(carga).toContain("select interno.registrar('Decidir egreso migrado (D14)'")
    expect(carga).toContain('"archivo":"prueba.xlsx"')
  })

  it('inserta todos los controles de la fuente', () => {
    for (const control of destino.controles) expect(carga).toContain(`('${control.clave}', ${control.orden},`)
  })

  it('carga los egresos en bloques de 500 filas', () => {
    const grande = destinoDe(datosSinteticos())
    const base = grande.egresos
    grande.egresos = Array.from({ length: 1200 }, (_, i) => ({ ...base[i % base.length]!, pos: i + 1 }))
    const sql = generarSql(grande, 'carga')
    expect(FILAS_POR_BLOQUE).toBe(500)
    expect(sql.match(/insert into public\.egresos/g)).toHaveLength(3)
  })
})

describe('SQL de muestra', () => {
  it('el archivo versionado coincide con lo que genera el script (se regenera con «generar-muestra»)', () => {
    const versionado = readFileSync(resolve(import.meta.dirname, '..', '..', '..', RUTA_MUESTRA_EN_REPO), 'utf8')
    expect(versionado).toBe(generarSqlMuestra())
  })

  it('solo contiene datos sintéticos', () => {
    const sql = generarSqlMuestra()
    expect(sql).toContain('muestra-sintetica.xlsx')
    expect(sql).toContain('Servicio de prueba 1001-1')
    expect(sql.trimEnd().endsWith('commit;')).toBe(true)
  })
})
