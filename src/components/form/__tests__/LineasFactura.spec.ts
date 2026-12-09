import { afterEach, describe, expect, it } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import { lineaVacia, type FormLinea } from '@/dominio/factura'
import LineasFactura from '../LineasFactura.vue'

const SERVICIOS = [
  { codigo: 'MI:MS:LA', nombre: 'Servicio administrado', linea: 'MI', tipo: 'LA', unidad: 'Mes', precio_ref: 1850 },
  { codigo: 'BI:PC:LA', nombre: 'Soporte de PC', linea: 'BI', tipo: 'LA', unidad: 'Hora', precio_ref: 95 },
]

/** Anfitrión con v-model real para probar el flujo completo. */
function montar(inicial: FormLinea[]) {
  const lineas = ref<FormLinea[]>(inicial)
  const Anfitrion = defineComponent({
    render: () => h(LineasFactura, { modelValue: lineas.value, 'onUpdate:modelValue': (v: FormLinea[]) => (lineas.value = v), servicios: SERVICIOS }),
  })
  document.body.innerHTML = '<div id="paneles"></div><div id="raiz"></div>'
  const w = mount(Anfitrion, { attachTo: document.getElementById('raiz')! })
  montado = w
  return { w, lineas }
}

let montado: VueWrapper | null = null
afterEach(() => {
  montado?.unmount()
  montado = null
  document.body.innerHTML = ''
  document.body.style.overflow = ''
})
const dialogo = () => document.body.querySelector('[role=dialog]')
const lupa = (n: number) => document.body.querySelector<HTMLButtonElement>(`button[aria-label="Buscar servicio de la línea ${n}"]`)!
const elegirEnModal = (codigo: string) =>
  document.body.querySelector<HTMLButtonElement>(`[role=dialog] button[aria-label^="Elegir ${codigo} "]`)!

