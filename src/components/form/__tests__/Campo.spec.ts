/** Regresión: un campo numérico debe emitir texto (los validadores de dominio usan .trim()/parsearNumero). */
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import Campo from '../Campo.vue'

describe('Campo', () => {
  it('tipo numero emite el valor como string, no como number', async () => {
    const w = mount(Campo, { props: { id: 'x', etiqueta: 'Pago', tipo: 'numero', modelValue: '' } })
    await w.find('input').setValue('4000')
    const emitido = w.emitted('update:modelValue')?.at(-1)?.[0]
    expect(emitido).toBe('4000')
    expect(typeof emitido).toBe('string')
  })

  it('numero usa inputmode decimal y step any', () => {
    const w = mount(Campo, { props: { id: 'x', etiqueta: 'Pago', tipo: 'numero', modelValue: '' } })
    expect(w.find('input').attributes('inputmode')).toBe('decimal')
    expect(w.find('input').attributes('step')).toBe('any')
  })

  it('requerido agrega el asterisco; el error y la ayuda se muestran', () => {
    const w = mount(Campo, { props: { id: 'x', etiqueta: 'Nombre', requerido: true, ayuda: 'Ayuda', error: 'Falta', modelValue: '' } })
    expect(w.find('.req').text()).toBe('*')
    expect(w.text()).toContain('Falta')
    expect(w.text()).toContain('Ayuda')
    expect(w.find('input').attributes('aria-invalid')).toBe('true')
  })

  it('select muestra las opciones y emite el valor elegido', async () => {
    const w = mount(Campo, {
      props: { id: 's', etiqueta: 'Tipo', tipo: 'select', modelValue: '', opciones: [{ valor: '', texto: 'Sin tipo' }, { valor: 'nuevo', texto: 'Nuevo' }] },
    })
    expect(w.findAll('option').map((o) => o.text())).toEqual(['Sin tipo', 'Nuevo'])
    await w.find('select').setValue('nuevo')
    expect(w.emitted('update:modelValue')?.at(-1)).toEqual(['nuevo'])
  })

  it('lectura no renderiza ningún control editable', () => {
    const w = mount(Campo, { props: { id: 'r', etiqueta: 'Estado', tipo: 'lectura', modelValue: 'Vigente' } })
    expect(w.find('input, select, textarea').exists()).toBe(false)
    expect(w.find('.app-ro').text()).toContain('Vigente')
  })
})
