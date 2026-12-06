import { afterEach, describe, expect, it } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import PanelFormulario from '../PanelFormulario.vue'
import type { Hallazgo } from '@/dominio/validacion'

let w: VueWrapper | null = null
afterEach(() => {
  w?.unmount()
  w = null
  document.body.innerHTML = ''
})

function montar(hallazgos: Hallazgo[], props: Record<string, unknown> = {}) {
  document.body.innerHTML = '<div id="paneles"></div>'
  w = mount(PanelFormulario, {
    props: { titulo: 'Nuevo cliente', hallazgos, textoGuardar: 'Crear cliente', ...props },
    slots: { default: '<p class="contenido">campos</p>' },
    attachTo: document.body,
  })
  return w
}
const guardar = () => document.body.querySelector<HTMLButtonElement>('.itu-btn:not(.itu-btn--secondary)')!
const casilla = () => document.body.querySelector<HTMLInputElement>('.itu-check input')!

describe('PanelFormulario', () => {
  it('sin hallazgos de error ni advertencia, Guardar está habilitado y emite guardar', async () => {
    const wrap = montar([{ tipo: 'ok', texto: 'Listo para guardar.' }])
    expect(document.body.querySelector('.contenido')).not.toBeNull()
    expect(guardar().textContent?.trim()).toBe('Crear cliente')
    expect(guardar().disabled).toBe(false)
    guardar().click()
    await wrap.vm.$nextTick()
    expect(wrap.emitted('guardar')).toHaveLength(1)
  })

  it('un error deshabilita Guardar aunque se marque la casilla de otra advertencia', () => {
    montar([{ tipo: 'err', texto: 'x' }, { tipo: 'warn', texto: 'y' }])
    expect(guardar().disabled).toBe(true)
  })

  it('una advertencia deshabilita Guardar hasta confirmar; al cambiar las advertencias se desmarca', async () => {
    const wrap = montar([{ tipo: 'warn', texto: 'Se parece a «A».' }])
    expect(guardar().disabled).toBe(true)
    casilla().click()
    await wrap.vm.$nextTick()
    expect(guardar().disabled).toBe(false)
    await wrap.setProps({ hallazgos: [{ tipo: 'warn', texto: 'Se parece a «B».' }] })
    expect(casilla().checked).toBe(false)
    expect(guardar().disabled).toBe(true)
  })

  it('guardando deshabilita Guardar', () => {
    montar([{ tipo: 'ok', texto: 'Listo para guardar.' }], { guardando: true })
    expect(guardar().disabled).toBe(true)
  })

  it('muestra el error del servidor con role=alert', () => {
    montar([{ tipo: 'ok', texto: 'Listo para guardar.' }], { errorServidor: 'Ya existe un registro con ese dato.' })
    expect(document.body.querySelector('[role=alert]')?.textContent).toContain('Ya existe un registro con ese dato.')
  })

  it('soloLectura oculta validación y Guardar; el botón dice Cerrar y emite cerrar', async () => {
    const wrap = montar([{ tipo: 'err', texto: 'x' }], { soloLectura: true })
    expect(document.body.querySelector('.app-valid')).toBeNull()
    expect(document.body.querySelector('.itu-btn:not(.itu-btn--secondary)')).toBeNull()
    const cerrar = Array.from(document.body.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Cerrar')!
    cerrar.click()
    await wrap.vm.$nextTick()
    expect(wrap.emitted('cerrar')).toBeTruthy()
  })

  it('Escape cierra el panel', async () => {
    const wrap = montar([])
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await wrap.vm.$nextTick()
    expect(wrap.emitted('cerrar')).toBeTruthy()
  })
})
