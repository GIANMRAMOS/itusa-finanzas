<script setup lang="ts">
import { computed } from 'vue'
import Icono from '@/components/layout/Icono.vue'
import { hayAdvertencias, type Hallazgo, type TipoHallazgo } from '@/dominio/validacion'

const props = withDefaults(defineProps<{ hallazgos: Hallazgo[]; pedirConfirmacion?: boolean }>(), {
  pedirConfirmacion: true,
})

const confirmado = defineModel<boolean>('confirmado', { default: false })

const ICONOS: Record<TipoHallazgo, string> = { err: 'xcircle', warn: 'warning', ok: 'check', info: 'info' }
const ROTULOS: Record<TipoHallazgo, string> = { err: 'Error', warn: 'Advertencia', ok: 'Correcto', info: 'Info' }

const pideConfirmar = computed(() => props.pedirConfirmacion && hayAdvertencias(props.hallazgos))
</script>

<template>
  <div class="app-valid" aria-live="polite">
    <div class="app-valid__h">Validación en vivo</div>
    <div v-for="(h, i) in hallazgos" :key="i" class="app-vi" :class="h.tipo">
      <Icono :nombre="ICONOS[h.tipo]" chico />
      <span><b class="app-vh">{{ ROTULOS[h.tipo] }}:</b>{{ h.texto }}</span>
    </div>
    <label v-if="pideConfirmar" class="itu-check" :class="{ 'itu-check--on': confirmado }" style="margin-top: var(--space-8)">
      <input v-model="confirmado" type="checkbox" />
      <span class="itu-check__box"></span>
      <span>Revisé las advertencias y quiero continuar</span>
    </label>
  </div>
</template>
