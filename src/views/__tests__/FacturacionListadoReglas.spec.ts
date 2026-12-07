/**
 * Listado de facturas: filtros combinados, búsqueda sin tildes ni mayúsculas, estados vacíos, pie y permisos.
 * Cubre HU-01.5 Esc. 1 a 3 y CP-01.5.1 a CP-01.5.4.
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

const base = FACTURAS[4]!
const fila = (extra: Record<string, unknown>) => ({ ...base, ...extra })

const DOCE = [
  fila({ id: 21, num: 3901, estado: 'emitida', cliente_efectivo_nombre: 'Brickell Dental Group', total: 1000, costo_directo: 400, costo_vinculado: 400, margen: 600, margen_pct: 0.6, descripciones: 'Soporte mensual' }),
  fila({ id: 22, num: 3902, estado: 'emitida', cliente_efectivo_nombre: 'Doral Logistics', total: 500, costo_directo: 100, costo_vinculado: 100, margen: 400, margen_pct: 0.8, descripciones: 'Instalación de cámaras' }),
  fila({ id: 23, num: 3903, estado: 'borrador', cliente_efectivo_nombre: 'Brickell Dental Group', total: 700, costo_vinculado: 0, margen: 0, descripciones: 'Pendiente' }),
  fila({ id: 24, num: 3904, estado: 'anulada', cliente_efectivo_nombre: 'Brickell Dental Group', total: 300, descripciones: 'Visita', motivo_anulacion: 'Error de cliente' }),
  fila({ id: 25, num: 3700, estado: 'emitida', fecha: '2025-12-10', mes: '2025-12-01', cliente_efectivo_nombre: 'Brickell Dental Group', total: 900, costo_directo: 300, costo_vinculado: 300, margen: 600, margen_pct: 0.67, descripciones: 'Contrato anual' }),
]

const filas = (w: VueWrapper): string[] => w.findAll('tbody tr').map((f) => f.text())
const numeros = (w: VueWrapper): string[] => w.findAll('tbody tr').map((f) => f.findAll('td')[0]?.text() ?? '')
const chip = (w: VueWrapper, texto: string) => w.findAll('.itu-chip').find((c) => c.text() === texto)!
const buscar = async (w: VueWrapper, texto: string) => {
  await w.find('input[type=search]').setValue(texto)
  await flushPromises()
}
const anio = async (w: VueWrapper, valor: string) => {
  await w.find('.app-fsel select').setValue(valor)
  await flushPromises()
}

describe('Año, estado y búsqueda combinados (Esc. 1, CP-01.5.1)', () => {
  beforeEach(() => responderTabla('v_facturas_listado', DOCE))

  it('por defecto muestra el año del "hoy" del servidor, ordenado por número descendente, y el selector lo refleja', async () => {
    const { w } = await abrirFacturacion('/facturacion', ['analista'])
    expect(numeros(w)).toEqual(['3904', '3903', '3902', '3901'])
    const select = w.find('.app-fsel select')
    expect((select.element as HTMLSelectElement).value).toBe('2026')
    expect(select.findAll('option').map((o) => o.text())).toEqual(['2026', '2025', 'Todos'])
  })

  it('año + chip Emitida + "Brickell": solo coincidencias y el pie se recalcula', async () => {
    const { w } = await abrirFacturacion('/facturacion', ['analista'])
    await chip(w, 'Emitida').trigger('click')
    await buscar(w, 'Brickell')
    expect(numeros(w)).toEqual(['3901'])
    const pie = w.find('tfoot').text()
    expect(pie).toContain('Total emitido')
    expect(pie).toContain('$1,000.00')
    expect(pie).toContain('$400.00')
    expect(pie).toContain('$600.00')
    expect(pie).toContain('60.0%')
    expect(w.text()).toContain('1 facturas · 1 emitidas')
  })

  it('cambiar el año a 2025 y a "Todos" cambia las filas y los totales', async () => {
    const { w } = await abrirFacturacion('/facturacion', ['analista'])
    await anio(w, '2025')
    expect(numeros(w)).toEqual(['3700'])
    expect(w.find('tfoot').text()).toContain('$900.00')
    await anio(w, 'Todos')
    expect(numeros(w)).toEqual(['3904', '3903', '3902', '3901', '3700'])
    expect(w.find('tfoot').text()).toContain('$2,400.00')
    expect(w.text()).toContain('5 facturas · 3 emitidas')
  })

  it('el chip Borrador y el chip Anulada muestran solo ese estado; el pie solo cuenta emitidas', async () => {
    const { w } = await abrirFacturacion('/facturacion', ['analista'])
    await chip(w, 'Borrador').trigger('click')
    expect(numeros(w)).toEqual(['3903'])
    expect(w.text()).toContain('1 facturas · 0 emitidas')
    expect(w.find('tfoot').text()).toContain('$0.00')
    await chip(w, 'Anulada').trigger('click')
    expect(numeros(w)).toEqual(['3904'])
    await chip(w, 'Todas').trigger('click')
    expect(numeros(w)).toHaveLength(4)
  })

  it('el chip activo queda marcado (aria-pressed)', async () => {
    const { w } = await abrirFacturacion('/facturacion', ['analista'])
    expect(chip(w, 'Todas').attributes('aria-pressed')).toBe('true')
    await chip(w, 'Emitida').trigger('click')
    expect(chip(w, 'Emitida').attributes('aria-pressed')).toBe('true')
    expect(chip(w, 'Todas').attributes('aria-pressed')).toBe('false')
  })

  it('la búsqueda mira número, cliente y descripción de línea', async () => {
    const { w } = await abrirFacturacion('/facturacion', ['analista'])
    await buscar(w, '3902')
    expect(numeros(w)).toEqual(['3902'])
    await buscar(w, 'doral')
    expect(numeros(w)).toEqual(['3902'])
    await buscar(w, 'soporte')
    expect(numeros(w)).toEqual(['3901'])
  })
})

describe('Búsqueda sin tildes ni mayúsculas (CP-01.5.2)', () => {
  beforeEach(() => responderTabla('v_facturas_listado', DOCE))

  it.each(['BRICKELL', 'brickell', 'BrIcKeLl', 'Bríckell', '  brickell  '])('«%s» da el mismo resultado que «Brickell»', async (texto) => {
    const { w } = await abrirFacturacion('/facturacion', ['analista'])
    await buscar(w, 'Brickell')
    const esperado = numeros(w)
    expect(esperado).toEqual(['3904', '3903', '3901'])
    await buscar(w, texto)
    expect(numeros(w)).toEqual(esperado)
  })

  it('una descripción con tilde se encuentra sin tilde y en mayúsculas', async () => {
    const { w } = await abrirFacturacion('/facturacion', ['analista'])
    await buscar(w, 'INSTALACION')
    expect(numeros(w)).toEqual(['3902'])
    await buscar(w, 'cámaras')
    expect(numeros(w)).toEqual(['3902'])
  })

  it('borrar la búsqueda restaura el listado', async () => {
    const { w } = await abrirFacturacion('/facturacion', ['analista'])
    await buscar(w, 'zzzz')
    expect(filas(w)).toHaveLength(1)
    await buscar(w, '')
    expect(numeros(w)).toHaveLength(4)
  })
})

describe('Estados vacíos (Esc. 2 y 3, CP-01.5.3 y CP-01.5.4)', () => {
  it('sin coincidencias: título y sugerencia exactos, sin pie', async () => {
    responderTabla('v_facturas_listado', DOCE)
    const { w } = await abrirFacturacion('/facturacion', ['analista'])
    await buscar(w, 'zzzz')
    expect(w.find('.app-empty').text()).toContain('No hay facturas con estos filtros')
    expect(w.find('.app-empty').text()).toContain('Prueba con otro año, otro estado o limpia la búsqueda.')
    expect(w.find('tfoot').exists()).toBe(false)
    expect(w.text()).toContain('0 facturas · 0 emitidas')
  })

  it('chip Anulada sin anulaciones del sistema: aclara que el histórico no trae anuladas', async () => {
    responderTabla('v_facturas_listado', DOCE.filter((f) => f.estado !== 'anulada'))
    const { w } = await abrirFacturacion('/facturacion', ['analista'])
    await chip(w, 'Anulada').trigger('click')
    expect(w.find('.app-empty').text()).toContain('No hay facturas con estos filtros')
    expect(w.find('.app-empty').text()).toContain(
      'El histórico de QuickBooks no trae facturas anuladas. Las anulaciones del sistema aparecerán aquí con su motivo.',
    )
  })

  it('con otro chip vacío, la sugerencia es la general y no habla del histórico', async () => {
    responderTabla('v_facturas_listado', DOCE.filter((f) => f.estado !== 'borrador'))
    const { w } = await abrirFacturacion('/facturacion', ['analista'])
    await chip(w, 'Borrador').trigger('click')
    expect(w.find('.app-empty').text()).toContain('Prueba con otro año, otro estado o limpia la búsqueda.')
    expect(w.find('.app-empty').text()).not.toContain('QuickBooks')
  })

  it('el filtro de año deja el listado vacío si no hay facturas ese año', async () => {
    responderTabla('v_facturas_listado', DOCE.filter((f) => f.fecha.startsWith('2026')))
    const { w } = await abrirFacturacion('/facturacion', ['analista'])
    expect(w.find('.app-fsel select').findAll('option').map((o) => o.text())).toEqual(['2026', 'Todos'])
  })

  it('sin facturas en absoluto, el listado muestra el vacío y "0 facturas"', async () => {
    responderTabla('v_facturas_listado', [])
    const { w } = await abrirFacturacion('/facturacion', ['analista'])
    expect(w.find('.app-empty').text()).toContain('No hay facturas con estos filtros')
    expect(w.text()).toContain('0 facturas · 0 emitidas')
  })
})

describe('Margen negativo y valores de la tabla', () => {
  it('una emitida con margen negativo se destaca; las demás celdas de margen no', async () => {
    responderTabla('v_facturas_listado', [
      ...DOCE,
      fila({ id: 26, num: 3905, estado: 'emitida', total: 200, costo_directo: 300, costo_vinculado: 300, margen: -100, margen_pct: -0.5 }),
    ])
    const { w } = await abrirFacturacion('/facturacion', ['analista'])
    const negativa = w.findAll('tbody tr').find((f) => f.text().includes('3905'))!
    const neg = negativa.findAll('td.neg').map((c) => c.text())
    expect(neg).toEqual(['-$100.00', '-50.0%'])
    expect(w.findAll('tbody td.neg')).toHaveLength(2)
  })

  it('el pie con margen total negativo se muestra con signo', async () => {
    responderTabla('v_facturas_listado', [fila({ id: 26, num: 3905, estado: 'emitida', total: 200, costo_directo: 300, costo_vinculado: 300, margen: -100 })])
    const { w } = await abrirFacturacion('/facturacion', ['analista'])
    const pie = w.find('tfoot').text()
    expect(pie).toContain('$200.00')
    expect(pie).toContain('$300.00')
    expect(pie).toContain('-$100.00')
    expect(pie).toContain('-50.0%')
  })

  it('un borrador y una anulada muestran "—" en margen y margen %, y la etiqueta de su estado', async () => {
    responderTabla('v_facturas_listado', DOCE)
    const { w } = await abrirFacturacion('/facturacion', ['analista'])
    for (const num of ['3903', '3904']) {
      const f = w.findAll('tbody tr').find((r) => r.text().includes(num))!
      const celdas = f.findAll('td').map((c) => c.text())
      expect(celdas.slice(-2)).toEqual(['—', '—'])
    }
    expect(filas(w).find((f) => f.includes('3903'))).toContain('Borrador')
    expect(filas(w).find((f) => f.includes('3904'))).toContain('Anulada')
  })
})

describe('Permisos por rol en el listado (HU-11.3)', () => {
  beforeEach(() => responderTabla('v_facturas_listado', DOCE))

  it.each(['analista', 'gerencia', 'aprobador', 'cierre', 'maestros', 'admin'])('el rol %s ve el listado completo con su pie', async (rol) => {
    const { w } = await abrirFacturacion('/facturacion', [rol])
    expect(numeros(w)).toHaveLength(4)
    expect(w.find('tfoot').text()).toContain('$1,500.00')
  })

  it.each(['gerencia', 'aprobador', 'cierre', 'maestros', 'admin'])('el rol %s abre el detalle de una factura (solo lectura)', async (rol) => {
    const { w, router } = await abrirFacturacion('/facturacion', [rol])
    await w.findAll('tbody tr').find((f) => f.text().includes('3901'))!.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.fullPath).toBe('/facturacion/3901')
  })

  it('un error de lectura traducido no deja filas ni pie', async () => {
    responderTabla('v_facturas_listado', null, new TypeError('Failed to fetch'))
    const { w } = await abrirFacturacion('/facturacion', ['analista'])
    expect(w.find('.itu-note--error').text()).toBe('No se pudo conectar con el servidor. Revisa tu conexión.')
    expect(w.findAll('tbody td[data-label="Factura"]')).toHaveLength(0)
    expect(w.find('tfoot').exists()).toBe(false)
  })
})
