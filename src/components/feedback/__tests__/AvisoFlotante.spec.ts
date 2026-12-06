import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import AvisoFlotante from '../AvisoFlotante.vue'
import { useAvisosStore } from '@/stores/avisos'

beforeEach(() => setActivePinia(createPinia()))

describe('AvisoFlotante', () => {
  it('no renderiza nada sin aviso', () => {
    const w = mount(AvisoFlotante)
    expect(w.find('.app-toast').exists()).toBe(false)
  })

  it('muestra el aviso con role=status al llamar mostrar()', async () => {
    const w = mount(AvisoFlotante)
    useAvisosStore().mostrar('Contrato guardado.')
    await nextTick()
    const toast = w.find('.app-toast')
    expect(toast.attributes('role')).toBe('status')
    expect(toast.text()).toContain('Contrato guardado.')
  })
})
