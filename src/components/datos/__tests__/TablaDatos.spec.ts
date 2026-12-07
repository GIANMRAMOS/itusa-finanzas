import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import TablaDatos from '../TablaDatos.vue'
import type { Columna } from '../tipos'

interface Fila {
  id: number
  nombre: string
  monto: number
  tipo: string
}

const filas: Fila[] = [
  { id: 1, nombre: 'Beta', monto: 200, tipo: 'a' },
  { id: 2, nombre: 'Álamo', monto: 1000, tipo: 'b' },
  { id: 3, nombre: 'Cedro', monto: 50, tipo: 'c' },
]
const columnas: Columna<Fila>[] = [
  { clave: 'nombre', etiqueta: 'Nombre', valor: (f) => f.nombre },
  { clave: 'monto', etiqueta: 'Monto', numerica: true, valor: (f) => `$${f.monto}`, orden: (f) => f.monto },
  { clave: 'tipo', etiqueta: 'Tipo', valor: (f) => f.tipo },
]

const montar = (props: Record<string, unknown> = {}, opciones: Record<string, unknown> = {}) =>
  mount(TablaDatos<Fila>, {
    props: { columnas, filas, claveFila: (f: Fila) => f.id, ...props },
    ...opciones,
  } as never)

const nombres = (w: ReturnType<typeof montar>) => w.findAll('tbody tr td:first-child .ct, tbody tr td:first-child .app-lnk').map((e) => e.text())

describe('TablaDatos: estructura', () => {
  it('renderiza encabezados, filas y data-label para el modo tarjetas', () => {
    const w = montar()
    expect(w.findAll('thead th').map((t) => t.text())).toEqual(['Nombre', 'Monto', 'Tipo'])
    expect(w.findAll('tbody tr')).toHaveLength(3)
    expect(w.find('table').classes()).toContain('app-cards')
    expect(w.find('tbody td').attributes('data-label')).toBe('Nombre')
  })

  it('las columnas numéricas llevan la clase num', () => {
    expect(w0().find('tbody td:nth-child(2)').classes()).toContain('num')
  })

  it('con clase "kv" no usa el modo tarjetas ni el selector "Ordenar por"', () => {
    const w = montar({ clase: 'kv' })
    expect(w.find('table').classes()).not.toContain('app-cards')
    expect(w.find('.app-msort').exists()).toBe(false)
  })
})
const w0 = () => montar()

describe('TablaDatos: orden', () => {
  it('clic en el encabezado ordena ascendente, otro clic descendente, con aria-sort y flecha', async () => {
    const w = montar()
    const boton = w.findAll('thead .app-th')[0]!
    await boton.trigger('click')
    expect(nombres(w)).toEqual(['Álamo', 'Beta', 'Cedro'])
    expect(w.findAll('thead th')[0]?.attributes('aria-sort')).toBe('ascending')
    expect(boton.find('.arr').text()).toBe('↑')
    await boton.trigger('click')
    expect(nombres(w)).toEqual(['Cedro', 'Beta', 'Álamo'])
    expect(w.findAll('thead th')[0]?.attributes('aria-sort')).toBe('descending')
    expect(boton.find('.arr').text()).toBe('↓')
  })

  it('las columnas numéricas ordenan por el valor de orden(), no por el texto', async () => {
    const w = montar()
    await w.findAll('thead .app-th')[1]!.trigger('click')
    expect(nombres(w)).toEqual(['Cedro', 'Beta', 'Álamo'])
  })

  it('el selector "Ordenar por" comparte el estado con el encabezado', async () => {
    const w = montar()
    expect(w.find('.app-msort').exists()).toBe(true)
    await w.find('.app-msort select').setValue('monto:-1')
    expect(nombres(w)).toEqual(['Álamo', 'Beta', 'Cedro'])
    expect(w.findAll('thead th')[1]?.attributes('aria-sort')).toBe('descending')
    await w.find('.app-msort select').setValue('')
    expect(nombres(w)).toEqual(['Beta', 'Álamo', 'Cedro'])
    expect(w.findAll('thead th')[1]?.attributes('aria-sort')).toBeUndefined()
    // Y al revés: un clic en el encabezado se refleja en el selector.
    await w.findAll('thead .app-th')[0]!.trigger('click')
    expect((w.find('.app-msort select').element as HTMLSelectElement).value).toBe('nombre:1')
  })

  it('el selector no aparece con una sola fila', () => {
    expect(montar({ filas: [filas[0]!] }).find('.app-msort').exists()).toBe(false)
  })

  it('sinOrden quita botones de encabezado y selector', () => {
    const w = montar({ sinOrden: true })
    expect(w.findAll('.app-th')).toHaveLength(0)
    expect(w.find('.app-msort').exists()).toBe(false)
  })

  it('una columna con sinOrden no es ordenable', () => {
    const w = montar({ columnas: [{ ...columnas[0]!, sinOrden: true }, columnas[1]!] })
    expect(w.findAll('.app-th')).toHaveLength(1)
  })
})

