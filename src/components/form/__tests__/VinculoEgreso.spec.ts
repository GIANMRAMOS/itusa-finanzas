/**
 * VinculoEgreso: modos de vínculo, búsqueda de la factura con debounce, línea propuesta y referencia
 * (CP-02.2.1, CP-02.2.2, CP-02.2.3, CP-02.2.6 y CP-02.2.7).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent, h, ref } from 'vue'
import { reiniciarSupabaseFalso, responderTabla, supabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import { datosDeEgresos, esperarBusqueda, FACTURA_3890, LINEAS_3884, responderFactura } from '@/__tests__/apoyo/montarEgresos'
import type { FacturaBuscada } from '@/dominio/egreso'
import { useEgresosStore } from '@/stores/egresos'
import VinculoEgreso, { type VinculoForm } from '../VinculoEgreso.vue'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

let wrapper: VueWrapper | null = null
const vinculo = ref<VinculoForm>({ modo: 'factura', facturaNum: '', lineaN: '', clienteId: '', referencia: '' })
const factura = ref<FacturaBuscada | null>(null)

/** Anfitrión mínimo: enlaza los dos v-model del componente a refs que la prueba puede leer. */
const Anfitrion = defineComponent({
  props: { grupo: { type: String, default: 'hardware_materiales' } },
  setup: (props) => () =>
    h(VinculoEgreso, {
      modelValue: vinculo.value,
      'onUpdate:modelValue': (v: VinculoForm) => (vinculo.value = v),
      factura: factura.value,
      'onUpdate:factura': (f: FacturaBuscada | null) => (factura.value = f),
      grupo: props.grupo,
    }),
})

async function montar(inicial: Partial<VinculoForm> = {}): Promise<VueWrapper> {
  vinculo.value = { modo: 'factura', facturaNum: '', lineaN: '', clienteId: '', referencia: '', ...inicial }
  const store = useEgresosStore()
  await store.cargarApoyo()
  wrapper = mount(Anfitrion, { attachTo: document.body })
  await flushPromises()
  return wrapper
}

const campo = (id: string) => wrapper!.find(id)
const chip = (texto: string) => wrapper!.findAll('.itu-chip').find((c) => c.text() === texto)!
const consultasDeFactura = (): number => supabaseFalso.from.mock.calls.filter((c) => c[0] === 'v_facturas_listado').length

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeEgresos()
  factura.value = null
})
afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ''
})

describe('Modo factura', () => {
  it('empieza en "A una factura emitida" con el número vacío y sin consultar', async () => {
    await montar()
    expect(chip('A una factura emitida').classes()).toContain('itu-chip--on')
    expect(wrapper!.text()).toContain('Escribe el número')
    expect(consultasDeFactura()).toBe(0)
    expect(factura.value).toEqual({ buscada: '', fila: null, lineas: [] })
  })

  it('espera el debounce, busca la factura y propone la línea del grupo con su resumen (CP-02.2.1)', async () => {
    await montar()
    await campo('#egr-factura').setValue('3884')
    expect(consultasDeFactura()).toBe(0)
    await esperarBusqueda()
    expect(consultasDeFactura()).toBe(1)
    expect(wrapper!.text()).toContain('Brickell Dental Group · 2026-11-20 · Recurrente CTR-007 · $1,300.00')
    expect((campo('#egr-linea').element as HTMLSelectElement).value).toBe('1')
    const opciones = campo('#egr-linea').findAll('option').map((o) => o.text())
    expect(opciones).toEqual(['3884-1 · MI:MS:HW · $300.00', '3884-2 · MI:MS:LI · $1,000.00'])
    expect(wrapper!.text()).toContain('Licencias→LI · Hardware→HW · Técnicos→LA')
    expect(factura.value?.fila?.num).toBe(3884)
  })

  it('el grupo licencias propone la línea de tipo LI', async () => {
    const w = await montar({ facturaNum: '3884' })
    await w.setProps({ grupo: 'licencias' })
    await esperarBusqueda()
    expect((campo('#egr-linea').element as HTMLSelectElement).value).toBe('2')
  })

  it('elegir otra línea la guarda en el vínculo; cambiar el número la limpia', async () => {
    await montar({ facturaNum: '3884' })
    await esperarBusqueda()
    await campo('#egr-linea').setValue('2')
    expect(vinculo.value.lineaN).toBe('2')
    await campo('#egr-factura').setValue('3885')
    expect(vinculo.value.lineaN).toBe('')
  })

  it('una factura que no existe muestra el texto de ayuda y sin resumen (CP-02.2.2)', async () => {
    responderFactura(null)
    await montar()
    await campo('#egr-factura').setValue('99999')
    await esperarBusqueda()
    expect(wrapper!.text()).toContain('La factura no existe o no está emitida')
    expect(campo('#egr-linea').exists()).toBe(false)
    expect(factura.value?.fila).toBeNull()
  })

  it('una factura en borrador no ofrece líneas (CP-02.2.3)', async () => {
    responderFactura(FACTURA_3890, LINEAS_3884)
    await montar()
    await campo('#egr-factura').setValue('3890')
    await esperarBusqueda()
    expect(wrapper!.text()).toContain('La factura no existe o no está emitida')
    expect(campo('#egr-linea').exists()).toBe(false)
  })

  it('un número no numérico no consulta la factura', async () => {
    await montar()
    await campo('#egr-factura').setValue('abc')
    await esperarBusqueda()
    expect(factura.value).toEqual({ buscada: 'abc', fila: null, lineas: [] })
    expect(consultasDeFactura()).toBe(0)
  })

  it('un error de lectura se muestra traducido en el campo', async () => {
    responderTabla('v_facturas_listado', null, { code: '42501' })
    await montar()
    await campo('#egr-factura').setValue('3884')
    await esperarBusqueda()
    expect(wrapper!.text()).toContain('No tienes permiso para esta acción.')
  })
})

describe('Modo sin vínculo y modo referencia', () => {
  it('"Todavía no tiene factura" oculta los campos de factura y de referencia (CP-02.2.6)', async () => {
    await montar()
    await chip('Todavía no tiene factura').trigger('click')
    expect(vinculo.value.modo).toBe('ninguno')
    expect(campo('#egr-factura').exists()).toBe(false)
    expect(campo('#egr-cliente').exists()).toBe(false)
  })

  it('"A un contrato o proyecto" ofrece solo clientes activos y no unificados', async () => {
    await montar({ modo: 'referencia' })
    const clientes = campo('#egr-cliente').findAll('option').map((o) => o.text())
    expect(clientes).toEqual(['Elige un cliente', 'Brickell Dental Group'])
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
