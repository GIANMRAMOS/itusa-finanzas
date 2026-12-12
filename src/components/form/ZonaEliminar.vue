<script setup lang="ts">
import { computed } from 'vue'
import { useEliminarMaestro } from '@/composables/useEliminarMaestro'
import { usePermisos } from '@/composables/usePermisos'
import { ENTIDAD_MAESTRO, type TipoMaestro } from '@/dominio/usoMaestro'

const props = defineProps<{
  tipo: TipoMaestro
  /** Id del registro (en servicios, su código). Sin clave (registro nuevo) la zona no se muestra. */
  clave: string | number | null | undefined
  /** Nombre que se muestra en la confirmación. Si falta, se usa el nombre del tipo. */
  nombre?: string
}>()

/** Se emitió tras eliminar: la vista recarga su store y vuelve al listado. */
const emit = defineEmits<{ eliminado: [] }>()

const { puede } = usePermisos()
/** Contratos y proyectos los eliminan también operaciones; el resto, solo administración. */
const permitido = computed(() => puede(props.tipo === 'contrato' || props.tipo === 'proyecto' ? 'referencias.editar' : 'maestros.eliminar'))
const visible = computed(() => permitido.value && props.clave !== null && props.clave !== undefined && props.clave !== '')

const { cargando, eliminando, confirmando, error, eliminable, explicacion, pedirConfirmacion, cancelar, eliminar } =
  useEliminarMaestro({
    tipo: props.tipo,
    clave: () => props.clave,
    activo: () => visible.value,
    alEliminar: () => emit('eliminado'),
  })

const idExplicacion = computed(() => `zona-eliminar-${props.tipo}-explicacion`)
const entidad = computed(() => ENTIDAD_MAESTRO[props.tipo].nombre)
const textoConfirmacion = computed(() => `¿Eliminar ${props.nombre?.trim() || `este ${entidad.value}`}? No se puede deshacer.`)
</script>

<template>
  <section v-if="visible" class="itu-card itu-card--bordered app-sec app-zona-eliminar" :aria-label="`Eliminar ${entidad}`">
    <div class="app-sec-head">
      <div>
        <h2 class="itu-section-title">Eliminar registro</h2>
        <p v-if="cargando">Comprobando si se puede eliminar…</p>
      </div>
    </div>

    <div v-if="error" class="itu-note itu-note--error" role="alert">
      <div>{{ error }}</div>
    </div>

    <template v-if="!confirmando">
      <div v-if="explicacion" :id="idExplicacion" class="itu-note">
        <div>{{ explicacion }}</div>
      </div>
      <div class="app-acts">
        <button
          type="button"
          class="itu-btn itu-btn--secondary"
          :disabled="!eliminable"
          :aria-describedby="explicacion ? idExplicacion : undefined"
          @click="pedirConfirmacion"
        >
          Eliminar
        </button>
      </div>
    </template>

    <template v-else>
      <p class="app-txt" role="alert">{{ textoConfirmacion }}</p>
      <div class="app-acts">
        <button type="button" class="itu-btn" :disabled="eliminando" @click="eliminar">Sí, eliminar</button>
        <button type="button" class="itu-btn itu-btn--secondary" :disabled="eliminando" @click="cancelar">Cancelar</button>
      </div>
    </template>
  </section>
</template>
