<script setup lang="ts">
import { onMounted } from 'vue'
import BarraFiltros from '@/components/datos/BarraFiltros.vue'
import TablaBitacora from '@/components/datos/TablaBitacora.vue'
import EncabezadoPantalla from '@/components/layout/EncabezadoPantalla.vue'
import { CHIPS_BITACORA, PLACEHOLDER_BITACORA, SUBTITULO_BITACORA, TAMANO_PAGINA_BITACORA, VACIO_BITACORA } from '@/dominio/bitacora'
import { useBitacoraStore } from '@/stores/bitacora'

const store = useBitacoraStore()

onMounted(() => void store.cargar(true))
</script>

<template>
  <EncabezadoPantalla kicker="Control" titulo="Bitácora" :subtitulo="SUBTITULO_BITACORA" />
  <div class="app-grid">
    <section v-if="store.error" class="itu-card itu-card--bordered app-sec w12">
      <div class="itu-note itu-note--error" role="alert">
        <div>{{ store.error }}</div>
      </div>
    </section>
    <section id="bit-registro" class="itu-card itu-card--bordered app-sec w12">
      <BarraFiltros
        v-model:busqueda="store.busqueda"
        v-model:chip="store.chip"
        :placeholder="PLACEHOLDER_BITACORA"
        :chips="[...CHIPS_BITACORA]"
      />
      <TablaBitacora
        :filas="store.visibles"
        :tamano-pagina="TAMANO_PAGINA_BITACORA"
        :cargando="store.estado === 'cargando'"
        :vacio="VACIO_BITACORA"
      />
    </section>
  </div>
</template>
