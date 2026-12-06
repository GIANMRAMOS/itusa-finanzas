import type { NavigationGuardWithThis } from 'vue-router'
import { cumpleRoles } from '@/dominio/permisos'
import { rutaRedireccionSegura } from '@/dominio/usuario'
import type { SesionStore } from '@/stores/sesion'
import './tipos'

/**
 * Guardia global de navegación. Recibe el store por función para poder probarla aislada.
 * El meta.roles solo oculta navegación: la autorización real está en RLS y RPC (A12).
 */
export function crearGuardia(obtenerSesion: () => SesionStore): NavigationGuardWithThis<undefined> {
  return async (to) => {
    const sesion = obtenerSesion()
    await sesion.inicializar()

    if (to.meta.publica) {
      return sesion.autenticado ? rutaRedireccionSegura(to.query.redirect) : true
    }

    if (!sesion.autenticado) {
      return to.fullPath === '/'
        ? { name: 'ingresar' }
        : { name: 'ingresar', query: { redirect: to.fullPath } }
    }

    // Se evalúan todos los registros, incluidas las rutas hijas (paneles de acción).
    for (const registro of to.matched) {
      if (registro.meta.roles && !cumpleRoles(sesion.roles, registro.meta.roles)) {
        return { name: 'sin-permiso' }
      }
    }
    return true
  }
}
