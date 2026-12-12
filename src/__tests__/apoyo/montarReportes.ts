/*
 * Apoyo para las pruebas de Reportes (EP-08): monta la app con el router y la guardia reales y la vista real de
 * Reportes, y deja el Supabase falso con las vistas v_reporte_*_mes, v_periodos, v_contratos y la tabla tecnicos.
 * Nunca toca la red. Cada spec debe declarar `vi.mock('@/servicios/supabase', …)`.
 * "Hoy" es 2026-12-05 (periodo por defecto: Ene–Dic 2026). El usuario de la sesión es `u-1`.
 * El Supabase falso no filtra por fecha: las vistas devuelven siempre las mismas filas.
 *
 * Las filas por servicio, categoría, contrato, técnico y cliente están todas en Oct 2026.
 */
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { expect, vi } from 'vitest'
import App from '@/App.vue'
import AppShell from '@/components/layout/AppShell.vue'
import type {
  FilaCategoriaMes,
  FilaClienteMes,
  FilaContratoMes,
  FilaServicioMes,
  FilaTecnicoMes,
} from '@/servicios/reportes'
import ReportesView from '@/views/reportes/ReportesView.vue'
import { crearRouterDePrueba } from './enrutadorFalso'
import { configurarUsuario, responderRpc, responderTabla, responderTablaPaginada, sesionGuardada } from './supabaseFalso'

const servicio = (
  codigo: string | null, nombre: string | null, linea: string | null, ingresos: number, mano_obra: number, costo_directo: number,
  horas_invertidas = 0, tickets = 0,
): FilaServicioMes => ({
  mes: '2026-10-01', servicio_codigo: codigo, servicio_nombre: nombre, linea, ingresos, mano_obra, costo_directo,
  horas_invertidas, tickets,
})

/** Cuatro códigos (NC:CT:LA con pérdida) y los costos directos sin código. */
export const SERVICIOS: FilaServicioMes[] = [
  servicio('BI:OS:LA', 'Soporte a demanda', 'BI', 2500, 200, 0, 20, 6),
  servicio('IN:AP:HW', 'Equipos de red', 'IN', 1500, 0, 400),
  servicio('MI:HD:LA', 'Mesa de ayuda', 'MI', 6000, 600, 800, 40, 4),
  servicio('NC:CT:LA', 'Cableado de proyecto', 'NC', 0, 200, 0, 10, 2),
  servicio(null, null, null, 0, 0, 800),
]

const categoria = (
  cat: string, sub: string, naturaleza: FilaCategoriaMes['naturaleza'], monto: number,
): FilaCategoriaMes => ({ mes: '2026-10-01', categoria: cat, subcategoria: sub, naturaleza, grupo: null, monto, registros: 1 })

/** Directos 2,000; generales 1,500 (Renta 900 y Software 600); no operativos 500. */
export const CATEGORIAS: FilaCategoriaMes[] = [
  categoria('Compras', 'Hardware', 'directo', 800),
  categoria('Financieros', 'Intereses', 'no_operativo', 500),
  categoria('Gastos Administrativos', 'Renta', 'general', 900),
  categoria('Licencias', 'Licencias', 'directo', 1200),
  categoria('Tecnología', 'Software', 'general', 600),
]

/** K1 con 10 horas referenciales al mes; K2 sin horas referenciales. */
export const CONTRATOS_MES: FilaContratoMes[] = [
  {
    mes: '2026-10-01', contrato_id: 1, contrato_codigo: 'CTR-001', facturado: 1850, horas_invertidas: 12, tickets: 1,
    mano_obra: 416.4, licencias: 300, otros_directos: 0, horas_referenciales: 10, en_vigencia: true,
  },
  {
    mes: '2026-10-01', contrato_id: 2, contrato_codigo: 'CTR-002', facturado: 500, horas_invertidas: 3, tickets: 2,
    mano_obra: 100, licencias: 0, otros_directos: 0, horas_referenciales: null, en_vigencia: true,
  },
]

export const CONTRATOS = [
  { id: 1, codigo: 'CTR-001', cliente_id: 1, servicio_codigo: 'MI:HD:LA', inicio: '2025-01-01', fin: null, fee: 1850, horas_referenciales: 10, notas: null, migrado: false, cliente_efectivo_id: 1, cliente_nombre: 'Brickell Dental Group', servicio_nombre: 'Mesa de ayuda', valor_anual: 22200, estado: 'sin_fecha_fin', incompleto: false },
  { id: 2, codigo: 'CTR-002', cliente_id: 2, servicio_codigo: 'MI:HD:LA', inicio: '2026-01-01', fin: null, fee: 500, horas_referenciales: null, notas: null, migrado: false, cliente_efectivo_id: 2, cliente_nombre: 'Smith, Jones & "Co"', servicio_nombre: 'Mesa de ayuda', valor_anual: 6000, estado: 'sin_fecha_fin', incompleto: false },
]

/** T01 de planilla con 160 h disponibles; T02 subcontratado; T03 de planilla sin horas disponibles. */
export const TECNICOS = [
  { id: 1, codigo: 'T01', nombre: 'Carlos Ruiz', puesto: 'Técnico N2', tipo: 'planilla', costo_hora: 34.7, horas_disponibles: 160, notas: null, activo: true, migrado: false },
  { id: 2, codigo: 'T02', nombre: 'Lucía Gómez', puesto: 'Instalador', tipo: 'subcontratado', costo_hora: 0, horas_disponibles: null, notas: null, activo: true, migrado: false },
  { id: 3, codigo: 'T03', nombre: 'Mario Peña', puesto: 'Técnico N1', tipo: 'planilla', costo_hora: null, horas_disponibles: null, notas: null, activo: true, migrado: false },
]

