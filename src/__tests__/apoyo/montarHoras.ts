/*
 * Apoyo para las pruebas de Horas: monta la app con el router y la guardia reales, las vistas reales de
 * Horas y de Facturación y el Supabase falso con datos de ejemplo del prototipo y de las HU de EP-03.
 * Nunca toca la red. Cada spec debe declarar `vi.mock('@/servicios/supabase', …)` (el mock se iza por archivo).
 * "Hoy" es 2026-12-05, Sep 2026 está cerrado, Oct, Nov y Dic están abiertos. Fracción 0.25 h, mínimo 0.5 h, tarifa $65/h.
 * El Supabase falso no filtra por `in`: los tickets de `ticketsPorId` salen del orden de FILAS_TICKETS
 * (los de Wynwood van primero entre los pendientes a demanda).
 */
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import App from '@/App.vue'
import AppShell from '@/components/layout/AppShell.vue'
import type { FilaCliente } from '@/servicios/clientes'
import type { FilaFactura, FilaLinea } from '@/servicios/facturas'
import type { FilaServicio } from '@/servicios/servicios'
import type { FilaTecnico } from '@/servicios/tecnicos'
import type { FilaADemanda, FilaBolsa, FilaTicket } from '@/servicios/tickets'
import FacturaDetallePanel from '@/views/facturacion/FacturaDetallePanel.vue'
import FacturaFormPanel from '@/views/facturacion/FacturaFormPanel.vue'
import FacturacionView from '@/views/facturacion/FacturacionView.vue'
import HorasView from '@/views/horas/HorasView.vue'
import TicketFormPanel from '@/views/horas/TicketFormPanel.vue'
import { crearRouterDePrueba } from './enrutadorFalso'
import { CONTRATOS as CONTRATOS_BASE, FACTURAS, LINEAS, PERIODOS, PROYECTOS as PROYECTOS_BASE } from './montarFacturacion'
import { configurarUsuario, responderRpc, responderTabla, sesionGuardada } from './supabaseFalso'

const clienteBase = { tipo: 'recurrente', industria: null, contacto: null, correo: null, notas: null, migrado: false, alias: [], facturas: 0, facturado: 0, unificado_en: null, unificado_en_nombre: null }

/** 1 Brickell, 2 Kendall, 3 Wynwood, 4 otro cliente, 5 unificado en Brickell. */
export const CLIENTES: FilaCliente[] = [
  { ...clienteBase, id: 1, codigo: 'C001', nombre: 'Brickell Dental Group', estado: 'activo' },
  { ...clienteBase, id: 2, codigo: 'C002', nombre: 'Kendall Builders', estado: 'activo' },
  { ...clienteBase, id: 3, codigo: 'C003', nombre: 'Wynwood Design', estado: 'activo' },
  { ...clienteBase, id: 4, codigo: 'C004', nombre: 'Doral Logistics', estado: 'activo' },
  { ...clienteBase, id: 5, codigo: 'C005', nombre: 'Brickell Dental', estado: 'activo', unificado_en: 1, unificado_en_nombre: 'Brickell Dental Group' },
]

const tecnicoBase = { puesto: null, pago: 4000, cargas_pct: 0.2, otros: 0, notas: null, migrado: false }

/** T01 Carlos Medina ($34.70/h), T05 planilla, T09 subcontratado, T11 planilla sin horas productivas y T12 inactivo. */
export const TECNICOS: FilaTecnico[] = [
  { ...tecnicoBase, id: 1, codigo: 'T01', nombre: 'Carlos Medina', puesto: 'Técnico', tipo: 'planilla', horas_productivas: 140, activo: true, costo_hora: 34.7 },
  { ...tecnicoBase, id: 5, codigo: 'T05', nombre: 'Marta Ruiz', tipo: 'planilla', horas_productivas: 130, activo: true, costo_hora: 40 },
  { ...tecnicoBase, id: 9, codigo: 'T09', nombre: 'Pedro Soto', tipo: 'subcontratado', pago: 0, cargas_pct: 0, horas_productivas: null, activo: true, costo_hora: null },
  { ...tecnicoBase, id: 11, codigo: 'T11', nombre: 'Lucía Vega', tipo: 'planilla', horas_productivas: null, activo: true, costo_hora: null },
  { ...tecnicoBase, id: 12, codigo: 'T12', nombre: 'Raúl Díaz', tipo: 'planilla', horas_productivas: 120, activo: false, costo_hora: 30 },
]

