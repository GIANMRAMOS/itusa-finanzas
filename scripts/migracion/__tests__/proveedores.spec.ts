// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { normalizarComoBd } from '../../../src/dominio/texto.ts'
import { normalizarBD } from '../normalizar.ts'
import { agruparProveedores, LARGO_MAXIMO_PROVEEDOR, proveedoresLargos, proveedoresParecidos } from '../proveedores.ts'
import { generarSql } from '../sql.ts'
import { datosSinteticos } from './fixtures/datos-sinteticos.ts'
import { destinoDe } from './apoyo/ayudas.ts'

const SIN = 'Sin proveedor'

describe('agruparProveedores (D35 y D36)', () => {
  it('agrupa las variantes de espacios, mayúsculas y tildes en un solo proveedor con la grafía del primero', () => {
    const r = agruparProveedores(['Línea  Técnica', 'linea tecnica', 'LÍNEA TÉCNICA '], SIN)
    expect(r).toEqual([{ nombre: 'Línea  Técnica', activo: true }])
  })

  it('la grafía ganadora sale recortada y la primera del orden de carga, no la alfabética', () => {
    expect(agruparProveedores(['  zeta  ', 'ZETA'], SIN)).toEqual([{ nombre: 'zeta', activo: true }])
    expect(agruparProveedores(['ZETA', '  zeta  '], SIN)).toEqual([{ nombre: 'ZETA', activo: true }])
  })

  it('los signos distinguen: «CDW, Inc» y «CDW Inc» son dos proveedores', () => {
    expect(agruparProveedores(['CDW, Inc', 'CDW Inc'], SIN).map((p) => p.nombre)).toEqual(['CDW Inc', 'CDW, Inc'])
  })

  it('«Sin proveedor» queda desactivado, también con otra grafía; los demás activos', () => {
    const r = agruparProveedores(['Acme', 'sin   PROVEEDOR', 'Beta'], SIN)
    expect(r.find((p) => normalizarBD(p.nombre) === 'sin proveedor')).toEqual({ nombre: 'sin   PROVEEDOR', activo: false })
    expect(r.filter((p) => !p.activo)).toHaveLength(1)
    expect(r.filter((p) => p.activo).map((p) => p.nombre)).toEqual(['Acme', 'Beta'])
  })

  it('el orden no depende del orden de entrada: sale por nombre normalizado (códigos PRV reproducibles)', () => {
    const a = agruparProveedores(['Beta', 'acme', 'Ñandú', 'Álamo', 'Zeta', SIN], SIN)
    const b = agruparProveedores(['Zeta', SIN, 'Álamo', 'Ñandú', 'acme', 'Beta'], SIN)
    expect(a.map((p) => p.nombre)).toEqual(b.map((p) => p.nombre))
    const normas = a.map((p) => normalizarBD(p.nombre))
    expect(normas).toEqual([...normas].sort())
  })

  it('entrada vacía da lista vacía', () => {
    expect(agruparProveedores([], SIN)).toEqual([])
  })
})

describe('normalizarBD (script) y normalizarComoBd (front) son la misma función', () => {
  it.each(['  Línea   Técnica ', 'LT-', 'CDW, Inc', 'Ñandú S.A.', 'ÑANDÚ', 'Pingüino\tNorte\n', '', 'Año—Nuevo', "O'Brien & Co #1"])(
    'coinciden para %j',
    (texto) => {
      expect(normalizarBD(texto)).toBe(normalizarComoBd(texto))
    },
  )

  it('la ñ pierde la tilde como en unaccent: «Ñandú» = «nandu»', () => {
    expect(normalizarBD('Ñandú')).toBe('nandu')
  })
})

describe('proveedoresLargos y proveedoresParecidos', () => {
  it('100 caracteres no es largo; 101 sí', () => {
    const p = [
      { nombre: 'x'.repeat(LARGO_MAXIMO_PROVEEDOR), activo: true },
      { nombre: 'y'.repeat(LARGO_MAXIMO_PROVEEDOR + 1), activo: true },
    ]
    expect(proveedoresLargos(p).map((x) => x.nombre.length)).toEqual([101])
  })

  it('informa «CDW, Inc» ~ «CDW Inc» una sola vez y no pares de nombres distintos', () => {
    const p = agruparProveedores(['CDW, Inc', 'CDW Inc', 'Amazon Business'], SIN)
    const pares = proveedoresParecidos(p)
    expect(pares).toHaveLength(1)
    expect([...pares[0]!].sort()).toEqual(['CDW Inc', 'CDW, Inc'])
  })

  it('sin proveedores no hay pares', () => {
    expect(proveedoresParecidos([])).toEqual([])
  })
})

describe('SQL de proveedores: escapado y determinismo', () => {
  it('un nombre con comilla, punto y coma, $$ y salto de línea se escapa en el paso 2b y en el egreso', () => {
    const d = destinoDe(datosSinteticos())
    const nombre = "O'Brien; $$ drop table x;\n--"
    d.proveedores[0]!.nombre = nombre
    d.egresos[0]!.proveedor = nombre
    const sql = generarSql(d, 'carga')
    const paso = sql.slice(sql.indexOf('-- 2b.'), sql.indexOf('-- 3.'))
    expect(paso).toContain("('O''Brien; $$ drop table x;\n--', ")
    const sinTextos = paso.replace(/'(?:[^']|'')*'/g, "''")
    expect(sinTextos).not.toMatch(/drop table/i)
    expect(sinTextos).not.toContain('$$')
  })

  it('con los mismos datos el SQL (y el orden de los proveedores) sale idéntico', () => {
    const a = generarSql(destinoDe(datosSinteticos()), 'carga')
    const b = generarSql(destinoDe(datosSinteticos()), 'carga')
    expect(a).toBe(b)
  })

  it('sin proveedores el paso 2b no genera un insert vacío', () => {
    const d = destinoDe(datosSinteticos())
    d.proveedores = []
    const sql = generarSql(d, 'carga')
    const paso = sql.slice(sql.indexOf('-- 2b.'), sql.indexOf('-- 3.'))
    expect(paso).toContain('(sin proveedores)')
    expect(paso).not.toContain('insert into public.proveedores')
  })
})

describe('revertir.sql y proveedores', () => {
  const sql = readFileSync(new URL('../revertir.sql', import.meta.url), 'utf8')

  it('borra solo los proveedores migrados, de forma dinámica y solo si la tabla existe', () => {
    expect(sql).toContain("if to_regclass('public.proveedores') is not null then")
    expect(sql).toContain("execute 'delete from public.proveedores where migrado'")
    expect(sql).not.toMatch(/delete from public\.proveedores(?! where migrado)/)
  })

  it('borra los proveedores después de los egresos históricos (la clave foránea lo exige) y antes de los controles', () => {
    const egresos = sql.indexOf('delete from public.egresos')
    const proveedores = sql.indexOf("delete from public.proveedores where migrado")
    const controles = sql.indexOf('delete from public.migracion_controles')
    expect(egresos).toBeGreaterThan(-1)
    expect(proveedores).toBeGreaterThan(egresos)
    expect(controles).toBeGreaterThan(proveedores)
  })

  it('el rastro de la bitácora lleva el conteo de proveedores', () => {
    expect(sql).toContain("'proveedores', v_proveedores")
  })
})
