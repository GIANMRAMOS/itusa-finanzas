/** CampoBusqueda: combobox ARIA 1.2 con teclado, mensajes por cantidad de letras y slot sin coincidencias. */
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { buscarProveedores, type ProveedorBuscable } from '@/dominio/proveedor'
import CampoBusqueda from '../CampoBusqueda.vue'

interface Opcion extends ProveedorBuscable {
  nombre: string
}

const fila = (id: number, nombre: string, activo = true): Opcion => ({
  id,
  codigo: `PRV-000${id}`,
  nombre,
  nombre_norm: nombre.toLowerCase(),
  activo,
})
const FILAS = [fila(1, 'CDW Corporation'), fila(2, 'Amazon Business'), fila(3, 'Cdwise LLC')]

function montar(props: Record<string, unknown> = {}) {
  const w = mount(CampoBusqueda<Opcion>, {
    props: {
      id: 'prv',
      etiqueta: 'Proveedor',
      modelValue: null,
      texto: '',
      buscar: (texto: string) => buscarProveedores(FILAS, texto),
      textoOpcion: (o: Opcion) => ({ principal: o.nombre, secundario: o.codigo }),
      claveOpcion: (o: Opcion) => o.id,
      mensajeCorto: 'Escribe al menos 3 letras para buscar.',
      mensajeVacio: 'No hay proveedores que coincidan.',
      ...props,
    },
    slots: { vacio: '<a href="#nuevo">Crear proveedor</a>' },
    attachTo: document.body,
  })
  // El padre real guarda lo que emite el componente (v-model y v-model:texto).
  w.setProps({
    'onUpdate:modelValue': (v: Opcion | null) => w.setProps({ modelValue: v }),
    'onUpdate:texto': (v: string) => w.setProps({ texto: v }),
  })
  return w
}

const input = (w: ReturnType<typeof montar>) => w.find('input')

describe('CampoBusqueda: ARIA', () => {
  it('el input es un combobox con lista, cerrado al inicio', () => {
    const w = montar()
    const campo = input(w)
    expect(campo.attributes('role')).toBe('combobox')
    expect(campo.attributes('aria-autocomplete')).toBe('list')
    expect(campo.attributes('aria-expanded')).toBe('false')
    expect(campo.attributes('aria-controls')).toBe('prv-lista')
    expect(w.find('[role="listbox"]').exists()).toBe(false)
    w.unmount()
  })

  it('atributos para móvil: sin autocompletar ni corrección y teclado de búsqueda', () => {
    const w = montar()
    const campo = input(w)
    expect(campo.attributes('autocomplete')).toBe('off')
    expect(campo.attributes('autocapitalize')).toBe('off')
    expect(campo.attributes('autocorrect')).toBe('off')
    expect(campo.attributes('spellcheck')).toBe('false')
    expect(campo.attributes('enterkeyhint')).toBe('search')
    w.unmount()
  })

  it('con 3 letras abre la lista: aria-expanded, opciones con código y anuncio de cantidad', async () => {
    const w = montar({ anunciarResultados: (n: number) => `${n} proveedores` })
    await input(w).setValue('cdw')
    expect(input(w).attributes('aria-expanded')).toBe('true')
    const opciones = w.findAll('[role="option"]')
    expect(opciones.map((o) => o.text())).toEqual(['CDW CorporationPRV-0001', 'Cdwise LLCPRV-0003'])
    expect(opciones.every((o) => o.attributes('id')?.startsWith('prv-opcion-'))).toBe(true)
    expect(w.find('[role="status"]').text()).toBe('2 proveedores')
    w.unmount()
  })

  it('el error y la ayuda se enlazan con aria-describedby y marcan aria-invalid', () => {
    const w = montar({ error: 'Elige un proveedor de la lista.' })
    expect(input(w).attributes('aria-invalid')).toBe('true')
    expect(input(w).attributes('aria-describedby')).toBe('prv-ayuda')
    expect(w.find('#prv-ayuda').text()).toBe('Elige un proveedor de la lista.')
    w.unmount()
  })
})

