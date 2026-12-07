/*
 * Apoyo para las pruebas de Reportes (EP-08): monta la app con el router y la guardia reales y la vista real de
 * Reportes, y deja el Supabase falso con las vistas v_reporte_*_mes, v_resultado_mes, v_periodos, v_contratos y
 * v_costo_hora. Nunca toca la red. Cada spec debe declarar `vi.mock('@/servicios/supabase', …)`.
 * "Hoy" es 2026-12-05 (periodo por defecto: Ene–Dic 2026). El usuario de la sesión es `u-1`.
 * El Supabase falso no filtra por fecha: las vistas devuelven siempre las mismas filas.
 *
 * Cifras de 2026 (Ene–Oct, 10 meses de $1,000 de ingreso): ingresos 10,000; directos 2,000; mano de obra 1,000;
 * generales 1,500; no operativos 500 → utilidad bruta 7,000; generales netos 500; utilidad operativa 6,500; resultado 6,000.
 * Las filas por servicio, segmento, categoría, contrato, técnico y cliente están todas en Oct 2026 y cuadran con esos totales.
 */
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { expect, vi } from 'vitest'
import App from '@/App.vue'
import AppShell from '@/components/layout/AppShell.vue'
import type {
  FilaCategoriaMes,
  FilaClienteMes,
  FilaContratoMes,
  FilaResultadoRango,
  FilaSegmentoMes,
  FilaServicioMes,
  FilaTecnicoMes,
} from '@/servicios/reportes'
import type { FilaCuadre, FilaNotApproved, FilaOrigen } from '@/servicios/migracion'
import ReportesView from '@/views/reportes/ReportesView.vue'
import { crearRouterDePrueba } from './enrutadorFalso'
import { configurarUsuario, responderRpc, responderTabla, responderTablaPaginada, sesionGuardada } from './supabaseFalso'

const MESES_2026 = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10'].map((m) => `2026-${m}-01`)

/** Diez meses idénticos: ingresos 1,000; directos 200; mano de obra 100; generales 150; no operativos 50. */
export const RESULTADOS: FilaResultadoRango[] = MESES_2026.map((mes) => ({
  mes, ingresos: 1000, costo_directo: 200, mano_obra: 100, generales: 150, no_operativo: 50,
  utilidad_bruta: 700, generales_netos: 50, utilidad_operativa: 650, resultado: 600,
}))

const servicio = (
  codigo: string | null, nombre: string | null, linea: string | null, ingresos: number, mano_obra: number, costo_directo: number,
  horas_invertidas = 0, horas_cobrar = 0, tickets = 0,
): FilaServicioMes => ({
  mes: '2026-10-01', servicio_codigo: codigo, servicio_nombre: nombre, linea, ingresos, mano_obra, costo_directo,
  horas_invertidas, horas_cobrar, tickets, valor_tarifa: horas_cobrar * 65,
})

/** Cuatro códigos (NC:CT:LA con pérdida) y los costos directos sin código. */
export const SERVICIOS: FilaServicioMes[] = [
  servicio('BI:OS:LA', 'Soporte a demanda', 'BI', 2500, 200, 0, 20, 22, 6),
  servicio('IN:AP:HW', 'Equipos de red', 'IN', 1500, 0, 400),
  servicio('MI:HD:LA', 'Mesa de ayuda', 'MI', 6000, 600, 800, 40, 40, 4),
  servicio('NC:CT:LA', 'Cableado de proyecto', 'NC', 0, 200, 0, 10, 10, 2),
  servicio(null, null, null, 0, 0, 800),
]

const segmento = (
  segmento: FilaSegmentoMes['segmento'], ingresos: number, mano_obra: number, costo_directo: number, horas_invertidas = 0,
): FilaSegmentoMes => ({
  mes: '2026-10-01', segmento, ingresos, mano_obra, costo_directo, horas_invertidas, horas_cobrar: horas_invertidas, tickets: 0,
})

