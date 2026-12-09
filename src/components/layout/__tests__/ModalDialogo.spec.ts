import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import ModalDialogo from '../ModalDialogo.vue'

let w: VueWrapper | null = null
afterEach(() => {
  w?.unmount()
  w = null
  document.body.innerHTML = ''
  document.body.style.overflow = ''
})

const SLOT = '<input class="uno" /><button class="ultimo" type="button">Fin</button>'

function montar(props: Record<string, unknown> = {}) {
  document.body.innerHTML = '<div id="paneles"></div><button id="origen" type="button">Abrir</button>'
  document.getElementById('origen')!.focus()
  w = mount(ModalDialogo, {
    props: { titulo: 'Buscar servicio', kicker: 'Línea 2', ...props },
    slots: { default: SLOT },
    attachTo: document.body,
  })
  return w
}
const X = () => document.body.querySelector<HTMLButtonElement>('button[aria-label="Cerrar"]')!
const tecla = (init: KeyboardEventInit, destino: EventTarget = document) => {
  const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
  destino.dispatchEvent(e)
  return e
}

describe('ModalDialogo', () => {
  it('renderiza un diálogo modal etiquetado por su título, con el kicker y el contenido', () => {
    montar()
    const d = document.body.querySelector('[role=dialog]')!
    expect(d.getAttribute('aria-modal')).toBe('true')
    const h2 = d.querySelector('h2')!
    expect(h2.textContent).toBe('Buscar servicio')
    expect(d.getAttribute('aria-labelledby')).toBe(h2.id)
    expect(h2.id).not.toBe('')
    expect(d.textContent).toContain('Línea 2')
    expect(d.querySelector('.uno')).not.toBeNull()
  })

  it('el foco inicial queda en la X', () => {
    montar()
    expect(document.activeElement).toBe(X())
  })

  it('la X emite cerrar una vez', async () => {
    const wrap = montar()
    X().click()
    await wrap.vm.$nextTick()
    expect(wrap.emitted('cerrar')).toHaveLength(1)
  })

  it('clic en el fondo no cierra', async () => {
    const wrap = montar()
    document.body.querySelector<HTMLElement>('.app-mscrim')!.click()
    await wrap.vm.$nextTick()
    expect(wrap.emitted('cerrar')).toBeUndefined()
  })

  it('Escape no cierra y no llega a los listeners de document (ni del panel de abajo)', async () => {
    const wrap = montar()
    const espia = vi.fn()
    document.addEventListener('keydown', espia)
    const e = tecla({ key: 'Escape' })
    tecla({ key: 'Escape' }, X())
    await wrap.vm.$nextTick()
    document.removeEventListener('keydown', espia)
    expect(wrap.emitted('cerrar')).toBeUndefined()
    expect(espia).not.toHaveBeenCalled()
    expect(e.defaultPrevented).toBe(true)
  })

  it('tras desmontar, Escape vuelve a llegar a document', () => {
    const wrap = montar()
    wrap.unmount()
    w = null
    const espia = vi.fn()
    document.addEventListener('keydown', espia)
    tecla({ key: 'Escape' })
    document.removeEventListener('keydown', espia)
    expect(espia).toHaveBeenCalledTimes(1)
  })

  describe('focus trap', () => {
    // jsdom no calcula layout: se simula que los elementos son visibles.
    const visibles = () => vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
    afterEach(() => vi.restoreAllMocks())

    it('Tab en el último enfocable lleva el foco a la X (primero)', () => {
      visibles()
      montar()
      document.body.querySelector<HTMLElement>('.ultimo')!.focus()
      const e = tecla({ key: 'Tab' })
      expect(e.defaultPrevented).toBe(true)
      expect(document.activeElement).toBe(X())
    })

    it('Shift+Tab en la X lleva el foco al último enfocable', () => {
      visibles()
      montar()
      expect(document.activeElement).toBe(X())
      const e = tecla({ key: 'Tab', shiftKey: true })
      expect(e.defaultPrevented).toBe(true)
      expect(document.activeElement).toBe(document.body.querySelector('.ultimo'))
    })

    it('Tab con el foco fuera del modal lo devuelve al primero', () => {
      visibles()
      montar()
      document.getElementById('origen')!.focus()
      tecla({ key: 'Tab' })
      expect(document.activeElement).toBe(X())
    })

    it('Tab en el medio no se intercepta', () => {
      visibles()
      montar()
      document.body.querySelector<HTMLElement>('.uno')!.focus()
      const e = tecla({ key: 'Tab' })
      expect(e.defaultPrevented).toBe(false)
    })
  })

  it('al desmontar devuelve el foco a quien lo tenía', () => {
    const wrap = montar()
    expect(document.activeElement).toBe(X())
    wrap.unmount()
    w = null
    expect(document.activeElement).toBe(document.getElementById('origen'))
  })

  it('al desmontar restaura el overflow previo del body (no lo fuerza a vacío)', () => {
    document.body.style.overflow = 'hidden'
    const wrap = montar()
    expect(document.body.style.overflow).toBe('hidden')
    wrap.unmount()
    w = null
    expect(document.body.style.overflow).toBe('hidden')
  })

  it('con overflow previo vacío lo oculta mientras está abierto y lo deja vacío al cerrar', () => {
    const wrap = montar()
    expect(document.body.style.overflow).toBe('hidden')
    wrap.unmount()
    w = null
    expect(document.body.style.overflow).toBe('')
  })

  it('si el elemento de origen ya no está en el documento, desmontar no lanza', () => {
    const wrap = montar()
    document.getElementById('origen')!.remove()
    expect(() => wrap.unmount()).not.toThrow()
    w = null
  })
})