export const SERVICIOS: FilaServicio[] = ['MI:HD:LA', 'MI:MS:LA', 'BI:PC:LA', 'BI:OS:LA', 'BI:RM:LA'].map((codigo) => ({
  codigo, linea: codigo.slice(0, 2), tipo: 'LA', nombre: `Servicio ${codigo}`, unidad: 'Hora', precio_ref: 95, notas: null, activo: true,
}))

const contratoBase = CONTRATOS_BASE[0]!

/** CTR-007 de Brickell con bolsa de 10 h y extra de $70; CTR-012 vencido; CTR-010 de otro cliente. */
export const CONTRATOS = [
  { ...contratoBase, id: 1, codigo: 'CTR-007', cliente_id: 1, cliente_efectivo_id: 1, horas_incluidas: 10, tarifa_extra: 70, servicio_codigo: 'MI:HD:LA', inicio: '2026-01-01', fin: '2026-12-31', estado: 'vigente' },
  { ...contratoBase, id: 2, codigo: 'CTR-012', cliente_id: 1, cliente_efectivo_id: 1, horas_incluidas: null, tarifa_extra: null, inicio: '2025-01-01', fin: '2026-10-31', estado: 'vencido' },
  { ...contratoBase, id: 3, codigo: 'CTR-010', cliente_id: 4, cliente_efectivo_id: 4, cliente_nombre: 'Doral Logistics', horas_incluidas: null, tarifa_extra: null, inicio: '2026-01-01', fin: '2026-12-31', estado: 'vigente' },
]

/** PRY-1287 en curso y PRY-1100 cerrado, ambos de Brickell. */
export const PROYECTOS = PROYECTOS_BASE.filter((p) => p.codigo !== 'PRY-1200')

const facturaBase = FACTURAS[0]!
/** 3886 emitida de Brickell a demanda; 3890 borrador; 3884 emitida de otro cliente. */
export const FACTURA_3886: FilaFactura = { ...facturaBase, id: 7, num: 3886, fecha: '2026-12-01', mes: '2026-12-01', referencia: null, contrato_id: null, contrato_codigo: null, segmento: 'a_demanda', origen: 'sistema', egresos_vinculados: 0, costo_directo: 0, costo_vinculado: 0, margen: 1000 }
export const FACTURA_3890: FilaFactura = { ...FACTURAS[1]! }
export const FACTURA_3884_OTRO: FilaFactura = {
  ...facturaBase, cliente_id: 4, cliente_efectivo_id: 4, cliente_efectivo_nombre: 'Doral Logistics', referencia: null, contrato_id: null, contrato_codigo: null,
}

export const LINEAS_3886: FilaLinea[] = [{ ...LINEAS[0]!, id: 201, factura_id: 7, n: 1, descripcion: 'Soporte a demanda', tickets: 1 }]
export const LINEAS_3884_OTRO: FilaLinea[] = [{ ...LINEAS[0]!, id: 202, factura_id: 1, n: 1 }]

const ticketBase: FilaTicket = {
  id: 0, codigo: '', fecha: '2026-12-01', mes: '2026-12-01', origen: 'ninjaone', tecnico_id: 1, cliente_id: 3, contrato_id: null,
  proyecto_id: null, servicio_codigo: 'BI:PC:LA', horas: 1, ajuste: null, descripcion: 'Impresora sin conexión', factura_linea_id: null,
  lote_id: null, en_bolsa: false, tipo_tecnico: 'planilla', horas_cobrar: 1, tarifa: 65, costo_hora: 34.7, valor: 65, costo: 34.7,
  estado_facturacion: 'sin_facturar', margen: 30.3, subcontratado: false, segmento: 'a_demanda', linea_servicio: 'BI',
  linea_nombre_corto: 'Business IT Support', tecnico_codigo: 'T01', tecnico_nombre: 'Carlos Medina', tecnico_puesto: 'Técnico',
  cliente_nombre: 'Wynwood Design', cliente_efectivo_id: 3, cliente_efectivo_nombre: 'Wynwood Design', contrato_codigo: null,
  proyecto_codigo: null, referencia: null, factura_id: null, factura_num: null, linea_n: null, linea_factura: null, factura_estado: null,
  lote_codigo: null, registrado_por_nombre: 'Ana Pérez', creado_en: '2026-12-01T00:00:00Z', mes_cerrado: false,
}

