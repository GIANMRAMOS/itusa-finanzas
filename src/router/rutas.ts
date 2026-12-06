import type { RouteRecordRaw } from 'vue-router'
import './tipos'

/*
 * Una ruta y una vista lazy por opción de menú. Los paneles laterales son rutas hijas
 * de la vista que los abre y llevan meta.panel. Patrón para los demás paneles:
 *   egresos/:id            → EgresoDetallePanel
 *   cierre/:ym             → CierreMesPanel
 *   facturacion/:num/editar → FacturaEditarPanel (con meta.roles: ['analista'])
 */
export const rutas: RouteRecordRaw[] = [
  {
    path: '/ingresar',
    name: 'ingresar',
    component: () => import('@/views/IngresarView.vue'),
    meta: { publica: true, titulo: 'Ingresar', seccion: 'Acceso' },
  },
  {
    path: '/',
    component: () => import('@/components/layout/AppShell.vue'),
    children: [
      {
        path: '',
        name: 'inicio',
        component: () => import('@/views/InicioView.vue'),
        meta: { titulo: 'Inicio', seccion: 'Operación' },
      },
      {
        path: 'facturacion',
        name: 'facturacion',
        component: () => import('@/views/facturacion/FacturacionView.vue'),
        meta: { titulo: 'Facturación', seccion: 'Operación' },
        children: [
          {
            path: 'nueva',
            name: 'facturacion-nueva',
            component: () => import('@/views/facturacion/FacturaNuevaPanel.vue'),
            meta: { titulo: 'Nueva factura', seccion: 'Operación', roles: ['analista'], panel: true },
          },
        ],
      },
      {
        path: 'egresos',
        name: 'egresos',
        component: () => import('@/views/egresos/EgresosView.vue'),
        meta: { titulo: 'Egresos', seccion: 'Operación' },
      },
      {
        path: 'horas',
        name: 'horas',
        component: () => import('@/views/horas/HorasView.vue'),
        meta: { titulo: 'Horas y tickets', seccion: 'Operación' },
      },
      {
        path: 'carga',
        name: 'carga',
        component: () => import('@/views/carga/CargaView.vue'),
        meta: { titulo: 'Carga masiva', seccion: 'Operación' },
      },
      {
        path: 'maestros/clientes',
        name: 'clientes',
        component: () => import('@/views/maestros/ClientesView.vue'),
        meta: { titulo: 'Clientes', seccion: 'Maestros' },
      },
      {
        path: 'maestros/servicios',
        name: 'servicios',
        component: () => import('@/views/maestros/ServiciosView.vue'),
        meta: { titulo: 'Servicios', seccion: 'Maestros' },
      },
      {
        path: 'maestros/contratos',
        name: 'contratos',
        component: () => import('@/views/maestros/ContratosView.vue'),
        meta: { titulo: 'Contratos', seccion: 'Maestros' },
      },
      {
        path: 'maestros/proyectos',
        name: 'proyectos',
        component: () => import('@/views/maestros/ProyectosView.vue'),
        meta: { titulo: 'Proyectos', seccion: 'Maestros' },
      },
      {
        path: 'maestros/personal',
        name: 'personal',
        component: () => import('@/views/maestros/PersonalView.vue'),
        meta: { titulo: 'Personal', seccion: 'Maestros' },
      },
      {
        path: 'maestros/categorias',
        name: 'categorias',
        component: () => import('@/views/maestros/CategoriasView.vue'),
        meta: { titulo: 'Categorías de gasto', seccion: 'Maestros' },
      },
      {
        path: 'maestros/parametros',
        name: 'parametros',
        component: () => import('@/views/maestros/ParametrosView.vue'),
        meta: { titulo: 'Parámetros', seccion: 'Maestros' },
      },
      {
        path: 'cierre',
        name: 'cierre',
        component: () => import('@/views/cierre/CierreView.vue'),
        meta: { titulo: 'Cierre de periodo', seccion: 'Control' },
      },
      {
        path: 'reportes/:tab?',
        name: 'reportes',
        component: () => import('@/views/reportes/ReportesView.vue'),
        meta: { titulo: 'Reportes', seccion: 'Control' },
      },
      {
        path: 'bitacora',
        name: 'bitacora',
        component: () => import('@/views/BitacoraView.vue'),
        meta: { titulo: 'Bitácora', seccion: 'Control' },
      },
      {
        path: 'ayuda',
        name: 'ayuda',
        component: () => import('@/views/AyudaView.vue'),
        meta: { titulo: 'Ayuda', seccion: 'Control' },
      },
      {
        path: 'admin/usuarios',
        name: 'usuarios',
        component: () => import('@/views/admin/UsuariosView.vue'),
        meta: { titulo: 'Usuarios', seccion: 'Control', roles: ['admin'] },
      },
      {
        path: 'sin-permiso',
        name: 'sin-permiso',
        component: () => import('@/views/SinPermisoView.vue'),
        meta: { titulo: 'Sin permiso', seccion: 'Acceso' },
      },
      {
        path: ':pathMatch(.*)*',
        name: 'no-encontrada',
        component: () => import('@/views/NoEncontradaView.vue'),
        meta: { titulo: 'Página no encontrada', seccion: 'Acceso' },
      },
    ],
  },
]
