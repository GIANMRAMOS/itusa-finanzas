/** Roles del sistema (D1): un usuario puede tener varios a la vez. */
export const ROLES = ['analista', 'aprobador', 'cierre', 'maestros', 'gerencia', 'admin'] as const

export type Rol = (typeof ROLES)[number]

export function esRol(valor: unknown): valor is Rol {
  return typeof valor === 'string' && (ROLES as readonly string[]).includes(valor)
}

export const ETIQUETA_ROL: Record<Rol, string> = {
  analista: 'Analista de finanzas',
  aprobador: 'Aprobador de egresos',
  cierre: 'Responsable de cierre',
  maestros: 'Administrador de maestros',
  gerencia: 'Gerencia / AM',
  admin: 'Administrador del sistema',
}
