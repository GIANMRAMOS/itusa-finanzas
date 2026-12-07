<script setup lang="ts">
import { computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ETIQUETA_ROL } from '@/dominio/roles'
import { insigniasMenu } from '@/dominio/inicio'
import { cumpleRoles } from '@/dominio/permisos'
import { SECCIONES_MENU, type ItemMenu } from '@/router/menu'
import { usePendientesStore } from '@/stores/pendientes'
import { useSesionStore } from '@/stores/sesion'
import Icono from './Icono.vue'

const emit = defineEmits<{ navegar: [] }>()

const router = useRouter()
const route = useRoute()
const sesion = useSesionStore()
const pendientes = usePendientesStore()

const insignias = computed(() => insigniasMenu(pendientes.fila))

// Las insignias se recalculan al cambiar de pantalla: así reflejan lo aprobado, emitido o cerrado.
watch(
  () => route.name,
  () => void pendientes.cargar(true),
  { immediate: true },
)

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
          <span v-if="(insignias[item.ruta] ?? 0) > 0" class="itu-badge" :aria-label="insignias[item.ruta] + ' pendientes'">{{ insignias[item.ruta] }}</span>
        </button>
      </RouterLink>
    </template>
    <div class="app-side-foot">{{ rolesTexto }}</div>
  </nav>
</template>
