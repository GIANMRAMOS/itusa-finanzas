/*
 * Apoyo para las pruebas de Horas: monta la app con el router y la guardia reales, la vista de Horas (solo
 * lectura) y el Supabase falso con datos de ejemplo. Nunca toca la red. Cada spec debe declarar
 * `vi.mock('@/servicios/supabase', …)` (el mock se iza por archivo).
 * "Hoy" es 2026-12-05, Sep 2026 está cerrado, Oct, Nov y Dic están abiertos.
 */
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import App from '@/App.vue'
import AppShell from '@/components/layout/AppShell.vue'
import type { FilaTicket } from '@/servicios/tickets'
import HorasView from '@/views/horas/HorasView.vue'
import { crearRouterDePrueba } from './enrutadorFalso'
import { CONTRATOS as CONTRATOS_BASE, PERIODOS, PROYECTOS as PROYECTOS_BASE } from './montarFacturacion'
import { configurarUsuario, responderRpc, responderTabla, sesionGuardada } from './supabaseFalso'

/** CTR-007 de Brickell con 10 horas referenciales; CTR-012 vencido; CTR-010 de otro cliente. */
export const CONTRATOS = [
  { ...CONTRATOS_BASE[0]!, horas_referenciales: 10, servicio_codigo: 'MI:HD:LA' },
  { ...CONTRATOS_BASE[1]!, id: 2, codigo: 'CTR-012' },
  { ...CONTRATOS_BASE[2]!, id: 3, codigo: 'CTR-010' },
]

/** PRY-1287 en curso y PRY-1100 cerrado, ambos de Brickell. */
export const PROYECTOS = PROYECTOS_BASE.filter((p) => p.codigo !== 'PRY-1200')

const ticketBase: FilaTicket = {
  id: 0, codigo: '', fecha: '2026-12-01', mes: '2026-12-01', origen: 'ninjaone', tecnico_id: 1, cliente_id: 3, contrato_id: null,
  proyecto_id: null, servicio_codigo: 'BI:PC:LA', horas: 1, descripcion: 'Impresora sin conexión',
  lote_id: null, tipo_tecnico: 'planilla', costo_hora: 34.7, costo: 34.7,
  subcontratado: false, segmento: 'a_demanda', linea_servicio: 'BI',
  linea_nombre_corto: 'Business IT Support', tecnico_codigo: 'T01', tecnico_nombre: 'Carlos Medina', tecnico_puesto: 'Técnico',
  cliente_nombre: 'Wynwood Design', cliente_efectivo_id: 3, cliente_efectivo_nombre: 'Wynwood Design', contrato_codigo: null,
  proyecto_codigo: null, referencia: null, lote_codigo: null, registrado_por_nombre: 'Ana Pérez', creado_en: '2026-12-01T00:00:00Z',
  mes_cerrado: false,
}

const deBrickell = { cliente_id: 1, cliente_nombre: 'Brickell Dental Group', cliente_efectivo_id: 1, cliente_efectivo_nombre: 'Brickell Dental Group' }
const deKendall = { cliente_id: 2, cliente_nombre: 'Kendall Builders', cliente_efectivo_id: 2, cliente_efectivo_nombre: 'Kendall Builders' }
const deDoral = { cliente_id: 4, cliente_nombre: 'Doral Logistics', cliente_efectivo_id: 4, cliente_efectivo_nombre: 'Doral Logistics' }

/**
 * Registro de ejemplo: tres tickets de Wynwood, dos de Kendall, uno de Brickell de noviembre, 12 h de T01 el día
 * de hoy para Doral, uno de PRY-1287 con T09 (subcontratado) y tres de CTR-007 (Oct y Nov).
 */
export const FILAS_TICKETS: FilaTicket[] = [
  { ...ticketBase, id: 11, codigo: 'NJ-48201', fecha: '2026-12-02' },
  { ...ticketBase, id: 12, codigo: 'NJ-48202', fecha: '2026-12-03', horas: 1.1, costo: 38.17, descripcion: 'Cambio de toner' },
  { ...ticketBase, id: 13, codigo: 'NJ-48203', fecha: '2026-12-04', horas: 2.2, costo: 76.34, descripcion: null },
  { ...ticketBase, ...deKendall, id: 14, codigo: 'NJ-48204', fecha: '2026-12-02', horas: 2, costo: 69.4, tecnico_id: 5, tecnico_codigo: 'T05', tecnico_nombre: 'Marta Ruiz', descripcion: 'Red de oficina' },
  { ...ticketBase, ...deKendall, id: 15, codigo: 'NJ-48205', fecha: '2026-12-03', horas: 0.3, costo: 10.41, descripcion: 'Correo' },
  { ...ticketBase, ...deBrickell, id: 1, codigo: 'NJ-48188', fecha: '2026-11-20', mes: '2026-11-01', horas: 3, costo: 104.1 },
  {
    ...ticketBase, ...deDoral, id: 2, codigo: 'NJ-48190', fecha: '2026-12-05', horas: 12, costo: 416.4,
    contrato_id: 3, contrato_codigo: 'CTR-010', referencia: 'CTR-010', segmento: 'recurrente', descripcion: 'Migración de buzones',
  },
  {
    ...ticketBase, ...deBrickell, id: 16, codigo: 'NJ-48210', fecha: '2026-11-25', mes: '2026-11-01', origen: 'proyecto', proyecto_id: 1, proyecto_codigo: 'PRY-1287',
    referencia: 'PRY-1287', segmento: 'proyecto', tecnico_id: 9, tecnico_codigo: 'T09', tecnico_nombre: 'Pedro Soto', tipo_tecnico: 'subcontratado',
    subcontratado: true, costo_hora: null, costo: 0, horas: 4, descripcion: 'Cableado de planta',
  },
  {
    ...ticketBase, ...deBrickell, id: 17, codigo: 'NJ-48150', fecha: '2026-10-15', mes: '2026-10-01', horas: 6, costo: 208.2,
    contrato_id: 1, contrato_codigo: 'CTR-007', referencia: 'CTR-007', segmento: 'recurrente', servicio_codigo: 'MI:HD:LA', linea_servicio: 'MI', linea_nombre_corto: 'Managed IT',
  },
  {
    ...ticketBase, ...deBrickell, id: 18, codigo: 'NJ-48170', fecha: '2026-11-10', mes: '2026-11-01', horas: 7.5, costo: 260.25,
    contrato_id: 1, contrato_codigo: 'CTR-007', referencia: 'CTR-007', segmento: 'recurrente', servicio_codigo: 'MI:HD:LA', linea_servicio: 'MI', linea_nombre_corto: 'Managed IT',
  },
  {
    ...ticketBase, ...deBrickell, id: 19, codigo: 'NJ-48175', fecha: '2026-11-18', mes: '2026-11-01', horas: 6, costo: 208.2,
    contrato_id: 1, contrato_codigo: 'CTR-007', referencia: 'CTR-007', segmento: 'recurrente', servicio_codigo: 'MI:HD:LA', linea_servicio: 'MI', linea_nombre_corto: 'Managed IT',
  },
]

/** Deja el Supabase falso con datos de ejemplo en todas las tablas y vistas que usa Horas. */
export function datosDeHoras(): void {
  responderTabla('v_tickets_listado', FILAS_TICKETS)
  responderTabla('v_contratos', CONTRATOS)
  responderTabla('v_proyectos', PROYECTOS)
  responderTabla('v_periodos', PERIODOS)
  responderTabla('parametros', { umbral: 1000, alerta_dias: 30, migrado_hasta: '2026-08-01', actualizado_en: '2026-12-01T00:00:00Z' })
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