/** T01: 80 h invertidas (Σ mano de obra 1,000); T02: 3 h con mano de obra 0. */
export const TECNICOS_MES: FilaTecnicoMes[] = [
  { mes: '2026-10-01', tecnico_id: 1, horas_invertidas: 80, tickets: 8, mano_obra: 1000 },
  { mes: '2026-10-01', tecnico_id: 2, horas_invertidas: 3, tickets: 1, mano_obra: 0 },
]

/** C1 recurrente con utilidad; C2 sin tipo (nombre con coma y comillas); C3 con pérdida. */
export const CLIENTES_MES: FilaClienteMes[] = [
  { mes: '2026-10-01', cliente_efectivo_id: 1, cliente_efectivo_nombre: 'Brickell Dental Group', cliente_tipo: 'recurrente', ingresos: 8000, costo_directo: 1000, mano_obra: 800, horas: 50, tickets: 12 },
  { mes: '2026-10-01', cliente_efectivo_id: 2, cliente_efectivo_nombre: 'Smith, Jones & "Co"', cliente_tipo: null, ingresos: 2000, costo_directo: 600, mano_obra: 100, horas: 10, tickets: 3 },
  { mes: '2026-10-01', cliente_efectivo_id: 3, cliente_efectivo_nombre: 'Cliente Deficitario', cliente_tipo: 'nuevo', ingresos: 500, costo_directo: 900, mano_obra: 100, horas: 3, tickets: 1 },
]

/** Deja el Supabase falso con las vistas de Reportes y los maestros que lee la pantalla. */
export function datosDeReportes(): void {
  responderRpc('fecha_hoy', '2026-12-05')
  responderTabla('parametros', { umbral: 1000, alerta_dias: 30, migrado_hasta: '2026-08-01', actualizado_en: '2026-12-01T00:00:00Z' })
  responderTabla('v_periodos', [
    { mes: '2025-11-01', estado: 'cerrado' }, { mes: '2025-12-01', estado: 'cerrado' },
    { mes: '2026-10-01', estado: 'abierto' }, { mes: '2026-11-01', estado: 'abierto' }, { mes: '2026-12-01', estado: 'abierto' },
  ])
  responderTablaPaginada('v_reporte_servicios_mes', [SERVICIOS])
  responderTablaPaginada('v_reporte_categorias_mes', [CATEGORIAS])
  responderTablaPaginada('v_reporte_contratos_mes', [CONTRATOS_MES])
  responderTablaPaginada('v_reporte_tecnicos_mes', [TECNICOS_MES])
  responderTablaPaginada('v_reporte_clientes_mes', [CLIENTES_MES])
  responderTabla('v_contratos', CONTRATOS)
  responderTabla('tecnicos', TECNICOS)
}

let wrapper: VueWrapper | null = null

/** Espera a que la pestaña (componente asíncrono) esté dibujada y sin "Cargando…". */
export async function esperarPestana(): Promise<void> {
  await vi.waitFor(() => {
    expect(document.body.querySelector('[id^="rep-"]')).not.toBeNull()
    expect(document.body.textContent).not.toContain('Cargando…')
  })
  await flushPromises()
}

/** Monta la app en la ruta dada con los roles indicados y espera a que cargue la pestaña. */
export async function abrirReportes(ruta: string, roles: string[]): Promise<{ w: VueWrapper; router: ReturnType<typeof crearRouterDePrueba> }> {
  sesionGuardada()
  configurarUsuario({ roles })
  const router = crearRouterDePrueba({ __shell: AppShell, reportes: ReportesView })
  await router.push(ruta)
  await router.isReady()
  wrapper = mount(App, { global: { plugins: [router] }, attachTo: document.body })
  await flushPromises()
  await esperarPestana()
  return { w: wrapper, router }
}

/** Limpia el montaje de la prueba anterior. */
export function desmontar(): void {
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ''
}

export interface DescargaSimulada {
  nombre: string
  /** Texto del archivo sin el BOM. */
  texto: string
  conBom: boolean
}

/** Espía la descarga del navegador (sin red ni DOM real). Devuelve las descargas hechas y la función para restaurar. */
export function simularDescarga(): { descargas: () => Promise<DescargaSimulada[]>; restaurar: () => void } {
  const blobs: Blob[] = []
  const nombres: string[] = []
  const crearOriginal = URL.createObjectURL
  const quitarOriginal = URL.revokeObjectURL
  URL.createObjectURL = vi.fn((blob: Blob | MediaSource) => {
    blobs.push(blob as Blob)
    return 'blob:falso'
  })
  URL.revokeObjectURL = vi.fn()
  const clic = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    nombres.push(this.download)
  })
  return {
    descargas: async () =>
      Promise.all(
        blobs.map(async (blob, i) => {
          const bytes = new Uint8Array(await blob.arrayBuffer())
          const conBom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
          return { nombre: nombres[i] ?? '', texto: new TextDecoder().decode(bytes.slice(conBom ? 3 : 0)), conBom }
        }),
      ),
    restaurar: () => {
      URL.createObjectURL = crearOriginal
      URL.revokeObjectURL = quitarOriginal
      clic.mockRestore()
    },
  }
}