const deBrickell = { cliente_id: 1, cliente_nombre: 'Brickell Dental Group', cliente_efectivo_id: 1, cliente_efectivo_nombre: 'Brickell Dental Group' }
const deKendall = { cliente_id: 2, cliente_nombre: 'Kendall Builders', cliente_efectivo_id: 2, cliente_efectivo_nombre: 'Kendall Builders' }
const deDoral = { cliente_id: 4, cliente_nombre: 'Doral Logistics', cliente_efectivo_id: 4, cliente_efectivo_nombre: 'Doral Logistics' }
const deBolsa = {
  ...deBrickell, contrato_id: 1, contrato_codigo: 'CTR-007', referencia: 'CTR-007', segmento: 'recurrente', en_bolsa: true,
  estado_facturacion: 'bolsa', servicio_codigo: 'MI:HD:LA', linea_servicio: 'MI', linea_nombre_corto: 'Managed IT',
}

/**
 * Registro de ejemplo. Primero los tres tickets a demanda de Wynwood (4.50 h a cobrar: 1.00 + 1.25 + 2.25),
 * luego dos de Kendall (2.50 h), el ya facturado en 3886-1, 12 h de T01 el día de hoy, uno de PRY-1287 con T09
 * (subcontratado) y los de la bolsa de CTR-007 en Oct (6 h) y Nov (7.5 + 6 = 13.5 h).
 */
export const FILAS_TICKETS: FilaTicket[] = [
  { ...ticketBase, id: 11, codigo: 'NJ-48201', fecha: '2026-12-02' },
  { ...ticketBase, id: 12, codigo: 'NJ-48202', fecha: '2026-12-03', horas: 1.1, horas_cobrar: 1.25, valor: 81.25, costo: 38.17, margen: 43.08, descripcion: 'Cambio de toner' },
  { ...ticketBase, id: 13, codigo: 'NJ-48203', fecha: '2026-12-04', horas: 2.2, horas_cobrar: 2.25, valor: 146.25, costo: 76.34, margen: 69.91, descripcion: null },
  { ...ticketBase, ...deKendall, id: 14, codigo: 'NJ-48204', fecha: '2026-12-02', horas: 2, horas_cobrar: 2, valor: 130, costo: 69.4, margen: 60.6, tecnico_id: 5, tecnico_codigo: 'T05', tecnico_nombre: 'Marta Ruiz', descripcion: 'Red de oficina' },
  { ...ticketBase, ...deKendall, id: 15, codigo: 'NJ-48205', fecha: '2026-12-03', horas: 0.3, horas_cobrar: 0.5, valor: 32.5, costo: 10.41, margen: 22.09, descripcion: 'Correo' },
  {
    ...ticketBase, ...deBrickell, id: 1, codigo: 'NJ-48188', fecha: '2026-11-20', mes: '2026-11-01', horas: 3, horas_cobrar: 3, valor: 195, costo: 104.1, margen: 90.9,
    factura_linea_id: 201, estado_facturacion: 'facturado', factura_id: 7, factura_num: 3886, linea_n: 1, linea_factura: '3886-1', factura_estado: 'emitida',
  },
  {
    ...ticketBase, ...deDoral, id: 2, codigo: 'NJ-48190', fecha: '2026-12-05', horas: 12, horas_cobrar: 12, valor: 780, costo: 416.4, margen: 363.6,
    contrato_id: 3, contrato_codigo: 'CTR-010', referencia: 'CTR-010', segmento: 'recurrente', estado_facturacion: 'sin_facturar', descripcion: 'Migración de buzones',
  },
  {
    ...ticketBase, ...deBrickell, id: 16, codigo: 'NJ-48210', fecha: '2026-11-25', mes: '2026-11-01', origen: 'proyecto', proyecto_id: 1, proyecto_codigo: 'PRY-1287',
    referencia: 'PRY-1287', segmento: 'proyecto', tecnico_id: 9, tecnico_codigo: 'T09', tecnico_nombre: 'Pedro Soto', tipo_tecnico: 'subcontratado',
    subcontratado: true, costo_hora: null, costo: 0, horas: 4, horas_cobrar: 4, valor: 260, margen: 260, descripcion: 'Cableado de planta',
  },
  { ...ticketBase, ...deBolsa, id: 17, codigo: 'NJ-48150', fecha: '2026-10-15', mes: '2026-10-01', horas: 6, horas_cobrar: 6, tarifa: 70, valor: 420, costo: 208.2, margen: 211.8 },
  { ...ticketBase, ...deBolsa, id: 18, codigo: 'NJ-48170', fecha: '2026-11-10', mes: '2026-11-01', horas: 7.5, horas_cobrar: 7.5, tarifa: 70, valor: 525, costo: 260.25, margen: 264.75 },
  { ...ticketBase, ...deBolsa, id: 19, codigo: 'NJ-48175', fecha: '2026-11-18', mes: '2026-11-01', horas: 6, horas_cobrar: 6, tarifa: 70, valor: 420, costo: 208.2, margen: 211.8 },
]

