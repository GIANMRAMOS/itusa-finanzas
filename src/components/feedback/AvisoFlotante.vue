<script setup lang="ts">
import Icono from '@/components/layout/Icono.vue'
import { useAvisosStore } from '@/stores/avisos'

const avisos = useAvisosStore()
</script>

<template>
  <div v-if="avisos.texto" class="app-toast" role="status">
    <Icono nombre="check" />
    <span>{{ avisos.texto }}</span>
  </div>
</template>
