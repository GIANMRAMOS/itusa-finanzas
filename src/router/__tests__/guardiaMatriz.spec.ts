import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { RouteRecordRaw, Router } from 'vue-router'
import { crearRouterDePrueba } from '@/__tests__/apoyo/enrutadorFalso'
import { configurarUsuario, reiniciarSupabaseFalso, sesionGuardada } from '@/__tests__/apoyo/supabaseFalso'
import { ROLES, type Rol } from '@/dominio/roles'
import { MATRIZ_PERMISOS, type Accion } from '@/dominio/permisos'
import { rutas } from '@/router/rutas'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

/*
 * Matriz ruta x rol de la guardia, escrita a mano e independiente de meta.roles (si solo leyera el meta, un error
 * en el meta pasaría inadvertido). Además se comprueba que los paneles de escritura exigen los mismos roles que la
 * acción correspondiente de MATRIZ_PERMISOS (así guardia, botones y SQL no se desalinean).
 */

const TODOS: Rol[] = [...ROLES]
const SIN_CONSULTA: Rol[] = ['admin', 'finanzas', 'operaciones', 'gerencia']
const FINANZAS: Rol[] = ['finanzas', 'admin']
const ADMIN: Rol[] = ['admin']
const REFERENCIAS: Rol[] = ['admin', 'operaciones']
const PERSONAL: Rol[] = ['admin', 'finanzas']

const TABLA: [string, Rol[]][] = [
  // Abiertas a cualquier rol con sesión
  ['/', TODOS], ['/horas', TODOS], ['/reportes', TODOS], ['/reportes/ventas', TODOS], ['/ayuda', TODOS],
  // Secciones que consulta no abre
  ['/facturacion', SIN_CONSULTA], ['/facturacion/12', SIN_CONSULTA],
  ['/egresos', SIN_CONSULTA], ['/egresos/5', SIN_CONSULTA],
  ['/carga', SIN_CONSULTA], ['/carga/lotes/3', SIN_CONSULTA],
  ['/maestros/clientes', SIN_CONSULTA], ['/maestros/clientes/7', SIN_CONSULTA],
  ['/maestros/servicios', SIN_CONSULTA], ['/maestros/servicios/MI:HD:LA', SIN_CONSULTA],
  ['/maestros/servicios/subservicio/IN/NSu', SIN_CONSULTA], ['/maestros/categorias/nivel/categoria/GAD', SIN_CONSULTA],
  ['/maestros/contratos', SIN_CONSULTA], ['/maestros/contratos/1', SIN_CONSULTA],
  ['/maestros/proyectos', SIN_CONSULTA], ['/maestros/proyectos/1', SIN_CONSULTA],
  ['/maestros/personal', SIN_CONSULTA], ['/maestros/personal/1', SIN_CONSULTA],
  ['/maestros/categorias', SIN_CONSULTA], ['/maestros/categorias/1', SIN_CONSULTA],
  ['/maestros/proveedores', SIN_CONSULTA], ['/maestros/proveedores/1', SIN_CONSULTA],
  ['/maestros/parametros', SIN_CONSULTA], ['/cierre', SIN_CONSULTA], ['/cierre/2026-11', SIN_CONSULTA], ['/bitacora', SIN_CONSULTA],
  // Paneles de escritura
  ['/egresos/nuevo', FINANZAS],
  // Facturación de un proyecto o contrato (factura.asignar)
  ['/maestros/proyectos/1/facturacion', FINANZAS], ['/maestros/contratos/1/facturacion', FINANZAS],
  ['/maestros/clientes/nuevo', ADMIN], ['/maestros/clientes/7/editar', ADMIN],
  ['/maestros/servicios/nuevo', ADMIN], ['/maestros/categorias/nueva', ADMIN], ['/maestros/proveedores/nuevo', ADMIN],
  ['/maestros/contratos/nuevo', REFERENCIAS], ['/maestros/proyectos/nuevo', REFERENCIAS], ['/maestros/proyectos/1/editar', REFERENCIAS],
  ['/maestros/personal/nuevo', PERSONAL],
  ['/admin/usuarios', ADMIN],
]

const CASOS = TABLA.flatMap(([ruta, permitidos]) =>
  ROLES.map((rol) => ({ ruta, rol, permitido: permitidos.includes(rol) })),
)

let router: Router

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  router = crearRouterDePrueba()
})

