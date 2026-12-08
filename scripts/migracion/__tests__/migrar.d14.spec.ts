// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { leerCsv, escribirCsv } from '../decisiones.ts'
import { libroSintetico } from './fixtures/datos-sinteticos.ts'

/** CLI de punta a punta con el libro sintético: D14 por archivo, en bloque y el informe de validación. */
describe('migrar · D14 e informe', () => {
  const guion = resolve(import.meta.dirname, '..', 'migrar.ts')
  let carpeta = ''
  let excel = ''
  let n = 0

  beforeAll(() => {
    carpeta = mkdtempSync(join(tmpdir(), 'sifi-migracion-d14-'))
    excel = join(carpeta, 'sintetico.xlsx')
    writeFileSync(excel, libroSintetico())
  })
  afterAll(() => rmSync(carpeta, { recursive: true, force: true }))

  const correr = (...args: string[]) => spawnSync(process.execPath, [guion, ...args], { encoding: 'utf8' })
  const nuevaSalida = () => {
    const dir = join(carpeta, `s${++n}`)
    mkdirSync(dir)
    return dir
  }
  /** Genera la plantilla y la devuelve ya leída, con la ruta del archivo. */
  function plantilla() {
    const salida = nuevaSalida()
    expect(correr('plantilla-d14', '--excel', excel, '--salida', salida).status).toBe(0)
    const ruta = join(salida, 'revision-d14.csv')
    return { salida, ruta, filas: leerCsv(readFileSync(ruta, 'utf8')) }
  }
  const escribirFilas = (ruta: string, filas: string[][]) => writeFileSync(ruta, escribirCsv(filas[0]!, filas.slice(1)))
  const col = (filas: string[][], nombre: string) => filas[0]!.indexOf(nombre)

  it('--d14-todos con un valor distinto de aprobado o rechazado es error de uso', () => {
    const r = correr('generar', '--excel', excel, '--d14-todos', 'quizas', '--salida', nuevaSalida())
    expect(r.status).toBe(2)
    expect(r.stderr).toContain('aprobado')
  })

  it('--d14-todos rechazado carga el motivo fijo en el SQL y en la bitácora', () => {
    const salida = nuevaSalida()
    expect(correr('generar', '--excel', excel, '--d14-todos', 'rechazado', '--salida', salida).status).toBe(0)
    const carga = readdirSync(salida).find((f) => f.startsWith('carga-'))!
    expect(readFileSync(join(salida, carga), 'utf8')).toContain('Decisión en bloque (D14)')
  })

  it('un archivo D14 completo con aprobados y un rechazo con motivo genera el SQL', () => {
    const { salida, ruta, filas } = plantilla()
    const d = col(filas, 'decision')
    const m = col(filas, 'motivo')
    filas.slice(1).forEach((f, i) => {
      f[d] = i === 0 ? 'rechazado' : 'aprobado'
      if (i === 0) f[m] = 'Duplicado de otra compra'
    })
    escribirFilas(ruta, filas)
    const r = correr('generar', '--excel', excel, '--salida', salida)
    expect(r.status).toBe(0)
    const carga = readdirSync(salida).find((f) => f.startsWith('carga-'))!
    expect(readFileSync(join(salida, carga), 'utf8')).toContain('Duplicado de otra compra')
  })

  it('falta una decisión: falla y nombra la fila del Excel', () => {
    const { salida, ruta, filas } = plantilla()
    const d = col(filas, 'decision')
    filas.slice(1).forEach((f, i) => (f[d] = i === 0 ? '' : 'aprobado'))
    escribirFilas(ruta, filas)
    const faltante = filas[1]![col(filas, 'fila')]!
    const r = correr('generar', '--excel', excel, '--salida', salida)
    expect(r.status).toBe(1)
    expect(r.stderr).toContain(faltante)
    expect(readdirSync(salida).some((f) => f.endsWith('.sql'))).toBe(false)
  })

  it('el monto del CSV no coincide con el Excel: error de identidad y no genera SQL', () => {
    const { salida, ruta, filas } = plantilla()
    const d = col(filas, 'decision')
    filas.slice(1).forEach((f) => (f[d] = 'aprobado'))
    filas[1]![col(filas, 'monto')] = '999999.99'
    escribirFilas(ruta, filas)
    const r = correr('generar', '--excel', excel, '--salida', salida)
    expect(r.status).toBe(1)
    expect(`${r.stdout}${r.stderr}`).toMatch(/E-D14|monto|identidad|no coincide/i)
    expect(readdirSync(salida).some((f) => f.endsWith('.sql'))).toBe(false)
  })

  it('un rechazo con motivo de menos de 5 caracteres bloquea', () => {
    const { salida, ruta, filas } = plantilla()
    const d = col(filas, 'decision')
    const m = col(filas, 'motivo')
    filas.slice(1).forEach((f, i) => {
      f[d] = i === 0 ? 'rechazado' : 'aprobado'
      if (i === 0) f[m] = 'no'
    })
    escribirFilas(ruta, filas)
    const r = correr('generar', '--excel', excel, '--salida', salida)
    expect(r.status).toBe(1)
    expect(readdirSync(salida).some((f) => f.endsWith('.sql'))).toBe(false)
  })

  it('validar escribe el informe en markdown y JSON con las reglas D29, D31 y D32 y sin datos fuera de la salida', () => {
    const salida = nuevaSalida()
    const r = correr('validar', '--excel', excel, '--d14-todos', 'aprobado', '--salida', salida)
    expect(r.status).toBe(0)
    const md = readFileSync(join(salida, 'informe-validacion.md'), 'utf8')
    expect(md).toContain('SIN ERRORES')
    expect(md).toContain('D29: «IN:NSu:LA» se carga como IN:NU:LA')
    expect(md).toContain('D31: clientes unificados')
    expect(md).toContain('D32: egresos sin proveedor')
    expect(md).toContain('D34')
    const json = JSON.parse(readFileSync(join(salida, 'informe-validacion.json'), 'utf8')) as { resultado: string; errores: unknown[] }
    expect(json.resultado).toBe('sin_errores')
    expect(json.errores).toEqual([])
    expect(existsSync(join(salida, 'carga.sql'))).toBe(false)
  })

  it('validar informa la sección de proveedores en markdown y en JSON', () => {
    const salida = nuevaSalida()
    const r = correr('validar', '--excel', excel, '--d14-todos', 'aprobado', '--salida', salida)
    expect(r.status).toBe(0)
    const md = readFileSync(join(salida, 'informe-validacion.md'), 'utf8')
    expect(md).toContain('## Proveedores que se crearán (HU-06.4)')
    expect(md).toMatch(/Proveedores distintos al normalizar: 11 \(los desactivados al crear: 1\)/)
    expect(md).toContain('W-PRV-RESUMEN')
    const json = JSON.parse(readFileSync(join(salida, 'informe-validacion.json'), 'utf8')) as { proveedores: { total: number; largos: number; parecidos: unknown[] } }
    expect(json.proveedores.total).toBe(11)
    expect(json.proveedores.largos).toBe(0)
    expect(Array.isArray(json.proveedores.parecidos)).toBe(true)
  })

  it('validar sin D14 termina con error y el informe lo declara', () => {
    const salida = nuevaSalida()
    const r = correr('validar', '--excel', excel, '--salida', salida)
    expect(r.status).toBe(1)
    expect(readFileSync(join(salida, 'informe-validacion.md'), 'utf8')).toMatch(/ERROR\(ES\) BLOQUEANTE\(S\)/)
  })
})
