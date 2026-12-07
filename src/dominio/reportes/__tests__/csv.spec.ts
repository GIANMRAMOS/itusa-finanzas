import { describe, expect, it } from 'vitest'
import { celdaCsv, reporteACsv, tablaACsv } from '../csv'
import { armarPie, celdaMoneda, celdaTexto, colMoneda, colPct, colTexto, type TablaReporte } from '../tabla'

interface Fila {
  nombre: string
  monto: number
  base: number
}

function tabla(nombres: string[] = ['Alfa', 'Beta']): TablaReporte<Fila> {
  return {
    id: 't',
    titulo: 'Tabla de prueba',
    columnas: [
      colTexto('nombre', 'Nombre', (f) => f.nombre),
      colMoneda('monto', 'Monto', (f) => f.monto),
      colPct('pct', '% base', (f) => f.monto, (f) => f.base),
    ],
    filas: nombres.map((nombre, i) => ({ nombre, monto: 1234.5 + i, base: 2469 })),
    clave: (f) => f.nombre,
    pie: armarPie([celdaTexto('Total'), celdaMoneda(2470), celdaTexto('—')]),
    tamanoPagina: 1,
    vacio: { titulo: 'Vacío' },
  }
}

describe('celdaCsv', () => {
  it('números sin formato, con punto decimal', () => {
    expect(celdaCsv(1234.5)).toBe('1234.5')
    expect(celdaCsv(-30)).toBe('-30')
    expect(celdaCsv(0.1 + 0.2)).toBe('0.3')
  })

  it('texto simple sin comillas; vacío para nulo', () => {
    expect(celdaCsv('50.0%')).toBe('50.0%')
    expect(celdaCsv('—')).toBe('—')
    expect(celdaCsv(null)).toBe('')
  })

  it('escapa coma, comilla, salto de línea y espacios al borde', () => {
    expect(celdaCsv('Smith, Jones & "Co"')).toBe('"Smith, Jones & ""Co"""')
    expect(celdaCsv('a\nb')).toBe('"a\nb"')
    expect(celdaCsv(' margen ')).toBe('" margen "')
  })

  it('evita que Excel tome el texto como fórmula', () => {
    expect(celdaCsv('= Utilidad bruta')).toBe('" = Utilidad bruta"')
    expect(celdaCsv('+ Planilla')).toBe('" + Planilla"')
    expect(celdaCsv('− Costos directos')).toBe('− Costos directos')
  })
})

describe('tablaACsv (CP-08.5.2)', () => {
  it('título, encabezados, todas las filas (aunque la tabla pagine) y pie', () => {
    const lineas = tablaACsv(tabla()).split('\r\n')
    expect(lineas).toEqual(['Tabla de prueba', 'Nombre,Monto,% base', 'Alfa,1234.5,50.0%', 'Beta,1235.5,50.0%', 'Total,2470,—'])
  })

  it('usa el texto de pantalla cuando la columna no define csv', () => {
    const t = tabla(['Gamma'])
    expect(tablaACsv(t).split('\r\n')[2]).toBe('Gamma,1234.5,50.0%')
  })

  it('escapa un nombre con comas y comillas', () => {
    expect(tablaACsv(tabla(['Smith, Jones & "Co"'])).split('\r\n')[2]).toBe('"Smith, Jones & ""Co""",1234.5,50.0%')
  })

  it('sin pie no agrega línea de total', () => {
    const t = tabla()
    delete t.pie
    expect(tablaACsv(t).split('\r\n')).toHaveLength(4)
  })
})

describe('reporteACsv', () => {
  it('separa los bloques con una línea vacía y termina en CRLF, sin BOM', () => {
    const csv = reporteACsv([tabla(['Alfa']), tabla(['Beta'])])
    const bloques = csv.split('\r\n\r\n')
    expect(bloques).toHaveLength(2)
    expect(bloques[0]!.startsWith('Tabla de prueba\r\nNombre')).toBe(true)
    expect(csv.endsWith('\r\n')).toBe(true)
    expect(csv.charCodeAt(0)).not.toBe(0xfeff)
  })
})
