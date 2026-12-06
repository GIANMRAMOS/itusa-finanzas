<script setup lang="ts">
defineProps<{ seccion: string; titulo: string }>()
</script>

<template>
  <div class="app-head">
    <div>
      <span class="itu-kicker">{{ seccion }}</span>
      <h1 class="itu-page-title">{{ titulo }}</h1>
      <p class="itu-page-sub">En construcción</p>
    </div>
    <div class="app-acts">
      <slot name="acciones" />
    </div>
  </div>
  <div class="app-grid">
    <section class="app-sec itu-card app-construccion">
      <div class="app-empty">
        <b>En construcción</b>
        <span>Esta pantalla llega en una próxima entrega.</span>
        <slot />
      </div>
    </section>
  </div>
</template>
