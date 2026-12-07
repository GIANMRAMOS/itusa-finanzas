import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import EtiquetaEstado from '../EtiquetaEstado.vue'

const variante = (texto: string): string => mount(EtiquetaEstado, { props: { texto } }).classes().join(' ')

describe('EtiquetaEstado: estados de Cierre y Reportes', () => {
  it.each([
    ['Al día', 'itu-tag--success'],
    ['Abierto', 'itu-tag--warning'],
    ['Observación', 'itu-tag--warning'],
    ['Afecta el cierre', 'itu-tag--warning'],
    ['Bloqueo', 'itu-tag--error'],
    ['Cerrado', 'itu-tag--neutral'],
    ['Sin bloqueos', 'itu-tag--neutral'],
    ['Cuadra', 'itu-tag--success'],
    ['Diferencia', 'itu-tag--error'],
  ])('%s usa %s', (texto, clase) => {
    expect(variante(texto)).toContain(clase)
  })
})
