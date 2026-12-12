/*
 * Apoyo para las pruebas de las pantallas de maestros: monta la app con el router y la guardia reales,
 * las vistas y paneles reales, y el Supabase falso con datos de ejemplo. Nunca toca la red.
 * Cada spec debe declarar `vi.mock('@/servicios/supabase', …)` (el mock se iza por archivo).
 */
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import App from '@/App.vue'
import { PROVEEDORES } from './montarProveedores'
import { crearRouterDePrueba } from './enrutadorFalso'
import { configurarUsuario, responderRpc, responderTabla, sesionGuardada } from './supabaseFalso'
import AppShell from '@/components/layout/AppShell.vue'
import CategoriasView from '@/views/maestros/CategoriasView.vue'
import ClientesView from '@/views/maestros/ClientesView.vue'
import ContratosView from '@/views/maestros/ContratosView.vue'
import ParametrosView from '@/views/maestros/ParametrosView.vue'
import PersonalView from '@/views/maestros/PersonalView.vue'
import ProveedoresView from '@/views/maestros/ProveedoresView.vue'
import ProyectosView from '@/views/maestros/ProyectosView.vue'
import ServiciosView from '@/views/maestros/ServiciosView.vue'
import NivelGastoPanel from '@/views/maestros/categorias/NivelGastoPanel.vue'
import SubcategoriaPanel from '@/views/maestros/categorias/SubcategoriaPanel.vue'
import ClienteDetallePanel from '@/views/maestros/clientes/ClienteDetallePanel.vue'
import ClienteFormPanel from '@/views/maestros/clientes/ClienteFormPanel.vue'
import ContratoPanel from '@/views/maestros/contratos/ContratoPanel.vue'
import TecnicoPanel from '@/views/maestros/personal/TecnicoPanel.vue'
import ProveedorPanel from '@/views/maestros/proveedores/ProveedorPanel.vue'
import ProyectoDetallePanel from '@/views/maestros/proyectos/ProyectoDetallePanel.vue'
import ProyectoFormPanel from '@/views/maestros/proyectos/ProyectoFormPanel.vue'
import ServicioPanel from '@/views/maestros/servicios/ServicioPanel.vue'
import SubservicioPanel from '@/views/maestros/servicios/SubservicioPanel.vue'

export const CLIENTES = [
  { id: 1, codigo: 'C001', nombre: 'Reardon Yacht', tipo: 'recurrente', estado: 'activo', industria: null, contacto: null, correo: null, notas: null, migrado: false, alias: [], facturas: 4, facturado: 8000 },
  { id: 2, codigo: 'C002', nombre: 'Reardon Yatch', tipo: null, estado: 'activo', industria: null, contacto: null, correo: null, notas: null, migrado: false, alias: [], facturas: 1, facturado: 1200 },
  { id: 3, codigo: 'C003', nombre: 'Wynwood Design Co', tipo: 'nuevo', estado: 'activo', industria: null, contacto: null, correo: null, notas: null, migrado: false, alias: ['Wynwood'], facturas: 0, facturado: 0 },
]

export const SERVICIOS = [
  { codigo: 'MI:HD:LA', linea: 'MI', tipo: 'LA', subservicio: 'HD', nombre: 'Mesa de ayuda', unidad: 'Mes', precio_ref: 1200, notas: null, activo: true },
  { codigo: 'NC:CB:LA', linea: 'NC', tipo: 'LA', subservicio: 'CB', nombre: 'Cableado estructurado', unidad: 'Punto', precio_ref: 90, notas: null, activo: true },
]

export const SUBSERVICIOS = [
  { linea: 'MI', codigo: 'HD', nombre: 'Help Desk', activo: true },
  { linea: 'NC', codigo: 'CB', nombre: 'Cableado', activo: true },
  { linea: 'IN', codigo: 'NSu', nombre: 'Network Support', activo: true },
]

export const CONTRATOS = [
  { id: 1, codigo: 'CTR-001', cliente_id: 3, servicio_codigo: 'MI:HD:LA', inicio: '2026-01-01', fin: null, fee: 1200, horas_referenciales: null, notas: null, migrado: true, cliente_efectivo_id: 3, cliente_nombre: 'Wynwood Design Co', servicio_nombre: 'Mesa de ayuda', valor_anual: 14400, estado: 'sin_fecha_fin', incompleto: true },
]

export const PROYECTOS = [
  { id: 1, codigo: 'PRY-001', cliente_id: 3, nombre: 'Cableado oficina', inicio: '2026-12-01', fin: null, venta_presup: 10000, costo_presup: 7000, estado: 'en_curso', migrado: false, cliente_efectivo_id: 3, cliente_nombre: 'Wynwood Design Co', facturado: 8000, n_facturas: 2, horas: 10, mano_obra: 500, licencias: 0, hardware_materiales: 7000, tecnicos_subcontratistas: 0, otros_directos: 0, pendientes: 0, costo_total: 7500, utilidad: 500, margen: 0.0625, desvio_costo: 500, avance_venta: 0.8, sobrecosto: true },
]

export const TECNICOS = [
  { id: 1, codigo: 'T001', nombre: 'Carlos Ruiz', puesto: 'Técnico N2', tipo: 'planilla', costo_hora: 30.63, horas_disponibles: 160, notas: null, activo: true, migrado: false },
  { id: 2, codigo: 'T002', nombre: 'Lucía Gómez', puesto: null, tipo: 'subcontratado', costo_hora: 0, horas_disponibles: null, notas: null, activo: true, migrado: false },
]

