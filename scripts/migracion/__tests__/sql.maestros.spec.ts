// @vitest-environment node
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { generarSqlMuestraMaestros, RUTA_MUESTRA_MAESTROS_EN_REPO } from '../muestra.ts'
import { generarSqlMaestros } from '../sql.ts'
import { datosSinteticos } from './fixtures/datos-sinteticos.ts'
import { destinoMaestrosDe } from './apoyo/ayudas.ts'

/** Quita los textos entre comillas y los comentarios: lo que queda es el SQL «estructural». */
function sinTextos(sql: string): string {
  return sql.replace(/'(?:[^']|'')*'/g, "''").replace(/^--.*$/gm, '')
}

describe('generarSqlMaestros', () => {
  const maestros = destinoMaestrosDe(datosSinteticos())
  const carga = generarSqlMaestros(maestros, 'carga')
  const ensayo = generarSqlMaestros(maestros, 'ensayo')

  it('es una sola transacción con la marca de migración y termina en commit (carga) o rollback (ensayo)', () => {
    expect(carga.startsWith('-- ====')).toBe(true)
    expect(carga).toContain('\\set ON_ERROR_STOP on')
    expect(carga).toContain('set standard_conforming_strings = on;')
    expect(carga.match(/^begin;$/gm)).toHaveLength(1)
    expect(carga).toContain("set local sifi.migracion = 'on';")
    expect(carga.trimEnd().endsWith('commit;')).toBe(true)
    expect(ensayo.trimEnd().endsWith('rollback;')).toBe(true)
    expect(sinTextos(ensayo)).not.toMatch(/^commit;/m)
  })

  it('el ensayo es idéntico a la carga salvo el título y el cierre, y es determinista', () => {
    expect(carga.replace('CARGA', 'ENSAYO (termina en rollback)').replace(/commit;\n$/, 'rollback;\n')).toBe(ensayo)
    expect(generarSqlMaestros(destinoMaestrosDe(datosSinteticos()), 'carga')).toBe(carga)
  })

  it('sigue el orden de los pasos', () => {
    const marcas = ['-- 0. Comprobaciones previas', '-- 0b. Maestros existentes', '-- 1. categorias_gasto', '-- 2. proveedores', '-- 3. clientes', '-- 4. bitácora', '-- 5. conteo', 'commit;']
    const posiciones = marcas.map((m) => carga.indexOf(m))
    expect(posiciones.every((p) => p >= 0)).toBe(true)
    expect(posiciones).toEqual([...posiciones].sort((a, b) => a - b))
  })

  it('comprueba la migración 010 antes de cualquier insert', () => {
    expect(carga).toContain('FALTA_MIGRACION_010')
    expect(carga).toContain("to_regclass('public.proveedores') is null")
    expect(carga.indexOf('FALTA_MIGRACION_010')).toBeLessThan(carga.indexOf('insert into'))
  })

  it('es idempotente: cada insert de maestros tolera el conflicto y se marca migrado', () => {
    const inserts = (tabla: string): string[] => carga.split(/(?=^insert into )/m).filter((b) => b.startsWith(`insert into ${tabla} `)).map((b) => b.slice(0, b.indexOf(';') + 1))
    const categorias = inserts('public.categorias_gasto')
    const proveedores = inserts('public.proveedores')
    const clientes = inserts('public.clientes')
    const alias = inserts('public.cliente_alias')
    expect([categorias.length, proveedores.length, clientes.length, alias.length]).toEqual([1, 1, 1, 1])
    expect(categorias[0]).toMatch(/on conflict \(subcategoria\) do nothing;$/)
    expect(proveedores[0]).toMatch(/on conflict on constraint proveedores_nombre_unico do nothing;$/)
    expect(clientes[0]).toMatch(/on conflict on constraint clientes_nombre_unico do nothing;$/)
    expect(alias[0]).toMatch(/on conflict on constraint cliente_alias_unico do nothing;$/)
    expect(proveedores[0]).toContain("('Sin proveedor', false, true)")
    expect(categorias[0]).toContain(", true)")
  })

  it('no contiene nada del histórico ni de las comprobaciones de la carga completa', () => {
    const estructura = sinTextos(carga)
    expect(estructura).not.toMatch(/insert into public\.(servicios|tecnicos|contratos|proyectos|facturas|factura_lineas|egresos|periodos|migracion_controles)/)
    for (const prohibido of ['migrado_hasta', 'verificar_cuadre', 'cuadre_migracion', 'YA_MIGRADO', 'PERIODO_CERRADO_EN_RANGO', 'CHOQUE_DE_IDS', 'CHOQUE_DE_MAESTROS']) {
      expect(estructura).not.toContain(prohibido)
    }
    expect(carga).not.toContain('Decidir egreso migrado (D14)')
    expect(carga).not.toContain("'Cerrar mes'")
  })

  it('escribe una entrada «Migrar maestros» en la bitácora con el hash y el modo', () => {
    expect(carga).toContain("select interno.registrar('Migrar maestros', 'migracion', 'EP-10'")
    expect(carga).toContain('sha256 abc123')
    expect(carga).toContain('"archivo":"prueba.xlsx"')
    expect(carga).toContain('"modo":"maestros"')
    expect(carga).toContain("'conservados_con_diferencias'")
  })

  it('muestra el conteo y aborta con MAESTROS_INCOMPLETOS después, antes del commit', () => {
    const conteo = carga.indexOf('-- 5. conteo')
    const aborto = carga.indexOf("raise exception 'MAESTROS_INCOMPLETOS'")
    expect(aborto).toBeGreaterThan(carga.indexOf('select r.tabla, r.esperado', conteo))
    expect(aborto).toBeLessThan(carga.indexOf('commit;'))
    for (const fila of ["(1, 'categorias_gasto', 6)", "(2, 'proveedores', 11)", "(3, 'clientes', 5)", "(4, 'cliente_alias', 1)"]) expect(carga).toContain(fila)
  })

  it('un texto malicioso queda dentro de su literal y no agrega sentencias', () => {
    const d = destinoMaestrosDe(datosSinteticos())
    d.clientes[0]!.nombre = "Cliente'); truncate public.clientes; --"
    d.proveedores[0]!.nombre = "O'Brien SA"
    const sql = generarSqlMaestros(d, 'carga')
    expect(sql).toContain("'Cliente''); truncate public.clientes; --'")
    expect(sql).toContain("('O''Brien SA', ")
    const estructura = sinTextos(sql)
    expect(estructura).not.toMatch(/truncate|drop\s|delete from/i)
  })

  it('carga los proveedores y las diferencias en bloques de 500 filas', () => {
    const d = destinoMaestrosDe(datosSinteticos())
    const base = d.proveedores
    d.proveedores = Array.from({ length: 1200 }, (_, i) => ({ ...base[i % base.length]!, nombre: `Proveedor ${i}` }))
    const sql = generarSqlMaestros(d, 'carga')
    expect(sql.match(/^insert into public\.proveedores/gm)).toHaveLength(3)
    expect(sql.match(/^select 'proveedores', v\.nombre, d\.campo/gm)).toHaveLength(3)
  })
})

describe('SQL de muestra de maestros', () => {
  it('el archivo versionado coincide con lo que genera el script (se regenera con «generar-muestra»)', () => {
    const versionado = readFileSync(resolve(import.meta.dirname, '..', '..', '..', RUTA_MUESTRA_MAESTROS_EN_REPO), 'utf8')
    expect(versionado).toBe(generarSqlMuestraMaestros())
  })

  it('solo contiene datos sintéticos y termina en commit', () => {
    const sql = generarSqlMuestraMaestros()
    expect(sql).toContain('muestra-sintetica.xlsx')
    expect(sql.trimEnd().endsWith('commit;')).toBe(true)
  })
})
