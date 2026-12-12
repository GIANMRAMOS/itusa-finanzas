/**
 * Permisos de las pantallas de maestros (HU-11.3 esc. 1, RLS en la BD): con rol admin se ven los botones
 * de crear/editar/guardar; contratos y proyectos también con operaciones y personal también con finanzas;
 * el resto de roles ve solo lectura, sin esos botones (no se renderizan).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { reiniciarSupabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import { abrirMaestro, datosDeMaestros, desmontarMaestro, textosDeAcciones } from '@/__tests__/apoyo/montarMaestros'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeMaestros()
})
afterEach(desmontarMaestro)

/** Roles sin permiso de edición según el tipo de pantalla (contratos y proyectos: operaciones; personal: finanzas). */
function rolesSoloLectura(ruta: string): string[] {
  if (/contratos|proyectos/.test(ruta)) return ['finanzas', 'gerencia']
  if (/personal/.test(ruta)) return ['operaciones', 'gerencia']
  return ['finanzas', 'operaciones', 'gerencia']
}

const LISTADOS: Array<[string, string, string]> = [
  ['Clientes', '/maestros/clientes', 'Nuevo cliente'],
  ['Servicios', '/maestros/servicios', 'Nuevo servicio'],
  ['Contratos', '/maestros/contratos', 'Nuevo contrato'],
  ['Proyectos', '/maestros/proyectos', 'Nuevo proyecto'],
  ['Personal', '/maestros/personal', 'Nuevo técnico'],
  ['Categorías', '/maestros/categorias', 'Nueva subcategoría'],
  ['Proveedores', '/maestros/proveedores', 'Nuevo proveedor'],
]

describe('listados de maestros: botón de crear según rol', () => {
  it.each(LISTADOS)('%s: con rol admin ve "%s"', async (_nombre, ruta, boton) => {
    const { w } = await abrirMaestro(ruta, ['admin'])
    const enlace = w.findAll('a').find((a) => a.text() === boton)
    expect(enlace).toBeDefined()
    expect(enlace?.attributes('href')).toMatch(/\/nuev[oa]$/)
  })

  it.each([
    ['Contratos', '/maestros/contratos', 'Nuevo contrato', 'operaciones'],
    ['Proyectos', '/maestros/proyectos', 'Nuevo proyecto', 'operaciones'],
    ['Personal', '/maestros/personal', 'Nuevo técnico', 'finanzas'],
  ])('%s (%s): el botón «%s» también lo ve el rol adicional de edición', async (_nombre, ruta, boton, rol) => {
    const { w } = await abrirMaestro(ruta, [rol])
    expect(w.findAll('a').some((a) => a.text() === boton)).toBe(true)
  })

  it.each(LISTADOS.flatMap(([n, r, b]) => rolesSoloLectura(r).map((rol) => [rol, n, r, b] as const)))(
    'con rol %s, %s es de solo lectura: sin botón de crear (%s, %s)',
    async (rol, _nombre, ruta, boton) => {
      const { w } = await abrirMaestro(ruta, [rol])
      expect(w.findAll('a, button').some((e) => e.text() === boton)).toBe(false)
      expect(w.find('table').exists()).toBe(true)
    },
  )
})

describe('proveedores: alta restringida al rol admin', () => {
  it('admin ve Guardar proveedor y Cancelar al editar; finanzas y gerencia solo Cerrar', async () => {
    await abrirMaestro('/maestros/proveedores/1', ['admin'])
    await flushPromises()
    expect(textosDeAcciones()).toEqual(expect.arrayContaining(['Guardar proveedor', 'Cancelar']))
    desmontarMaestro()
    for (const rol of ['finanzas', 'gerencia']) {
      setActivePinia(createPinia())
      await abrirMaestro('/maestros/proveedores/1', [rol])
      await flushPromises()
      expect(textosDeAcciones()).not.toContain('Guardar proveedor')
      expect(textosDeAcciones()).toContain('Cerrar')
      desmontarMaestro()
    }
  })

  it('maestros abre el alta y el panel dice «Guardar proveedor»', async () => {
    const { router } = await abrirMaestro('/maestros/proveedores/nuevo', ['admin'])
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('proveedores-nuevo')
    expect(textosDeAcciones()).toContain('Guardar proveedor')
  })

  it.each(['finanzas', 'gerencia'])('%s: «nuevo» lo redirige fuera del alta y no ve el panel de guardar', async (rol) => {
    const { router } = await abrirMaestro('/maestros/proveedores/nuevo', [rol])
    await flushPromises()
    expect(router.currentRoute.value.name).not.toBe('proveedores-nuevo')
    expect(textosDeAcciones()).not.toContain('Guardar proveedor')
  })

  it.each(['finanzas', 'gerencia'])('%s ve el listado con los proveedores en solo lectura', async (rol) => {
    const { w } = await abrirMaestro('/maestros/proveedores', [rol])
    expect(w.text()).toContain('CDW Corporation')
    expect(w.text()).toContain('Old Vendor Inc')
  })
})

