<script setup lang="ts">
import type { PestanaArmada } from '@/dominio/reportes/pestanas'
import TablaDeReporte from '../TablaDeReporte.vue'

/** Cuadre de migración: controles contra el Excel v3, movimientos por origen y «NOT approved». */
defineProps<{ armado: PestanaArmada; cargando: boolean }>()
</script>

<template>
  <section id="rep-cuadre-resumen" class="itu-card itu-card--bordered app-sec w12">
    <div class="app-sec-head">
      <div><h2 class="itu-section-title">Cuadre de migración</h2></div>
    </div>
    <p v-if="!cargando && armado.notas[0]" class="app-txt">{{ armado.notas[0] }}</p>
  </section>
  <section v-for="tabla in armado.tablas" :id="`rep-${tabla.id}`" :key="tabla.id" class="itu-card itu-card--bordered app-sec w12">
    <div class="app-sec-head">
      <div><h2 class="itu-section-title">{{ tabla.titulo }}</h2></div>
    </div>
    <TablaDeReporte :tabla="tabla" :cargando="cargando" />
    <p v-if="!cargando && tabla.id === 'not-approved' && armado.notas[1]" class="app-txt mut">{{ armado.notas[1] }}</p>
  </section>
</template>
