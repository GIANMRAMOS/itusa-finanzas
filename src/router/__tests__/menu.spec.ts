import { describe, expect, it } from 'vitest'
import { rutas } from '../rutas'
import { ROLES_SIN_CONSULTA } from '@/dominio/roles'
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
    const soloAdmin = plano(rutas).filter(
      (r) => items.has(String(r.name)) && r.meta?.roles && r.meta.roles.length === 1 && r.meta.roles[0] === 'admin',
    )
    expect(soloAdmin.map((r) => r.name)).toEqual(['usuarios'])
  })

  it('las secciones que consulta no puede abrir exigen ROLES_SIN_CONSULTA', () => {
    const cerradas = ['facturacion', 'egresos', 'carga', 'clientes', 'servicios', 'contratos', 'proyectos', 'personal', 'categorias', 'proveedores', 'parametros', 'cierre', 'bitacora']
    for (const nombre of cerradas) {
      expect(plano(rutas).find((r) => r.name === nombre)?.meta?.roles, nombre).toEqual(ROLES_SIN_CONSULTA)
    }
  })

  it('inicio, horas, reportes y ayuda quedan abiertas a cualquier rol', () => {
    for (const nombre of ['inicio', 'horas', 'reportes', 'ayuda']) {
      expect(plano(rutas).find((r) => r.name === nombre)?.meta?.roles, nombre).toBeUndefined()
    }
  })

  it('ya no existen las rutas de facturación nueva/editar ni de horas nuevo', () => {
    const nombres = plano(rutas).map((r) => r.name)
    for (const retirada of ['facturacion-nueva', 'facturacion-editar', 'horas-nuevo']) expect(nombres).not.toContain(retirada)
  })

  it('contratos y proyectos se editan con admin u operaciones; clientes solo con admin', () => {
    const roles = (n: string) => plano(rutas).find((r) => r.name === n)?.meta?.roles
    expect(roles('contratos-nuevo')).toEqual(['admin', 'operaciones'])
    expect(roles('proyectos-editar')).toEqual(['admin', 'operaciones'])
    expect(roles('clientes-nuevo')).toEqual(['admin'])
    expect(roles('personal-nuevo')).toEqual(['admin', 'finanzas'])
  })

  it('el panel de registrar egreso exige finanzas o admin y está marcado como panel', () => {
    const panel = plano(rutas).find((r) => r.name === 'egresos-nuevo')
    expect(panel?.meta).toMatchObject({ roles: ['finanzas', 'admin'], panel: true })
  })

  it('todas las rutas con nombre usan vistas lazy', () => {
    for (const r of plano(rutas)) {
      if (r.name && 'component' in r) expect(String(r.component)).toMatch(/import/)
    }
  })
})
