<script setup lang="ts">
import { computed } from 'vue'
import TarjetasKpi from '@/components/datos/TarjetasKpi.vue'
import type { TarjetaKpi } from '@/components/datos/tipos'
import { formatoMoneda } from '@/dominio/dinero'
import { useCargaStore } from '@/stores/carga'

const store = useCargaStore()

const kpis = computed<TarjetaKpi[]>(() => {
  const r = store.resultado
  if (!r) return []
  return [
    { etiqueta: 'facturas creadas', valor: r.facturas_creadas, nota: `${r.facturas_actualizadas} actualizadas` },
    { etiqueta: 'notas de crédito creadas', valor: r.notas_creadas, nota: `${r.notas_actualizadas} actualizadas` },
    { etiqueta: 'omitidas', valor: r.omitidas, nota: 'sin cambios' },
    { etiqueta: 'monto neto', valor: formatoMoneda(r.monto), clave: true },
  ]
})
</script>

<template>
  <section class="itu-card itu-card--bordered app-sec w12">
    <div class="app-sec-head">
      <div>
        <h2 class="itu-section-title">4 · Resultado</h2>
        <p v-if="store.resultado">
          Se contabilizó el lote <b>{{ store.resultado.codigo }}</b
          >.
        </p>
      </div>
    </div>
    <TarjetasKpi :items="kpis" />
    <div class="app-acts">
      <RouterLink
        v-if="store.resultado"
        :to="{ name: 'carga-lote', params: { id: store.resultado.lote_id } }"
        class="itu-btn itu-btn--secondary"
      >
        Ver el lote {{ store.resultado.codigo }}
      </RouterLink>
      <button type="button" class="itu-btn" @click="store.reiniciar()">Nueva carga</button>
    </div>
  </section>
</template>
