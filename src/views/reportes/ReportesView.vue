<script setup lang="ts">
import { useRoute } from 'vue-router'
import EnConstruccion from '@/components/feedback/EnConstruccion.vue'

const route = useRoute()
</script>

<template>
  <EnConstruccion seccion="Control" titulo="Reportes">
    <p v-if="route.params.tab">Pestaña: {{ route.params.tab }}</p>
  </EnConstruccion>
</template>
