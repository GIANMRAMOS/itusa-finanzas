export interface ItemMenu {
  /** Nombre de la ruta (name) a la que navega. */
  ruta: string
  etiqueta: string
  icono: string
  /** Pendientes por mostrar junto al ítem (aún sin uso: requiere v_pendientes_inicio). */
  insignia?: number
}

export interface SeccionMenu {
  titulo: string
  items: ItemMenu[]
}

/** Fuente única del menú lateral. El ítem "Usuarios" solo se muestra a quien cumple el meta.roles de su ruta. */
export const SECCIONES_MENU: SeccionMenu[] = [
  {
    titulo: 'Operación',
    items: [
      { ruta: 'inicio', etiqueta: 'Inicio', icono: 'home' },
      { ruta: 'facturacion', etiqueta: 'Facturación', icono: 'receipt' },
      { ruta: 'egresos', etiqueta: 'Egresos', icono: 'wallet' },
      { ruta: 'horas', etiqueta: 'Horas y tickets', icono: 'ticket' },
      { ruta: 'carga', etiqueta: 'Carga masiva', icono: 'upload' },
    ],
  },
  {
    titulo: 'Maestros',
    items: [
      { ruta: 'clientes', etiqueta: 'Clientes', icono: 'building' },
      { ruta: 'servicios', etiqueta: 'Servicios', icono: 'grid' },
      { ruta: 'contratos', etiqueta: 'Contratos', icono: 'file' },
      { ruta: 'proyectos', etiqueta: 'Proyectos', icono: 'network' },
      { ruta: 'personal', etiqueta: 'Personal', icono: 'users' },
      { ruta: 'categorias', etiqueta: 'Categorías de gasto', icono: 'filter' },
      { ruta: 'parametros', etiqueta: 'Parámetros', icono: 'sliders' },
    ],
  },
  {
    titulo: 'Control',
    items: [
      { ruta: 'cierre', etiqueta: 'Cierre de periodo', icono: 'lock' },
      { ruta: 'reportes', etiqueta: 'Reportes', icono: 'chart' },
      { ruta: 'bitacora', etiqueta: 'Bitácora', icono: 'clock' },
      { ruta: 'ayuda', etiqueta: 'Ayuda', icono: 'info' },
      { ruta: 'usuarios', etiqueta: 'Usuarios', icono: 'users' },
    ],
  },
]
