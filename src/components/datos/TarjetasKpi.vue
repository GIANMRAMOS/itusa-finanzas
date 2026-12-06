<script setup lang="ts">
import type { TarjetaKpi } from './tipos'

defineProps<{ items: TarjetaKpi[] }>()
</script>

<template>
  <div class="app-kpis">
    <div v-for="item in items" :key="item.etiqueta" class="itu-kpi" :class="[{ key: item.clave }, item.clase]">
      <span class="itu-kpi__label">{{ item.etiqueta }}</span>
      <span class="itu-kpi__value">{{ item.valor }}</span>
      <span v-if="item.nota" class="itu-kpi__ref">{{ item.nota }}</span>
    </div>
  </div>
</template>
