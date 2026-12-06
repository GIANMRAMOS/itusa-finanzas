<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import PanelLateral from '@/components/layout/PanelLateral.vue'
import PanelValidacion from '@/components/feedback/PanelValidacion.vue'
import { puedeGuardar, type Hallazgo } from '@/dominio/validacion'

const props = withDefaults(
  defineProps<{
    titulo: string
    kicker?: string
    hallazgos: Hallazgo[]
    textoGuardar?: string
    /** Sin permiso de edición: oculta la validación y el botón de guardar. */
    soloLectura?: boolean
    guardando?: boolean
    /** Mensaje traducido del último error del servidor. */
    errorServidor?: string | null
  }>(),
  { kicker: undefined, textoGuardar: 'Guardar', soloLectura: false, guardando: false, errorServidor: null },
)

const emit = defineEmits<{ guardar: []; cerrar: [] }>()

const confirmado = ref(false)

// Si cambian las advertencias, la confirmación anterior ya no vale.
const firmaAdvertencias = computed(() =>
  props.hallazgos
    .filter((h) => h.tipo === 'warn')
    .map((h) => h.texto)
    .join('|'),
)
watch(firmaAdvertencias, () => {
  confirmado.value = false
})

const guardarHabilitado = computed(() => puedeGuardar(props.hallazgos, confirmado.value) && !props.guardando)
</script>

<template>
  <PanelLateral :kicker="kicker" :titulo="titulo" dos-columnas @cerrar="emit('cerrar')">
    <div class="app-form"><slot /></div>
    <template #lateral>
      <section class="itu-card itu-card--bordered app-sec sticky">
        <PanelValidacion v-if="!soloLectura" v-model:confirmado="confirmado" :hallazgos="hallazgos" />
        <div v-if="errorServidor" class="itu-note itu-note--error" role="alert">
          <div>{{ errorServidor }}</div>
        </div>
        <div class="app-acts">
          <button
            v-if="!soloLectura"
            type="button"
            class="itu-btn"
            :disabled="!guardarHabilitado"
            @click="emit('guardar')"
          >
            {{ textoGuardar }}
          </button>
          <button type="button" class="itu-btn itu-btn--secondary" @click="emit('cerrar')">
            {{ soloLectura ? 'Cerrar' : 'Cancelar' }}
          </button>
        </div>
      </section>
    </template>
  </PanelLateral>
</template>
