import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import TarjetasPendientes from '../TarjetasPendientes.vue'
import type { TarjetaPendiente } from '../tipos'

const ITEMS: TarjetaPendiente[] = [
  { clave: 'por_aprobar', titulo: 'Egresos por aprobar', conteo: '3', nota: 'Desde $1,000 requieren aprobación', clase: 'crit', etiqueta: 'Afecta el cierre', cta: 'Resolver', destino: { name: 'egresos', query: { chip: 'Por aprobar' } } },
  { clave: 'borradores', titulo: 'Facturas en borrador', conteo: '0', nota: 'Al día', clase: 'ok', etiqueta: 'Al día', cta: 'Ver', destino: { name: 'facturacion' } },
  { clave: 'tecnicos', titulo: 'Técnicos sin costo hora', conteo: '1', nota: 'Faltan horas productivas en Personal', clase: '', etiqueta: null, cta: 'Resolver', destino: { name: 'personal' } },
]

/** Obtiene el elemento n de una lista (falla si no existe, para no usar `!` en cada línea). */
function en<T>(lista: T[], n: number): T {
  const elemento = lista[n]
  if (elemento === undefined) throw new Error(`No existe el elemento ${n}`)
  return elemento
}

function montar() {
  const vacio = { template: '<div />' }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/egresos', name: 'egresos', component: vacio },
      { path: '/facturacion', name: 'facturacion', component: vacio },
      { path: '/personal', name: 'personal', component: vacio },
    ],
  })
  return mount(TarjetasPendientes, { props: { items: ITEMS }, global: { plugins: [router] } })
}

describe('TarjetasPendientes', () => {
  it('dibuja una tarjeta por item con su conteo, título y nota', () => {
    const w = montar()
    const tarjetas = w.findAll('.app-pcard')
    expect(tarjetas).toHaveLength(3)
    expect(en(tarjetas, 0).find('.app-pcard__n').text()).toBe('3')
    expect(en(tarjetas, 0).find('.app-pcard__l').text()).toBe('Egresos por aprobar')
    expect(en(tarjetas, 0).find('.app-pcard__note').text()).toBe('Desde $1,000 requieren aprobación')
  })

  it('aplica la clase de la tarjeta (crit y ok) y ninguna si está vacía', () => {
    const tarjetas = montar().findAll('.app-pcard')
    expect(en(tarjetas, 0).classes()).toContain('crit')
    expect(en(tarjetas, 1).classes()).toContain('ok')
    expect(en(tarjetas, 2).classes()).not.toContain('crit')
    expect(en(tarjetas, 2).classes()).not.toContain('ok')
  })

  it('muestra la etiqueta solo si existe, y "Afecta el cierre" en amarillo', () => {
    const tarjetas = montar().findAll('.app-pcard')
    expect(en(tarjetas, 0).find('.itu-tag').text()).toBe('Afecta el cierre')
    expect(en(tarjetas, 0).find('.itu-tag').classes()).toContain('itu-tag--warning')
    expect(en(tarjetas, 1).find('.itu-tag').text()).toBe('Al día')
    expect(en(tarjetas, 2).find('.itu-tag').exists()).toBe(false)
  })

  it('el enlace usa el cta, el aria-label con el título y el destino con su chip', () => {
    const enlaces = montar().findAll('a.itu-btn')
    expect(en(enlaces, 0).text()).toBe('Resolver')
    expect(en(enlaces, 0).attributes('aria-label')).toBe('Resolver: Egresos por aprobar')
    expect(en(enlaces, 0).attributes('href')).toBe('/egresos?chip=Por+aprobar')
    expect(en(enlaces, 1).attributes('aria-label')).toBe('Ver: Facturas en borrador')
    expect(en(enlaces, 2).attributes('href')).toBe('/personal')
  })
})
