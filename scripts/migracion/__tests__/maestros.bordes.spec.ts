// @vitest-environment node
/*
 * Bordes del modo «solo maestros» que no cubren sql.maestros.spec.ts ni migrar.spec.ts.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { generarSql, generarSqlMaestros } from '../sql.ts'
import { construirLibro, datosSinteticos, libroSintetico } from './fixtures/datos-sinteticos.ts'
import { destinoDe, destinoMaestrosDe, filaDe } from './apoyo/ayudas.ts'

function sinTextos(sql: string): string {
  return sql.replace(/'(?:[^']|'')*'/g, "''").replace(/^--.*$/gm, '')
}

/** Texto de un paso: desde su marca hasta la siguiente marca «-- N.». */
function bloque(sql: string, marca: string): string {
  const ini = sql.indexOf(marca)
  expect(ini).toBeGreaterThanOrEqual(0)
  const resto = sql.slice(ini + marca.length)
  const fin = resto.search(/^-- \d+[a-z]?\. /m)
  return fin < 0 ? resto : resto.slice(0, fin)
}

describe('comando generar-maestros: bordes de la línea de comandos', () => {
  const guion = resolve(import.meta.dirname, '..', 'migrar.ts')
  let carpeta = ''
  let excel = ''
  const correr = (...args: string[]) => spawnSync(process.execPath, [guion, ...args], { encoding: 'utf8' })
  const sqls = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.sql')) : [])

  beforeAll(() => {
    carpeta = mkdtempSync(join(tmpdir(), 'sifi-maestros-bordes-'))
    excel = join(carpeta, 'sintetico.xlsx')
    writeFileSync(excel, libroSintetico())
  })
  afterAll(() => rmSync(carpeta, { recursive: true, force: true }))

  it('los tres archivos comparten la misma marca de tiempo y los nombres esperados', () => {
    const salida = join(carpeta, 'nombres')
    expect(correr('generar-maestros', '--excel', excel, '--salida', salida).status).toBe(0)
    const archivos = readdirSync(salida).sort()
    expect(archivos).toHaveLength(3)
    const marcas = archivos.map((f) => /^(?:carga-maestros|ensayo-maestros|sha256-maestros)-(\d{8}-\d{4})\.(?:sql|txt)$/.exec(f)?.[1])
    expect(marcas.every((m) => m !== undefined)).toBe(true)
    expect(new Set(marcas).size).toBe(1)
  })

  it('el ensayo y la carga escritos en disco son idénticos salvo el título y el cierre', () => {
    const salida = join(carpeta, 'identicos')
    expect(correr('generar-maestros', '--excel', excel, '--salida', salida).status).toBe(0)
    const archivos = readdirSync(salida)
    const carga = readFileSync(join(salida, archivos.find((f) => f.startsWith('carga-maestros-'))!), 'utf8')
    const ensayo = readFileSync(join(salida, archivos.find((f) => f.startsWith('ensayo-maestros-'))!), 'utf8')
    expect(carga.trimEnd().endsWith('commit;')).toBe(true)
    expect(ensayo.trimEnd().endsWith('rollback;')).toBe(true)
    expect(carga.replace('CARGA', 'ENSAYO (termina en rollback)').replace(/commit;\n$/, 'rollback;\n')).toBe(ensayo)
  })

  it('el sha256 escrito corresponde al Excel', () => {
    const salida = join(carpeta, 'sha')
    correr('generar-maestros', '--excel', excel, '--salida', salida)
    const txt = readFileSync(join(salida, readdirSync(salida).find((f) => f.startsWith('sha256-maestros-'))!), 'utf8')
    expect(txt).toMatch(/^[0-9a-f]{64} {2}sintetico\.xlsx\n$/)
  })

  it.each([
    ['--d14-todos', 'rechazado'],
    ['--d14', 'x.csv'],
    ['--cerrar-hasta', '2026-09'],
  ])('%s con generar-maestros sale con 2 y no escribe nada', (opcion, valor) => {
    const salida = join(carpeta, `rechazo${opcion}`)
    const r = correr('generar-maestros', '--excel', excel, '--salida', salida, opcion, valor)
    expect(r.status).toBe(2)
    expect(existsSync(salida)).toBe(false)
  })

  it('se niega a escribir dentro del repositorio y no crea la carpeta', () => {
    const dentro = resolve(import.meta.dirname, '..', 'salida-maestros-prueba')
    const r = correr('generar-maestros', '--excel', excel, '--salida', dentro)
    expect(r.status).toBe(2)
    expect(r.stderr).toContain('dentro del repositorio')
    expect(existsSync(dentro)).toBe(false)
  })

  it('un error de categorías sale con 1 y no deja archivos', () => {
    const datos = datosSinteticos()
    filaDe(datos, 'Categorias_Gasto', 'k1')[3] = null
    const malo = join(carpeta, 'cat.xlsx')
    writeFileSync(malo, construirLibro(datos))
    const salida = join(carpeta, 'cat-salida')
    const r = correr('generar-maestros', '--excel', malo, '--salida', salida)
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('No se generó ningún SQL')
    expect(existsSync(salida) ? readdirSync(salida) : []).toEqual([])
  })

  it('un error de correcciones (hoja inexistente) sale con 1 y no deja archivos', () => {
    const csv = join(carpeta, 'correcciones.csv')
    writeFileSync(csv, 'hoja,fila,campo,valor_nuevo,motivo\nHojaQueNoExiste,5,Cliente,X,motivo suficiente\n')
    const salida = join(carpeta, 'cor-salida')
    const r = correr('generar-maestros', '--excel', excel, '--salida', salida, '--correcciones', csv)
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('E-COR-HOJA')
    expect(sqls(salida)).toEqual([])
  })

  it('solo con errores D14 pendientes genera (código 0)', () => {
    const salida = join(carpeta, 'solo-d14')
    const r = correr('generar-maestros', '--excel', excel, '--salida', salida)
    expect(r.status).toBe(0)
    expect(sqls(salida)).toHaveLength(2)
  })
})

