<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import AppTopbar from './AppTopbar.vue'
import AppSidebar from './AppSidebar.vue'
import AvisoFlotante from '@/components/feedback/AvisoFlotante.vue'

const route = useRoute()
const menuAbierto = ref(false)

/** Con un panel (ruta hija) abierto, el fondo queda inerte. */
const hayPanel = computed(() => route.matched.some((registro) => registro.meta.panel))

function alternarMenu(): void {
  menuAbierto.value = !menuAbierto.value
}

function cerrarConEscape(evento: KeyboardEvent): void {
  if (evento.key === 'Escape') menuAbierto.value = false
}

watch(() => route.fullPath, () => {
  menuAbierto.value = false
})

onMounted(() => document.addEventListener('keydown', cerrarConEscape))
onUnmounted(() => document.removeEventListener('keydown', cerrarConEscape))
</script>

<template>
  <!-- El id "app" lo exigen los selectores de app.css; Vue se monta en #raiz y nunca coexisten dos #app. -->
  <div id="app" class="itu-ui itu-app" :class="{ 'nav-open': menuAbierto }">
    <AppTopbar :inert="hayPanel" :menu-abierto="menuAbierto" @alternar-menu="alternarMenu" />
    <div class="itu-app__body" :inert="hayPanel">
      <button
        v-if="menuAbierto"
        type="button"
        class="app-navscrim"
        aria-label="Cerrar menú"
        @click="menuAbierto = false"
      />
      <AppSidebar @navegar="menuAbierto = false" />
      <main id="main" class="itu-app__main">
        <RouterView />
      </main>
    </div>
    <!-- Destino de los paneles laterales: fuera del fondo inerte, pero dentro de #app. -->
    <div id="paneles" class="app-cv"></div>
    <AvisoFlotante />
  </div>
</template>
