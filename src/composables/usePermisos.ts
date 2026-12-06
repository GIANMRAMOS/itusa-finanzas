import { computed, type ComputedRef, type Directive } from 'vue'
import type { Accion } from '@/dominio/permisos'
import type { Rol } from '@/dominio/roles'
import { useSesionStore } from '@/stores/sesion'

/**
 * Permisos del usuario para la UI. Uso recomendado: `v-if="puede('mes.reabrir')"`,
 * así el botón ni se renderiza (HU-11.3, Esc. 1). Solo oculta: no es seguridad (A12).
 */
export function usePermisos(): {
  puede: (accion: Accion) => boolean
  tieneRol: (rol: Rol) => boolean
  roles: ComputedRef<Rol[]>
} {
  const sesion = useSesionStore()
  return {
    puede: (accion) => sesion.puede(accion),
    tieneRol: (rol) => sesion.tieneRol(rol),
    roles: computed(() => sesion.roles),
  }
}

function aplicarPermiso(el: HTMLElement, accion: Accion): void {
  el.hidden = !useSesionStore().puede(accion)
}

/**
 * Directiva `v-permiso="'egreso.aprobar'"`: oculta el elemento sin el permiso.
 * Úsala solo donde `v-if` no aplica. No es seguridad (A12).
 */
export const vPermiso: Directive<HTMLElement, Accion> = {
  mounted: (el, binding) => aplicarPermiso(el, binding.value),
  updated: (el, binding) => aplicarPermiso(el, binding.value),
}
