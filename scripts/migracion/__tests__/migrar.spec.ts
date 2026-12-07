// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { estaDentroDelRepo } from '../migrar.ts'
import { libroSintetico } from './fixtures/datos-sinteticos.ts'

describe('estaDentroDelRepo', () => {
  const raiz = resolve('/proyectos/sifi')

  it('rechaza la raíz y cualquier carpeta dentro del repositorio', () => {
    expect(estaDentroDelRepo('/proyectos/sifi', raiz)).toBe(true)
    expect(estaDentroDelRepo('/proyectos/sifi/scripts/migracion/salida', raiz)).toBe(true)
  })

  it('acepta carpetas fuera del repositorio, incluso con nombre parecido', () => {
    expect(estaDentroDelRepo('/proyectos/otro/salida-migracion', raiz)).toBe(false)
    expect(estaDentroDelRepo('/proyectos/sifi-datos/salida', raiz)).toBe(false)
  })
})

describe('comandos generar y generar-muestra', () => {
  const guion = resolve(import.meta.dirname, '..', 'migrar.ts')
  let carpeta = ''
  let excel = ''

  beforeAll(() => {
    carpeta = mkdtempSync(join(tmpdir(), 'sifi-migracion-'))
    excel = join(carpeta, 'sintetico.xlsx')
    writeFileSync(excel, libroSintetico())
  })
  afterAll(() => rmSync(carpeta, { recursive: true, force: true }))

  const correr = (...args: string[]) => spawnSync(process.execPath, [guion, ...args], { encoding: 'utf8' })

  it('rechaza una carpeta de salida dentro del repositorio', () => {
    const resultado = correr('generar', '--excel', excel, '--d14-todos', 'aprobado', '--salida', resolve(import.meta.dirname, '..', 'salida'))
    expect(resultado.status).toBe(2)
    expect(resultado.stderr).toContain('dentro del repositorio')
  })

  it('sin las decisiones D14 falla, nombra las filas sin decisión y no genera ningún SQL', () => {
    const salida = join(carpeta, 'sin-d14')
    const resultado = correr('generar', '--excel', excel, '--salida', salida)
    expect(resultado.status).toBe(1)
    expect(resultado.stderr).toMatch(/Faltan las decisiones D14 de 2 egreso\(s\).*filas del Excel \d+, \d+/)
    expect(readdirSync(salida).filter((f) => f.endsWith('.sql'))).toEqual([])
  })

  it('con una plantilla D14 en blanco también falla nombrando las filas', () => {
    const salida = join(carpeta, 'plantilla')
    mkdirSync(salida)
    expect(correr('plantilla-d14', '--excel', excel, '--salida', salida).status).toBe(0)
    const resultado = correr('generar', '--excel', excel, '--salida', salida)
    expect(resultado.status).toBe(1)
    expect(resultado.stderr).toMatch(/Faltan las decisiones D14 de 2 egreso/)
  })

  it('con las decisiones completas escribe la carga, el ensayo y el sha256 fuera del repositorio', () => {
    const salida = join(carpeta, 'completo')
    const resultado = correr('generar', '--excel', excel, '--d14-todos', 'rechazado', '--salida', salida)
    expect(resultado.status).toBe(0)
    const archivos = readdirSync(salida)
    const carga = archivos.find((f) => /^carga-\d{8}-\d{4}\.sql$/.test(f))!
    const ensayo = archivos.find((f) => /^ensayo-\d{8}-\d{4}\.sql$/.test(f))!
    expect(archivos.some((f) => /^sha256-\d{8}-\d{4}\.txt$/.test(f))).toBe(true)
    expect(readFileSync(join(salida, carga), 'utf8').trimEnd().endsWith('commit;')).toBe(true)
    expect(readFileSync(join(salida, ensayo), 'utf8').trimEnd().endsWith('rollback;')).toBe(true)
  })

  it('un comando desconocido sale con error de uso y lista los comandos disponibles', () => {
    const resultado = correr('comando-inexistente', '--excel', excel, '--salida', join(carpeta, 'x'))
    expect(resultado.status).toBe(2)
    expect(resultado.stderr).toContain('generar-muestra')
  })
})