describe('CampoBusqueda: mensajes y slot', () => {
  it('con 2 caracteres muestra el mensaje corto en role=status y no hay listbox', async () => {
    const w = montar()
    await input(w).setValue('cd')
    expect(w.find('[role="status"]').text()).toBe('Escribe al menos 3 letras para buscar.')
    expect(w.find('[role="listbox"]').exists()).toBe(false)
    expect(input(w).attributes('aria-expanded')).toBe('false')
    expect(w.find('.app-combo__vacio').exists()).toBe(false)
    w.unmount()
  })

  it('sin coincidencias muestra el mensaje y el slot «vacio»; con resultados el slot no aparece', async () => {
    const w = montar()
    await input(w).setValue('xyz')
    expect(w.find('[role="status"]').text()).toBe('No hay proveedores que coincidan.')
    expect(w.find('.app-combo__vacio').text()).toBe('Crear proveedor')
    await input(w).setValue('cdw')
    expect(w.find('.app-combo__vacio').exists()).toBe(false)
    w.unmount()
  })

  it('el slot recibe el texto escrito', async () => {
    const w = mount(CampoBusqueda<Opcion>, {
      props: {
        id: 'prv',
        etiqueta: 'Proveedor',
        modelValue: null,
        texto: 'xyz',
        buscar: (texto: string) => buscarProveedores(FILAS, texto),
        textoOpcion: (o: Opcion) => ({ principal: o.nombre, secundario: o.codigo }),
        claveOpcion: (o: Opcion) => o.id,
        mensajeCorto: 'corto',
        mensajeVacio: 'vacío',
      },
      slots: { vacio: '<template #vacio="{ texto }"><span class="eco">{{ texto }}</span></template>' },
      attachTo: document.body,
    })
    await w.find('input').trigger('focus')
    expect(w.find('.eco').text()).toBe('xyz')
    w.unmount()
  })
})

describe('CampoBusqueda: teclado', () => {
  it('ArrowDown + Enter elige la primera opción y emite el elegido y su texto', async () => {
    const w = montar()
    await input(w).setValue('cdw')
    await input(w).trigger('keydown', { key: 'ArrowDown' })
    await input(w).trigger('keydown', { key: 'Enter' })
    expect(w.emitted('update:modelValue')?.at(-1)?.[0]).toMatchObject({ id: 1 })
    expect(w.emitted('update:texto')?.at(-1)?.[0]).toBe('CDW Corporation · PRV-0001')
    expect(w.find('[role="listbox"]').exists()).toBe(false)
    expect((input(w).element as HTMLInputElement).value).toBe('CDW Corporation · PRV-0001')
    w.unmount()
  })

  it('aria-activedescendant sigue a la opción activa y se mueve en forma circular', async () => {
    const w = montar()
    await input(w).setValue('cdw')
    expect(input(w).attributes('aria-activedescendant')).toBeUndefined()
    await input(w).trigger('keydown', { key: 'ArrowDown' })
    expect(input(w).attributes('aria-activedescendant')).toBe('prv-opcion-0')
    expect(w.findAll('[role="option"]')[0]?.attributes('aria-selected')).toBe('true')
    await input(w).trigger('keydown', { key: 'ArrowDown' })
    expect(input(w).attributes('aria-activedescendant')).toBe('prv-opcion-1')
    await input(w).trigger('keydown', { key: 'ArrowDown' })
    expect(input(w).attributes('aria-activedescendant')).toBe('prv-opcion-0')
    await input(w).trigger('keydown', { key: 'ArrowUp' })
    expect(input(w).attributes('aria-activedescendant')).toBe('prv-opcion-1')
    w.unmount()
  })

  it('Enter no envía el formulario aunque no haya opción activa', async () => {
    const w = montar()
    await input(w).setValue('cdw')
    const evento = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true, bubbles: true })
    input(w).element.dispatchEvent(evento)
    expect(evento.defaultPrevented).toBe(true)
    expect(w.emitted('update:modelValue')?.at(-1)?.[0] ?? null).toBeNull()
    w.unmount()
  })

  it('Escape cierra la lista; un segundo Escape borra el texto', async () => {
    const w = montar()
    await input(w).setValue('cdw')
    expect(w.find('[role="listbox"]').exists()).toBe(true)
    await input(w).trigger('keydown', { key: 'Escape' })
    expect(w.find('[role="listbox"]').exists()).toBe(false)
    expect(input(w).attributes('aria-expanded')).toBe('false')
    await input(w).trigger('keydown', { key: 'Escape' })
    expect(w.emitted('update:texto')?.at(-1)?.[0]).toBe('')
    w.unmount()
  })

  it('Tab cierra la lista sin elegir', async () => {
    const w = montar()
    await input(w).setValue('cdw')
    await input(w).trigger('keydown', { key: 'Tab' })
    expect(w.find('[role="listbox"]').exists()).toBe(false)
    expect(w.emitted('update:modelValue')?.at(-1)?.[0] ?? null).toBeNull()
    w.unmount()
  })

  it('ArrowDown reabre la lista cerrada', async () => {
    const w = montar()
    await input(w).setValue('cdw')
    await input(w).trigger('keydown', { key: 'Escape' })
    await input(w).trigger('keydown', { key: 'ArrowDown' })
    expect(w.find('[role="listbox"]').exists()).toBe(true)
    expect(input(w).attributes('aria-activedescendant')).toBe('prv-opcion-0')
    w.unmount()
  })
})

