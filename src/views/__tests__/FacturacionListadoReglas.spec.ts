/**
 * Listado de facturas: filtros combinados de año, pago y búsqueda sin tildes ni mayúsculas, estados vacíos,
 * pie y acceso por rol. Cubre HU-01.5 Esc. 1 a 3 y CP-01.5.1 a CP-01.5.4.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { reiniciarSupabaseFalso, responderTabla } from '@/__tests__/apoyo/supabaseFalso'
import { abrirFacturacion, datosDeFacturacion, desmontar, FACTURAS } from '@/__tests__/apoyo/montarFacturacion'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeFacturacion()
})
afterEach(desmontar)

const base = FACTURAS[3]!
const fila = (extra: Record<string, unknown>) => ({ ...base, ...extra })

const CINCO = [
  fila({ id: 21, num: 3901, cliente_efectivo_nombre: 'Brickell Dental Group', total: 1000, descripciones: 'Soporte mensual' }),
  fila({ id: 22, num: 3902, cliente_efectivo_nombre: 'Doral Logistics', total: 500, descripciones: 'Instalación de cámaras' }),
  fila({ id: 23, num: 3903, cliente_efectivo_nombre: 'Brickell Dental Group', total: 700, descripciones: 'Pendiente' }),
  fila({ id: 24, num: 3904, cliente_efectivo_nombre: 'Brickell Dental Group', total: 300, descripciones: 'Visita' }),
  fila({ id: 25, num: 3700, fecha: '2025-12-10', mes: '2025-12-01', cliente_efectivo_nombre: 'Brickell Dental Group', total: 900, descripciones: 'Contrato anual' }),
]

const filas = (w: VueWrapper): string[] => w.findAll('tbody tr').map((f) => f.text())
const numeros = (w: VueWrapper): string[] => w.findAll('tbody tr').map((f) => f.find('td[data-label="Factura"]').text())
const buscar = async (w: VueWrapper, texto: string) => {
  await w.find('input[type=search]').setValue(texto)
  await flushPromises()
}
const anio = async (w: VueWrapper, valor: string) => {
  await w.find('.app-fsel select').setValue(valor)
  await flushPromises()
}

describe('Año y búsqueda combinados (Esc. 1, CP-01.5.1)', () => {
  beforeEach(() => responderTabla('v_facturas_listado', CINCO))

  it('por defecto muestra el año del "hoy" del servidor, ordenado por número descendente, y el selector lo refleja', async () => {
    const { w } = await abrirFacturacion('/facturacion', ['finanzas'])
    expect(numeros(w)).toEqual(['3904', '3903', '3902', '3901'])
    const select = w.find('.app-fsel select')
    expect((select.element as HTMLSelectElement).value).toBe('2026')
    expect(select.findAll('option').map((o) => o.text())).toEqual(['2026', '2025', 'Todos'])
  })

  it('año + "Brickell": solo coincidencias y el pie se recalcula', async () => {
    const { w } = await abrirFacturacion('/facturacion', ['finanzas'])
    await buscar(w, 'Brickell')
    expect(numeros(w)).toEqual(['3904', '3903', '3901'])
    expect(w.find('tfoot').text()).toContain('$2,000.00')
    expect(w.text()).toContain('3 facturas')
  })

  it('cambiar el año a 2025 y a "Todos" cambia las filas y los totales', async () => {
    const { w } = await abrirFacturacion('/facturacion', ['finanzas'])
    await anio(w, '2025')
    expect(numeros(w)).toEqual(['3700'])
    expect(w.find('tfoot').text()).toContain('$900.00')
    await anio(w, 'Todos')
    expect(numeros(w)).toEqual(['3904', '3903', '3902', '3901', '3700'])
    expect(w.find('tfoot').text()).toContain('$3,400.00')
    expect(w.text()).toContain('5 facturas')
  })

  it('no hay chips de estado: ya no existen borrador, emitida ni anulada', async () => {
    const { w } = await abrirFacturacion('/facturacion', ['finanzas'])
    expect(w.findAll('.itu-chip')).toHaveLength(0)
    expect(w.text()).not.toContain('Borrador')
    expect(w.text()).not.toContain('Anulada')
  })

  it('la búsqueda mira número, cliente y descripción de línea', async () => {
    const { w } = await abrirFacturacion('/facturacion', ['finanzas'])
    await buscar(w, '3902')
    expect(numeros(w)).toEqual(['3902'])
    await buscar(w, 'doral')
    expect(numeros(w)).toEqual(['3902'])
    await buscar(w, 'soporte')
    expect(numeros(w)).toEqual(['3901'])
  })
})

describe('Filtro «Pago» combinado con año y búsqueda (F11)', () => {
  const pagada = { cobrada_el: '2026-11-30', cobrada: true }
  const MEZCLA = [
    fila({ id: 21, num: 3901, cliente_efectivo_nombre: 'Brickell Dental Group', total: 1000, ...pagada }),
    fila({ id: 22, num: 3902, cliente_efectivo_nombre: 'Doral Logistics', total: 500 }),
    fila({ id: 23, num: 3903, cliente_efectivo_nombre: 'Brickell Dental Group', total: 700 }),
    fila({ id: 25, num: 3700, fecha: '2025-12-10', mes: '2025-12-01', cliente_efectivo_nombre: 'Brickell Dental Group', total: 900, ...pagada, cobrada_el: '2025-12-20' }),
  ]
  const pago = async (w: VueWrapper, valor: string) => {
    await w.findAll('.app-fsel select')[1]!.setValue(valor)
    await flushPromises()
  }
  beforeEach(() => responderTabla('v_facturas_listado', MEZCLA))

  it('el resumen cuenta pendientes de pago y pagadas del año', async () => {
    const { w } = await abrirFacturacion('/facturacion', ['finanzas'])
    expect(w.text()).toContain('3 facturas · 2 pendientes de pago · 1 pagadas')
  })

  it('«Pendientes de pago» y «Pagadas» filtran, y el pie se recalcula', async () => {
    const { w } = await abrirFacturacion('/facturacion', ['finanzas'])
    await pago(w, 'pendientes')
    expect(numeros(w)).toEqual(['3903', '3902'])
    expect(w.find('tfoot').text()).toContain('$1,200.00')
    await pago(w, 'pagadas')
    expect(numeros(w)).toEqual(['3901'])
  })

  it('se combina con el año y con la búsqueda', async () => {
    const { w } = await abrirFacturacion('/facturacion', ['finanzas'])
    await pago(w, 'pagadas')
    await anio(w, 'Todos')
    expect(numeros(w)).toEqual(['3901', '3700'])
    await buscar(w, 'doral')
    expect(w.text()).toContain('No hay facturas con estos filtros')
    await buscar(w, 'brickell')
    expect(numeros(w)).toEqual(['3901', '3700'])
  })
})

describe('Búsqueda sin tildes ni mayúsculas (CP-01.5.2)', () => {
  beforeEach(() => responderTabla('v_facturas_listado', CINCO))

  it.each(['BRICKELL', 'brickell', 'BrIcKeLl', 'Bríckell', '  brickell  '])('«%s» da el mismo resultado que «Brickell»', async (texto) => {
    const { w } = await abrirFacturacion('/facturacion', ['finanzas'])
    await buscar(w, 'Brickell')
    const esperado = numeros(w)
    expect(esperado).toEqual(['3904', '3903', '3901'])
    await buscar(w, texto)
    expect(numeros(w)).toEqual(esperado)
  })

  it('una descripción con tilde se encuentra sin tilde y en mayúsculas', async () => {
    const { w } = await abrirFacturacion('/facturacion', ['finanzas'])
    await buscar(w, 'INSTALACION')
    expect(numeros(w)).toEqual(['3902'])
    await buscar(w, 'cámaras')
    expect(numeros(w)).toEqual(['3902'])
  })

  it('borrar la búsqueda restaura el listado', async () => {
    const { w } = await abrirFacturacion('/facturacion', ['finanzas'])
    await buscar(w, 'zzzz')
    expect(filas(w)).toHaveLength(1)
    await buscar(w, '')
    expect(numeros(w)).toHaveLength(4)
  })
})

describe('Estados vacíos (Esc. 2 y 3, CP-01.5.3 y CP-01.5.4)', () => {
  it('sin coincidencias: título y sugerencia exactos, sin pie', async () => {
    responderTabla('v_facturas_listado', CINCO)
    const { w } = await abrirFacturacion('/facturacion', ['finanzas'])
    await buscar(w, 'zzzz')
    expect(w.find('.app-empty').text()).toContain('No hay facturas con estos filtros')
    expect(w.find('.app-empty').text()).toContain('Prueba con otro año o limpia la búsqueda.')
    expect(w.find('tfoot').exists()).toBe(false)
    expect(w.text()).toContain('0 facturas')
  })

  it('el selector de año solo ofrece los años con facturas', async () => {
    responderTabla('v_facturas_listado', CINCO.filter((f) => f.fecha.startsWith('2026')))
    const { w } = await abrirFacturacion('/facturacion', ['finanzas'])
    expect(w.find('.app-fsel select').findAll('option').map((o) => o.text())).toEqual(['2026', 'Todos'])
  })

  it('sin facturas en absoluto, el listado muestra el vacío y "0 facturas"', async () => {
    responderTabla('v_facturas_listado', [])
    const { w } = await abrirFacturacion('/facturacion', ['finanzas'])
    expect(w.find('.app-empty').text()).toContain('No hay facturas con estos filtros')
    expect(w.text()).toContain('0 facturas')
  })
})

describe('Acceso por rol al listado (HU-11.3)', () => {
  beforeEach(() => responderTabla('v_facturas_listado', CINCO))

  it.each(['finanzas', 'gerencia', 'admin'])('el rol %s ve el listado completo con su pie', async (rol) => {
    const { w } = await abrirFacturacion('/facturacion', [rol])
    expect(numeros(w)).toHaveLength(4)
    expect(w.find('tfoot').text()).toContain('$2,500.00')
  })

  it.each(['finanzas', 'gerencia', 'admin'])('el rol %s abre el detalle de una factura (solo lectura)', async (rol) => {
    const { w, router } = await abrirFacturacion('/facturacion', [rol])
    await w.findAll('tbody tr').find((f) => f.text().includes('3901'))!.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.fullPath).toBe('/facturacion/3901')
  })

  it('un error de lectura traducido no deja filas ni pie', async () => {
    responderTabla('v_facturas_listado', null, new TypeError('Failed to fetch'))
    const { w } = await abrirFacturacion('/facturacion', ['finanzas'])
    expect(w.find('.itu-note--error').text()).toBe('No se pudo conectar con el servidor. Revisa tu conexión.')
    expect(w.findAll('tbody td[data-label="Factura"]')).toHaveLength(0)
    expect(w.find('tfoot').exists()).toBe(false)
  })
})
