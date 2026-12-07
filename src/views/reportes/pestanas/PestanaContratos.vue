<script setup lang="ts">
import type { PestanaArmada } from '@/dominio/reportes/pestanas'
import TablaDeReporte from '../TablaDeReporte.vue'

/** Contratos: rentabilidad por contrato; la nota de excedentes va dentro de la tabla (encima). */
defineProps<{ armado: PestanaArmada; cargando: boolean }>()
</script>

<template>
  <section v-for="tabla in armado.tablas" :id="`rep-${tabla.id}`" :key="tabla.id" class="itu-card itu-card--bordered app-sec w12">
    <div class="app-sec-head">
      <div><h2 class="itu-section-title">{{ tabla.titulo }}</h2></div>
    </div>
    <TablaDeReporte :tabla="tabla" :cargando="cargando" />
  </section>
</template>
