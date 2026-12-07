/*
 * Apoyo para las pruebas de Facturación: monta la app con el router y la guardia reales, las vistas y
 * paneles reales de facturación y el Supabase falso con datos de ejemplo del prototipo. Nunca toca la red.
 * Cada spec debe declarar `vi.mock('@/servicios/supabase', …)` (el mock se iza por archivo).
 */
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import App from '@/App.vue'
import AppShell from '@/components/layout/AppShell.vue'
import FacturaDetallePanel from '@/views/facturacion/FacturaDetallePanel.vue'
import FacturaFormPanel from '@/views/facturacion/FacturaFormPanel.vue'
import FacturacionView from '@/views/facturacion/FacturacionView.vue'
import { crearRouterDePrueba } from './enrutadorFalso'
import { configurarUsuario, responderRpc, responderTabla, sesionGuardada } from './supabaseFalso'

const clienteBase = { tipo: 'recurrente', industria: null, contacto: null, correo: null, notas: null, migrado: false, alias: [], facturas: 0, facturado: 0 }

export const CLIENTES = [
  { ...clienteBase, id: 1, codigo: 'C001', nombre: 'Brickell Dental Group', estado: 'activo', unificado_en: null, unificado_en_nombre: null },
  { ...clienteBase, id: 2, codigo: 'C002', nombre: 'Doral Logistics', estado: 'inactivo', unificado_en: null, unificado_en_nombre: null },
  { ...clienteBase, id: 3, codigo: 'C003', nombre: 'Brickell Dental', estado: 'activo', unificado_en: 1, unificado_en_nombre: 'Brickell Dental Group' },
]

export const SERVICIOS = [
  { codigo: 'MI:MS:LA', linea: 'MI', tipo: 'LA', nombre: 'Servicio administrado', unidad: 'Mes', precio_ref: 1850, notas: null, activo: true },
  { codigo: 'BI:PC:LA', linea: 'BI', tipo: 'LA', nombre: 'Soporte de PC', unidad: 'Hora', precio_ref: 95, notas: null, activo: true },
]

const contratoBase = { fee: 1850, horas_incluidas: null, tarifa_extra: null, notas: null, migrado: false, servicio_codigo: 'MI:MS:LA', servicio_nombre: 'Servicio administrado', valor_anual: 22200, incompleto: false }
export const CONTRATOS = [
  { ...contratoBase, id: 1, codigo: 'CTR-007', cliente_id: 1, cliente_efectivo_id: 1, cliente_nombre: 'Brickell Dental Group', inicio: '2026-01-01', fin: '2026-12-31', estado: 'vigente' },
  { ...contratoBase, id: 2, codigo: 'CTR-003', cliente_id: 1, cliente_efectivo_id: 1, cliente_nombre: 'Brickell Dental Group', inicio: '2025-01-01', fin: '2025-12-31', estado: 'vencido' },
  { ...contratoBase, id: 3, codigo: 'CTR-010', cliente_id: 2, cliente_efectivo_id: 2, cliente_nombre: 'Doral Logistics', inicio: '2026-01-01', fin: '2026-12-31', estado: 'vigente' },
]

const proyectoBase = { inicio: '2026-06-01', fin: null, costo_presup: 6000, migrado: false, n_facturas: 0, horas: 0, mano_obra: 0, licencias: 0, hardware_materiales: 0, tecnicos_subcontratistas: 0, otros_directos: 0, pendientes: 0, costo_total: 0, utilidad: 0, margen: null, desvio_costo: null, avance_venta: 0, sobrecosto: false }
export const PROYECTOS = [
  { ...proyectoBase, id: 1, codigo: 'PRY-1287', cliente_id: 1, cliente_efectivo_id: 1, cliente_nombre: 'Brickell Dental Group', nombre: 'Migración a la nube', venta_presup: 10000, estado: 'en_curso', facturado: 0 },
  { ...proyectoBase, id: 2, codigo: 'PRY-1100', cliente_id: 1, cliente_efectivo_id: 1, cliente_nombre: 'Brickell Dental Group', nombre: 'Cableado antiguo', venta_presup: 5000, estado: 'cerrado', facturado: 5000 },
  { ...proyectoBase, id: 3, codigo: 'PRY-1200', cliente_id: 1, cliente_efectivo_id: 1, cliente_nombre: 'Brickell Dental Group', nombre: 'Firewall', venta_presup: 3000, estado: 'suspendido', facturado: 0 },
]

export const PERIODOS = [
  { mes: '2026-09-01', estado: 'cerrado' },
  { mes: '2026-10-01', estado: 'abierto' },
  { mes: '2026-11-01', estado: 'abierto' },
  { mes: '2026-12-01', estado: 'abierto' },
]

const facturaBase = {
  mes: '2026-11-01', cliente_id: 1, contrato_id: null, proyecto_id: null, segmento: 'recurrente', desde: null, hasta: null,
  lote_id: null, motivo_anulacion: null, registrado_por: null, creado_en: '2026-11-01T00:00:00Z', emitida_en: null, anulada_en: null,
  cliente_nombre: 'Brickell Dental Group', cliente_efectivo_id: 1, cliente_efectivo_nombre: 'Brickell Dental Group',
  contrato_codigo: null, proyecto_codigo: null, referencia: null, lote_codigo: null, costo_directo: 0, mano_obra: 0,
  costo_vinculado: 0, margen: 0, margen_pct: null, n_lineas: 1, descripciones: 'Servicio administrado', egresos_vinculados: 0, mes_cerrado: false,
}

