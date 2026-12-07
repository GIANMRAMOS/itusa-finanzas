<script setup lang="ts">
import EtiquetaEstado from '@/components/datos/EtiquetaEstado.vue'
import type { TarjetaPendiente } from '@/components/datos/tipos'
import Icono from '@/components/layout/Icono.vue'

defineProps<{ items: TarjetaPendiente[] }>()
</script>

<template>
  <div class="app-pend">
    <div v-for="item in items" :key="item.clave" class="app-pcard" :class="item.clase">
      <div class="app-pcard__top">
        <span class="app-pcard__n">{{ item.conteo }}</span>
        <EtiquetaEstado v-if="item.etiqueta" :texto="item.etiqueta" />
      </div>
      <div class="app-pcard__l">{{ item.titulo }}</div>
      <div class="app-pcard__note">{{ item.nota }}</div>
      <RouterLink
        class="itu-btn itu-btn--tertiary itu-btn--s"
        :to="{ name: item.destino.name, query: item.destino.query }"
        :aria-label="`${item.cta}: ${item.titulo}`"
      >
        {{ item.cta }}
        <Icono nombre="arrow" />
      </RouterLink>
    </div>
  </div>
</template>
