import { createMemoryHistory, createRouter, RouterView, type RouteRecordRaw, type Router } from 'vue-router'
import { defineComponent, h, type Component } from 'vue'
import { rutas } from '@/router/rutas'
import { crearGuardia } from '@/router/guardia'
import { useSesionStore } from '@/stores/sesion'

const Relleno = defineComponent({ name: 'Relleno', render: () => h('div', { class: 'relleno' }) })
const RellenoConHijas = defineComponent({ name: 'RellenoConHijas', render: () => h(RouterView) })

/**
 * Copia las rutas reales (nombres, paths y meta) cambiando las vistas lazy por rellenos,
 * salvo las indicadas en `reales`, que se resuelven con el componente real.
 */
function sustituir(registros: RouteRecordRaw[], reales: Record<string, Component>): RouteRecordRaw[] {
  return registros.map((registro) => {
    const copia = { ...registro } as RouteRecordRaw & { component?: Component; children?: RouteRecordRaw[] }
    const nombre = typeof registro.name === 'string' ? registro.name : ''
    const real = reales[nombre] ?? (registro.path === '/' ? reales['__shell'] : undefined)
    copia.component = real ?? (registro.children ? RellenoConHijas : Relleno)
    if (registro.children) copia.children = sustituir(registro.children, reales)
    return copia as RouteRecordRaw
  })
}

/** Router real (memoria) con las rutas y la guardia reales de la app. */
export function crearRouterDePrueba(reales: Record<string, Component> = {}): Router {
  const router = createRouter({ history: createMemoryHistory(), routes: sustituir(rutas, reales) })
  router.beforeEach(crearGuardia(() => useSesionStore()))
  return router
}