describe('guardia: matriz ruta x rol', () => {
  it.each(CASOS)('$rol en $ruta: permitido = $permitido', async ({ ruta, rol, permitido }) => {
    sesionGuardada('u-1')
    configurarUsuario({ roles: [rol] })
    await router.push(ruta)
    const nombre = router.currentRoute.value.name
    if (permitido) {
      expect(nombre, `${rol} debería entrar a ${ruta}`).not.toBe('sin-permiso')
      expect(nombre).not.toBe('ingresar')
      expect(nombre).not.toBe('no-encontrada')
    } else {
      expect(nombre, `${rol} no debería entrar a ${ruta}`).toBe('sin-permiso')
    }
  })

  it('con varios roles basta uno: consulta + operaciones entra a /maestros/proyectos/nuevo', async () => {
    sesionGuardada('u-1')
    configurarUsuario({ roles: ['consulta', 'operaciones'] })
    await router.push('/maestros/proyectos/nuevo')
    expect(router.currentRoute.value.name).toBe('proyectos-nuevo')
  })

  it('un rol desconocido (viejo o inventado) no entra a ninguna sección protegida', async () => {
    for (const ruta of ['/egresos', '/cierre', '/maestros/clientes/nuevo', '/admin/usuarios', '/bitacora']) {
      setActivePinia(createPinia())
      reiniciarSupabaseFalso()
      router = crearRouterDePrueba()
      sesionGuardada('u-1')
      configurarUsuario({ roles: ['analista'] })
      await router.push(ruta)
      expect(router.currentRoute.value.name, ruta).not.toBe(router.resolve(ruta).name)
    }
  })

  it('la tabla cubre todas las rutas con nombre de la app (una ruta nueva sin fila falla aquí)', () => {
    const resueltas = new Set(TABLA.map(([ruta]) => router.resolve(ruta).name))
    const nombres = new Set<string>()
    const recorrer = (lista: RouteRecordRaw[]) => {
      for (const r of lista) {
        if (typeof r.name === 'string') nombres.add(r.name)
        if (r.children) recorrer(r.children)
      }
    }
    recorrer(rutas)
    // Rutas que se evalúan aparte: la pública de acceso, la de aviso (su nombre es el resultado de la denegación) y la comodín.
    nombres.delete('ingresar')
    nombres.delete('sin-permiso')
    nombres.delete('no-encontrada')
    const sinFila = [...nombres].filter((n) => !resueltas.has(n))
    expect(sinFila).toEqual([])
  })
})

describe('guardia: paneles de escritura = acción de la matriz de permisos', () => {
  const PANEL_A_ACCION: Record<string, Accion> = {
    'egresos-nuevo': 'egreso.registrar',
    'clientes-nuevo': 'maestros.editar',
    'clientes-editar': 'maestros.editar',
    'servicios-nuevo': 'maestros.editar',
    'categorias-nueva': 'maestros.editar',
    'proveedores-nuevo': 'maestros.editar',
    'contratos-nuevo': 'referencias.editar',
    'proyectos-nuevo': 'referencias.editar',
    'proyectos-editar': 'referencias.editar',
    'personal-nuevo': 'personal.editar',
    'proyectos-facturacion': 'factura.asignar',
    'contratos-facturacion': 'factura.asignar',
    usuarios: 'usuarios.administrar',
  }

  /** Rutas (aplanadas) cuyo propio meta exige roles distintos de "todas las secciones sin consulta". */
  function aplanar(lista: RouteRecordRaw[], acumulado: RouteRecordRaw[] = []): RouteRecordRaw[] {
    for (const r of lista) {
      acumulado.push(r)
      if (r.children) aplanar(r.children, acumulado)
    }
    return acumulado
  }
  const TODAS = aplanar(rutas)

  it.each(Object.entries(PANEL_A_ACCION).map(([ruta, accion]) => ({ ruta, accion })))(
    '$ruta exige exactamente los roles de $accion',
    ({ ruta, accion }) => {
      const registro = TODAS.find((r) => r.name === ruta)
      expect(registro, `existe la ruta ${ruta}`).toBeDefined()
      const roles = (registro?.meta?.roles ?? []) as Rol[]
      expect([...roles].sort()).toEqual([...MATRIZ_PERMISOS[accion]].sort())
    },
  )

  it('todo panel con roles propios (panel de acción) figura en el mapa de arriba', () => {
    const paneles = TODAS.filter((r) => r.meta?.panel && r.meta?.roles).map((r) => r.name as string)
    expect(paneles.filter((n) => !(n in PANEL_A_ACCION))).toEqual([])
  })
})