describe('generarSqlMaestros: bordes del SQL', () => {
  const carga = generarSqlMaestros(destinoMaestrosDe(datosSinteticos()), 'carga')

  it('no inserta en tablas del histórico ni toca el cierre (también en el ensayo)', () => {
    const ensayo = generarSqlMaestros(destinoMaestrosDe(datosSinteticos()), 'ensayo')
    for (const sql of [carga, ensayo]) {
      const e = sinTextos(sql)
      expect(e).not.toMatch(/insert\s+into\s+public\.(servicios|tecnicos|contratos|proyectos|facturas|factura_lineas|egresos|periodos|migracion_controles)\b/)
      expect(e).not.toMatch(/update\s+public\.parametros|migrado_hasta|verificar_cuadre/)
    }
  })

  it('todos los inserts de las 4 tablas tienen su on conflict, también con varios bloques', () => {
    const d = destinoMaestrosDe(datosSinteticos())
    const baseP = d.proveedores
    d.proveedores = Array.from({ length: 1200 }, (_, i) => ({ ...baseP[i % baseP.length]!, nombre: `Proveedor ${i}` }))
    const baseC = d.clientes
    d.clientes = Array.from({ length: 1100 }, (_, i) => ({ ...baseC[i % baseC.length]!, nombre: `Cliente ${i}`, alias: i % 2 === 0 ? `Alias ${i}` : null }))
    const sql = generarSqlMaestros(d, 'carga')
    const bloques = sql.split(/(?=^insert into )/m).filter((b) => b.startsWith('insert into public.'))
    const esperadas: Record<string, RegExp> = {
      'public.proveedores': /on conflict on constraint proveedores_nombre_unico do nothing;$/,
      'public.clientes': /on conflict on constraint clientes_nombre_unico do nothing;$/,
      'public.cliente_alias': /on conflict on constraint cliente_alias_unico do nothing;$/,
      'public.categorias_gasto': /on conflict \(subcategoria\) do nothing;$/,
    }
    const cuenta: Record<string, number> = {}
    for (const b of bloques) {
      const tabla = /^insert into (\S+)/.exec(b)![1]!
      const sentencia = b.slice(0, b.indexOf(';\n') + 1)
      cuenta[tabla] = (cuenta[tabla] ?? 0) + 1
      expect(esperadas[tabla], `tabla inesperada ${tabla}`).toBeDefined()
      expect(sentencia).toMatch(esperadas[tabla]!)
    }
    expect(cuenta['public.proveedores']).toBe(3)
    expect(cuenta['public.clientes']).toBe(3)
    expect(cuenta['public.cliente_alias']).toBe(2)
    expect(Object.keys(cuenta).sort()).toEqual(Object.keys(esperadas).sort())
  })

  it('comillas simples y saltos de línea en subcategoría, alias y proveedor quedan escapados', () => {
    const d = destinoMaestrosDe(datosSinteticos())
    d.categorias[0]!.subcategoria = "Sub'cat\nlínea 2"
    d.clientes.find((c) => c.alias !== null)!.alias = "Alias' ); drop table public.clientes; --\nx"
    d.proveedores[0]!.nombre = "A'B\nC"
    const sql = generarSqlMaestros(d, 'carga')
    expect(sql).toContain("'Sub''cat\nlínea 2'")
    expect(sql).toContain("'Alias'' ); drop table public.clientes; --\nx'")
    expect(sql).toContain("'A''B\nC'")
    expect(sinTextos(sql)).not.toMatch(/drop\s+table/i)
  })

  it('con lista vacía de proveedores no emite un insert vacío y el SQL sigue completo', () => {
    const d = destinoMaestrosDe(datosSinteticos())
    d.proveedores = []
    const sql = generarSqlMaestros(d, 'carga')
    expect(sql).not.toContain('insert into public.proveedores')
    expect(sql).not.toMatch(/values\s*;/)
    expect(sql).toContain("(2, 'proveedores', 0)")
    expect(sql.trimEnd().endsWith('commit;')).toBe(true)
  })

  it('sin ningún alias no emite insert de cliente_alias y el esperado de alias es 0', () => {
    const d = destinoMaestrosDe(datosSinteticos())
    for (const c of d.clientes) c.alias = null
    const sql = generarSqlMaestros(d, 'carga')
    expect(sql).not.toContain('insert into public.cliente_alias')
    expect(sql).not.toMatch(/values\s*;/)
    expect(sql).toContain("(4, 'cliente_alias', 0)")
  })

  it('con todas las listas vacías genera SQL sin sentencias de insert vacías', () => {
    const d = destinoMaestrosDe(datosSinteticos())
    d.clientes = []
    d.categorias = []
    d.proveedores = []
    const sql = generarSqlMaestros(d, 'carga')
    expect(sql).not.toMatch(/^insert into public\./m)
    expect(sql).not.toMatch(/values\s*;/)
  })

  it('cambiar un solo dato cambia el texto y los mismos datos dan el mismo texto', () => {
    const d1 = destinoMaestrosDe(datosSinteticos())
    const d2 = destinoMaestrosDe(datosSinteticos())
    expect(generarSqlMaestros(d1, 'carga')).toBe(generarSqlMaestros(d2, 'carga'))
    d2.proveedores[0]!.nombre = 'Otro nombre'
    expect(generarSqlMaestros(d2, 'carga')).not.toBe(generarSqlMaestros(d1, 'carga'))
  })
})

