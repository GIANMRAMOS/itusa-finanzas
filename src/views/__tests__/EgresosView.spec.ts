/**
 * Listado de Egresos: botón según rol, "Por aprobar", columnas, filtros, búsqueda, chip de la ruta y apertura del detalle
 * (CP-02.5.1 a CP-02.5.4 y permisos por rol).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { reiniciarSupabaseFalso, responderTabla } from '@/__tests__/apoyo/supabaseFalso'
import { abrirEgresos, datosDeEgresos, desmontar, EGRESOS } from '@/__tests__/apoyo/montarEgresos'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeEgresos()
})
afterEach(desmontar)

const botonRegistrar = (w: VueWrapper) => w.findAll('a').find((a) => a.text() === 'Registrar egreso')
const filasRegistro = (w: VueWrapper): string[] => w.findAll('#egr-registro tbody tr').map((f) => f.text())
const filasPorAprobar = (w: VueWrapper): string[] => w.findAll('#egr-por-aprobar tbody tr').map((f) => f.text())
const chip = (w: VueWrapper, texto: string) => w.findAll('.itu-chip').find((c) => c.text() === texto)!

describe('Egresos: botón "Registrar egreso" según rol', () => {
  it('analista lo ve y apunta al panel', async () => {
    const { w } = await abrirEgresos('/egresos', ['analista'])
    expect(botonRegistrar(w)?.attributes('href')).toBe('/egresos/nuevo')
  })

  it.each(['gerencia', 'aprobador', 'cierre', 'maestros', 'admin'])('el rol %s no lo ve (no se renderiza)', async (rol) => {
    const { w } = await abrirEgresos('/egresos', [rol])
    expect(botonRegistrar(w)).toBeUndefined()
    expect(w.text()).not.toContain('Registrar egreso')
  })

  it.each(['gerencia', 'aprobador', 'cierre', 'maestros', 'admin'])('el rol %s ve el listado completo', async (rol) => {
    const { w } = await abrirEgresos('/egresos', [rol])
    expect(filasRegistro(w)).toHaveLength(EGRESOS.length)
  })
})

describe('Egresos: encabezado y "Por aprobar" (CP-02.5.1 y CP-02.5.4)', () => {
  it('el subtítulo usa el umbral de los parámetros', async () => {
    const { w } = await abrirEgresos('/egresos', ['analista'])
    expect(w.text()).toContain('Desde $1,000 requiere aprobación; solo los aprobados afectan el resultado.')
  })

  it('muestra "Por aprobar (2)" con la clase attn y sus filas, incluido el histórico', async () => {
    const { w } = await abrirEgresos('/egresos', ['aprobador'])
    const seccion = w.find('#egr-por-aprobar')
    expect(seccion.find('h2').text()).toBe('Por aprobar (2)')
    expect(seccion.classes()).toContain('attn')
    expect(filasPorAprobar(w)).toHaveLength(2)
    expect(filasPorAprobar(w).join(' ')).toContain('Pax8')
    expect(filasPorAprobar(w).join(' ')).toContain('Ingram Micro')
  })

  it('sin pendientes muestra el estado vacío y quita la clase attn', async () => {
    responderTabla('v_egresos_listado', EGRESOS.filter((e) => e.estado !== 'pendiente'))
    const { w } = await abrirEgresos('/egresos', ['aprobador'])
    const seccion = w.find('#egr-por-aprobar')
    expect(seccion.find('h2').text()).toBe('Por aprobar (0)')
    expect(seccion.classes()).not.toContain('attn')
    expect(seccion.text()).toContain('No hay egresos por aprobar')
    expect(seccion.text()).toContain('Todo lo registrado sobre el umbral ya fue revisado.')
  })
})

describe('Egresos: registro, columnas y pie', () => {
  it('muestra las columnas, la etiqueta "sin vínculo" solo en directos y el pie con el total aprobado', async () => {
    const { w } = await abrirEgresos('/egresos', ['analista'])
    const encabezados = w.findAll('#egr-registro thead th').map((t) => t.text())
    expect(encabezados).toEqual(['Fecha', 'Proveedor', 'Categoría', 'Subcategoría', 'Naturaleza', 'Cliente', 'Línea de servicio', 'Vínculo', 'Estado', 'Monto'])
    expect(w.find('#egr-registro').text()).toContain('9 egresos')
    const graybar = filasRegistro(w).find((f) => f.includes('Graybar'))!
    expect(graybar).toContain('sin vínculo')
    const officeDepot = filasRegistro(w).find((f) => f.includes('Office Depot'))!
    expect(officeDepot).not.toContain('sin vínculo')
    const pie = w.find('#egr-registro tfoot').text()
    expect(pie).toContain('Total aprobado')
    expect(pie).toContain('$3,356.50')
  })

  it('ordena por fecha descendente', async () => {
    const { w } = await abrirEgresos('/egresos', ['analista'])
    expect(filasRegistro(w)[0]).toContain('Pax8')
    expect(filasRegistro(w).at(-1)).toContain('Insight')
  })
})

describe('Egresos: chips, naturaleza y búsqueda (CP-02.5.2 y CP-02.5.3)', () => {
  it('"Por aprobar" y "Rechazados" filtran por estado', async () => {
    const { w } = await abrirEgresos('/egresos', ['analista'])
    await chip(w, 'Por aprobar').trigger('click')
    expect(filasRegistro(w)).toHaveLength(2)
    expect(w.find('#egr-registro tfoot').text()).toContain('$0.00')
    await chip(w, 'Rechazados').trigger('click')
    expect(filasRegistro(w)).toHaveLength(1)
    expect(filasRegistro(w)[0]).toContain('Office Depot')
  })

  it('"Anulados" muestra solo los anulados con la etiqueta de estado y sin sumarlos al total', async () => {
    const { w } = await abrirEgresos('/egresos', ['analista'])
    await chip(w, 'Anulados').trigger('click')
    expect(filasRegistro(w)).toHaveLength(1)
    expect(filasRegistro(w)[0]).toContain('Anulado SA')
    expect(filasRegistro(w)[0]).toContain('Anulado')
    expect(w.find('#egr-registro tfoot').text()).toContain('$0.00')
  })

  it('"Directos sin vínculo en meses abiertos" excluye el de mes cerrado, el rechazado y el vinculado, y recalcula el pie', async () => {
    const { w } = await abrirEgresos('/egresos', ['analista'])
    await chip(w, 'Directos sin vínculo en meses abiertos').trigger('click')
    const proveedores = filasRegistro(w).join(' ')
    expect(filasRegistro(w)).toHaveLength(2)
    expect(proveedores).toContain('Graybar')
    expect(proveedores).toContain('Ingram Micro')
    expect(proveedores).not.toContain('Insight')
    expect(w.find('#egr-registro tfoot').text()).toContain('$450.00')
  })

  it('el selector de naturaleza combina con el chip', async () => {
    const { w } = await abrirEgresos('/egresos', ['analista'])
    await w.find('#egr-registro select').setValue('General')
    expect(filasRegistro(w)).toHaveLength(1)
    expect(filasRegistro(w)[0]).toContain('Office Depot')
    await w.find('#egr-registro select').setValue('Todas')
    expect(filasRegistro(w)).toHaveLength(9)
  })

  it('la búsqueda por código no distingue mayúsculas; también busca por proveedor sin tildes', async () => {
    const { w } = await abrirEgresos('/egresos', ['analista'])
    await w.find('input[type=search]').setValue('e-00001')
    expect(filasRegistro(w)).toHaveLength(1)
    expect(filasRegistro(w)[0]).toContain('CDW')
    await w.find('input[type=search]').setValue('PAX8')
    expect(filasRegistro(w)).toHaveLength(1)
  })

  it('sin coincidencias muestra el vacío con su sugerencia', async () => {
    const { w } = await abrirEgresos('/egresos', ['analista'])
    await w.find('input[type=search]').setValue('zzzz')
    expect(w.find('#egr-registro').text()).toContain('No hay egresos con estos filtros')
    expect(w.find('#egr-registro').text()).toContain('Prueba con otra naturaleza o limpia la búsqueda.')
  })

  it('?chip=Por aprobar preselecciona el chip al montar', async () => {
    const { w } = await abrirEgresos('/egresos?chip=Por aprobar', ['analista'])
    expect(chip(w, 'Por aprobar').classes()).toContain('itu-chip--on')
    expect(filasRegistro(w)).toHaveLength(2)
  })

  it('un chip desconocido en la ruta se ignora', async () => {
    const { w } = await abrirEgresos('/egresos?chip=Otro', ['analista'])
    expect(chip(w, 'Todos').classes()).toContain('itu-chip--on')
  })
})

describe('Egresos: apertura del detalle y errores', () => {
  it('pulsar una fila del registro abre /egresos/:id', async () => {
    const { w, router } = await abrirEgresos('/egresos', ['analista'])
    await w.findAll('#egr-registro tbody tr').find((f) => f.text().includes('Graybar'))!.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.fullPath).toBe('/egresos/4')
  })

  it('pulsar una fila de "Por aprobar" abre el detalle', async () => {
    const { w, router } = await abrirEgresos('/egresos', ['aprobador'])
    await w.findAll('#egr-por-aprobar tbody tr').find((f) => f.text().includes('Pax8'))!.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.fullPath).toBe('/egresos/2')
  })

  it('un error de lectura se muestra traducido', async () => {
    responderTabla('v_egresos_listado', null, { code: '42501' })
    const { w } = await abrirEgresos('/egresos', ['analista'])
    expect(w.find('.itu-note--error').text()).toBe('No tienes permiso para esta acción.')
  })
})