export const CATEGORIAS = [
  { id: 1, categoria: 'Compras', categoria_codigo: 'GCO', subcategoria: 'Hardware', subcategoria_codigo: 'SUB001', conceptos_n: 1, naturaleza: 'directo', grupo: 'hardware_materiales', activo: true, registros: 3, monto_aprobado: 4500, abiertos_n: 2, abiertos_monto: 1500, abiertos_vinculados: 1 },
]

export const CATEGORIAS_GASTO = [
  { codigo: 'GCO', nombre: 'Compras', activo: true },
  { codigo: 'GAD', nombre: 'Gastos Administrativos', activo: true },
]
export const SUBCATEGORIAS_GASTO = [
  { codigo: 'SUB001', nombre: 'Hardware', activo: true },
  { codigo: 'SUB002', nombre: 'Licencias', activo: true },
]
export const CONCEPTOS_GASTO = [
  { codigo: 'C001', nombre: 'Amazon', activo: true },
  { codigo: 'C002', nombre: 'Dell', activo: true },
]

export const PARAMETROS = { umbral: 1000, alerta_dias: 30, migrado_hasta: '2026-08-01', actualizado_en: '2026-12-01T00:00:00Z' }

/** Deja el Supabase falso con datos de ejemplo en todas las tablas y vistas de maestros. */
export function datosDeMaestros(): void {
  responderTabla('v_clientes_listado', CLIENTES)
  responderTabla('servicios', SERVICIOS)
  responderTabla('subservicios', SUBSERVICIOS)
  responderTabla('v_contratos', CONTRATOS)
  responderTabla('v_proyectos', PROYECTOS)
  responderTabla('tecnicos', TECNICOS)
  responderTabla('v_categorias', CATEGORIAS)
  responderTabla('gasto_categorias', CATEGORIAS_GASTO)
  responderTabla('gasto_subcategorias', SUBCATEGORIAS_GASTO)
  responderTabla('gasto_conceptos', CONCEPTOS_GASTO)
  responderTabla('categoria_gasto_conceptos', [{ categoria_gasto_id: 1, concepto_codigo: 'C001', activo: true, gasto_conceptos: { nombre: 'Amazon', activo: true } }])
  responderTabla('parametros', PARAMETROS)
  responderTabla('v_proveedores', PROVEEDORES)
  responderTabla('proveedores', null)
  responderTabla('v_facturas', [])
  responderTabla('contratos', [])
  // Escrituras directas: sin datos de vuelta (la lista se recarga desde su vista).
  responderTabla('categorias_gasto', null)
  responderTabla('proyectos', null)
  responderRpc('fecha_hoy', '2026-12-06')
  // Por defecto, ningún maestro tiene uso (la zona «Eliminar» consulta esta RPC al abrir una ficha).
  responderRpc('uso_maestro', { tipo: 'cliente', clave: '1', codigo: null, nombre: null, migrado: false, referencias: {}, total: 0, eliminable: true, motivo: null })
}

let wrapper: VueWrapper | null = null

/** Monta la app en la ruta dada con los roles indicados. */
export async function abrirMaestro(ruta: string, roles: string[]): Promise<{ w: VueWrapper; router: ReturnType<typeof crearRouterDePrueba> }> {
  sesionGuardada()
  configurarUsuario({ roles })
  const router = crearRouterDePrueba({
    __shell: AppShell,
    clientes: ClientesView,
    'clientes-nuevo': ClienteFormPanel,
    'clientes-detalle': ClienteDetallePanel,
    'clientes-editar': ClienteFormPanel,
    servicios: ServiciosView,
    'servicios-nuevo': ServicioPanel,
    'servicios-detalle': ServicioPanel,
    'servicios-subservicio': SubservicioPanel,
    contratos: ContratosView,
    'contratos-nuevo': ContratoPanel,
    'contratos-detalle': ContratoPanel,
    proyectos: ProyectosView,
    'proyectos-nuevo': ProyectoFormPanel,
    'proyectos-detalle': ProyectoDetallePanel,
    'proyectos-editar': ProyectoFormPanel,
    personal: PersonalView,
    'personal-nuevo': TecnicoPanel,
    'personal-detalle': TecnicoPanel,
    categorias: CategoriasView,
    'categorias-nueva': SubcategoriaPanel,
    'categorias-detalle': SubcategoriaPanel,
    'categorias-nivel': NivelGastoPanel,
    proveedores: ProveedoresView,
    'proveedores-nuevo': ProveedorPanel,
    'proveedores-detalle': ProveedorPanel,
    parametros: ParametrosView,
  })
  await router.push(ruta)
  await router.isReady()
  wrapper = mount(App, { global: { plugins: [router] }, attachTo: document.body })
  await flushPromises()
  return { w: wrapper, router }
}

/** Limpia el montaje de la prueba anterior. */
export function desmontarMaestro(): void {
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ''
}

/** Botones y enlaces visibles de la página, incluidos los paneles teletransportados. */
export function textosDeAcciones(): string[] {
  return Array.from(document.body.querySelectorAll('a, button')).map((e) => (e.textContent ?? '').trim())
}