describe('LineasFactura', () => {
  it('sin líneas muestra el estado vacío', () => {
    const { w } = montar([])
    expect(w.text()).toContain('Sin líneas')
    expect(w.text()).toContain('Agrega al menos una línea.')
  })

  it('agrega una línea con cantidad 1 y la quita', async () => {
    const { w, lineas } = montar([])
    await w.findAll('button').find((b) => b.text() === 'Agregar línea')!.trigger('click')
    expect(lineas.value).toEqual([lineaVacia()])
    await w.findAll('button').find((b) => b.text() === 'Quitar')!.trigger('click')
    expect(lineas.value).toEqual([])
  })

  it('el subtotal es "—" si la línea no es válida y se calcula si lo es; el pie suma el total', async () => {
    const { w } = montar([{ servicio: '', descripcion: '', cantidad: '3', precio: '' }])
    expect(w.find('tbody tr').text()).toContain('—')
    await w.find('input[aria-label="Precio de la línea 1"]').setValue('33.33')
    expect(w.find('tbody tr').text()).toContain('$99.99')
    expect(w.find('tfoot').text()).toContain('Total')
    expect(w.find('tfoot').text()).toContain('$99.99')
  })

  it('al elegir un código completa el precio y la descripción vacía, sin pisar una descripción escrita', async () => {
    const { w, lineas } = montar([lineaVacia(), { servicio: '', descripcion: 'Mi texto', cantidad: '1', precio: '' }])
    await w.find('select[aria-label="Servicio de la línea 1"]').setValue('MI:MS:LA')
    expect(lineas.value[0]).toMatchObject({ servicio: 'MI:MS:LA', precio: '1850', descripcion: 'Servicio administrado' })
    await w.find('select[aria-label="Servicio de la línea 2"]').setValue('BI:PC:LA')
    expect(lineas.value[1]).toMatchObject({ servicio: 'BI:PC:LA', precio: '95', descripcion: 'Mi texto' })
  })
  describe('líneas de horas', () => {
    const conTickets: FormLinea[] = [
      { servicio: 'BI:PC:LA', descripcion: 'Ticket NJ-48201 — Impresora', cantidad: '1', precio: '65', tickets: [11] },
      { servicio: 'BI:PC:LA', descripcion: 'Ticket NJ-48202', cantidad: '1.25', precio: '65', tickets: [12] },
    ]

    it('editar la descripción, la cantidad, el precio o el servicio conserva los tickets de la línea', async () => {
      const { w, lineas } = montar(conTickets.map((l) => ({ ...l })))
      await w.find('input[aria-label="Descripción de la línea 1"]').setValue('Otra descripción')
      await w.find('input[aria-label="Cantidad de la línea 1"]').setValue('2')
      await w.find('input[aria-label="Precio de la línea 1"]').setValue('70')
      await w.find('select[aria-label="Servicio de la línea 1"]').setValue('MI:MS:LA')
      expect(lineas.value[0]!.tickets).toEqual([11])
      expect(lineas.value[1]!.tickets).toEqual([12])
    })

    it('quitar una línea descarta sus tickets y deja los de las demás', async () => {
      const { w, lineas } = montar(conTickets.map((l) => ({ ...l })))
      await w.findAll('button').find((b) => b.text() === 'Quitar')!.trigger('click')
      expect(lineas.value).toHaveLength(1)
      expect(lineas.value[0]!.tickets).toEqual([12])
    })
  })

  describe('buscador de servicio (lupa)', () => {
    it('cada línea tiene su lupa junto al select y «Elige un servicio» sigue siendo la primera opción', () => {
      const { w } = montar([lineaVacia(), lineaVacia()])
      expect(lupa(1)).not.toBeNull()
      expect(lupa(2)).not.toBeNull()
      const primera = w.find('select[aria-label="Servicio de la línea 1"] option')
      expect(primera.text()).toBe('Elige un servicio')
      expect(dialogo()).toBeNull()
    })

    it('la lupa de la línea 2 abre el modal con kicker «Línea 2»; elegir aplica el servicio igual que el select y lo cierra', async () => {
      const { w, lineas } = montar([lineaVacia(), lineaVacia()])
      lupa(2).click()
      await w.vm.$nextTick()
      expect(dialogo()).not.toBeNull()
      expect(dialogo()!.textContent).toContain('Línea 2')
      elegirEnModal('MI:MS:LA').click()
      await w.vm.$nextTick()
      expect(dialogo()).toBeNull()
      expect(lineas.value[1]).toMatchObject({ servicio: 'MI:MS:LA', precio: '1850', descripcion: 'Servicio administrado' })
      expect(lineas.value[0]).toEqual(lineaVacia())
      expect((w.find('select[aria-label="Servicio de la línea 2"]').element as HTMLSelectElement).value).toBe('MI:MS:LA')
    })

    it('el resultado por el modal es idéntico al del select', async () => {
      const { w, lineas } = montar([lineaVacia(), lineaVacia()])
      await w.find('select[aria-label="Servicio de la línea 1"]').setValue('BI:PC:LA')
      lupa(2).click()
      await w.vm.$nextTick()
      elegirEnModal('BI:PC:LA').click()
      await w.vm.$nextTick()
      expect(lineas.value[1]).toEqual(lineas.value[0])
    })

    it('no pisa una descripción ya escrita', async () => {
      const { w, lineas } = montar([{ servicio: '', descripcion: 'Mi texto', cantidad: '1', precio: '' }])
      lupa(1).click()
      await w.vm.$nextTick()
      elegirEnModal('BI:PC:LA').click()
      await w.vm.$nextTick()
      expect(lineas.value[0]).toMatchObject({ servicio: 'BI:PC:LA', precio: '95', descripcion: 'Mi texto' })
    })

    it('conserva los tickets de la línea al elegir por el modal', async () => {
      const { w, lineas } = montar([
        { servicio: 'BI:PC:LA', descripcion: 'Ticket NJ-48201', cantidad: '1', precio: '65', tickets: [11] },
      ])
      lupa(1).click()
      await w.vm.$nextTick()
      elegirEnModal('MI:MS:LA').click()
      await w.vm.$nextTick()
      expect(lineas.value[0]!.tickets).toEqual([11])
      expect(lineas.value[0]!.servicio).toBe('MI:MS:LA')
    })

    it('la X cierra sin cambiar las líneas y el foco vuelve a la lupa', async () => {
      const { w, lineas } = montar([lineaVacia()])
      lupa(1).focus()
      lupa(1).click()
      await w.vm.$nextTick()
      document.body.querySelector<HTMLButtonElement>('[role=dialog] button[aria-label="Cerrar"]')!.click()
      await w.vm.$nextTick()
      expect(dialogo()).toBeNull()
      expect(lineas.value).toEqual([lineaVacia()])
      expect(document.activeElement).toBe(lupa(1))
    })

    it('Escape y el clic en el fondo no cierran el modal', async () => {
      const { w } = montar([lineaVacia()])
      lupa(1).click()
      await w.vm.$nextTick()
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
      document.body.querySelector<HTMLElement>('.app-mscrim')!.click()
      await w.vm.$nextTick()
      expect(dialogo()).not.toBeNull()
    })

    it('el modal ofrece los servicios que recibe el componente', async () => {
      const { w } = montar([lineaVacia()])
      lupa(1).click()
      await w.vm.$nextTick()
      expect(elegirEnModal('MI:MS:LA')).not.toBeNull()
      expect(elegirEnModal('BI:PC:LA')).not.toBeNull()
    })
  })
})
