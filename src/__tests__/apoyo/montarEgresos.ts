/*
 * Apoyo para las pruebas de Egresos: monta la app con el router y la guardia reales, las vistas y
 * paneles reales de egresos y el Supabase falso con datos de ejemplo del prototipo. Nunca toca la red.
 * Cada spec debe declarar `vi.mock('@/servicios/supabase', …)` (el mock se iza por archivo).
 * "Hoy" es 2026-12-05, el umbral es $1,000, Sep 2026 está cerrado y Oct, Nov y Dic están abiertos.
 */
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import App from '@/App.vue'
import AppShell from '@/components/layout/AppShell.vue'
import type { FilaEgreso } from '@/servicios/egresos'
import type { FilaCategoria } from '@/servicios/categorias'
import EgresoDetallePanel from '@/views/egresos/EgresoDetallePanel.vue'
import EgresoFormPanel from '@/views/egresos/EgresoFormPanel.vue'
import EgresosView from '@/views/egresos/EgresosView.vue'
import { crearRouterDePrueba } from './enrutadorFalso'
import { PROVEEDORES } from './montarProveedores'
import { CLIENTES, CONTRATOS, PERIODOS, PROYECTOS } from './montarFacturacion'
import { configurarUsuario, responderRpc, responderTabla, sesionGuardada } from './supabaseFalso'

const categoriaBase = { registros: 0, monto_aprobado: 0, abiertos_n: 0, abiertos_monto: 0, abiertos_vinculados: 0 }

export const CATEGORIAS: FilaCategoria[] = [
  { ...categoriaBase, id: 1, categoria: 'Gastos de Proyectos', subcategoria: 'Hardware', naturaleza: 'directo', grupo: 'hardware_materiales', activo: true },
  { ...categoriaBase, id: 2, categoria: 'Gastos de Proyectos', subcategoria: 'Licencias', naturaleza: 'directo', grupo: 'licencias', activo: true },
  { ...categoriaBase, id: 3, categoria: 'Gastos de Proyectos', subcategoria: 'Subcontratistas', naturaleza: 'directo', grupo: 'tecnicos_subcontratistas', activo: true },
  { ...categoriaBase, id: 4, categoria: 'Gastos Administrativos', subcategoria: 'Telefonía e internet', naturaleza: 'general', grupo: null, activo: true },
  { ...categoriaBase, id: 5, categoria: 'Gastos Financieros', subcategoria: 'Intereses', naturaleza: 'no_operativo', grupo: null, activo: true },
  { ...categoriaBase, id: 6, categoria: 'Gastos de Proyectos', subcategoria: 'Equipo en desuso', naturaleza: 'directo', grupo: 'otros_directos', activo: false },
]

const egresoBase: FilaEgreso = {
  id: 0, codigo: '', fecha: '2026-11-15', mes: '2026-11-01', proveedor: '', proveedor_id: 1, proveedor_codigo: 'PRV-0001', proveedor_activo: true, proveedor_original: '',
  descripcion: null, monto: 0, devolucion: false,
  subcategoria_id: 1, categoria: 'Gastos de Proyectos', subcategoria: 'Hardware', naturaleza: 'directo', grupo: 'hardware_materiales',
  estado: 'aprobado', motivo_rechazo: null, motivo_anulacion: null, origen: 'sistema', lote_id: null, registrado_por: 'u-1', aprobado_por: null, aprobado_en: null, anulado_en: null, anulado_por: null,
  creado_en: '2026-11-15T00:00:00Z', metodo_pago: null, qbo_ref: null, qbo_clase: null, qbo_aprobacion: null, cliente_origen: null,
  observacion: null, directo_sin_vinculo: false, cliente_id: null,
  contrato_id: null, proyecto_id: null, contrato_codigo: null, proyecto_codigo: null, vinculo: null, referencia: null, segmento: null,
  cliente_efectivo_id: null, cliente_efectivo_nombre: null, lote_codigo: null, registrado_por_nombre: 'Ana Pérez',
  aprobado_por_nombre: null, anulado_por_nombre: null, mes_cerrado: false,
}

/** Egreso vinculado al contrato CTR-007 de Brickell. */
const vinculoACtr007 = {
  contrato_id: 1, contrato_codigo: 'CTR-007', vinculo: 'CTR-007', referencia: 'CTR-007', cliente_id: 1, cliente_efectivo_id: 1,
  cliente_efectivo_nombre: 'Brickell Dental Group', segmento: 'recurrente',
}

