/**
 * VinculoEgreso: modos de vínculo (contrato o proyecto / sin vínculo), clientes ofrecidos y referencia
 * (CP-02.2.6 y CP-02.2.7). Ya no hay vínculo a facturas.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent, h, ref } from 'vue'
import { reiniciarSupabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import { datosDeEgresos } from '@/__tests__/apoyo/montarEgresos'
import { useEgresosStore } from '@/stores/egresos'
import VinculoEgreso, { type VinculoForm } from '../VinculoEgreso.vue'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

let wrapper: VueWrapper | null = null
const vinculo = ref<VinculoForm>({ modo: 'referencia', clienteId: '', referencia: '' })

/** Anfitrión mínimo: enlaza el v-model del componente a una ref que la prueba puede leer. */
const Anfitrion = defineComponent({
  setup: () => () =>
    h(VinculoEgreso, {
      modelValue: vinculo.value,
      'onUpdate:modelValue': (v: VinculoForm) => (vinculo.value = v),
    }),
})

async function montar(inicial: Partial<VinculoForm> = {}): Promise<VueWrapper> {
  vinculo.value = { modo: 'referencia', clienteId: '', referencia: '', ...inicial }
  const store = useEgresosStore()
  await store.cargarApoyo()
  wrapper = mount(Anfitrion, { attachTo: document.body })
  await flushPromises()
  return wrapper
}

const campo = (id: string) => wrapper!.find(id)
const chip = (texto: string) => wrapper!.findAll('.itu-chip').find((c) => c.text() === texto)!

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeEgresos()
})
afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ''
})

describe('Modo sin vínculo y modo referencia', () => {
  it('empieza en "A un contrato o proyecto" y "Sin vínculo" oculta los campos de referencia (CP-02.2.6)', async () => {
    await montar()
    expect(chip('A un contrato o proyecto').classes()).toContain('itu-chip--on')
    expect(campo('#egr-cliente').exists()).toBe(true)
    await chip('Sin vínculo').trigger('click')
    expect(vinculo.value.modo).toBe('ninguno')
    expect(campo('#egr-cliente').exists()).toBe(false)
  })

  it('"A un contrato o proyecto" ofrece solo clientes activos', async () => {
    await montar({ modo: 'referencia' })
    const clientes = campo('#egr-cliente').findAll('option').map((o) => o.text())
    expect(clientes).toEqual(['Elige un cliente', 'Brickell Dental', 'Brickell Dental Group'])
  })

  it('lista los contratos y los proyectos no cerrados del cliente elegido', async () => {
    await montar({ modo: 'referencia', clienteId: '1' })
    const opciones = campo('#egr-referencia').findAll('option').map((o) => o.text())
    expect(opciones).toContain('CTR-007 · Vigente')
    expect(opciones).toContain('CTR-003 · Vencido')
    expect(opciones).toContain('PRY-1287 · Migración a la nube')
    expect(opciones).toContain('PRY-1200 · Firewall')
    expect(opciones.some((o) => o.includes('PRY-1100'))).toBe(false)
    expect(opciones.some((o) => o.includes('CTR-010'))).toBe(false)
  })

  it('cambiar el cliente limpia la referencia (CP-02.2.7)', async () => {
    await montar({ modo: 'referencia', clienteId: '1', referencia: 'CTR-007' })
    await campo('#egr-cliente').setValue('')
    expect(vinculo.value.clienteId).toBe('')
    expect(vinculo.value.referencia).toBe('')
  })

  it('elegir una referencia la guarda en el vínculo', async () => {
    await montar({ modo: 'referencia', clienteId: '1' })
    await campo('#egr-referencia').setValue('PRY-1287')
    expect(vinculo.value.referencia).toBe('PRY-1287')
  })
})

describe('Sin vínculo a líneas de factura (X5)', () => {
  it('solo ofrece dos modos: "A un contrato o proyecto" y "Sin vínculo"', async () => {
    await montar()
    const textos = wrapper!.findAll('.itu-chip').map((c) => c.text())
    expect(textos).toEqual(['A un contrato o proyecto', 'Sin vínculo'])
    expect(wrapper!.text().toLowerCase()).not.toContain('factura')
  })

  it('el modo referencia pide cliente y contrato o proyecto, sin selector de factura ni de línea', async () => {
    await montar({ modo: 'referencia', clienteId: '1' })
    expect(campo('#egr-cliente').exists()).toBe(true)
    expect(campo('#egr-referencia').exists()).toBe(true)
    expect(wrapper!.findAll('select')).toHaveLength(2)
    expect(wrapper!.find('[id*="factura"]').exists()).toBe(false)
    expect(wrapper!.find('[id*="linea"]').exists()).toBe(false)
  })

  it('un modo viejo "factura" no activa ningún chip ni muestra campos de referencia', async () => {
    await montar({ modo: 'factura' as unknown as VinculoForm['modo'] })
    expect(wrapper!.findAll('.itu-chip--on')).toHaveLength(0)
    expect(campo('#egr-cliente').exists()).toBe(false)
  })
})