export const FACTURAS = [
  { ...facturaBase, id: 1, num: 3884, fecha: '2026-11-20', estado: 'emitida', origen: 'historico', total: 1000, costo_directo: 400, costo_vinculado: 400, margen: 600, margen_pct: 0.6, egresos_vinculados: 2, referencia: 'CTR-007', contrato_codigo: 'CTR-007', contrato_id: 1 },
  { ...facturaBase, id: 2, num: 3890, fecha: '2026-12-01', mes: '2026-12-01', estado: 'borrador', origen: 'sistema', total: 0, descripciones: 'Revisión pendiente' },
  { ...facturaBase, id: 3, num: 3888, fecha: '2026-11-22', estado: 'emitida', origen: 'carga', lote_id: 1, lote_codigo: 'L-001', total: 800, costo_vinculado: 100, costo_directo: 100, margen: 700, margen_pct: 0.875 },
  { ...facturaBase, id: 4, num: 3870, fecha: '2026-09-15', mes: '2026-09-01', estado: 'emitida', origen: 'sistema', total: 1200, mes_cerrado: true, costo_vinculado: 200, costo_directo: 200, margen: 1000, margen_pct: 0.83 },
  { ...facturaBase, id: 5, num: 3889, fecha: '2026-11-25', estado: 'emitida', origen: 'sistema', total: 2000, costo_directo: 500, mano_obra: 100, costo_vinculado: 600, margen: 1400, margen_pct: 0.7, descripciones: 'Soporte mensual' },
  { ...facturaBase, id: 6, num: 3880, fecha: '2026-11-10', estado: 'anulada', origen: 'sistema', total: 300, motivo_anulacion: 'Error de cliente', descripciones: 'Visita' },
]

export const LINEAS = [
  { id: 11, factura_id: 5, n: 1, servicio_codigo: 'MI:MS:LA', linea: 'MI', tipo: 'LA', linea_nombre_corto: 'Managed IT', descripcion: 'Soporte mensual', cantidad: 1, precio: 1500, subtotal: 1500, costo_directo: 500, mano_obra: 100, margen: 900, margen_pct: 0.6, egresos_vinculados: 1, tickets: 0 },
  { id: 12, factura_id: 5, n: 2, servicio_codigo: 'BI:PC:LA', linea: 'BI', tipo: 'LA', linea_nombre_corto: 'Business IT Support', descripcion: 'Horas extra', cantidad: 5, precio: 100, subtotal: 500, costo_directo: 600, mano_obra: 0, margen: -100, margen_pct: -0.2, egresos_vinculados: 0, tickets: 0 },
]

export const EGRESOS = [
  { id: 21, codigo: 'E-0021', fecha: '2026-11-26', proveedor: 'Cisco Systems', subcategoria: 'Hardware', factura_linea_id: 11, estado: 'aprobado', monto: 500 },
]

/** Deja el Supabase falso con datos de ejemplo en todas las tablas y vistas que usa Facturación. */
export function datosDeFacturacion(): void {
  responderTabla('v_facturas_listado', FACTURAS)
  responderTabla('v_factura_lineas', LINEAS)
  responderTabla('v_egresos', EGRESOS)
  responderTabla('v_clientes_listado', CLIENTES)
  responderTabla('servicios', SERVICIOS)
  responderTabla('v_contratos', CONTRATOS)
  responderTabla('v_proyectos', PROYECTOS)
  responderTabla('v_periodos', PERIODOS)
  responderTabla('parametros', { fraccion: 0.25, minimo: 0.5, tarifa: 85, umbral: 1000, alerta_dias: 30, migrado_hasta: '2026-08-01', actualizado_en: '2026-12-01T00:00:00Z' })
  responderRpc('fecha_hoy', '2026-12-05')
}

let wrapper: VueWrapper | null = null

/** Monta la app en la ruta dada con los roles indicados. */
export async function abrirFacturacion(ruta: string, roles: string[]): Promise<{ w: VueWrapper; router: ReturnType<typeof crearRouterDePrueba> }> {
  sesionGuardada()
  configurarUsuario({ roles })
  const router = crearRouterDePrueba({
    __shell: AppShell,
    facturacion: FacturacionView,
    'facturacion-nueva': FacturaFormPanel,
    'facturacion-detalle': FacturaDetallePanel,
    'facturacion-editar': FacturaFormPanel,
  })
  await router.push(ruta)
  await router.isReady()
  wrapper = mount(App, { global: { plugins: [router] }, attachTo: document.body })
  await flushPromises()
  return { w: wrapper, router }
}

/** Limpia el montaje de la prueba anterior. */
export function desmontar(): void {
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ''
}

/** Botones y enlaces visibles de la página, incluidos los paneles teletransportados. */
export function textosDeAcciones(): string[] {
  return Array.from(document.body.querySelectorAll('a, button')).map((e) => (e.textContent ?? '').trim())
}
