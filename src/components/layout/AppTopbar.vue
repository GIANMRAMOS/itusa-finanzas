<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router'
import logo from '@/assets/logo-itusa-blanco.svg'
import { useSesionStore } from '@/stores/sesion'
import Icono from './Icono.vue'

defineProps<{ menuAbierto: boolean }>()
const emit = defineEmits<{ 'alternar-menu': [] }>()

const route = useRoute()
const router = useRouter()
const sesion = useSesionStore()

// Versión del build, p. ej. «v1.0.0 · 9f5563f»
const versionApp = __COMMIT_APP__ ? `v${__VERSION_APP__} · ${__COMMIT_APP__}` : `v${__VERSION_APP__}`

async function cerrarSesion(): Promise<void> {
  await sesion.salir()
  await router.replace({ name: 'ingresar' })
}
</script>

<template>
  <header class="itu-topbar">
    <button
      type="button"
      class="app-burger"
      :aria-label="menuAbierto ? 'Cerrar menú' : 'Abrir menú'"
      aria-controls="sidenav"
      :aria-expanded="menuAbierto"
      @click="emit('alternar-menu')"
    >
      <Icono :nombre="menuAbierto ? 'x' : 'menu'" />
    </button>
    <img class="itu-topbar__logo" :src="logo" alt="IT USA Services" />
    <span class="itu-topbar__app">Sistema financiero</span>
    <span class="app-version" :title="'Versión ' + versionApp">{{ versionApp }}</span>
    <span class="itu-topbar__module">{{ route.meta.seccion }}</span>
    <div class="itu-topbar__right">
      <span class="app-usuario">{{ sesion.nombre }}</span>
      <span class="itu-avatar" :aria-label="'Usuario: ' + sesion.nombre">{{ sesion.iniciales }}</span>
      <button
        type="button"
        class="itu-btn itu-btn--secondary itu-btn--on-dark itu-btn--s"
        @click="cerrarSesion"
      >
        Cerrar sesión
      </button>
    </div>
  </header>
</template>
