import type { RouteRecordRaw } from 'vue-router'
import './tipos'

/*
 * Una ruta y una vista lazy por opción de menú. Los paneles laterales son rutas hijas
 * de la vista que los abre y llevan meta.panel. Patrón para los demás paneles:
 *   facturacion/:num/editar → FacturaFormPanel (con meta.roles: ['analista'])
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
            component: () => import('@/views/facturacion/FacturaFormPanel.vue'),
            props: true,
            meta: { titulo: 'Nueva factura', seccion: 'Operación', roles: ['analista'], panel: true },
          },
          {
            path: ':num',
            name: 'facturacion-detalle',
            component: () => import('@/views/facturacion/FacturaDetallePanel.vue'),
            props: true,
            meta: { titulo: 'Factura', seccion: 'Operación', panel: true },
          },
          {
            path: ':num/editar',
            name: 'facturacion-editar',
            component: () => import('@/views/facturacion/FacturaFormPanel.vue'),
            props: true,
            meta: { titulo: 'Editar factura', seccion: 'Operación', roles: ['analista'], panel: true },
          },
        ],
      },
      {
        path: 'egresos',
        name: 'egresos',
        component: () => import('@/views/egresos/EgresosView.vue'),
        meta: { titulo: 'Egresos', seccion: 'Operación' },
        children: [
          {
            path: 'nuevo',
            name: 'egresos-nuevo',
            component: () => import('@/views/egresos/EgresoFormPanel.vue'),
            props: true,
            meta: { titulo: 'Registrar egreso', seccion: 'Operación', roles: ['analista'], panel: true },
          },
          {
            path: ':id',
            name: 'egresos-detalle',
            component: () => import('@/views/egresos/EgresoDetallePanel.vue'),
            props: true,
            meta: { titulo: 'Egreso', seccion: 'Operación', panel: true },
          },
        ],
      },
      {
        path: 'horas',
        name: 'horas',
        component: () => import('@/views/horas/HorasView.vue'),
        meta: { titulo: 'Horas y tickets', seccion: 'Operación' },
        children: [
          {
            path: 'nuevo',
            name: 'horas-nuevo',
            component: () => import('@/views/horas/TicketFormPanel.vue'),
            props: true,
            meta: { titulo: 'Registrar horas', seccion: 'Operación', roles: ['analista'], panel: true },
          },
        ],
      },
      {
        path: 'carga',
        name: 'carga',
        component: () => import('@/views/carga/CargaView.vue'),
        meta: { titulo: 'Carga masiva', seccion: 'Operación' },
        children: [
          {
            path: 'lotes/:id',
            name: 'carga-lote',
            component: () => import('@/views/carga/LoteDetallePanel.vue'),
            props: true,
            meta: { titulo: 'Lote', seccion: 'Operación', panel: true },
          },
        ],
      },
      {
        path: 'maestros/clientes',
        name: 'clientes',
        component: () => import('@/views/maestros/ClientesView.vue'),
        meta: { titulo: 'Clientes', seccion: 'Maestros' },
        children: [
          {
            path: 'nuevo',
            name: 'clientes-nuevo',
            component: () => import('@/views/maestros/clientes/ClienteFormPanel.vue'),
            props: true,
            meta: { titulo: 'Nuevo cliente', seccion: 'Maestros', panel: true, roles: ['maestros'] },
          },
          {
            path: ':id',
            name: 'clientes-detalle',
            component: () => import('@/views/maestros/clientes/ClienteDetallePanel.vue'),
            props: true,
            meta: { titulo: 'Cliente', seccion: 'Maestros', panel: true },
          },
          {
            path: ':id/editar',
            name: 'clientes-editar',
            component: () => import('@/views/maestros/clientes/ClienteFormPanel.vue'),
            props: true,
            meta: { titulo: 'Editar cliente', seccion: 'Maestros', panel: true, roles: ['maestros'] },
          },
        ],
      },
      {
        path: 'maestros/servicios',
        name: 'servicios',
        component: () => import('@/views/maestros/ServiciosView.vue'),
        meta: { titulo: 'Servicios', seccion: 'Maestros' },
        children: [
          {
            path: 'nuevo',
            name: 'servicios-nuevo',
            component: () => import('@/views/maestros/servicios/ServicioPanel.vue'),
            props: true,
            meta: { titulo: 'Nuevo servicio', seccion: 'Maestros', panel: true, roles: ['maestros'] },
          },
          {
            path: ':codigo',
            name: 'servicios-detalle',
            component: () => import('@/views/maestros/servicios/ServicioPanel.vue'),
            props: true,
            meta: { titulo: 'Servicio', seccion: 'Maestros', panel: true },
          },
        ],
      },
      {
        path: 'maestros/contratos',
        name: 'contratos',
        component: () => import('@/views/maestros/ContratosView.vue'),
        meta: { titulo: 'Contratos', seccion: 'Maestros' },
        children: [
          {
            path: 'nuevo',
            name: 'contratos-nuevo',
            component: () => import('@/views/maestros/contratos/ContratoPanel.vue'),
            props: true,
            meta: { titulo: 'Nuevo contrato', seccion: 'Maestros', panel: true, roles: ['maestros'] },
          },
          {
            path: ':id',
            name: 'contratos-detalle',
            component: () => import('@/views/maestros/contratos/ContratoPanel.vue'),
            props: true,
            meta: { titulo: 'Contrato', seccion: 'Maestros', panel: true },
          },
        ],
      },
      {
        path: 'maestros/proyectos',
        name: 'proyectos',
        component: () => import('@/views/maestros/ProyectosView.vue'),
        meta: { titulo: 'Proyectos', seccion: 'Maestros' },
        children: [
          {
            path: 'nuevo',
            name: 'proyectos-nuevo',
            component: () => import('@/views/maestros/proyectos/ProyectoFormPanel.vue'),
            props: true,
            meta: { titulo: 'Nuevo proyecto', seccion: 'Maestros', panel: true, roles: ['maestros'] },
          },
          {
            path: ':id',
            name: 'proyectos-detalle',
            component: () => import('@/views/maestros/proyectos/ProyectoDetallePanel.vue'),
            props: true,
            meta: { titulo: 'Proyecto', seccion: 'Maestros', panel: true },
          },
          {
            path: ':id/editar',
            name: 'proyectos-editar',
            component: () => import('@/views/maestros/proyectos/ProyectoFormPanel.vue'),
            props: true,
            meta: { titulo: 'Editar proyecto', seccion: 'Maestros', panel: true, roles: ['maestros'] },
          },
        ],
      },
      {
        path: 'maestros/personal',
        name: 'personal',
        component: () => import('@/views/maestros/PersonalView.vue'),
        meta: { titulo: 'Personal', seccion: 'Maestros' },
        children: [
          {
            path: 'nuevo',
            name: 'personal-nuevo',
            component: () => import('@/views/maestros/personal/TecnicoPanel.vue'),
            props: true,
            meta: { titulo: 'Nuevo técnico', seccion: 'Maestros', panel: true, roles: ['maestros'] },
          },
          {
            path: ':id',
            name: 'personal-detalle',
            component: () => import('@/views/maestros/personal/TecnicoPanel.vue'),
            props: true,
            meta: { titulo: 'Técnico', seccion: 'Maestros', panel: true },
          },
        ],
      },
      {
        path: 'maestros/categorias',
        name: 'categorias',
        component: () => import('@/views/maestros/CategoriasView.vue'),
        meta: { titulo: 'Categorías de gasto', seccion: 'Maestros' },
        children: [
          {
            path: 'nueva',
            name: 'categorias-nueva',
            component: () => import('@/views/maestros/categorias/SubcategoriaPanel.vue'),
            props: true,
            meta: { titulo: 'Nueva subcategoría', seccion: 'Maestros', panel: true, roles: ['maestros'] },
          },
          {
            path: ':id',
            name: 'categorias-detalle',
            component: () => import('@/views/maestros/categorias/SubcategoriaPanel.vue'),
            props: true,
            meta: { titulo: 'Subcategoría', seccion: 'Maestros', panel: true },
          },
        ],
      },
      {
        path: 'maestros/proveedores',
        name: 'proveedores',
        component: () => import('@/views/maestros/ProveedoresView.vue'),
        meta: { titulo: 'Proveedores', seccion: 'Maestros' },
        children: [
          {
            path: 'nuevo',
            name: 'proveedores-nuevo',
            component: () => import('@/views/maestros/proveedores/ProveedorPanel.vue'),
            props: true,
            meta: { titulo: 'Nuevo proveedor', seccion: 'Maestros', panel: true, roles: ['maestros'] },
          },
          {
            path: ':id',
            name: 'proveedores-detalle',
            component: () => import('@/views/maestros/proveedores/ProveedorPanel.vue'),
            props: true,
            meta: { titulo: 'Proveedor', seccion: 'Maestros', panel: true },
          },
        ],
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
        children: [
          {
            // Sin meta.roles: todos ven el resumen del mes; las acciones se ocultan con `puede`.
            path: ':ym',
            name: 'cierre-mes',
            component: () => import('@/views/cierre/CierreMesPanel.vue'),
            props: true,
            meta: { titulo: 'Mes', seccion: 'Control', panel: true },
          },
        ],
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
