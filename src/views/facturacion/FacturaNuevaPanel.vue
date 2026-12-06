<script setup lang="ts">
import { useRouter } from 'vue-router'
import PanelLateral from '@/components/layout/PanelLateral.vue'

const router = useRouter()

function cerrar(): void {
  void router.push({ name: 'facturacion' })
}
</script>

<template>
  <PanelLateral kicker="Facturación" titulo="Nueva factura" @cerrar="cerrar">
    <div class="app-empty">
      <b>En construcción</b>
      <span>Este panel llega en una próxima entrega.</span>
    </div>
  </PanelLateral>
</template>
