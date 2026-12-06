<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import Icono from './Icono.vue'

withDefaults(defineProps<{ kicker?: string; titulo: string; dosColumnas?: boolean }>(), {
  kicker: undefined,
  dosColumnas: false,
})
const emit = defineEmits<{ cerrar: [] }>()

const panel = ref<HTMLElement | null>(null)
let origenDelFoco: HTMLElement | null = null

function cerrarConEscape(evento: KeyboardEvent): void {
  if (evento.key === 'Escape') emit('cerrar')
}

onMounted(() => {
  origenDelFoco = document.activeElement instanceof HTMLElement ? document.activeElement : null
  panel.value?.focus()
  document.body.style.overflow = 'hidden'
  document.addEventListener('keydown', cerrarConEscape)
})

onUnmounted(() => {
  document.removeEventListener('keydown', cerrarConEscape)
  document.body.style.overflow = ''
  if (origenDelFoco && document.contains(origenDelFoco)) origenDelFoco.focus()
})
</script>

<template>
  <!-- Se teletransporta fuera del fondo inerte del shell, pero dentro de #app para conservar los estilos de foco. -->
  <Teleport defer to="#paneles">
    <div class="app-scrim" @click="emit('cerrar')"></div>
    <aside
      ref="panel"
      class="app-drawer"
      :class="dosColumnas ? 'two' : 'one'"
      role="dialog"
      aria-modal="true"
      :aria-label="titulo"
      tabindex="-1"
    >
      <div class="app-dhead">
        <div>
          <span v-if="kicker" class="itu-kicker">{{ kicker }}</span>
          <h2>{{ titulo }}</h2>
        </div>
        <button type="button" class="app-x" aria-label="Cerrar" @click="emit('cerrar')">
          <Icono nombre="x" />
        </button>
      </div>
      <div class="app-dbody">
        <div class="app-dmain"><slot /></div>
        <div v-if="$slots.lateral" class="app-dside"><slot name="lateral" /></div>
      </div>
    </aside>
  </Teleport>
</template>
