<script setup lang="ts">
import { computed, onMounted } from 'vue'
import EncabezadoPantalla from '@/components/layout/EncabezadoPantalla.vue'
import { usePermisos } from '@/composables/usePermisos'
import { useCargaStore } from '@/stores/carga'
import LotesRecientes from './LotesRecientes.vue'
import PasoArchivo from './PasoArchivo.vue'
import PasoCorrespondencias from './PasoCorrespondencias.vue'
import PasoResultado from './PasoResultado.vue'
import PasoValidacion from './PasoValidacion.vue'

const store = useCargaStore()
const { puede } = usePermisos()

const pasos = ['Archivo', 'Correspondencias', 'Validación', 'Resultado']
const puedeCargar = computed(() => puede('carga.contabilizar'))

const claseDelPaso = (indice: number): string => {
  if (indice + 1 < store.paso) return 'itu-step--done'
  return indice + 1 === store.paso ? 'itu-step--current' : ''
}

onMounted(() => void store.cargarLotes())
</script>

<template>
  <EncabezadoPantalla
    kicker="Operación"
    titulo="Carga masiva"
    subtitulo="Importa facturas y notas de crédito desde el reporte «Sales by Customer Detail» de QuickBooks."
  />
  <div class="app-grid">
    <section v-if="puedeCargar" class="itu-card itu-card--bordered app-sec w12">
      <ol class="itu-stepper" aria-label="Pasos de la carga" style="list-style: none; margin: 0; padding: 0">
        <li
          v-for="(nombre, i) in pasos"
          :key="nombre"
          class="itu-step"
          :class="claseDelPaso(i)"
          :aria-current="store.paso === i + 1 ? 'step' : undefined"
        >
          <span class="itu-step__dot">{{ i + 1 }}</span>
          <span>{{ nombre }}</span>
        </li>
      </ol>
    </section>
    <PasoArchivo v-if="puedeCargar && store.paso === 1" />
    <PasoCorrespondencias v-else-if="puedeCargar && store.paso === 2" />
    <PasoValidacion v-else-if="puedeCargar && store.paso === 3" />
    <PasoResultado v-else-if="puedeCargar && store.paso === 4" />
    <section v-else-if="!puedeCargar" class="itu-card itu-card--bordered app-sec w12">
      <div class="itu-note" role="status">
        <div>Tu rol no permite cargar archivos. Puedes consultar los lotes recientes.</div>
      </div>
    </section>
    <LotesRecientes />
  </div>
  <RouterView />
</template>
