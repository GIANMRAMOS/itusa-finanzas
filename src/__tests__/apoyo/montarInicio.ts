/*
 * Apoyo para las pruebas de Inicio y Bitácora: monta la app con el router y la guardia reales, las vistas
 * reales de Inicio, Bitácora y los listados a los que llevan las tarjetas, y el Supabase falso con la fila de
 * v_pendientes_inicio de las HU de EP-09. Nunca toca la red.
 * Cada spec debe declarar `vi.mock('@/servicios/supabase', …)` (el mock se iza por archivo).
 * "Hoy" es 2026-12-05. El usuario de la sesión es `u-1`.
 */
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import App from '@/App.vue'
import AppShell from '@/components/layout/AppShell.vue'
import type { FilaBitacora } from '@/servicios/bitacora'
import type { FilaPendientesInicio, FilaResultadoMes } from '@/servicios/inicio'
import BitacoraView from '@/views/BitacoraView.vue'
import EgresosView from '@/views/egresos/EgresosView.vue'
import FacturacionView from '@/views/facturacion/FacturacionView.vue'
import HorasView from '@/views/horas/HorasView.vue'
import ClientesView from '@/views/maestros/ClientesView.vue'
import ContratosView from '@/views/maestros/ContratosView.vue'
import PersonalView from '@/views/maestros/PersonalView.vue'
import ProyectosView from '@/views/maestros/ProyectosView.vue'
import InicioView from '@/views/InicioView.vue'
import { crearRouterDePrueba } from './enrutadorFalso'
import { datosDeEgresos } from './montarEgresos'
import { datosDeFacturacion } from './montarFacturacion'
import { datosDeHoras } from './montarHoras'
import { datosDeMaestros } from './montarMaestros'
import { configurarUsuario, responderTabla, responderTablaPaginada, sesionGuardada } from './supabaseFalso'

/** La fila de las HU: 3 egresos por aprobar, 0 borradores, 2 directos sin vínculo por $500, 3 tickets / 2.75 h / $178.75. */
export const PENDIENTES: FilaPendientesInicio = {
  hoy: '2026-12-05', umbral: 1000,
  egresos_por_aprobar_n: 3, borradores_n: 0,
  directos_sin_vinculo_n: 2, directos_sin_vinculo_monto: 500,
  horas_demanda_tickets: 3, horas_demanda_horas: 2.75, horas_demanda_monto: 178.75,
  contratos_atencion_n: 3, proyectos_sin_presupuesto_n: 2, tecnicos_sin_costo_n: 1,
  meses_abiertos: ['2026-10-01', '2026-11-01', '2026-12-01'],
}

/** Todo al día: ninguna tarjeta con pendientes y todos los meses cerrados. */
export const PENDIENTES_AL_DIA: FilaPendientesInicio = {
  ...PENDIENTES,
  egresos_por_aprobar_n: 0, directos_sin_vinculo_n: 0, directos_sin_vinculo_monto: 0,
  horas_demanda_tickets: 0, horas_demanda_horas: 0, horas_demanda_monto: 0,
  contratos_atencion_n: 0, proyectos_sin_presupuesto_n: 0, tecnicos_sin_costo_n: 0, meses_abiertos: [],
}

const resultado = (mes: string, ingresos: number, costo: number, mano: number): FilaResultadoMes => ({
  mes, ingresos, costo_directo: costo, mano_obra: mano, utilidad_bruta: ingresos - costo - mano, utilidad_operativa: ingresos - costo - mano - 100,
})

/** Meses de 2025 (no deben sumar en el año en curso) y de 2026: ingresos 12,500; directos 3,000; mano de obra 1,500. */
export const RESULTADOS: FilaResultadoMes[] = [
  resultado('2025-11-01', 4000, 900, 400),
  resultado('2025-12-01', 3000, 700, 300),
  resultado('2026-10-01', 5000, 1200, 600),
  resultado('2026-11-01', 7500, 1800, 900),
]

const baseBitacora = { origen: 'app' as const, usuario_id: 'u-2', usuario_nombre: 'Beatriz Soto', entidad: 'facturas', datos: null }

