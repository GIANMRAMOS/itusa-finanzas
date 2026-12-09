import { afterEach, describe, expect, it } from 'vitest'
import { DOMWrapper, mount, type VueWrapper } from '@vue/test-utils'
import type { ServicioBuscable } from '@/dominio/servicio'
import BuscadorServicio from '../BuscadorServicio.vue'

const SERVICIOS: ServicioBuscable[] = [
  { codigo: 'MI:HD:LA', nombre: 'Mesa de ayuda', linea: 'MI', tipo: 'LA', unidad: 'Hora', precio_ref: 90 },
  { codigo: 'MI:MS:LA', nombre: 'Servicio administrado', linea: 'MI', tipo: 'LA', unidad: 'Mes', precio_ref: 1850 },
  { codigo: 'MI:LC:LI', nombre: 'Licencia M365', linea: 'MI', tipo: 'LI', unidad: 'Licencia', precio_ref: 12 },
  { codigo: 'BI:PC:LA', nombre: 'Soporte de PC', linea: 'BI', tipo: 'LA', unidad: 'Hora', precio_ref: 95 },
  { codigo: 'BI:PC:HW', nombre: 'Equipo', linea: 'BI', tipo: 'HW', unidad: 'Unidad', precio_ref: 600 },
  { codigo: 'NC:PT:LA', nombre: 'Punto de red', linea: 'NC', tipo: 'LA', unidad: 'Punto', precio_ref: null },
]

let w: VueWrapper | null = null
afterEach(() => {
  w?.unmount()
  w = null
  document.body.innerHTML = ''
  document.body.style.overflow = ''
})

function montar(servicios: ServicioBuscable[] = SERVICIOS, props: Record<string, unknown> = {}) {
  document.body.innerHTML = '<div id="paneles"></div>'
  w = mount(BuscadorServicio, { props: { servicios, ...props }, attachTo: document.body })
  return w
}
const sel = (id: string) => document.body.querySelector<HTMLSelectElement>(`#${id}`)!
const elegirCombo = async (id: string, valor: string) => {
  await new DOMWrapper(sel(id)).setValue(valor)
}
const valoresCombo = (id: string) => Array.from(sel(id).options).map((o) => o.value)
const filas = () => Array.from(document.body.querySelectorAll('tbody tr'))
const botonesElegir = () => Array.from(document.body.querySelectorAll<HTMLButtonElement>('button')).filter((b) => b.textContent?.trim() === 'Elegir')
const conteo = () => document.body.querySelector('[role=status]')!.textContent?.trim()

describe('BuscadorServicio', () => {
  it('sin filtros lista todos los servicios y muestra el conteo', () => {
    montar()
    expect(botonesElegir()).toHaveLength(6)
    expect(conteo()).toBe('6 servicios')
    expect(document.body.querySelector('h2')!.textContent).toBe('Buscar servicio')
  })

  it('Línea MI + Tipo LA + Unidad Mes deja solo MI:MS:LA y «Elegir» emite su código', async () => {
    const wrap = montar()
    await elegirCombo('bsv-linea', 'MI')
    await elegirCombo('bsv-tipo', 'LA')
    await elegirCombo('bsv-unidad', 'Mes')
    expect(filas()).toHaveLength(1)
    expect(filas()[0]!.textContent).toContain('MI:MS:LA')
    expect(conteo()).toBe('1 servicio')
    botonesElegir()[0]!.click()
    await wrap.vm.$nextTick()
    expect(wrap.emitted('elegir')).toEqual([['MI:MS:LA']])
  })

  it('cascada en la UI: con línea MI el tipo no ofrece HW; cambiar a BI reinicia tipo y unidad', async () => {
    montar()
    await elegirCombo('bsv-linea', 'MI')
    expect(valoresCombo('bsv-tipo')).toEqual(['', 'LA', 'LI'])
    await elegirCombo('bsv-tipo', 'LA')
    await elegirCombo('bsv-unidad', 'Mes')
    await elegirCombo('bsv-linea', 'BI')
    expect(sel('bsv-tipo').value).toBe('')
    expect(sel('bsv-unidad').value).toBe('')
    expect(valoresCombo('bsv-tipo')).toEqual(['', 'LA', 'HW'])
    expect(conteo()).toBe('2 servicios')
  })

  it('un solo resultado no se auto-elige ni se cierra', async () => {
    const wrap = montar()
    await elegirCombo('bsv-linea', 'NC')
    expect(botonesElegir()).toHaveLength(1)
    expect(wrap.emitted('elegir')).toBeUndefined()
    expect(wrap.emitted('cerrar')).toBeUndefined()
  })

  it('sin resultados muestra «Sin servicios»', () => {
    montar([])
    expect(document.body.textContent).toContain('Sin servicios')
    expect(document.body.textContent).toContain('Cambia la línea, el tipo o la unidad.')
    expect(botonesElegir()).toHaveLength(0)
    expect(conteo()).toBe('0 servicios')
  })

  it('precio null se muestra como «—» y los demás con formato de moneda', async () => {
    montar()
    await elegirCombo('bsv-linea', 'NC')
    expect(filas()[0]!.textContent).toContain('—')
    await elegirCombo('bsv-linea', 'MI')
    expect(document.body.textContent).toContain('$1,850.00')
  })

  it('el botón Elegir tiene un aria-label con código y nombre', async () => {
    montar()
    await elegirCombo('bsv-linea', 'MI')
    await elegirCombo('bsv-unidad', 'Mes')
    expect(botonesElegir()[0]!.getAttribute('aria-label')).toBe('Elegir MI:MS:LA · Servicio administrado')
  })

  it('la X reenvía cerrar y el contexto se muestra como kicker', async () => {
    const wrap = montar(SERVICIOS, { contexto: 'Línea 3' })
    expect(document.body.querySelector('.itu-kicker')!.textContent).toBe('Línea 3')
    document.body.querySelector<HTMLButtonElement>('button[aria-label="Cerrar"]')!.click()
    await wrap.vm.$nextTick()
    expect(wrap.emitted('cerrar')).toHaveLength(1)
  })
})
