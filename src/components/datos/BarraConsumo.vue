<script setup lang="ts">
/** Barra de consumo de la bolsa de horas de un contrato: lo ya consumido y lo que añade el ticket. */
defineProps<{
  /** Porcentaje (0 a 100) ya consumido por otros tickets del mes. */
  anchoPrevio: number
  /** Porcentaje (0 a 100) que añade el ticket que se registra. */
  anchoNuevo: number
  texto: string
  /** Con excedente, la parte del ticket se pinta de alerta. */
  excedente: boolean
}>()

const porcentaje = (n: number): string => `${Math.round(Math.min(100, Math.max(0, n)) * 10) / 10}%`
</script>

<template>
  <div class="app-prog">
    <div class="itu-progress" role="img" :aria-label="texto">
      <span class="previo" :style="{ width: porcentaje(anchoPrevio) }"></span>
      <span class="over" :class="{ excedente }" :style="{ width: porcentaje(anchoNuevo) }"></span>
    </div>
    <div class="ptxt">{{ texto }}</div>
  </div>
</template>
