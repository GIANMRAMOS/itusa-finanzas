import 'vue-router'
import type { Rol } from '@/dominio/roles'

declare module 'vue-router' {
  interface RouteMeta {
    titulo?: string
    seccion?: 'Operación' | 'Maestros' | 'Control' | 'Acceso'
    /** Solo para navegación: la autorización real está en RLS y RPC. Ausente = cualquier usuario con sesión. */
    roles?: Rol[]
    publica?: boolean
    /** Ruta hija que se muestra como panel lateral. */
    panel?: boolean
  }
}
