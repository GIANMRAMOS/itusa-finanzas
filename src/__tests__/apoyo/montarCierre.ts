/*
 * Apoyo para las pruebas del Cierre de periodo: monta la app con el router y la guardia reales, las vistas
 * reales de Cierre, Facturación y Egresos y el Supabase falso con las filas de v_estado_cierre de las HU de EP-07.
 * Nunca toca la red. Cada spec debe declarar `vi.mock('@/servicios/supabase', …)` (el mock se iza por archivo).
 * "Hoy" es 2026-12-05. Ago y Sep 2026 están cerrados (Sep con la nota de la migración); Oct está abierto sin
 * bloqueos ni observaciones; Nov tiene 5 bloqueos y 4 observaciones; Dic es el mes en curso.
 */
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import App from '@/App.vue'
import AppShell from '@/components/layout/AppShell.vue'
import type { FilaMesCierre } from '@/servicios/cierre'
import CierreMesPanel from '@/views/cierre/CierreMesPanel.vue'
import CierreView from '@/views/cierre/CierreView.vue'
import EgresosView from '@/views/egresos/EgresosView.vue'
import FacturacionView from '@/views/facturacion/FacturacionView.vue'
import { crearRouterDePrueba } from './enrutadorFalso'
import { datosDeEgresos } from './montarEgresos'
import { datosDeFacturacion } from './montarFacturacion'
import { configurarUsuario, responderRpc, responderTabla, sesionGuardada } from './supabaseFalso'

const filaBase: FilaMesCierre = {
  mes: '2026-10-01', estado: 'abierto', en_curso: false, cerrado_en: null, cerrado_el: null, cerrado_por_nombre: null,
  justificacion: null, nota: null, ingresos: 0, utilidad_operativa: 0, borradores_n: 0, borradores_monto: 0,
  pendientes_n: 0, pendientes_monto: 0, anterior_abierto: false, primer_abierto: '2026-10-01',
  directos_sin_vinculo_n: 0, directos_sin_vinculo_monto: 0, horas_demanda_n: 0, horas_demanda_monto: 0,
  excedentes_n: 0, excedentes_monto: 0, bloqueos: 0, observaciones: 0, posterior_cerrado: false,
}

const cerradoBase: Partial<FilaMesCierre> = {
  estado: 'cerrado', cerrado_en: '2026-10-31T23:00:00Z', cerrado_por_nombre: 'Carla Cierre', primer_abierto: '2026-10-01',
  bloqueos: null, observaciones: null,
}

/** Ago 2026: cerrado, con Sep cerrado después (no se puede reabrir todavía). */
export const MES_AGO: FilaMesCierre = {
  ...filaBase, ...cerradoBase, mes: '2026-08-01', cerrado_el: '2026-09-30', nota: 'Migración QuickBooks', justificacion: 'Migración QuickBooks',
  ingresos: 8200, utilidad_operativa: 3100, posterior_cerrado: true,
}

/** Sep 2026: cerrado el 2026-10-31, el más reciente de los cerrados. */
export const MES_SEP: FilaMesCierre = {
  ...filaBase, ...cerradoBase, mes: '2026-09-01', cerrado_el: '2026-10-31', nota: 'Migración QuickBooks', justificacion: 'Migración QuickBooks',
  ingresos: 9400, utilidad_operativa: 3600,
}

/** Oct 2026: abierto sin bloqueos ni observaciones. */
export const MES_OCT: FilaMesCierre = { ...filaBase, mes: '2026-10-01', ingresos: 5000, utilidad_operativa: 1800 }

/** Nov 2026: 1 borrador, 3 egresos por aprobar y Oct abierto (5 bloqueos); 4 observaciones. */
export const MES_NOV: FilaMesCierre = {
  ...filaBase, mes: '2026-11-01', ingresos: 7200, utilidad_operativa: 2400,
  borradores_n: 1, borradores_monto: 150, pendientes_n: 3, pendientes_monto: 2500, anterior_abierto: true,
  directos_sin_vinculo_n: 2, directos_sin_vinculo_monto: 900, horas_demanda_n: 1, horas_demanda_monto: 292.5,
  excedentes_n: 1, excedentes_monto: 245, bloqueos: 5, observaciones: 4,
}

/** Dic 2026: el mes en curso, con Oct y Nov abiertos antes. */
export const MES_DIC: FilaMesCierre = { ...filaBase, mes: '2026-12-01', en_curso: true, anterior_abierto: true, bloqueos: 1 }

/** Del más reciente al más antiguo, como las entrega la vista. */
export const FILAS_CIERRE: FilaMesCierre[] = [MES_DIC, MES_NOV, MES_OCT, MES_SEP, MES_AGO]

/** Oct ya cerrado, tal como lo devolvería la vista tras `cerrar_mes`. */
export const MES_OCT_CERRADO: FilaMesCierre = {
  ...MES_OCT, ...cerradoBase, cerrado_el: '2026-12-05', nota: 'Sin observaciones', justificacion: null, posterior_cerrado: false,
}

/** Sep reabierto, tal como lo devolvería la vista tras `reabrir_mes`. */
export const MES_SEP_REABIERTO: FilaMesCierre = {
  ...MES_SEP, estado: 'abierto', cerrado_en: null, cerrado_el: null, nota: 'Reabierto: ajuste de ingresos', bloqueos: 0, observaciones: 0,
}

/** Error de una RPC como lo entrega PostgREST: código P0001, mensaje con el código de negocio y detalle. */
export const ERROR_MES_CON_BLOQUEOS = { code: 'P0001', message: 'MES_CON_BLOQUEOS', details: '5' }

/** Deja el Supabase falso con las filas del cierre y los datos de Facturación y Egresos (destinos de "ir a resolver"). */
export function datosDeCierre(): void {
  datosDeFacturacion()
  datosDeEgresos()
  responderTabla('v_estado_cierre', FILAS_CIERRE)
  responderRpc('cerrar_mes', null)
  responderRpc('reabrir_mes', null)
  responderRpc('fecha_hoy', '2026-12-05')
}

let wrapper: VueWrapper | null = null

/** Monta la app en la ruta dada con los roles indicados. */
export async function abrirCierre(ruta: string, roles: string[]): Promise<{ w: VueWrapper; router: ReturnType<typeof crearRouterDePrueba> }> {
  sesionGuardada()
  configurarUsuario({ roles })
  const router = crearRouterDePrueba({
    __shell: AppShell,
    cierre: CierreView,
    'cierre-mes': CierreMesPanel,
    facturacion: FacturacionView,
    egresos: EgresosView,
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
