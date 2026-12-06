import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import PanelValidacion from '../PanelValidacion.vue'
import type { Hallazgo } from '@/dominio/validacion'

const montar = (hallazgos: Hallazgo[], props: Record<string, unknown> = {}) =>
  mount(PanelValidacion, { props: { hallazgos, ...props } })

describe('PanelValidacion', () => {
  it('muestra el título y un ítem por hallazgo con su clase y su rótulo accesible', () => {
    const w = montar([
      { tipo: 'err', texto: 'Elige un cliente.' },
      { tipo: 'info', texto: 'Dato.' },
    ])
    expect(w.text()).toContain('Validación en vivo')
    const items = w.findAll('.app-vi')
    expect(items).toHaveLength(2)
    expect(items[0]?.classes()).toContain('err')
    expect(items[0]?.find('.app-vh').text()).toBe('Error:')
    expect(items[0]?.text()).toContain('Elige un cliente.')
    expect(items[1]?.classes()).toContain('info')
    expect(items[1]?.find('.app-vh').text()).toBe('Info:')
  })

  it('es una región aria-live="polite"', () => {
    expect(montar([]).find('.app-valid').attributes('aria-live')).toBe('polite')
  })

  it('resumen ok: rótulo "Correcto:" y sin casilla', () => {
    const w = montar([{ tipo: 'ok', texto: 'Listo para guardar.' }])
    expect(w.find('.app-vh').text()).toBe('Correcto:')
    expect(w.find('input[type=checkbox]').exists()).toBe(false)
  })

  it('con advertencias muestra la casilla de confirmación', () => {
    const w = montar([
      { tipo: 'ok', texto: 'Sin errores. Revisa las advertencias.' },
      { tipo: 'warn', texto: 'Se parece a «X». ¿Es el mismo cliente?' },
    ])
    expect(w.find('.app-vi.warn .app-vh').text()).toBe('Advertencia:')
    expect(w.find('.itu-check').text()).toContain('Revisé las advertencias y quiero continuar')
  })

  it('marcar la casilla emite update:confirmado con true', async () => {
    const w = montar([{ tipo: 'warn', texto: 'a' }])
    await w.find('input[type=checkbox]').setValue(true)
    expect(w.emitted('update:confirmado')?.at(-1)).toEqual([true])
  })

  it('refleja el v-model: confirmado=true deja la casilla marcada', () => {
    const w = montar([{ tipo: 'warn', texto: 'a' }], { confirmado: true })
    expect((w.find('input[type=checkbox]').element as HTMLInputElement).checked).toBe(true)
  })

  it('con pedirConfirmacion=false (parámetros) la advertencia no pide casilla', () => {
    const w = montar([{ tipo: 'warn', texto: 'a' }], { pedirConfirmacion: false })
    expect(w.find('input[type=checkbox]').exists()).toBe(false)
    expect(w.findAll('.app-vi')).toHaveLength(1)
  })

  it('un error sin advertencias no pide casilla', () => {
    expect(montar([{ tipo: 'err', texto: 'x' }]).find('input[type=checkbox]').exists()).toBe(false)
  })
})
