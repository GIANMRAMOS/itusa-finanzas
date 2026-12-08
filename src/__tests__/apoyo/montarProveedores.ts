/*
 * Apoyo para las pruebas del maestro de proveedores: datos de ejemplo y montaje de la app con el router
 * y la guardia reales. Nunca toca la red. Cada spec debe declarar `vi.mock('@/servicios/supabase', …)`.
 */
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import App from '@/App.vue'
import AppShell from '@/components/layout/AppShell.vue'
import type { FilaProveedor } from '@/servicios/proveedores'
import ProveedoresView from '@/views/maestros/ProveedoresView.vue'
import ProveedorPanel from '@/views/maestros/proveedores/ProveedorPanel.vue'
import { crearRouterDePrueba } from './enrutadorFalso'
import { configurarUsuario, responderTabla, sesionGuardada } from './supabaseFalso'

const proveedor = (id: number, nombre: string, extra: Partial<FilaProveedor> = {}): FilaProveedor => ({
  id,
  codigo: `PRV-${String(id).padStart(4, '0')}`,
  nombre,
  nombre_norm: nombre.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim(),
  activo: true,
  migrado: false,
  creado_en: '2026-12-01T00:00:00Z',
  egresos_n: 0,
  ultimo_egreso: null,
  ...extra,
})

export const PROVEEDORES: FilaProveedor[] = [
  proveedor(1, 'CDW Corporation', { egresos_n: 3, ultimo_egreso: '2026-12-03' }),
  proveedor(2, 'Amazon Business'),
  proveedor(3, 'Cdwise LLC'),
  proveedor(4, 'Línea Técnica', { migrado: true, egresos_n: 1, ultimo_egreso: '2026-10-08' }),
  proveedor(5, 'Old Vendor Inc', { activo: false }),
]

/** Deja el Supabase falso con los proveedores de ejemplo (la escritura directa no devuelve filas). */
export function datosDeProveedores(): void {
  responderTabla('v_proveedores', PROVEEDORES)
  responderTabla('proveedores', null)
}

let wrapper: VueWrapper | null = null

/** Monta la app en la ruta dada con los roles indicados. */
export async function abrirProveedores(
  ruta: string,
  roles: string[],
): Promise<{ w: VueWrapper; router: ReturnType<typeof crearRouterDePrueba> }> {
  sesionGuardada()
  configurarUsuario({ roles })
  const router = crearRouterDePrueba({
    __shell: AppShell,
    proveedores: ProveedoresView,
    'proveedores-nuevo': ProveedorPanel,
    'proveedores-detalle': ProveedorPanel,
  })
  await router.push(ruta)
  await router.isReady()
  wrapper = mount(App, { global: { plugins: [router] }, attachTo: document.body })
  await flushPromises()
  return { w: wrapper, router }
}

/** Limpia el montaje de la prueba anterior. */
export function desmontarProveedores(): void {
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ''
}
