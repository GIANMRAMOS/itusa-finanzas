import { describe, expect, it } from 'vitest'
import { ROLES, esRol, type Rol } from '../roles'
import { MATRIZ_PERMISOS, accionesDe, cumpleRoles, puede, type Accion } from '../permisos'

// Tabla escrita a mano (HU-11.3 + decisión A del plan para admin). Si cambia MATRIZ_PERMISOS, esto falla.
const ESPERADO: Record<Accion, Rol[]> = {
  consultar: ['analista', 'aprobador', 'cierre', 'maestros', 'gerencia', 'admin'],
  'factura.registrar': ['analista'],
  'factura.anular': ['analista'],
  'egreso.registrar': ['analista'],
  'egreso.vincular': ['analista'],
  'horas.registrar': ['analista'],
  'carga.contabilizar': ['analista'],
  'lote.revertir': ['analista'],
  'egreso.aprobar': ['aprobador'],
  'egreso.eliminar': ['analista'],
  'egreso.anular': ['aprobador'],
  'mes.cerrar': ['cierre'],
  'mes.reabrir': ['cierre'],
  'maestros.editar': ['maestros'],
  'maestros.eliminar': ['maestros'],
  'reportes.ver': ['analista', 'aprobador', 'cierre', 'maestros', 'gerencia', 'admin'],
  'reportes.descargar': ['analista', 'aprobador', 'cierre', 'maestros', 'gerencia', 'admin'],
  'bitacora.ver': ['analista', 'aprobador', 'cierre', 'maestros', 'gerencia', 'admin'],
  'usuarios.administrar': ['admin'],
}

const CASOS = (Object.keys(ESPERADO) as Accion[]).flatMap((accion) =>
  ROLES.map((rol) => ({ accion, rol, permitido: ESPERADO[accion].includes(rol) })),
)

describe('matriz de permisos (CP-11.3.5)', () => {
  it('la tabla esperada cubre todas las acciones de la matriz y viceversa', () => {
    expect(Object.keys(ESPERADO).sort()).toEqual(Object.keys(MATRIZ_PERMISOS).sort())
  })

  it.each(CASOS)('rol $rol sobre $accion: permitido = $permitido', ({ accion, rol, permitido }) => {
    expect(puede([rol], accion)).toBe(permitido)
  })

  it('camino feliz: cada rol puede su acción característica', () => {
    expect(puede(['analista'], 'factura.registrar')).toBe(true)
    expect(puede(['aprobador'], 'egreso.aprobar')).toBe(true)
    expect(puede(['cierre'], 'mes.reabrir')).toBe(true)
    expect(puede(['maestros'], 'maestros.editar')).toBe(true)
    expect(puede(['admin'], 'usuarios.administrar')).toBe(true)
  })

  it('admin solo administra usuarios además de leer: no registra, aprueba, cierra ni edita maestros', () => {
    const acciones = accionesDe(['admin'])
    expect(acciones).toContain('usuarios.administrar')
    expect(acciones).toContain('consultar')
    expect(acciones).not.toContain('factura.registrar')
    expect(acciones).not.toContain('egreso.aprobar')
    expect(acciones).not.toContain('mes.cerrar')
    expect(acciones).not.toContain('mes.reabrir')
    expect(acciones).not.toContain('maestros.editar')
  })

  it('solo admin administra usuarios', () => {
    for (const rol of ROLES) expect(puede([rol], 'usuarios.administrar')).toBe(rol === 'admin')
  })
})

describe('CP-11.3.1: gerencia solo lectura', () => {
  it('sus únicas acciones son consultar, reportes y bitácora', () => {
    expect(accionesDe(['gerencia']).sort()).toEqual(
      ['bitacora.ver', 'consultar', 'reportes.descargar', 'reportes.ver'].sort(),
    )
  })

  it('no puede registrar, aprobar, cerrar, reabrir ni editar', () => {
    for (const accion of [
      'factura.registrar', 'egreso.registrar', 'horas.registrar', 'egreso.aprobar',
      'mes.cerrar', 'mes.reabrir', 'maestros.editar',
    ] as Accion[]) {
      expect(puede(['gerencia'], accion)).toBe(false)
    }
  })
})

describe('CP-11.3.3: reabrir mes solo con el rol de cierre', () => {
  it.each(ROLES.filter((r) => r !== 'cierre'))('el rol %s no puede reabrir', (rol) => {
    expect(puede([rol], 'mes.reabrir')).toBe(false)
  })

  it('el rol cierre sí puede reabrir y cerrar', () => {
    expect(puede(['cierre'], 'mes.reabrir')).toBe(true)
    expect(puede(['cierre'], 'mes.cerrar')).toBe(true)
  })
})

describe('CP-11.3.4: autoaprobación (varios roles)', () => {
  it('analista + aprobador registra y aprueba', () => {
    expect(puede(['analista', 'aprobador'], 'egreso.registrar')).toBe(true)
    expect(puede(['analista', 'aprobador'], 'egreso.aprobar')).toBe(true)
  })

  it('analista sin aprobador no puede aprobar', () => {
    expect(puede(['analista'], 'egreso.aprobar')).toBe(false)
  })

  it('accionesDe une los permisos de todos los roles sin duplicar', () => {
    const acciones = accionesDe(['analista', 'aprobador'])
    expect(acciones).toContain('egreso.aprobar')
    expect(acciones).toContain('factura.registrar')
    expect(new Set(acciones).size).toBe(acciones.length)
  })
})

describe('bordes de permisos', () => {
  it('sin roles no puede nada, ni consultar', () => {
    expect(puede([], 'consultar')).toBe(false)
    expect(accionesDe([])).toEqual([])
  })

  it('cumpleRoles: sin roles requeridos basta tener algún rol', () => {
    expect(cumpleRoles(['gerencia'], undefined)).toBe(true)
    expect(cumpleRoles(['gerencia'], [])).toBe(true)
    expect(cumpleRoles([], undefined)).toBe(false)
    expect(cumpleRoles([], [])).toBe(false)
  })

  it('cumpleRoles: con requeridos exige alguno de ellos', () => {
    expect(cumpleRoles(['analista'], ['admin'])).toBe(false)
    expect(cumpleRoles(['analista', 'admin'], ['admin'])).toBe(true)
    expect(cumpleRoles([], ['admin'])).toBe(false)
  })

  it('esRol acepta solo los seis roles del sistema', () => {
    for (const rol of ROLES) expect(esRol(rol)).toBe(true)
    expect(esRol('superusuario')).toBe(false)
    expect(esRol('Admin')).toBe(false)
    expect(esRol(null)).toBe(false)
    expect(esRol(undefined)).toBe(false)
    expect(esRol(5)).toBe(false)
  })
})
