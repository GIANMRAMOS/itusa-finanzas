/**
 * Reportes: descarga de CSV (CP-08.5.2, HU-08.5 Esc. 2). Lo exportado es lo que se ve: mismos títulos, encabezados,
 * filas (todas las páginas) y pie, con los montos como número sin formato.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import {
  abrirReportes,
  datosDeReportes,
  desmontar,
  esperarPestana,
  simularDescarga,
  SERVICIOS,
} from '@/__tests__/apoyo/montarReportes'
import { avisoActual, clic } from '@/__tests__/apoyo/interaccion'
import { reiniciarSupabaseFalso, responderTablaPaginada } from '@/__tests__/apoyo/supabaseFalso'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

let descarga: ReturnType<typeof simularDescarga>

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeReportes()
  descarga = simularDescarga()
})
afterEach(() => {
  descarga.restaurar()
  desmontar()
})

/** Separa el CSV en bloques (separados por una línea vacía), filas y celdas; respeta comillas y "". */
function parsearCsv(texto: string): string[][][] {
  const bloques: string[][][] = [[]]
  let fila: string[] = []
  let celda = ''
  let entreComillas = false
  const cerrarFila = (): void => {
    fila.push(celda)
    celda = ''
    const vacia = fila.length === 1 && fila[0] === ''
    if (vacia) bloques.push([])
    else bloques[bloques.length - 1]!.push(fila)
    fila = []
  }
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]!
    if (entreComillas) {
      if (c === '"' && texto[i + 1] === '"') {
        celda += '"'
        i++
      } else if (c === '"') entreComillas = false
      else celda += c
    } else if (c === '"') entreComillas = true
    else if (c === ',') {
      fila.push(celda)
      celda = ''
    } else if (c === '\r' && texto[i + 1] === '\n') {
      cerrarFila()
      i++
    } else celda += c
  }
  return bloques.filter((b) => b.length > 0)
}

/** Texto de pantalla → valor comparable: '$1,850.00' y '1850' dan el mismo número; lo demás se compara como texto. */
function normalizar(texto: string): string | number {
  const limpio = texto.trim()
  const numero = limpio.replace(/[$,]/g, '')
  return /^-?\d+(\.\d+)?$/.test(numero) ? Number(numero) : limpio
}

const PESTANAS = [
  ['resumen', 4],
  ['servicio', 2],
  ['contratos', 1],
  ['productividad', 2],
] as const

