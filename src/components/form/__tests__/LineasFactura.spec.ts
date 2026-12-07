import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import { lineaVacia, type FormLinea } from '@/dominio/factura'
import LineasFactura from '../LineasFactura.vue'

const SERVICIOS = [
  { codigo: 'MI:MS:LA', nombre: 'Servicio administrado', precio_ref: 1850 },
  { codigo: 'BI:PC:LA', nombre: 'Soporte de PC', precio_ref: 95 },
]

/** Anfitrión con v-model real para probar el flujo completo. */
function montar(inicial: FormLinea[]) {
  const lineas = ref<FormLinea[]>(inicial)
  const Anfitrion = defineComponent({
    render: () => h(LineasFactura, { modelValue: lineas.value, 'onUpdate:modelValue': (v: FormLinea[]) => (lineas.value = v), servicios: SERVICIOS }),
  })
  return { w: mount(Anfitrion), lineas }
}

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
})
