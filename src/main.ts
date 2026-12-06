import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from '@/App.vue'
import { router } from '@/router'
import { vPermiso } from '@/composables/usePermisos'
import { useSesionStore } from '@/stores/sesion'
import '@/styles/itusa-ds.css'
import '@/styles/app.css'
import '@/styles/app-complementos.css'

const app = createApp(App)
app.use(createPinia())
app.use(router)
app.directive('permiso', vPermiso)

useSesionStore().escucharCambios(router)

app.mount('#raiz')
