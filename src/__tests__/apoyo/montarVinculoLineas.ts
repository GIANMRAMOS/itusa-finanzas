/*
 * Apoyo para las pruebas del vínculo de líneas de factura (017): monta la app con el router y la guardia reales, los
 * paneles reales de proyecto, contrato y asignación de líneas, y el Supabase falso con datos de ejemplo.
 * Cada spec debe declarar `vi.mock('@/servicios/supabase', …)` (el mock se iza por archivo).
 */
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import App from '@/App.vue'
import AppShell from '@/components/layout/AppShell.vue'
import type { FilaLinea } from '@/servicios/facturas'
import AsignarLineasPanel from '@/views/facturacion/AsignarLineasPanel.vue'
import ContratosView from '@/views/maestros/ContratosView.vue'
import ProyectosView from '@/views/maestros/ProyectosView.vue'
import ContratoPanel from '@/views/maestros/contratos/ContratoPanel.vue'
import ProyectoDetallePanel from '@/views/maestros/proyectos/ProyectoDetallePanel.vue'
import { crearRouterDePrueba } from './enrutadorFalso'
import { CLIENTES, CONTRATOS, FACTURAS, PERIODOS, PROYECTOS, SERVICIOS } from './montarFacturacion'
import { configurarUsuario, responderRpc, responderTabla, sesionGuardada } from './supabaseFalso'

const lineaBase = {
  servicio_codigo: 'MI:MS:LA', linea: 'MI', tipo: 'LA', linea_nombre_corto: 'Managed IT', cantidad: 1, cliente_id: 1,
  estado: 'emitida', mes_cerrado: false, contrato_id: null, proyecto_id: null, destino_codigo: null,
}

/**
 * Líneas del cliente 1 (Brickell) en meses abiertos: 11 y 12 libres, 13 ya en el proyecto PRY-1287 (id 1),
 * 14 en otro proyecto (PRY-1200, id 3) y 15 en el contrato CTR-007 (id 1).
 */
export const LINEAS_CLIENTE: FilaLinea[] = [
  { ...lineaBase, id: 11, factura_id: 5, num: 3889, fecha: '2026-11-25', mes: '2026-11-01', n: 1, descripcion: 'Soporte mensual', precio: 1500, subtotal: 1500 },
  { ...lineaBase, id: 12, factura_id: 5, num: 3889, fecha: '2026-11-25', mes: '2026-11-01', n: 2, descripcion: 'Horas extra', precio: 100, subtotal: 500 },
  { ...lineaBase, id: 13, factura_id: 3, num: 3888, fecha: '2026-11-22', mes: '2026-11-01', n: 1, descripcion: 'Migración fase 1', precio: 800, subtotal: 800, proyecto_id: 1, destino_codigo: 'PRY-1287' },
  { ...lineaBase, id: 14, factura_id: 3, num: 3888, fecha: '2026-11-22', mes: '2026-11-01', n: 2, descripcion: 'Firewall', precio: 300, subtotal: 300, proyecto_id: 3, destino_codigo: 'PRY-1200' },
  { ...lineaBase, id: 15, factura_id: 1, num: 3884, fecha: '2026-11-20', mes: '2026-11-01', n: 1, descripcion: 'Contrato mensual', precio: 1000, subtotal: 1000, contrato_id: 1, destino_codigo: 'CTR-007' },
]

/** Deja el Supabase falso con datos de ejemplo en las tablas y vistas que usan estos paneles. */
export function datosDeVinculo(): void {
  responderTabla('v_clientes_listado', CLIENTES)
  responderTabla('servicios', SERVICIOS)
  responderTabla('v_contratos', CONTRATOS)
  responderTabla('v_proyectos', PROYECTOS)
  responderTabla('v_periodos', PERIODOS)
  responderTabla('v_facturas_listado', FACTURAS)
  responderTabla('v_factura_lineas', LINEAS_CLIENTE)
  responderTabla('parametros', { umbral: 1000, alerta_dias: 30, migrado_hasta: '2026-08-01', actualizado_en: '2026-12-01T00:00:00Z' })
  responderRpc('fecha_hoy', '2026-12-05')
  responderRpc('uso_maestro', { tipo: 'proyecto', clave: '1', codigo: null, nombre: null, migrado: false, referencias: {}, total: 0, eliminable: true, motivo: null })
  responderRpc('asignar_lineas_factura', 2)
  responderRpc('quitar_lineas_factura', 1)
}

let wrapper: VueWrapper | null = null

/** Monta la app en la ruta dada con los roles indicados. */
export async function abrirVinculo(ruta: string, roles: string[]): Promise<{ w: VueWrapper; router: ReturnType<typeof crearRouterDePrueba> }> {
  sesionGuardada()
  configurarUsuario({ roles })
  const router = crearRouterDePrueba({
    __shell: AppShell,
    proyectos: ProyectosView,
    'proyectos-detalle': ProyectoDetallePanel,
    'proyectos-facturacion': AsignarLineasPanel,
    contratos: ContratosView,
    'contratos-detalle': ContratoPanel,
    'contratos-facturacion': AsignarLineasPanel,
  })
  await router.push(ruta)
  await router.isReady()
  wrapper = mount(App, { global: { plugins: [router] }, attachTo: document.body })
  await flushPromises()
  return { w: wrapper, router }
}

/** Limpia el montaje de la prueba anterior. */
export function desmontarVinculo(): void {
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ''
}

/** Botones y enlaces de las barras de acciones de las fichas (excluye el menú lateral). */
export function textosDeAcciones(): string[] {
  return Array.from(document.body.querySelectorAll('.app-acts a, .app-acts button')).map((e) => (e.textContent ?? '').trim())
}