export const A_DEMANDA: FilaADemanda[] = [
  { cliente_efectivo_id: 3, cliente_efectivo_nombre: 'Wynwood Design', tickets: 3, horas_cobrar: 4.5, monto: 292.5, ticket_ids: [11, 12, 13] },
  { cliente_efectivo_id: 2, cliente_efectivo_nombre: 'Kendall Builders', tickets: 2, horas_cobrar: 2.5, monto: 162.5, ticket_ids: [14, 15] },
]

const bolsaBase = {
  contrato_id: 1, contrato_codigo: 'CTR-007', cliente_id: 1, cliente_efectivo_id: 1, cliente_efectivo_nombre: 'Brickell Dental Group',
  servicio_codigo: 'MI:HD:LA', incluidas: 10, tarifa: 70, facturado: false, factura_id: null, factura_num: null, mes_cerrado: false, tickets: 1, mano_obra: 0,
}

/** CTR-007: Nov 13.5/10 (3.50 h × $70 = $245.00 sin facturar), Oct 6/10 y Sep 12/10 ya facturado. */
export const BOLSAS: FilaBolsa[] = [
  { ...bolsaBase, mes: '2026-11-01', consumidas: 13.5, excedente: 3.5, monto: 245, tickets: 2 },
  { ...bolsaBase, mes: '2026-10-01', consumidas: 6, excedente: 0, monto: 0 },
  { ...bolsaBase, mes: '2026-09-01', consumidas: 12, excedente: 2, monto: 140, facturado: true, factura_id: 4, factura_num: 3870, mes_cerrado: true },
]

/** Deja el Supabase falso con datos de ejemplo en todas las tablas y vistas que usan Horas y Facturación. */
export function datosDeHoras(): void {
  responderTabla('v_tickets_listado', FILAS_TICKETS)
  responderTabla('v_horas_a_demanda', A_DEMANDA)
  responderTabla('v_bolsas_mes', BOLSAS)
  responderTabla('v_costo_hora', TECNICOS)
  responderTabla('v_clientes_listado', CLIENTES)
  responderTabla('servicios', SERVICIOS)
  responderTabla('v_contratos', CONTRATOS)
  responderTabla('v_proyectos', PROYECTOS)
  responderTabla('v_periodos', PERIODOS)
  responderTabla('v_facturas_listado', [FACTURA_3886, FACTURA_3890])
  responderTabla('v_factura_lineas', LINEAS_3886)
  responderTabla('v_egresos', [])
  responderTabla('parametros', { fraccion: 0.25, minimo: 0.5, tarifa: 65, umbral: 1000, alerta_dias: 30, migrado_hasta: '2026-08-01', actualizado_en: '2026-12-01T00:00:00Z' })
  responderRpc('fecha_hoy', '2026-12-05')
}

let wrapper: VueWrapper | null = null

/** Monta la app en la ruta dada con los roles indicados. */
export async function abrirHoras(ruta: string, roles: string[]): Promise<{ w: VueWrapper; router: ReturnType<typeof crearRouterDePrueba> }> {
  sesionGuardada()
  configurarUsuario({ roles })
  const router = crearRouterDePrueba({
    __shell: AppShell,
    horas: HorasView,
    'horas-nuevo': TicketFormPanel,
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
