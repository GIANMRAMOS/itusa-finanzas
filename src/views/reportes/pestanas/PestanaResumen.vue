<script setup lang="ts">
import EtiquetaEstado from '@/components/datos/EtiquetaEstado.vue'
import TarjetasKpi from '@/components/datos/TarjetasKpi.vue'
import type { PestanaArmada } from '@/dominio/reportes/pestanas'
import TablaDeReporte from '../TablaDeReporte.vue'

/** Resumen de Reportes: KPI, rentabilidad por línea y segmento, estado de resultados, capacidad y tendencia. */
defineProps<{ armado: PestanaArmada; periodo: string; cargando: boolean }>()
</script>

<template>
  <section id="rep-resumen" class="itu-card itu-card--bordered app-sec w12">
    <div class="app-sec-head">
      <div><h2 class="itu-section-title">Resumen {{ periodo }}</h2></div>
    </div>
    <TarjetasKpi :items="armado.kpis ?? []" />
  </section>
  <section
    v-for="tabla in armado.tablas.filter((t) => t.id === 'por-linea' || t.id === 'por-segmento')"
    :id="`rep-${tabla.id}`"
    :key="tabla.id"
    class="itu-card itu-card--bordered app-sec w12"
  >
    <div class="app-sec-head">
      <div><h2 class="itu-section-title">{{ tabla.titulo }}</h2></div>
    </div>
    <TablaDeReporte :tabla="tabla" :cargando="cargando" />
  </section>
  <template v-for="tabla in armado.tablas.filter((t) => t.id === 'estado-resultados')" :key="tabla.id">
    <section :id="`rep-${tabla.id}`" class="itu-card itu-card--bordered app-sec w8">
      <div class="app-sec-head">
        <div><h2 class="itu-section-title">{{ tabla.titulo }}</h2></div>
      </div>
      <TablaDeReporte :tabla="tabla" :cargando="cargando">
        <template #celda-porcentaje="{ fila }">
          <EtiquetaEstado v-if="fila.esControl" :texto="fila.porcentaje" />
          <template v-else>{{ fila.porcentaje }}</template>
        </template>
      </TablaDeReporte>
    </section>
    <section v-if="armado.capacidad" id="rep-capacidad" class="itu-card itu-card--bordered app-sec w4">
      <div class="app-sec-head">
        <div><h2 class="itu-section-title">Capacidad no asignada</h2></div>
      </div>
      <TarjetasKpi :items="[armado.capacidad]" />
    </section>
  </template>
  <section
    v-for="tabla in armado.tablas.filter((t) => t.id === 'tendencia-mensual')"
    :id="`rep-${tabla.id}`"
    :key="tabla.id"
    class="itu-card itu-card--bordered app-sec w12"
  >
    <div class="app-sec-head">
      <div><h2 class="itu-section-title">{{ tabla.titulo }}</h2></div>
    </div>
    <TablaDeReporte :tabla="tabla" :cargando="cargando" />
  </section>
</template>
