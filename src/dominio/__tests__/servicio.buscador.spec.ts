/** Buscador de servicio: cascada Línea → Tipo → Unidad (dominio puro). */
import { describe, expect, it } from 'vitest'
import {
  cambiarFiltroServicio,
  filtroServicioVacio,
  opcionesBuscadorServicio,
  type ServicioBuscable,
} from '../servicio'

const s = (codigo: string, unidad: string, precio_ref: number | null = 100): ServicioBuscable => ({
  codigo,
  nombre: `Nombre ${codigo}`,
  linea: codigo.slice(0, 2),
  tipo: codigo.slice(-2),
  unidad,
  precio_ref,
})

const SERVICIOS = [
  s('NC:PT:LA', 'Punto', null),
  s('MI:MS:LA', 'Mes', 1850),
  s('BI:PC:HW', 'Unidad'),
  s('MI:LC:LI', 'Licencia'),
  s('BI:PC:LA', 'Hora', 95),
  s('MI:HD:LA', 'Hora'),
]
const valores = (o: { valor: string }[]) => o.map((x) => x.valor)
const codigos = (r: ServicioBuscable[]) => r.map((x) => x.codigo)

describe('opcionesBuscadorServicio', () => {
  it('sin filtro ofrece solo las líneas presentes, en el orden de LINEAS, con su nombre', () => {
    const { lineas, resultados } = opcionesBuscadorServicio(SERVICIOS, filtroServicioVacio())
    expect(valores(lineas)).toEqual(['', 'MI', 'BI', 'NC'])
    expect(lineas[0]!.texto).toBe('Todas las líneas')
    expect(lineas[1]!.texto).toBe('MI · Managed IT Services for Business')
    expect(resultados).toHaveLength(6)
  })

  it('con línea MI, tipos acota a LA y LI (sin HW), unidades a las de MI y resultados ordenados por código', () => {
    const o = opcionesBuscadorServicio(SERVICIOS, { linea: 'MI', tipo: '', unidad: '' })
    expect(valores(o.tipos)).toEqual(['', 'LA', 'LI'])
    expect(valores(o.unidades)).toEqual(['', 'Hora', 'Mes', 'Licencia'])
    expect(codigos(o.resultados)).toEqual(['MI:HD:LA', 'MI:LC:LI', 'MI:MS:LA'])
  })

  it('con MI + LA las unidades siguen el orden de UNIDADES y con Mes queda un solo resultado', () => {
    expect(valores(opcionesBuscadorServicio(SERVICIOS, { linea: 'MI', tipo: 'LA', unidad: '' }).unidades)).toEqual([
      '',
      'Hora',
      'Mes',
    ])
    const o = opcionesBuscadorServicio(SERVICIOS, { linea: 'MI', tipo: 'LA', unidad: 'Mes' })
    expect(codigos(o.resultados)).toEqual(['MI:MS:LA'])
  })

  it('los textos de tipo llevan el nombre del tipo', () => {
    const { tipos } = opcionesBuscadorServicio(SERVICIOS, filtroServicioVacio())
    expect(tipos[0]!.texto).toBe('Todos los tipos')
    expect(tipos.find((t) => t.valor === 'LA')!.texto).toBe('LA · Mano de obra')
  })

  it('con tipo sin línea filtra por tipo en todas las líneas', () => {
    const o = opcionesBuscadorServicio(SERVICIOS, { linea: '', tipo: 'LA', unidad: '' })
    expect(codigos(o.resultados)).toEqual(['BI:PC:LA', 'MI:HD:LA', 'MI:MS:LA', 'NC:PT:LA'])
  })

  it('lista vacía: solo las opciones «Todas…» y sin resultados', () => {
    const o = opcionesBuscadorServicio([], filtroServicioVacio())
    expect(o.lineas).toEqual([{ valor: '', texto: 'Todas las líneas' }])
    expect(o.tipos).toEqual([{ valor: '', texto: 'Todos los tipos' }])
    expect(o.unidades).toEqual([{ valor: '', texto: 'Todas las unidades' }])
    expect(o.resultados).toEqual([])
  })

  it('una combinación inexistente devuelve resultados vacíos sin lanzar', () => {
    const o = opcionesBuscadorServicio(SERVICIOS, { linea: 'NC', tipo: 'HW', unidad: '' })
    expect(o.resultados).toEqual([])
    expect(valores(o.unidades)).toEqual([''])
  })

  it('una línea desconocida va al final con su código como texto', () => {
    const { lineas } = opcionesBuscadorServicio([...SERVICIOS, s('ZZ:AA:LA', 'Hora')], filtroServicioVacio())
    expect(valores(lineas)).toEqual(['', 'MI', 'BI', 'NC', 'ZZ'])
    expect(lineas[lineas.length - 1]).toEqual({ valor: 'ZZ', texto: 'ZZ' })
  })

  it('la unidad vacía no genera opción y una unidad desconocida va después de las conocidas', () => {
    const { unidades } = opcionesBuscadorServicio(
      [s('MI:AA:LA', ''), s('MI:BB:LA', 'Paquete'), s('MI:CC:LA', 'Mes'), s('MI:DD:LA', 'Bolsa')],
      filtroServicioVacio(),
    )
    expect(valores(unidades)).toEqual(['', 'Mes', 'Bolsa', 'Paquete'])
  })

  it('no muta la lista de entrada al ordenar', () => {
    const copia = SERVICIOS.map((x) => x.codigo)
    opcionesBuscadorServicio(SERVICIOS, filtroServicioVacio())
    expect(SERVICIOS.map((x) => x.codigo)).toEqual(copia)
  })
})

describe('cambiarFiltroServicio', () => {
  const base = { linea: 'MI', tipo: 'LA', unidad: 'Mes' }

  it('cambiar la línea reinicia tipo y unidad', () => {
    expect(cambiarFiltroServicio(base, 'linea', 'BI')).toEqual({ linea: 'BI', tipo: '', unidad: '' })
  })
  it('cambiar el tipo reinicia solo la unidad', () => {
    expect(cambiarFiltroServicio(base, 'tipo', 'LI')).toEqual({ linea: 'MI', tipo: 'LI', unidad: '' })
  })
  it('cambiar la unidad no toca los demás', () => {
    expect(cambiarFiltroServicio(base, 'unidad', 'Hora')).toEqual({ linea: 'MI', tipo: 'LA', unidad: 'Hora' })
  })
  it('no muta el filtro de entrada y devuelve un objeto nuevo', () => {
    const copia = { ...base }
    const r = cambiarFiltroServicio(base, 'linea', 'BI')
    expect(base).toEqual(copia)
    expect(r).not.toBe(base)
  })
  it('filtroServicioVacio devuelve todo en blanco y una instancia nueva cada vez', () => {
    expect(filtroServicioVacio()).toEqual({ linea: '', tipo: '', unidad: '' })
    expect(filtroServicioVacio()).not.toBe(filtroServicioVacio())
  })
})
