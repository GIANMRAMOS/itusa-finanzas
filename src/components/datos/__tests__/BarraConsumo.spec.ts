import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import BarraConsumo from '../BarraConsumo.vue'

const texto = '6.00 de 10.00 h consumidas en Nov 2026; con este ticket 13.50 h; 3.50 h excedentes × $70.00 = $245.00 por facturar'

describe('BarraConsumo', () => {
  it('pinta la parte previa y la del ticket con sus anchos y expone el texto', () => {
    const w = mount(BarraConsumo, { props: { anchoPrevio: 60, anchoNuevo: 40, texto, excedente: true } })
    const partes = w.findAll('.itu-progress > span')
    expect(partes[0]!.attributes('style')).toContain('width: 60%')
    expect(partes[1]!.attributes('style')).toContain('width: 40%')
    expect(w.find('.ptxt').text()).toBe(texto)
    expect(w.find('[role="img"]').attributes('aria-label')).toBe(texto)
  })

  it('marca la parte del ticket como excedente solo si hay excedente', () => {
    const con = mount(BarraConsumo, { props: { anchoPrevio: 60, anchoNuevo: 40, texto, excedente: true } })
    expect(con.find('.over').classes()).toContain('excedente')
    const sin = mount(BarraConsumo, { props: { anchoPrevio: 20, anchoNuevo: 10, texto: 'ok', excedente: false } })
    expect(sin.find('.over').classes()).not.toContain('excedente')
  })

  it('limita los anchos entre 0 y 100', () => {
    const w = mount(BarraConsumo, { props: { anchoPrevio: 120, anchoNuevo: -5, texto: 'x', excedente: false } })
    const partes = w.findAll('.itu-progress > span')
    expect(partes[0]!.attributes('style')).toContain('width: 100%')
    expect(partes[1]!.attributes('style')).toContain('width: 0%')
  })
})