export const SEGMENTOS: FilaSegmentoMes[] = [
  segmento(null, 0, 0, 800),
  segmento('recurrente', 6000, 600, 800, 40),
  segmento('proyecto', 0, 200, 0, 10),
  segmento('a_demanda', 4000, 200, 400, 22),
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

/** Cuadre de migración: un control que cuadra, uno con diferencia, uno informativo y los «NOT approved» fuera de rango. */
export const CUADRE: FilaCuadre[] = [
  { orden: 1, grupo: 'facturas', clave: 'facturas_n', descripcion: 'Facturas (N° distintos)', tipo: 'conteo', valor_fuente: 1189, valor_sistema: 1189, diferencia: 0, estado: 'cuadra', bloqueante: true, nota: null },
  { orden: 2, grupo: 'facturas', clave: 'facturado_total', descripcion: 'Facturado total', tipo: 'monto', valor_fuente: 1673913.02, valor_sistema: 1673913.02, diferencia: 0, estado: 'cuadra', bloqueante: true, nota: null },
  { orden: 3, grupo: 'egresos', clave: 'egresos_excluidos_n', descripcion: 'Egresos excluidos por rango', tipo: 'conteo', valor_fuente: 588, valor_sistema: null, diferencia: null, estado: 'informativo', bloqueante: false, nota: null },
  { orden: 4, grupo: 'egresos', clave: 'not_approved_excluidos_n', descripcion: '«NOT approved» excluidos por rango', tipo: 'conteo', valor_fuente: 6, valor_sistema: null, diferencia: null, estado: 'informativo', bloqueante: false, nota: null },
  { orden: 5, grupo: 'maestros', clave: 'clientes_n', descripcion: 'Clientes', tipo: 'conteo', valor_fuente: 100, valor_sistema: 98, diferencia: -2, estado: 'diferencia', bloqueante: true, nota: null },
]

export const ORIGENES: FilaOrigen[] = [
  { origen: 'historico', lote_id: null, lote_codigo: null, facturas_n: 1189, facturas_emitidas_n: 1189, facturado_emitido: 1673913.02, egresos_n: 6106, egresos_aprobado_monto: 1600000.5, egresos_rechazado_n: 12 },
  { origen: 'sistema', lote_id: null, lote_codigo: null, facturas_n: 3, facturas_emitidas_n: 2, facturado_emitido: 3000, egresos_n: 4, egresos_aprobado_monto: 500, egresos_rechazado_n: 0 },
  { origen: 'carga', lote_id: 1, lote_codigo: 'L-001', facturas_n: 5, facturas_emitidas_n: 5, facturado_emitido: 700, egresos_n: 0, egresos_aprobado_monto: 0, egresos_rechazado_n: 0 },
]

export const NOT_APPROVED: FilaNotApproved[] = [
  { codigo: 'E-00010', fecha: '2025-02-03', proveedor: 'Proveedor A', categoria: 'Compras', subcategoria: 'Hardware', monto: 120.5, estado: 'aprobado', motivo_rechazo: null },
  { codigo: 'E-00011', fecha: '2025-03-04', proveedor: 'Proveedor B', categoria: 'Compras', subcategoria: 'Hardware', monto: 80, estado: 'rechazado', motivo_rechazo: 'Duplicado' },
]

const bolsa = { horas_incluidas: null, consumo_bolsa: null, excedente_horas: 0, excedente_monto: 0, excedente_por_facturar: 0, en_vigencia: true }

/** K1 con bolsa de 10 h y 2 h de excedente ($140); K2 sin bolsa. */
export const CONTRATOS_MES: FilaContratoMes[] = [
  {
    ...bolsa, mes: '2026-10-01', contrato_id: 1, contrato_codigo: 'CTR-001', facturado: 1850, horas_invertidas: 12, tickets: 1,
    mano_obra: 416.4, licencias: 300, otros_directos: 0, horas_incluidas: 10, consumo_bolsa: 10, excedente_horas: 2,
    excedente_monto: 140, excedente_por_facturar: 140,
  },
  {
    ...bolsa, mes: '2026-10-01', contrato_id: 2, contrato_codigo: 'CTR-002', facturado: 500, horas_invertidas: 3, tickets: 2,
    mano_obra: 100, licencias: 0, otros_directos: 0,
  },
]

export const CONTRATOS = [
  { id: 1, codigo: 'CTR-001', cliente_id: 1, servicio_codigo: 'MI:HD:LA', inicio: '2025-01-01', fin: null, fee: 1850, horas_incluidas: 10, tarifa_extra: 70, notas: null, migrado: false, cliente_efectivo_id: 1, cliente_nombre: 'Brickell Dental Group', servicio_nombre: 'Mesa de ayuda', valor_anual: 22200, estado: 'sin_fecha_fin', incompleto: false },
  { id: 2, codigo: 'CTR-002', cliente_id: 2, servicio_codigo: 'MI:HD:LA', inicio: '2026-01-01', fin: null, fee: 500, horas_incluidas: null, tarifa_extra: null, notas: null, migrado: false, cliente_efectivo_id: 2, cliente_nombre: 'Smith, Jones & "Co"', servicio_nombre: 'Mesa de ayuda', valor_anual: 6000, estado: 'sin_fecha_fin', incompleto: false },
]

/** T01 de planilla con 160 h productivas; T02 subcontratado; T03 de planilla sin horas productivas. */
export const TECNICOS = [
  { id: 1, codigo: 'T01', nombre: 'Carlos Ruiz', puesto: 'Técnico N2', tipo: 'planilla', pago: 3470, cargas_pct: 0, otros: 0, horas_productivas: 160, notas: null, activo: true, migrado: false, costo_hora: 34.7 },
  { id: 2, codigo: 'T02', nombre: 'Lucía Gómez', puesto: 'Instalador', tipo: 'subcontratado', pago: 2000, cargas_pct: 0, otros: 0, horas_productivas: null, notas: null, activo: true, migrado: false, costo_hora: null },
  { id: 3, codigo: 'T03', nombre: 'Mario Peña', puesto: 'Técnico N1', tipo: 'planilla', pago: 2000, cargas_pct: 0, otros: 0, horas_productivas: null, notas: null, activo: true, migrado: false, costo_hora: null },
]

/** T01: 80 h invertidas (Σ mano de obra 1,000); T02: 3 h con mano de obra 0. */
export const TECNICOS_MES: FilaTecnicoMes[] = [
  { mes: '2026-10-01', tecnico_id: 1, horas_invertidas: 80, horas_cobrar: 60, tickets: 8, mano_obra: 1000, valor_tarifa: 3900 },
  { mes: '2026-10-01', tecnico_id: 2, horas_invertidas: 3, horas_cobrar: 3, tickets: 1, mano_obra: 0, valor_tarifa: 195 },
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
  responderTabla('parametros', { fraccion: 0.25, minimo: 0.5, tarifa: 65, umbral: 1000, alerta_dias: 30, migrado_hasta: '2026-08-01', actualizado_en: '2026-12-01T00:00:00Z' })
  responderTabla('v_periodos', [
    { mes: '2025-11-01', estado: 'cerrado' }, { mes: '2025-12-01', estado: 'cerrado' },
    { mes: '2026-10-01', estado: 'abierto' }, { mes: '2026-11-01', estado: 'abierto' }, { mes: '2026-12-01', estado: 'abierto' },
  ])
  responderTabla('v_resultado_mes', RESULTADOS)
  responderTabla('v_reporte_segmentos_mes', SEGMENTOS)
  responderTablaPaginada('v_reporte_servicios_mes', [SERVICIOS])
  responderTablaPaginada('v_reporte_categorias_mes', [CATEGORIAS])
  responderTablaPaginada('v_reporte_contratos_mes', [CONTRATOS_MES])
  responderTablaPaginada('v_reporte_tecnicos_mes', [TECNICOS_MES])
  responderTablaPaginada('v_reporte_clientes_mes', [CLIENTES_MES])
  responderTabla('v_contratos', CONTRATOS)
  responderTabla('v_costo_hora', TECNICOS)
  responderTabla('v_cuadre_migracion', CUADRE)
  responderTabla('v_movimientos_origen', ORIGENES)
  responderTablaPaginada('v_egresos_listado', [NOT_APPROVED])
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