export const EGRESOS: FilaEgreso[] = ([
  { ...egresoBase, id: 1, codigo: 'E-00001', fecha: '2026-12-03', mes: '2026-12-01', proveedor: 'CDW', monto: 186.5, ...vinculoACtr007 },
  {
    ...egresoBase, id: 2, codigo: 'E-00002', fecha: '2026-12-04', mes: '2026-12-01', proveedor: 'Pax8', monto: 2310, estado: 'pendiente',
    subcategoria_id: 2, subcategoria: 'Licencias', grupo: 'licencias', registrado_por_nombre: 'Luis Gómez', ...vinculoACtr007,
  },
  {
    ...egresoBase, id: 3, codigo: 'E-00003', fecha: '2026-11-30', proveedor: 'Office Depot', monto: 80, estado: 'rechazado',
    motivo_rechazo: 'Duplicado de E-S004', subcategoria_id: 4, categoria: 'Gastos Administrativos', subcategoria: 'Telefonía e internet',
    naturaleza: 'general', grupo: null,
  },
  { ...egresoBase, id: 4, codigo: 'E-00004', fecha: '2026-11-15', proveedor: 'Graybar', monto: 450, directo_sin_vinculo: true },
  {
    ...egresoBase, id: 5, codigo: 'E-00005', fecha: '2026-09-12', mes: '2026-09-01', proveedor: 'Insight', monto: 800,
    mes_cerrado: true, directo_sin_vinculo: true,
  },
  {
    ...egresoBase, id: 6, codigo: 'E-00006', fecha: '2026-10-08', mes: '2026-10-01', proveedor: 'Ingram Micro', monto: 1500, estado: 'pendiente',
    origen: 'historico', registrado_por_nombre: null, qbo_ref: 'QBO-77', qbo_clase: 'Proyectos', observacion: 'NOT approved en QuickBooks',
    directo_sin_vinculo: true,
  },
  { ...egresoBase, id: 7, codigo: 'E-00007', fecha: '2026-11-30', proveedor: 'Dell', monto: 120, origen: 'carga', lote_id: 2, lote_codigo: 'L-002', ...vinculoACtr007 },
  {
    ...egresoBase, id: 8, codigo: 'E-00008', fecha: '2026-11-28', proveedor: 'Lenovo', monto: 1800, registrado_por_nombre: 'Ana Pérez',
    aprobado_por_nombre: 'Ana Pérez', aprobado_por: 'u-1', aprobado_en: '2026-11-28T12:00:00Z', ...vinculoACtr007,
  },
  {
    ...egresoBase, id: 9, codigo: 'E-00009', fecha: '2026-11-20', proveedor: 'Anulado SA', monto: 95, estado: 'anulado',
    motivo_anulacion: 'Registrado dos veces', anulado_por: 'u-2', anulado_en: '2026-11-21T12:00:00Z', anulado_por_nombre: 'Rosa Díaz',
  },
]).map((e) => ({ ...e, proveedor_original: e.proveedor_original || e.proveedor }))

/** Deja el Supabase falso con datos de ejemplo en todas las tablas y vistas que usa Egresos. */
export function datosDeEgresos(): void {
  responderTabla('v_egresos_listado', EGRESOS)
  responderTabla('v_categorias', CATEGORIAS)
  responderTabla('v_proveedores', PROVEEDORES)
  responderTabla('v_clientes_listado', CLIENTES)
  responderTabla('v_contratos', CONTRATOS)
  responderTabla('v_proyectos', PROYECTOS)
  responderTabla('v_periodos', PERIODOS)
  responderTabla('parametros', { umbral: 1000, alerta_dias: 30, migrado_hasta: '2026-08-01', actualizado_en: '2026-12-01T00:00:00Z' })
  responderRpc('fecha_hoy', '2026-12-05')
}

let wrapper: VueWrapper | null = null

/** Monta la app en la ruta dada con los roles indicados. */
export async function abrirEgresos(ruta: string, roles: string[]): Promise<{ w: VueWrapper; router: ReturnType<typeof crearRouterDePrueba> }> {
  sesionGuardada()
  configurarUsuario({ roles })
  const router = crearRouterDePrueba({
    __shell: AppShell,
    egresos: EgresosView,
    'egresos-nuevo': EgresoFormPanel,
    'egresos-detalle': EgresoDetallePanel,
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