describe('generarSql (carga completa) reutiliza los maestros', () => {
  const completo = generarSql(destinoDe(datosSinteticos()), 'carga')

  it('CHOQUE_DE_MAESTROS ya no mira proveedores y solo compara clientes y subcategorías no migrados', () => {
    const b = bloque(completo, '-- 0b.')
    const choque = b.slice(b.indexOf("raise exception 'CHOQUE_DE_MAESTROS'") - 900, b.indexOf("raise exception 'CHOQUE_DE_MAESTROS'"))
    expect(choque).not.toContain('public.proveedores')
    expect(choque).toMatch(/public\.categorias_gasto where not migrado/)
    expect(choque).toMatch(/public\.clientes where not migrado/)
    expect(choque).not.toMatch(/public\.servicios where not migrado/)
  })

  it('incluye el bloque MAESTROS_MIGRADOS_FUERA_DEL_EXCEL después de CHOQUE_DE_MAESTROS y antes de los inserts', () => {
    const i = completo.indexOf("raise exception 'MAESTROS_MIGRADOS_FUERA_DEL_EXCEL'")
    expect(i).toBeGreaterThan(completo.indexOf("raise exception 'CHOQUE_DE_MAESTROS'"))
    expect(i).toBeLessThan(completo.indexOf('insert into public.servicios'))
    expect(completo).not.toMatch(/MAESTROS_MIGRADOS_FUERA_DEL_EXCEL[\s\S]{0,400}public\.proveedores where migrado/)
  })

  it('es determinista y el ensayo difiere de la carga solo en título y cierre', () => {
    const otro = generarSql(destinoDe(datosSinteticos()), 'carga')
    expect(otro).toBe(completo)
    const ensayo = generarSql(destinoDe(datosSinteticos()), 'ensayo')
    expect(ensayo.trimEnd().endsWith('rollback;')).toBe(true)
    expect(completo.trimEnd().endsWith('commit;')).toBe(true)
    expect(sinTextos(ensayo)).not.toMatch(/^commit;/m)
  })
})
