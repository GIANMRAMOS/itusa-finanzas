<script setup lang="ts">
defineProps<{ kicker: string; titulo: string; subtitulo?: string }>()
</script>

<template>
  <div class="app-head">
    <div>
      <span class="itu-kicker">{{ kicker }}</span>
      <h1 class="itu-page-title">{{ titulo }}</h1>
      <p v-if="subtitulo" class="itu-page-sub">{{ subtitulo }}</p>
    </div>
    <div class="app-acts">
      <slot name="acciones" />
    </div>
  </div>
</template>
