import type { RouteRecordRaw } from 'vue-router'
import './tipos'
import { ROLES_SIN_CONSULTA } from '@/dominio/roles'

/*
 * Una ruta y una vista lazy por opción de menú. Los paneles laterales son rutas hijas
 * de la vista que los abre y llevan meta.panel.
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
        meta: { titulo: 'Facturación', seccion: 'Operación', roles: ROLES_SIN_CONSULTA },
        children: [
          {
            path: ':num',
            name: 'facturacion-detalle',
            component: () => import('@/views/facturacion/FacturaDetallePanel.vue'),
            props: true,
            meta: { titulo: 'Factura', seccion: 'Operación', panel: true },
          },
        ],
      },
      {
        path: 'egresos',
        name: 'egresos',
        component: () => import('@/views/egresos/EgresosView.vue'),
        meta: { titulo: 'Egresos', seccion: 'Operación', roles: ROLES_SIN_CONSULTA },
        children: [
          {
            path: 'nuevo',
            name: 'egresos-nuevo',
            component: () => import('@/views/egresos/EgresoFormPanel.vue'),
            props: true,
            meta: { titulo: 'Registrar egreso', seccion: 'Operación', roles: ['finanzas', 'admin'], panel: true },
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
      },
      {
        path: 'carga',
        name: 'carga',
        component: () => import('@/views/carga/CargaView.vue'),
        meta: { titulo: 'Carga masiva', seccion: 'Operación', roles: ROLES_SIN_CONSULTA },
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
        meta: { titulo: 'Clientes', seccion: 'Maestros', roles: ROLES_SIN_CONSULTA },
        children: [
          {
            path: 'nuevo',
            name: 'clientes-nuevo',
            component: () => import('@/views/maestros/clientes/ClienteFormPanel.vue'),
            props: true,
            meta: { titulo: 'Nuevo cliente', seccion: 'Maestros', panel: true, roles: ['admin'] },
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
            meta: { titulo: 'Editar cliente', seccion: 'Maestros', panel: true, roles: ['admin'] },
          },
        ],
      },
      {
        path: 'maestros/servicios',
        name: 'servicios',
        component: () => import('@/views/maestros/ServiciosView.vue'),
        meta: { titulo: 'Servicios', seccion: 'Maestros', roles: ROLES_SIN_CONSULTA },
        children: [
          {
            path: 'nuevo',
            name: 'servicios-nuevo',
            component: () => import('@/views/maestros/servicios/ServicioPanel.vue'),
            props: true,
            meta: { titulo: 'Nuevo servicio', seccion: 'Maestros', panel: true, roles: ['admin'] },
          },
          {
            path: 'subservicio/:linea/:codigo',
            name: 'servicios-subservicio',
            component: () => import('@/views/maestros/servicios/SubservicioPanel.vue'),
            props: true,
            meta: { titulo: 'Subservicio', seccion: 'Maestros', panel: true },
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
        meta: { titulo: 'Contratos', seccion: 'Maestros', roles: ROLES_SIN_CONSULTA },
        children: [
          {
            path: 'nuevo',
            name: 'contratos-nuevo',
            component: () => import('@/views/maestros/contratos/ContratoPanel.vue'),
            props: true,
            meta: { titulo: 'Nuevo contrato', seccion: 'Maestros', panel: true, roles: ['admin', 'operaciones'] },
          },
          {
            path: ':id',
            name: 'contratos-detalle',
            component: () => import('@/views/maestros/contratos/ContratoPanel.vue'),
            props: true,
            meta: { titulo: 'Contrato', seccion: 'Maestros', panel: true },
          },
          {
            path: ':id/facturacion',
            name: 'contratos-facturacion',
            component: () => import('@/views/facturacion/AsignarLineasPanel.vue'),
            props: (ruta) => ({ tipo: 'contrato', id: ruta.params.id }),
            meta: { titulo: 'Facturación del contrato', seccion: 'Maestros', panel: true, roles: ['finanzas', 'admin'] },
          },
        ],
      },
      {
        path: 'maestros/proyectos',
        name: 'proyectos',
        component: () => import('@/views/maestros/ProyectosView.vue'),
        meta: { titulo: 'Proyectos', seccion: 'Maestros', roles: ROLES_SIN_CONSULTA },
        children: [
          {
            path: 'nuevo',
            name: 'proyectos-nuevo',
            component: () => import('@/views/maestros/proyectos/ProyectoFormPanel.vue'),
            props: true,
            meta: { titulo: 'Nuevo proyecto', seccion: 'Maestros', panel: true, roles: ['admin', 'operaciones'] },
          },
          {
            path: ':id',
            name: 'proyectos-detalle',
            component: () => import('@/views/maestros/proyectos/ProyectoDetallePanel.vue'),
            props: true,
            meta: { titulo: 'Proyecto', seccion: 'Maestros', panel: true },
          },
          {
            path: ':id/facturacion',
            name: 'proyectos-facturacion',
            component: () => import('@/views/facturacion/AsignarLineasPanel.vue'),
            props: (ruta) => ({ tipo: 'proyecto', id: ruta.params.id }),
            meta: { titulo: 'Facturación del proyecto', seccion: 'Maestros', panel: true, roles: ['finanzas', 'admin'] },
          },
          {
            path: ':id/editar',
            name: 'proyectos-editar',
            component: () => import('@/views/maestros/proyectos/ProyectoFormPanel.vue'),
            props: true,
            meta: { titulo: 'Editar proyecto', seccion: 'Maestros', panel: true, roles: ['admin', 'operaciones'] },
          },
        ],
      },
      {
        path: 'maestros/personal',
        name: 'personal',
        component: () => import('@/views/maestros/PersonalView.vue'),
        meta: { titulo: 'Personal', seccion: 'Maestros', roles: ROLES_SIN_CONSULTA },
        children: [
          {
            path: 'nuevo',
            name: 'personal-nuevo',
            component: () => import('@/views/maestros/personal/TecnicoPanel.vue'),
            props: true,
            meta: { titulo: 'Nuevo técnico', seccion: 'Maestros', panel: true, roles: ['admin', 'finanzas'] },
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
        meta: { titulo: 'Categorías de gasto', seccion: 'Maestros', roles: ROLES_SIN_CONSULTA },
        children: [
          {
            path: 'nueva',
            name: 'categorias-nueva',
            component: () => import('@/views/maestros/categorias/SubcategoriaPanel.vue'),
            props: true,
            meta: { titulo: 'Nueva subcategoría', seccion: 'Maestros', panel: true, roles: ['admin'] },
          },
          {
            path: 'nivel/:tipo/:codigo',
            name: 'categorias-nivel',
            component: () => import('@/views/maestros/categorias/NivelGastoPanel.vue'),
            props: true,
            meta: { titulo: 'Categoría de gasto', seccion: 'Maestros', panel: true },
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
        meta: { titulo: 'Proveedores', seccion: 'Maestros', roles: ROLES_SIN_CONSULTA },
        children: [
          {
            path: 'nuevo',
            name: 'proveedores-nuevo',
            component: () => import('@/views/maestros/proveedores/ProveedorPanel.vue'),
            props: true,
            meta: { titulo: 'Nuevo proveedor', seccion: 'Maestros', panel: true, roles: ['admin'] },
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
        meta: { titulo: 'Parámetros', seccion: 'Maestros', roles: ROLES_SIN_CONSULTA },
      },
      {
        path: 'cierre',
        name: 'cierre',
        component: () => import('@/views/cierre/CierreView.vue'),
        meta: { titulo: 'Cierre de periodo', seccion: 'Control', roles: ROLES_SIN_CONSULTA },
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
        meta: { titulo: 'Bitácora', seccion: 'Control', roles: ROLES_SIN_CONSULTA },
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
