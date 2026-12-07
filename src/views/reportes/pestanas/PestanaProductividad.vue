<script setup lang="ts">
import EtiquetaEstado from '@/components/datos/EtiquetaEstado.vue'
import { formatoHoras } from '@/dominio/dinero'
import type { PestanaArmada } from '@/dominio/reportes/pestanas'
import { TEXTO_FALTA, TEXTO_SUBCONTRATADO } from '@/dominio/reportes/productividad'
import TablaDeReporte from '../TablaDeReporte.vue'

/** Productividad: por técnico (con la nota de horas) y por cliente. */
defineProps<{ armado: PestanaArmada; cargando: boolean }>()
</script>

<template>
  <section v-for="(tabla, i) in armado.tablas" :id="`rep-${tabla.id}`" :key="tabla.id" class="itu-card itu-card--bordered app-sec w12">
    <div class="app-sec-head">
      <div><h2 class="itu-section-title">{{ tabla.titulo }}</h2></div>
    </div>
    <TablaDeReporte :tabla="tabla" :cargando="cargando">
      <template v-if="tabla.id === 'por-tecnico'" #celda-disponibles="{ fila }">
        <template v-if="fila.estado === 'subcontratado'">{{ TEXTO_SUBCONTRATADO }}</template>
        <EtiquetaEstado v-else-if="fila.estado === 'falta'" :texto="TEXTO_FALTA" />
        <template v-else>{{ formatoHoras(fila.disponibles) }}</template>
      </template>
      <template v-if="tabla.id === 'por-cliente'" #celda-tipo="{ fila }">
        <EtiquetaEstado :texto="fila.tipo" />
      </template>
    </TablaDeReporte>
    <p v-if="i === 0 && armado.notas[0]" class="app-txt mut">{{ armado.notas[0] }}</p>
  </section>
</template>
