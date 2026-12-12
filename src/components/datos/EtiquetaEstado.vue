<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{ texto: string; tono?: 'ink' | 'mut' }>()

const VERDES = ['Activo', 'Vigente', 'Emitida', 'Aprobado', 'sí', 'facturado', 'Al día', 'Cuadra']
const AMARILLOS = ['Por vencer', 'Sin fecha fin', 'sin tipo', 'falta', 'Suspendido', 'Golondrino', 'Nuevo', 'Borrador', 'Pendiente', 'Pendiente de pago', 'sin vínculo', 'no', 'Abierto', 'Observación', 'Afecta el cierre']
const ROJOS = ['Vencido', 'Inactivo', 'Sobrecosto', 'Anulada', 'Anulado', 'Rechazado', 'Bloqueo', 'Diferencia']

const variante = computed(() => {
  if (props.tono === 'ink') return 'info'
  if (props.tono === 'mut') return 'neutral'
  if (VERDES.includes(props.texto)) return 'success'
  if (AMARILLOS.includes(props.texto)) return 'warning'
  if (ROJOS.includes(props.texto)) return 'error'
  return 'neutral'
})
</script>

<template>
  <span class="itu-tag itu-tag--s" :class="`itu-tag--${variante}`">{{ texto }}</span>
</template>
