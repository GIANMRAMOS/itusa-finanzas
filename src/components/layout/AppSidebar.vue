<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { ETIQUETA_ROL } from '@/dominio/roles'
import { cumpleRoles } from '@/dominio/permisos'
import { SECCIONES_MENU, type ItemMenu } from '@/router/menu'
import { useSesionStore } from '@/stores/sesion'
import Icono from './Icono.vue'

const emit = defineEmits<{ navegar: [] }>()

const router = useRouter()
const sesion = useSesionStore()

function esVisible(item: ItemMenu): boolean {
  const requeridos = router.resolve({ name: item.ruta }).meta.roles
  return requeridos === undefined || cumpleRoles(sesion.roles, requeridos)
}

const secciones = computed(() =>
  SECCIONES_MENU.map((seccion) => ({ ...seccion, items: seccion.items.filter(esVisible) })).filter(
    (seccion) => seccion.items.length > 0,
  ),
)

const rolesTexto = computed(() => sesion.roles.map((rol) => ETIQUETA_ROL[rol]).join(' · '))
</script>

<template>
  <nav id="sidenav" class="itu-sidenav" aria-label="Menú principal">
    <template v-for="seccion in secciones" :key="seccion.titulo">
      <span class="itu-sidenav__section">{{ seccion.titulo }}</span>
      <RouterLink
        v-for="item in seccion.items"
        :key="item.ruta"
        v-slot="{ navigate, isActive, isExactActive }"
        custom
        :to="{ name: item.ruta }"
      >
        <button
          type="button"
          class="itu-navitem"
          :class="{ 'itu-navitem--on': item.ruta === 'inicio' ? isExactActive : isActive }"
          :aria-current="(item.ruta === 'inicio' ? isExactActive : isActive) ? 'page' : undefined"
          @click="navigate(); emit('navegar')"
        >
          <Icono :nombre="item.icono" />
          <span>{{ item.etiqueta }}</span>
          <span v-if="item.insignia" class="itu-badge" :aria-label="item.insignia + ' pendientes'">{{ item.insignia }}</span>
        </button>
      </RouterLink>
    </template>
    <div class="app-side-foot">{{ rolesTexto }}</div>
  </nav>
</template>