describe('TablaDatos: fila clicable', () => {
  it('clic en la fila emite abrir con la fila', async () => {
    const w = montar()
    await w.findAll('tbody tr')[1]!.trigger('click')
    expect(w.emitted('abrir')).toEqual([[filas[1]]])
  })

  it('la primera celda es un botón .app-lnk que emite abrir una sola vez (Enter/clic accesible)', async () => {
    const w = montar()
    const enlace = w.find('tbody tr .app-lnk')
    expect(enlace.element.tagName).toBe('BUTTON')
    await enlace.trigger('click')
    expect(w.emitted('abrir')).toHaveLength(1)
    expect(w.emitted('abrir')?.[0]).toEqual([filas[0]])
  })

  it('con filasAbribles=false no hay enlace, ni clase click, ni emite abrir', async () => {
    const w = montar({ filasAbribles: false })
    expect(w.find('.app-lnk').exists()).toBe(false)
    expect(w.find('tbody tr').classes()).not.toContain('click')
    await w.find('tbody tr').trigger('click')
    expect(w.emitted('abrir')).toBeUndefined()
  })

  it('una celda con ranura propia no se vuelve enlace; el enlace pasa a la siguiente columna', () => {
    const w = montar({}, { slots: { 'celda-nombre': '<i class="etq">E</i>' } })
    expect(w.find('.etq').exists()).toBe(true)
    expect(w.find('tbody tr td:nth-child(2) .app-lnk').exists()).toBe(true)
  })
})

describe('TablaDatos: paginación, vacío y pie', () => {
  const muchas = Array.from({ length: 30 }, (_, i) => ({ id: i + 1, nombre: `N${String(i + 1).padStart(2, '0')}`, monto: i, tipo: 'x' }))

  it('pagina de a 25 por defecto con "1–25 de 30" y navega', async () => {
    const w = montar({ filas: muchas })
    expect(w.findAll('tbody tr')).toHaveLength(25)
    expect(w.find('.app-pager span').text()).toBe('1–25 de 30')
    const [anterior, siguiente] = w.findAll('.app-pager button')
    expect(anterior?.attributes('disabled')).toBeDefined()
    await siguiente!.trigger('click')
    expect(w.findAll('tbody tr')).toHaveLength(5)
    expect(w.find('.app-pager span').text()).toBe('26–30 de 30')
    expect(w.findAll('.app-pager button')[1]?.attributes('disabled')).toBeDefined()
  })

  it('tamanoPagina=0 no pagina', () => {
    const w = montar({ filas: muchas, tamanoPagina: 0 })
    expect(w.findAll('tbody tr')).toHaveLength(30)
    expect(w.find('.app-pager').exists()).toBe(false)
  })

  it('sin filas muestra el vacío con título y subtítulo', () => {
    const w = montar({ filas: [], vacio: { titulo: 'Sin parecidos', sub: 'Ningún otro cliente se parece a este nombre.' } })
    expect(w.find('.app-emptycell').text()).toContain('Sin parecidos')
    expect(w.find('.app-emptycell').text()).toContain('Ningún otro cliente se parece a este nombre.')
    expect(w.find('tfoot').exists()).toBe(false)
  })

  it('cargando muestra "Cargando…" en lugar del vacío', () => {
    const w = montar({ filas: [], cargando: true })
    expect(w.text()).toContain('Cargando…')
  })

  it('el pie solo aparece con filas', () => {
    const w = montar({ pie: ['Total', '$1,250', ''] })
    expect(w.find('tfoot').text()).toContain('Total')
    expect(w.find('tfoot').text()).toContain('$1,250')
  })

  it('claseFila suma la clase devuelta a cada fila sin perder "click"', () => {
    const w = montar({ claseFila: (f: Fila) => (f.id === 2 ? 'rerr' : '') })
    const trs = w.findAll('tbody tr')
    expect(trs[1]?.classes()).toEqual(expect.arrayContaining(['click', 'rerr']))
    expect(trs[0]?.classes()).toEqual(['click'])
  })

  it('claseFila funciona también con filas no abribles', () => {
    const w = montar({ filasAbribles: false, claseFila: () => 'hl' })
    expect(w.findAll('tbody tr')[0]?.classes()).toEqual(['hl'])
  })

  it('sin claseFila el <tr> conserva solo su clase habitual', () => {
    expect(montar().findAll('tbody tr')[0]?.classes()).toEqual(['click'])
  })
})
