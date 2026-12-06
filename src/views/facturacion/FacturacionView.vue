<script setup lang="ts">
import EnConstruccion from '@/components/feedback/EnConstruccion.vue'
import { usePermisos } from '@/composables/usePermisos'

const { puede } = usePermisos()
</script>

<template>
  <EnConstruccion seccion="Operación" titulo="Facturación">
    <template #acciones>
      <RouterLink v-if="puede('factura.registrar')" :to="{ name: 'facturacion-nueva' }" class="itu-btn">
        Nueva factura
      </RouterLink>
    </template>
  </EnConstruccion>
  <RouterView />
</template>
