import { describe, expect, it } from 'vitest'
import { rutas } from '../rutas'
import { SECCIONES_MENU } from '../menu'

function nombresDeRutas(registros: typeof rutas): string[] {
  return registros.flatMap((r) => [typeof r.name === 'string' ? r.name : '', ...nombresDeRutas(r.children ?? [])])
}

describe('menú', () => {
  it('tiene las 3 secciones en orden', () => {
    expect(SECCIONES_MENU.map((s) => s.titulo)).toEqual(['Operación', 'Maestros', 'Control'])
  })

  it('tiene 18 ítems con las etiquetas exactas y en orden', () => {
    expect(SECCIONES_MENU.flatMap((s) => s.items.map((i) => i.etiqueta))).toEqual([
      'Inicio', 'Facturación', 'Egresos', 'Horas y tickets', 'Carga masiva',
      'Clientes', 'Servicios', 'Contratos', 'Proyectos', 'Personal', 'Categorías de gasto', 'Proveedores', 'Parámetros',
      'Cierre de periodo', 'Reportes', 'Bitácora', 'Ayuda', 'Usuarios',
    ])
  })

  it('Usuarios es el último ítem de Control', () => {
    const control = SECCIONES_MENU.find((s) => s.titulo === 'Control')
    expect(control?.items.at(-1)?.etiqueta).toBe('Usuarios')
  })

  it('cada ítem apunta a una ruta con nombre existente', () => {
    const nombres = nombresDeRutas(rutas)
    for (const item of SECCIONES_MENU.flatMap((s) => s.items)) expect(nombres).toContain(item.ruta)
  })
})

describe('rutas', () => {
  const plano = (registros: typeof rutas): typeof rutas => registros.flatMap((r) => [r, ...plano(r.children ?? [])])

  it('solo /ingresar es pública', () => {
    const publicas = plano(rutas).filter((r) => r.meta?.publica)
    expect(publicas.map((r) => r.name)).toEqual(['ingresar'])
  })

  it('solo usuarios exige admin entre las rutas del menú', () => {
    const items = new Set(SECCIONES_MENU.flatMap((s) => s.items.map((i) => i.ruta)))
    const restringidas = plano(rutas).filter((r) => items.has(String(r.name)) && r.meta?.roles)
    expect(restringidas.map((r) => [r.name, r.meta?.roles])).toEqual([['usuarios', ['admin']]])
  })

  it('el panel de nueva factura exige analista y está marcado como panel', () => {
    const panel = plano(rutas).find((r) => r.name === 'facturacion-nueva')
    expect(panel?.meta).toMatchObject({ roles: ['analista'], panel: true })
  })

  it('todas las rutas con nombre usan vistas lazy', () => {
    for (const r of plano(rutas)) {
      if (r.name && 'component' in r) expect(String(r.component)).toMatch(/import/)
    }
  })
})