describe('CampoBusqueda: ratón y elección', () => {
  it('clic en una opción la elige; mousedown evita que el input pierda el foco', async () => {
    const w = montar()
    await input(w).setValue('cdw')
    const opcion = w.findAll('[role="option"]')[1]!
    const mousedown = new MouseEvent('mousedown', { cancelable: true, bubbles: true })
    opcion.element.dispatchEvent(mousedown)
    expect(mousedown.defaultPrevented).toBe(true)
    await opcion.trigger('click')
    expect(w.emitted('update:modelValue')?.at(-1)?.[0]).toMatchObject({ id: 3 })
    w.unmount()
  })

  it('editar el texto después de elegir descarta la elección (emite null)', async () => {
    const w = montar()
    await input(w).setValue('cdw')
    await w.findAll('[role="option"]')[0]!.trigger('click')
    expect(w.emitted('update:modelValue')?.at(-1)?.[0]).toMatchObject({ id: 1 })
    await input(w).setValue('CDW Corporation · PRV-0001x')
    expect(w.emitted('update:modelValue')?.at(-1)?.[0]).toBeNull()
    w.unmount()
  })

  it('con retardo, la búsqueda espera tras la última tecla', async () => {
    const w = montar({ retardo: 20 })
    await input(w).setValue('cdw')
    expect(w.find('[role="listbox"]').exists()).toBe(false)
    await new Promise((resolver) => setTimeout(resolver, 40))
    await w.vm.$nextTick()
    expect(w.find('[role="listbox"]').exists()).toBe(true)
    w.unmount()
  })

  it('deshabilitado: el input no se puede usar', () => {
    const w = montar({ deshabilitado: true })
    expect(input(w).attributes('disabled')).toBeDefined()
    w.unmount()
  })
})

