<script setup lang="ts">
import Icono from '@/components/layout/Icono.vue'

withDefaults(defineProps<{ placeholder?: string; chips?: string[]; sinBusqueda?: boolean }>(), {
  placeholder: 'Buscar',
  chips: () => [],
  sinBusqueda: false,
})

const busqueda = defineModel<string>('busqueda', { default: '' })
const chip = defineModel<string>('chip', { default: '' })
</script>

<template>
  <div class="itu-filters">
    <label v-if="!sinBusqueda" class="app-search">
      <Icono nombre="search" />
      <span class="app-vh">Buscar</span>
      <input v-model="busqueda" type="search" :placeholder="placeholder" />
    </label>
    <slot />
    <div v-if="chips.length" class="app-chips" role="group">
      <button
        v-for="texto in chips"
        :key="texto"
        type="button"
        class="itu-chip"
        :class="{ 'itu-chip--on': chip === texto }"
        :aria-pressed="chip === texto"
        @click="chip = texto"
      >
        {{ texto }}
      </button>
    </div>
  </div>
</template>
