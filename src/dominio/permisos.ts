import { ROLES, type Rol } from './roles'

/** Acciones de la matriz de permisos (HU-11.3). Solo para decidir qué mostrar: la seguridad real está en RLS y RPC. */
export type Accion =
  | 'consultar'
  | 'factura.registrar'
  | 'factura.anular'
  | 'egreso.registrar'
  | 'egreso.vincular'
  | 'horas.registrar'
  | 'carga.contabilizar'
  | 'lote.revertir'
  | 'egreso.aprobar'
  | 'egreso.eliminar'
  | 'egreso.anular'
  | 'mes.cerrar'
  | 'mes.reabrir'
  | 'maestros.editar'
  | 'maestros.eliminar'
  | 'reportes.ver'
  | 'reportes.descargar'
  | 'bitacora.ver'
  | 'usuarios.administrar'

export const MATRIZ_PERMISOS: Readonly<Record<Accion, readonly Rol[]>> = {
  consultar: ROLES,
  'factura.registrar': ['analista'],
  'factura.anular': ['analista'],
  'egreso.registrar': ['analista'],
  'egreso.vincular': ['analista'],
  'horas.registrar': ['analista'],
  'carga.contabilizar': ['analista'],
  'lote.revertir': ['analista'],
  // Incluye aprobar, rechazar y los propios (D1).
  'egreso.aprobar': ['aprobador'],
  // Eliminar un pendiente lo hace quien registra (D40); anular un aprobado, solo el aprobador (D42).
  'egreso.eliminar': ['analista'],
  'egreso.anular': ['aprobador'],
  'mes.cerrar': ['cierre'],
  // Reabrir un mes lo hace solo quien tiene el rol de cierre (D2).
  'mes.reabrir': ['cierre'],
  // Clientes, servicios, contratos, proyectos, personal, categorías, proveedores y parámetros.
  'maestros.editar': ['maestros'],
  // Eliminar un maestro sin uso (D38).
  'maestros.eliminar': ['maestros'],
  'reportes.ver': ROLES,
  'reportes.descargar': ROLES,
  'bitacora.ver': ROLES,
  'usuarios.administrar': ['admin'],
}

const TODAS_LAS_ACCIONES = Object.keys(MATRIZ_PERMISOS) as Accion[]

/** Un usuario puede la acción si alguno de sus roles la permite (unión de permisos). */
export function puede(roles: readonly Rol[], accion: Accion): boolean {
  return MATRIZ_PERMISOS[accion].some((rol) => roles.includes(rol))
}

export function accionesDe(roles: readonly Rol[]): Accion[] {
  return TODAS_LAS_ACCIONES.filter((accion) => puede(roles, accion))
}

/**
 * Regla de navegación: sin roles requeridos basta con tener al menos un rol
 * (cualquier usuario con sesión válida); con roles requeridos, debe tener alguno de ellos.
 */
export function cumpleRoles(roles: readonly Rol[], requeridos?: readonly Rol[]): boolean {
  if (!requeridos || requeridos.length === 0) return roles.length > 0
  return requeridos.some((rol) => roles.includes(rol))
}