/** 10 entradas, de la más reciente a la más antigua: una de la sesión, una de migración y una de maestros con detalle derivado. */
export const BITACORA: FilaBitacora[] = [
  { ...baseBitacora, id: 10, ts: '2026-12-05T15:00:00Z', fecha_hora: '2026-12-05 10:00', usuario_id: 'u-1', usuario_nombre: 'Ana Pérez', accion: 'Emitir factura', registro: 'Factura 3886', registro_texto: 'Factura 3886', detalle: 'Brickell Dental Group · $1,300.00' },
  { ...baseBitacora, id: 9, ts: '2026-12-05T14:00:00Z', fecha_hora: '2026-12-05 09:00', accion: 'Anular factura', registro: 'Factura 3870', registro_texto: 'Factura 3870', detalle: 'Cliente pidió nota de crédito' },
  { ...baseBitacora, id: 8, ts: '2026-12-04T20:00:00Z', fecha_hora: '2026-12-04 15:00', entidad: 'tecnicos', accion: 'Modificar técnico', registro: 'T002', registro_texto: 'Lucía Gómez', detalle: null, datos: { horas_productivas: { antes: null, despues: 152 }, actualizado_en: { antes: '2026-12-01', despues: '2026-12-04' } } },
  { ...baseBitacora, id: 7, ts: '2026-12-04T19:00:00Z', fecha_hora: '2026-12-04 14:00', entidad: 'contratos', accion: 'Crear contrato', registro: 'CTR-005', registro_texto: 'CTR-005', detalle: null, datos: { id: 5, codigo: 'CTR-005', fee: 1850, horas_incluidas: 10, fin: null } },
  { ...baseBitacora, id: 6, ts: '2026-12-04T18:00:00Z', fecha_hora: '2026-12-04 13:00', entidad: 'egresos', accion: 'Aprobar egreso', registro: 'E-00012', registro_texto: 'E-00012', detalle: 'Lenovo · $1,800.00' },
  { ...baseBitacora, id: 5, ts: '2026-12-03T18:00:00Z', fecha_hora: '2026-12-03 13:00', entidad: 'egresos', accion: 'Rechazar egreso', registro: 'E-00011', registro_texto: 'E-00011', detalle: 'Sin soporte' },
  { ...baseBitacora, id: 4, ts: '2026-12-02T18:00:00Z', fecha_hora: '2026-12-02 13:00', entidad: 'periodos', accion: 'Cerrar mes', registro: 'Sep 2026', registro_texto: 'Sep 2026', detalle: 'Justificación: Cierre ordinario' },
  { ...baseBitacora, id: 3, ts: '2026-12-01T18:00:00Z', fecha_hora: '2026-12-01 13:00', entidad: 'parametros', accion: 'Cambiar parámetros', registro: '1', registro_texto: 'Parámetros', detalle: null, datos: { alerta_dias: { antes: 30, despues: 45 } } },
  { ...baseBitacora, id: 2, ts: '2026-11-30T18:00:00Z', fecha_hora: '2026-11-30 13:00', entidad: 'tickets', accion: 'Registrar horas', registro: 'T-00044', registro_texto: 'T-00044', detalle: '1.5 h · Brickell Dental Group' },
  { ...baseBitacora, id: 1, ts: '2026-08-01T05:00:00Z', fecha_hora: '2026-08-01 01:00', origen: 'migracion', usuario_id: null, usuario_nombre: null, entidad: 'clientes', accion: 'Crear cliente', registro: 'C001', registro_texto: 'Reardon Yacht', detalle: null, datos: { nombre: 'Reardon Yacht', estado: 'activo', industria: null } },
]

/** Deja el Supabase falso con la fila de pendientes, los KPI, la bitácora y los datos de los listados destino. */
/** Con `conBitacoraPaginada = false` la lectura completa de la bitácora cae en `responderTabla` (útil para simular un error). */
export function datosDeInicio(conBitacoraPaginada = true): void {
  datosDeFacturacion()
  datosDeEgresos()
  datosDeHoras()
  datosDeMaestros()
  responderTabla('v_pendientes_inicio', PENDIENTES)
  responderTabla('v_resultado_mes', RESULTADOS)
  // Los últimos movimientos usan `limit`; la bitácora completa se lee por páginas con `range`.
  responderTabla('v_bitacora', BITACORA.slice(0, 8))
  if (conBitacoraPaginada) responderTablaPaginada('v_bitacora', [BITACORA])
}

let wrapper: VueWrapper | null = null

/** Monta la app en la ruta dada con los roles indicados. */
export async function abrirInicio(ruta: string, roles: string[]): Promise<{ w: VueWrapper; router: ReturnType<typeof crearRouterDePrueba> }> {
  sesionGuardada()
  configurarUsuario({ roles })
  const router = crearRouterDePrueba({
    __shell: AppShell,
    inicio: InicioView,
    bitacora: BitacoraView,
    facturacion: FacturacionView,
    egresos: EgresosView,
    horas: HorasView,
    clientes: ClientesView,
    contratos: ContratosView,
    proyectos: ProyectosView,
    personal: PersonalView,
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
