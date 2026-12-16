import { describe, expect, it } from 'vitest'
import { ROLES, ROLES_SIN_CONSULTA, esRol, type Rol } from '../roles'
import { MATRIZ_PERMISOS, accionesDe, cumpleRoles, puede, type Accion } from '../permisos'

const TODOS: Rol[] = ['admin', 'finanzas', 'operaciones', 'gerencia', 'consulta']
const FINANZAS: Rol[] = ['finanzas', 'admin']

// Tabla escrita a mano (X9). Si cambia MATRIZ_PERMISOS, esto falla.
const ESPERADO: Record<Accion, Rol[]> = {
  consultar: TODOS,
  'egreso.registrar': FINANZAS,
  'egreso.vincular': FINANZAS,
  'carga.contabilizar': FINANZAS,
  'lote.revertir': FINANZAS,
  'factura.cobro': FINANZAS,
  'factura.asignar': FINANZAS,
  'egreso.aprobar': FINANZAS,
  'egreso.eliminar': FINANZAS,
  'egreso.anular': FINANZAS,
  'mes.cerrar': FINANZAS,
  'mes.reabrir': ['admin'],
  'maestros.editar': ['admin'],
  'maestros.eliminar': ['admin'],
  'referencias.editar': ['admin', 'operaciones'],
  'personal.editar': ['admin', 'finanzas'],
  'reportes.ver': TODOS,
  'reportes.descargar': TODOS,
  'reportes.financieros': ['admin', 'finanzas', 'operaciones', 'gerencia'],
  'bitacora.ver': ['admin', 'finanzas', 'operaciones', 'gerencia'],
  'usuarios.administrar': ['admin'],
}

const CASOS = (Object.keys(ESPERADO) as Accion[]).flatMap((accion) =>
  ROLES.map((rol) => ({ accion, rol, permitido: ESPERADO[accion].includes(rol) })),
)

describe('matriz de permisos (X9)', () => {
  it('la tabla esperada cubre todas las acciones de la matriz y viceversa', () => {
    expect(Object.keys(ESPERADO).sort()).toEqual(Object.keys(MATRIZ_PERMISOS).sort())
  })

  it.each(CASOS)('rol $rol sobre $accion: permitido = $permitido', ({ accion, rol, permitido }) => {
    expect(puede([rol], accion)).toBe(permitido)
  })

  it('camino feliz: cada rol puede su acción característica', () => {
    expect(puede(['finanzas'], 'egreso.aprobar')).toBe(true)
    expect(puede(['finanzas'], 'mes.cerrar')).toBe(true)
    expect(puede(['admin'], 'mes.reabrir')).toBe(true)
    expect(puede(['admin'], 'usuarios.administrar')).toBe(true)
    expect(puede(['operaciones'], 'referencias.editar')).toBe(true)
  })

  it('solo admin administra usuarios', () => {
    for (const rol of ROLES) expect(puede([rol], 'usuarios.administrar')).toBe(rol === 'admin')
  })

  it('las acciones retiradas ya no existen en la matriz', () => {
    for (const vieja of ['factura.registrar', 'factura.anular', 'horas.registrar']) {
      expect(Object.keys(MATRIZ_PERMISOS)).not.toContain(vieja)
    }
  })
})

describe('gerencia y consulta: solo lectura', () => {
  it('gerencia solo consulta, reportes (incluidos los financieros) y bitácora', () => {
    expect(accionesDe(['gerencia']).sort()).toEqual(
      ['bitacora.ver', 'consultar', 'reportes.descargar', 'reportes.financieros', 'reportes.ver'].sort(),
    )
  })

  it('consulta solo consulta y reportes no financieros; sin bitácora', () => {
    expect(accionesDe(['consulta']).sort()).toEqual(['consultar', 'reportes.descargar', 'reportes.ver'].sort())
  })

  it('ni gerencia ni consulta registran, aprueban, cierran, reabren ni editan', () => {
    for (const rol of ['gerencia', 'consulta'] as Rol[]) {
      for (const accion of [
        'egreso.registrar', 'egreso.aprobar', 'factura.cobro', 'factura.asignar', 'mes.cerrar', 'mes.reabrir', 'maestros.editar', 'referencias.editar', 'personal.editar',
      ] as Accion[]) {
        expect(puede([rol], accion)).toBe(false)
      }
    }
  })
})