describe('CampoBusqueda: bordes de teclado y foco', () => {
  const tres = [fila(1, 'Acme A'), fila(2, 'Acme B'), fila(3, 'Acme C')]
  const montarTres = () => montar({ buscar: (t: string) => buscarProveedores(tres, t) })

  it('Enter con la lista abierta pero sin opción activa no elige nada y no envía el formulario', async () => {
    const w = montarTres()
    await input(w).setValue('acme')
    const evento = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true, bubbles: true })
    input(w).element.dispatchEvent(evento)
    await w.vm.$nextTick()
    expect(evento.defaultPrevented).toBe(true)
    expect(w.emitted('update:modelValue')?.some((e) => e[0] !== null)).toBeFalsy()
    expect(w.find('[role="listbox"]').exists()).toBe(true)
    w.unmount()
  })

  it('Enter con la lista cerrada o con menos de 3 letras no elige nada', async () => {
    const w = montarTres()
    await input(w).setValue('ac')
    await input(w).trigger('keydown', { key: 'Enter' })
    expect(w.emitted('update:modelValue')?.some((e) => e[0] !== null)).toBeFalsy()
    w.unmount()
  })

  it('ArrowDown da la vuelta de la última opción a la primera', async () => {
    const w = montarTres()
    await input(w).setValue('acme')
    for (let i = 0; i < 3; i++) await input(w).trigger('keydown', { key: 'ArrowDown' })
    expect(input(w).attributes('aria-activedescendant')).toBe('prv-opcion-2')
    await input(w).trigger('keydown', { key: 'ArrowDown' })
    expect(input(w).attributes('aria-activedescendant')).toBe('prv-opcion-0')
    w.unmount()
  })

  it('ArrowUp desde la primera opción da la vuelta a la última', async () => {
    const w = montarTres()
    await input(w).setValue('acme')
    await input(w).trigger('keydown', { key: 'ArrowDown' })
    await input(w).trigger('keydown', { key: 'ArrowUp' })
    expect(input(w).attributes('aria-activedescendant')).toBe('prv-opcion-2')
    w.unmount()
  })

  it('ArrowUp con la lista cerrada la abre y activa la última opción', async () => {
    const w = montarTres()
    await input(w).setValue('acme')
    await input(w).trigger('keydown', { key: 'Escape' })
    await input(w).trigger('keydown', { key: 'ArrowUp' })
    expect(input(w).attributes('aria-activedescendant')).toBe('prv-opcion-2')
    w.unmount()
  })

  // BUG (menor): con la lista abierta y ninguna opción activa, ArrowUp activa la penúltima (índice n-2) en vez de la última (ARIA APG:
  // «Up Arrow» desde el campo va a la última opción). Causa: mover(-1) hace (-1 - 1 + n) % n. Con 3 opciones debería ser 'prv-opcion-2'.
  it('ArrowUp con la lista abierta y sin opción activa activa la última opción', async () => {
    const w = montarTres()
    await input(w).setValue('acme')
    await input(w).trigger('keydown', { key: 'ArrowUp' })
    expect(input(w).attributes('aria-activedescendant')).toBe('prv-opcion-2')
    w.unmount()
  })

  it('las flechas no hacen nada si no hay opciones (menos de 3 letras o sin coincidencias)', async () => {
    const w = montarTres()
    await input(w).setValue('ac')
    await input(w).trigger('keydown', { key: 'ArrowDown' })
    expect(input(w).attributes('aria-activedescendant')).toBeUndefined()
    await input(w).setValue('xyz')
    await input(w).trigger('keydown', { key: 'ArrowUp' })
    expect(input(w).attributes('aria-activedescendant')).toBeUndefined()
    expect(input(w).attributes('aria-expanded')).toBe('false')
    w.unmount()
  })

  it('las flechas previenen el desplazamiento de la página', async () => {
    const w = montarTres()
    await input(w).setValue('acme')
    const evento = new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true, bubbles: true })
    input(w).element.dispatchEvent(evento)
    expect(evento.defaultPrevented).toBe(true)
    w.unmount()
  })

  it('el blur cierra la lista sin elegir', async () => {
    const w = montarTres()
    await input(w).setValue('acme')
    expect(w.find('[role="listbox"]').exists()).toBe(true)
    await input(w).trigger('blur')
    expect(w.find('[role="listbox"]').exists()).toBe(false)
    expect(w.emitted('update:modelValue')?.some((e) => e[0] !== null)).toBeFalsy()
    w.unmount()
  })

  it('volver a enfocar con texto sin elección reabre la lista', async () => {
    const w = montarTres()
    await input(w).setValue('acme')
    await input(w).trigger('blur')
    await input(w).trigger('focus')
    expect(w.find('[role="listbox"]').exists()).toBe(true)
    w.unmount()
  })

  it('enfocar después de elegir no reabre la lista', async () => {
    const w = montarTres()
    await input(w).setValue('acme')
    await w.findAll('[role="option"]')[0]!.trigger('click')
    await input(w).trigger('blur')
    await input(w).trigger('focus')
    expect(w.find('[role="listbox"]').exists()).toBe(false)
    w.unmount()
  })

  it('Escape con la lista abierta no borra el texto ni la elección', async () => {
    const w = montarTres()
    await input(w).setValue('acme')
    await input(w).trigger('keydown', { key: 'Escape' })
    expect((input(w).element as HTMLInputElement).value).toBe('acme')
    expect(w.emitted('update:texto')?.at(-1)?.[0]).toBe('acme')
    w.unmount()
  })

  it('Escape cuando ya está cerrada y hay una opción elegida borra texto y elección', async () => {
    const w = montarTres()
    await input(w).setValue('acme')
    await w.findAll('[role="option"]')[0]!.trigger('click')
    await input(w).trigger('keydown', { key: 'Escape' })
    expect(w.emitted('update:texto')?.at(-1)?.[0]).toBe('')
    expect(w.emitted('update:modelValue')?.at(-1)?.[0]).toBeNull()
    w.unmount()
  })

  it('Escape con el campo vacío y cerrado no emite nada', async () => {
    const w = montarTres()
    await input(w).trigger('keydown', { key: 'Escape' })
    expect(w.emitted('update:texto')).toBeUndefined()
    w.unmount()
  })

  it('escribir después de elegir limpia la selección y vuelve a buscar con lo nuevo', async () => {
    const w = montarTres()
    await input(w).setValue('acme')
    await w.findAll('[role="option"]')[1]!.trigger('click')
    expect(w.find('[role="listbox"]').exists()).toBe(false)
    await input(w).setValue('acme c')
    expect(w.emitted('update:modelValue')?.at(-1)?.[0]).toBeNull()
    expect(w.findAll('[role="option"]').map((o) => o.find('b').text())).toEqual(['Acme C'])
    w.unmount()
  })

  it('al volver a escribir se reinicia la opción activa', async () => {
    const w = montarTres()
    await input(w).setValue('acme')
    await input(w).trigger('keydown', { key: 'ArrowDown' })
    await input(w).trigger('keydown', { key: 'ArrowDown' })
    await input(w).setValue('acme ')
    expect(input(w).attributes('aria-activedescendant')).toBeUndefined()
    w.unmount()
  })

  it('exactamente 3 letras abre la lista; el anuncio dice cuántos resultados hay (singular y plural)', async () => {
    const w = montarTres()
    await input(w).setValue('acm')
    expect(w.find('#prv-estado').text()).toBe('3 resultados')
    await input(w).setValue('acme c')
    expect(w.find('#prv-estado').text()).toBe('1 resultado')
    w.unmount()
  })

  it('el slot vacío no aparece con menos de 3 letras ni con la lista cerrada', async () => {
    const w = montarTres()
    await input(w).setValue('xy')
    expect(w.find('.app-combo__vacio').exists()).toBe(false)
    await input(w).setValue('xyz')
    expect(w.find('.app-combo__vacio').exists()).toBe(true)
    await input(w).trigger('keydown', { key: 'Escape' })
    expect(w.find('.app-combo__vacio').exists()).toBe(false)
    w.unmount()
  })

  it('una consulta de solo espacios no muestra mensaje ni lista', async () => {
    const w = montarTres()
    await input(w).setValue('     ')
    expect(w.find('[role="listbox"]').exists()).toBe(false)
    expect(w.find('#prv-estado').text()).toBe('')
    w.unmount()
  })
})
