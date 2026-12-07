<script setup lang="ts">
import EtiquetaEstado from '@/components/datos/EtiquetaEstado.vue'
import type { PestanaArmada } from '@/dominio/reportes/pestanas'
import TablaDeReporte from '../TablaDeReporte.vue'

/** Por servicio: rentabilidad por código de servicio y egresos por categoría (notas: sin código e identidad). */
defineProps<{ armado: PestanaArmada; cargando: boolean }>()
</script>

<template>
  <section v-for="(tabla, i) in armado.tablas" :id="`rep-${tabla.id}`" :key="tabla.id" class="itu-card itu-card--bordered app-sec w12">
    <div class="app-sec-head">
      <div><h2 class="itu-section-title">{{ tabla.titulo }}</h2></div>
    </div>
    <TablaDeReporte :tabla="tabla" :cargando="cargando">
      <template v-if="tabla.id === 'egresos-categoria'" #celda-naturaleza="{ fila }">
        <EtiquetaEstado :texto="fila.naturalezaTexto" :tono="fila.naturaleza === 'directo' ? 'ink' : 'mut'" />
      </template>
    </TablaDeReporte>
    <p v-if="armado.notas[i]" class="app-txt mut">{{ armado.notas[i] }}</p>
  </section>
</template>