describe('parámetros', () => {
  it('maestros ve "Guardar parámetros" y puede editar los campos', async () => {
    const { w } = await abrirMaestro('/maestros/parametros', ['admin'])
    expect(w.findAll('button').some((b) => b.text() === 'Guardar parámetros')).toBe(true)
    expect((w.find('#par-umbral').element as HTMLInputElement).disabled).toBe(false)
  })

  it.each(['finanzas', 'gerencia'])('%s solo lee: campos deshabilitados y sin botones de guardar', async (rol) => {
    const { w } = await abrirMaestro('/maestros/parametros', [rol])
    expect(w.findAll('button').some((b) => b.text() === 'Guardar parámetros')).toBe(false)
    expect(w.findAll('button').some((b) => b.text() === 'Descartar cambios')).toBe(false)
    for (const id of ['#par-umbral', '#par-alerta']) {
      expect((w.find(id).element as HTMLInputElement).disabled).toBe(true)
    }
    // Aun así ve los valores.
    expect((w.find('#par-umbral').element as HTMLInputElement).value).toBe('1000')
  })
})

describe('paneles de detalle: guardar solo con rol maestros', () => {
  const PANELES: Array<[string, string]> = [
    ['servicio', '/maestros/servicios/MI:HD:LA'],
    ['contrato', '/maestros/contratos/1'],
    ['técnico', '/maestros/personal/1'],
    ['subcategoría', '/maestros/categorias/1'],
  ]

  it.each(PANELES)('%s: maestros ve Guardar y Cancelar', async (_n, ruta) => {
    await abrirMaestro(ruta, ['admin'])
    await flushPromises()
    const acciones = textosDeAcciones()
    expect(acciones).toContain('Guardar')
    expect(acciones).toContain('Cancelar')
  })

  it.each(PANELES.flatMap(([n, r]) => rolesSoloLectura(r).map((rol) => [rol, n, r] as const)))(
    'con rol %s el panel de %s abre en solo lectura (sin Guardar, con Cerrar)',
    async (rol, _n, ruta) => {
      await abrirMaestro(ruta, [rol])
      await flushPromises()
      const acciones = textosDeAcciones()
      expect(acciones).not.toContain('Guardar')
      expect(acciones).toContain('Cerrar')
      expect(document.body.querySelector('.app-valid')).toBeNull()
    },
  )

  it('proyecto: "Editar proyecto" solo con rol maestros', async () => {
    await abrirMaestro('/maestros/proyectos/1', ['admin'])
    expect(textosDeAcciones()).toContain('Editar proyecto')
    desmontarMaestro()
    setActivePinia(createPinia())
    await abrirMaestro('/maestros/proyectos/1', ['gerencia'])
    expect(textosDeAcciones()).not.toContain('Editar proyecto')
  })

  it('cliente: "Editar cliente" solo con rol maestros y nunca hay unificación', async () => {
    await abrirMaestro('/maestros/clientes/1', ['admin'])
    let acciones = textosDeAcciones()
    expect(acciones).toContain('Editar cliente')
    expect(acciones.some((t) => t.startsWith('Unificar en'))).toBe(false)
    desmontarMaestro()
    for (const rol of ['finanzas', 'gerencia']) {
      setActivePinia(createPinia())
      await abrirMaestro('/maestros/clientes/1', [rol])
      acciones = textosDeAcciones()
      expect(acciones).not.toContain('Editar cliente')
      expect(acciones.some((t) => t.startsWith('Unificar en'))).toBe(false)
      // El resto de la ficha sigue visible (solo lectura).
      expect(document.body.textContent).toContain('Posibles duplicados')
      desmontarMaestro()
    }
  })
})