describe('reabrir mes solo con el rol admin', () => {
  it.each(ROLES.filter((r) => r !== 'admin'))('el rol %s no puede reabrir', (rol) => {
    expect(puede([rol], 'mes.reabrir')).toBe(false)
  })

  it('finanzas cierra pero no reabre; admin hace ambas', () => {
    expect(puede(['finanzas'], 'mes.cerrar')).toBe(true)
    expect(puede(['finanzas'], 'mes.reabrir')).toBe(false)
    expect(puede(['admin'], 'mes.cerrar')).toBe(true)
    expect(puede(['admin'], 'mes.reabrir')).toBe(true)
  })
})

describe('varios roles', () => {
  it('finanzas registra y aprueba con un solo rol (se pierde la separación D42)', () => {
    expect(puede(['finanzas'], 'egreso.registrar')).toBe(true)
    expect(puede(['finanzas'], 'egreso.aprobar')).toBe(true)
    expect(puede(['finanzas'], 'egreso.anular')).toBe(true)
  })

  it('accionesDe une los permisos de todos los roles sin duplicar', () => {
    const acciones = accionesDe(['finanzas', 'operaciones'])
    expect(acciones).toContain('egreso.aprobar')
    expect(acciones).toContain('referencias.editar')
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
    expect(cumpleRoles(['finanzas'], ['admin'])).toBe(false)
    expect(cumpleRoles(['finanzas', 'admin'], ['admin'])).toBe(true)
    expect(cumpleRoles([], ['admin'])).toBe(false)
  })

  it('ROLES_SIN_CONSULTA son todos menos consulta', () => {
    expect(ROLES_SIN_CONSULTA).toEqual(['admin', 'finanzas', 'operaciones', 'gerencia'])
  })

  it('esRol acepta solo los cinco roles del sistema', () => {
    for (const rol of ROLES) expect(esRol(rol)).toBe(true)
    for (const vieja of ['analista', 'aprobador', 'cierre', 'maestros']) expect(esRol(vieja)).toBe(false)
    expect(esRol('superusuario')).toBe(false)
    expect(esRol('Admin')).toBe(false)
    expect(esRol(null)).toBe(false)
    expect(esRol(5)).toBe(false)
  })
})

describe('bordes de permisos: rol desconocido y varios roles', () => {
  const desconocido = ['superusuario', 'analista'] as unknown as Rol[]

  it('un rol desconocido no concede ninguna acción, ni consultar', () => {
    for (const accion of Object.keys(MATRIZ_PERMISOS) as Accion[]) expect(puede(desconocido, accion), accion).toBe(false)
    expect(accionesDe(desconocido)).toEqual([])
  })

  it('un rol desconocido junto a uno válido solo aporta los permisos del válido', () => {
    const roles = ['aprobador', 'consulta'] as unknown as Rol[]
    expect(accionesDe(roles).sort()).toEqual(accionesDe(['consulta']).sort())
    expect(puede(roles, 'egreso.registrar')).toBe(false)
  })

  it('un rol desconocido no cumple una ruta que exige roles ni una sin roles requeridos con lista vacía', () => {
    expect(cumpleRoles(desconocido, ['admin'])).toBe(false)
    expect(cumpleRoles([], undefined)).toBe(false)
  })

  it('mes.reabrir sigue siendo solo del admin aunque el usuario tenga todos los demás roles', () => {
    expect(puede(['finanzas', 'operaciones', 'gerencia', 'consulta'], 'mes.reabrir')).toBe(false)
    expect(puede(['consulta', 'admin'], 'mes.reabrir')).toBe(true)
  })

  it('operaciones con finanzas suma referencias.editar y el ciclo del egreso, sin mes.reabrir', () => {
    const acciones = accionesDe(['operaciones', 'finanzas'])
    expect(acciones).toContain('referencias.editar')
    expect(acciones).toContain('egreso.registrar')
    expect(acciones).not.toContain('mes.reabrir')
    expect(acciones).not.toContain('maestros.editar')
  })

  it('reportes.financieros no lo tiene consulta sola, pero sí si suma otro rol', () => {
    expect(puede(['consulta'], 'reportes.financieros')).toBe(false)
    expect(puede(['consulta', 'gerencia'], 'reportes.financieros')).toBe(true)
  })
})
