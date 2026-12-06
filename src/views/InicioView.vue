<script setup lang="ts">
import EnConstruccion from '@/components/feedback/EnConstruccion.vue'
import { useSesionStore } from '@/stores/sesion'

const sesion = useSesionStore()
</script>

<template>
  <EnConstruccion seccion="Operación" titulo="Inicio">
    <p>Hola, {{ sesion.nombre }}.</p>
  </EnConstruccion>
</template>
