import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import BarraFiltros from '../BarraFiltros.vue'

describe('BarraFiltros', () => {
  it('muestra el buscador por defecto', () => {
    const envoltorio = mount(BarraFiltros)
    expect(envoltorio.find('.app-search').exists()).toBe(true)
    expect(envoltorio.find('input[type="search"]').exists()).toBe(true)
  })

  it('oculta el buscador con sinBusqueda y conserva ranura y chips', async () => {
    const envoltorio = mount(BarraFiltros, {
      props: { sinBusqueda: true, chips: ['Uno', 'Dos'], chip: 'Uno' },
      slots: { default: '<select class="ranura"></select>' },
    })
    expect(envoltorio.find('.app-search').exists()).toBe(false)
    expect(envoltorio.find('select.ranura').exists()).toBe(true)
    const chips = envoltorio.findAll('.itu-chip')
    expect(chips).toHaveLength(2)
    expect(chips[0]!.classes()).toContain('itu-chip--on')
  })
})
