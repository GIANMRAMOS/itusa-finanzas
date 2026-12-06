import { createRouter, createWebHistory } from 'vue-router'
import { useSesionStore } from '@/stores/sesion'
import { rutas } from './rutas'
import { crearGuardia } from './guardia'

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: rutas,
  scrollBehavior: () => ({ top: 0 }),
})

router.beforeEach(crearGuardia(() => useSesionStore()))

router.afterEach((to) => {
  document.title = (to.meta.titulo ? `${to.meta.titulo} · ` : '') + 'Sistema financiero'
})