describe('Descargar CSV', () => {
  it.each(PESTANAS)('en %s genera reporte_<pestaña>_2026-01_2026-12.csv con BOM y avisa', async (pestana) => {
    await abrirReportes(`/reportes/${pestana}`, ['gerencia'])
    await clic('Descargar CSV')
    const [archivo, ...otras] = await descarga.descargas()
    expect(otras).toHaveLength(0)
    expect(archivo!.nombre).toBe(`reporte_${pestana}_2026-01_2026-12.csv`)
    expect(archivo!.conBom).toBe(true)
    expect(archivo!.texto.endsWith('\r\n')).toBe(true)
    expect(avisoActual()).toBe(`CSV generado: reporte_${pestana}_2026-01_2026-12.csv`)
  })

  it.each(PESTANAS)('en %s cada bloque tiene el mismo título, encabezados, filas y pie que la pantalla', async (pestana, nTablas) => {
    const { w } = await abrirReportes(`/reportes/${pestana}`, ['gerencia'])
    await clic('Descargar CSV')
    const bloques = parsearCsv((await descarga.descargas())[0]!.texto)
    const secciones = w.findAll('section[id^="rep-"]').filter((s) => s.find('table').exists())
    expect(bloques).toHaveLength(nTablas)
    expect(secciones).toHaveLength(nTablas)
    secciones.forEach((seccion, i) => {
      const [titulo, encabezados, ...resto] = bloques[i]!
      expect(titulo![0]).toBe(seccion.find('h2').text())
      expect(encabezados).toEqual(seccion.findAll('thead th').map((th) => th.text()))
      const enPantalla = seccion.findAll('tbody tr').map((tr) => tr.findAll('td').map((td) => normalizar(td.text())))
      const pie = seccion.findAll('tfoot td').map((td) => normalizar(td.text()))
      const csvFilas = resto.map((f) => f.map(normalizar))
      expect(csvFilas.slice(0, enPantalla.length)).toEqual(enPantalla)
      expect(csvFilas.slice(enPantalla.length)).toEqual(pie.length ? [pie] : [])
    })
  })

  it('un cliente con coma y comillas va entre comillas con "" y se lee igual', async () => {
    await abrirReportes('/reportes/productividad', ['gerencia'])
    await clic('Descargar CSV')
    const texto = (await descarga.descargas())[0]!.texto
    expect(texto).toContain('"Smith, Jones & ""Co"""')
    const filaCliente = parsearCsv(texto)[1]!.find((f) => f[0]?.startsWith('Smith'))
    expect(filaCliente![0]).toBe('Smith, Jones & "Co"')
  })

  it('los montos salen como número sin formato y los porcentajes como en pantalla', async () => {
    await abrirReportes('/reportes/servicio', ['gerencia'])
    await clic('Descargar CSV')
    const bloque = parsearCsv((await descarga.descargas())[0]!.texto)[0]!
    expect(bloque[2]).toEqual(['BI:OS:LA', 'Soporte a demanda', '2500', '200', '0', '2300', '92.0%', '20', '125'])
  })

  it('el estado de resultados exporta "= …" con un espacio delante para que Excel no lo tome como fórmula', async () => {
    await abrirReportes('/reportes/resumen', ['gerencia'])
    await clic('Descargar CSV')
    const texto = (await descarga.descargas())[0]!.texto
    expect(texto).toContain('" = Utilidad bruta",7000,70.0%')
    expect(texto).toContain('Control: egresos sin naturaleza (debe ser $0),0,Cuadra')
  })

  it('una tabla paginada (más de 40 códigos) exporta todas las filas aunque la pantalla muestre una página', async () => {
    const extra = Array.from({ length: 45 }, (_, i) => ({
      ...SERVICIOS[0]!, servicio_codigo: `XX:C${String(i).padStart(2, '0')}:LA`, servicio_nombre: `Servicio ${i}`, linea: 'MI', ingresos: 0, mano_obra: 0, costo_directo: 0,
    }))
    responderTablaPaginada('v_reporte_servicios_mes', [[...SERVICIOS, ...extra]])
    const { w } = await abrirReportes('/reportes/servicio', ['gerencia'])
    expect(w.findAll('#rep-por-codigo tbody tr')).toHaveLength(40)
    await clic('Descargar CSV')
    const bloque = parsearCsv((await descarga.descargas())[0]!.texto)[0]!
    // Título, encabezados, 49 códigos (4 + 45) y el pie.
    expect(bloque).toHaveLength(2 + 49 + 1)
  })

  it('el archivo trae un solo BOM y los montos grandes no llevan separador de miles ni símbolo', async () => {
    await abrirReportes('/reportes/productividad', ['gerencia'])
    await clic('Descargar CSV')
    const { texto, conBom } = (await descarga.descargas())[0]!
    expect(conBom).toBe(true)
    expect(texto.startsWith('\uFEFF')).toBe(false)
    expect(texto.includes('\uFEFF')).toBe(false)
    const cliente = parsearCsv(texto)[1]!.find((f) => f[0] === 'Brickell Dental Group')!
    expect(cliente).toContain('8000')
    expect(cliente.some((c) => /[$]|\d,\d{3}/.test(c))).toBe(false)
  })

  it('un rango corto exporta el nombre y los datos de ese rango, no los del año', async () => {
    const { w } = await abrirReportes('/reportes/contratos', ['gerencia'])
    await w.findAll('.itu-filters select')[2]!.setValue('09')
    await flushPromises()
    await esperarPestana()
    await clic('Descargar CSV')
    const archivo = (await descarga.descargas())[0]!
    expect(archivo.nombre).toBe('reporte_contratos_2026-01_2026-09.csv')
    // Oct 2026 queda fuera: sin horas invertidas y con 10 h × 9 meses incluidas.
    expect(parsearCsv(archivo.texto)[0]![2]).toContain('90')
  })

  it('mientras carga el botón está deshabilitado', async () => {
    const { w } = await abrirReportes('/reportes', ['gerencia'])
    await w.findAll('.itu-filters select')[2]!.setValue('06')
    const boton = w.findAll('button').find((b) => b.text() === 'Descargar CSV')!
    expect(boton.attributes('disabled')).toBeDefined()
    await flushPromises()
    await esperarPestana()
    expect(boton.attributes('disabled')).toBeUndefined()
  })
})
