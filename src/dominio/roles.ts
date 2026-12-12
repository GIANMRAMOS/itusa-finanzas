/** Roles del sistema (X9): un usuario puede tener varios a la vez. */
export const ROLES = ['admin', 'finanzas', 'operaciones', 'gerencia', 'consulta'] as const

export type Rol = (typeof ROLES)[number]

export function esRol(valor: unknown): valor is Rol {
  return typeof valor === 'string' && (ROLES as readonly string[]).includes(valor)
}

export const ETIQUETA_ROL: Record<Rol, string> = {
  admin: 'Administrador',
  finanzas: 'Finanzas',
  operaciones: 'Operaciones / Jefe de soporte',
  gerencia: 'Gerencia',
  consulta: 'Consulta',
}

/** Todos los roles salvo `consulta`: es el requisito de las secciones que `consulta` no puede abrir. */
export const ROLES_SIN_CONSULTA: Rol[] = ROLES.filter((rol) => rol !== 'consulta')
