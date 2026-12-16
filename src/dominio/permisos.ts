import { ROLES, ROLES_SIN_CONSULTA, type Rol } from './roles'

/** Acciones de la matriz de permisos (HU-11.3). Solo para decidir qué mostrar: la seguridad real está en RLS y RPC. */
export type Accion =
  | 'consultar'
  | 'egreso.registrar'
  | 'egreso.vincular'
  | 'carga.contabilizar'
  | 'lote.revertir'
  | 'factura.cobro'
  | 'factura.asignar'
  | 'egreso.aprobar'
  | 'egreso.eliminar'
  | 'egreso.anular'
  | 'mes.cerrar'
  | 'mes.reabrir'
  | 'maestros.editar'
  | 'maestros.eliminar'
  | 'referencias.editar'
  | 'personal.editar'
  | 'reportes.ver'
  | 'reportes.descargar'
  | 'reportes.financieros'
  | 'bitacora.ver'
  | 'usuarios.administrar'

export const MATRIZ_PERMISOS: Readonly<Record<Accion, readonly Rol[]>> = {
  consultar: ROLES,
  'egreso.registrar': ['finanzas', 'admin'],
  'egreso.vincular': ['finanzas', 'admin'],
  'carga.contabilizar': ['finanzas', 'admin'],
  'lote.revertir': ['finanzas', 'admin'],
  // Marcar y quitar «pagada» en Facturación (F11): la única edición permitida sobre una factura importada.
  'factura.cobro': ['finanzas', 'admin'],
  // Asignar y quitar líneas de factura a un proyecto o contrato (017): es imputar ingresos, igual que el cobro.
  'factura.asignar': ['finanzas', 'admin'],
  // Incluye aprobar, rechazar y los propios: finanzas hace todo el ciclo del egreso (X9).
  'egreso.aprobar': ['finanzas', 'admin'],
  'egreso.eliminar': ['finanzas', 'admin'],
  'egreso.anular': ['finanzas', 'admin'],
  'mes.cerrar': ['finanzas', 'admin'],
  // Reabrir un mes lo hace solo el administrador.
  'mes.reabrir': ['admin'],
  // Clientes, servicios, categorías, proveedores y parámetros.
  'maestros.editar': ['admin'],
  // Eliminar un maestro sin uso (D38); contratos y proyectos se rigen por `referencias.editar`.
  'maestros.eliminar': ['admin'],
  // Contratos y proyectos: crear, editar y eliminar.
  'referencias.editar': ['admin', 'operaciones'],
  'personal.editar': ['admin', 'finanzas'],
  'reportes.ver': ROLES,
  'reportes.descargar': ROLES,
  // Pestañas Servicio y Contratos de Reportes.
  'reportes.financieros': ['admin', 'finanzas', 'gerencia', 'operaciones'],
  'bitacora.ver': ROLES_SIN_CONSULTA,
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
