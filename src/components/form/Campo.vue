<script setup lang="ts">
import { computed } from 'vue'
import Icono from '@/components/layout/Icono.vue'
import type { OpcionCampo } from '@/components/datos/tipos'

const props = withDefaults(
  defineProps<{
    id: string
    etiqueta: string
    tipo?: 'texto' | 'numero' | 'fecha' | 'correo' | 'select' | 'area' | 'lectura'
    opciones?: OpcionCampo[]
    requerido?: boolean
    ayuda?: string
    ancho2?: boolean
    deshabilitado?: boolean
    /** Mensaje de error del campo; lo marca en rojo. */
    error?: string
    placeholder?: string
    /** Código que se muestra a continuación del valor editable («Nombre · COD»), sin formar parte de él. */
    sufijo?: string
  }>(),
  {
    tipo: 'texto',
    opciones: () => [],
    requerido: false,
    ayuda: undefined,
    ancho2: false,
    deshabilitado: false,
    error: undefined,
    placeholder: undefined,
    sufijo: undefined,
  },
)

const valor = defineModel<string>({ default: '' })

const tipoInput = computed(() => ({ texto: 'text', numero: 'number', fecha: 'date', correo: 'email' })[props.tipo as 'texto'] ?? 'text')
const idAyuda = computed(() => `${props.id}-ayuda`)
</script>

<template>
  <div v-if="tipo === 'lectura'" class="itu-field app-ro" :class="{ s2: ancho2 }">
    <span class="itu-field__box">
      <span class="itu-field__text">
        <span class="itu-field__label">{{ etiqueta }}</span>
        <span class="itu-field__value">{{ valor }}</span>
      </span>
    </span>
    <span v-if="ayuda" class="itu-field__help">{{ ayuda }}</span>
  </div>
  <label
    v-else
    class="itu-field"
    :class="{ 'itu-field--error': error, 'app-ta': tipo === 'area', s2: ancho2 }"
    :for="id"
  >
    <span class="itu-field__box">
      <span class="itu-field__text">
        <span class="itu-field__label">
          {{ etiqueta }}<span v-if="requerido" class="req" aria-hidden="true"> *</span>
        </span>
        <select
          v-if="tipo === 'select'"
          :id="id"
          v-model="valor"
          class="itu-field__value"
          :disabled="deshabilitado"
          :aria-invalid="error ? 'true' : undefined"
          :aria-describedby="ayuda || error ? idAyuda : undefined"
        >
          <option v-for="o in opciones" :key="o.valor" :value="o.valor">{{ o.texto }}</option>
        </select>
        <textarea
          v-else-if="tipo === 'area'"
          :id="id"
          v-model="valor"
          class="itu-field__value"
          rows="2"
          :disabled="deshabilitado"
          :placeholder="placeholder"
          :aria-invalid="error ? 'true' : undefined"
          :aria-describedby="ayuda || error ? idAyuda : undefined"
        />
        <span v-else :class="{ 'app-valor-sufijo': sufijo }">
          <input
            :id="id"
            :value="valor"
            class="itu-field__value"
            :type="tipoInput"
            @input="valor = ($event.target as HTMLInputElement).value"
            :inputmode="tipo === 'numero' ? 'decimal' : undefined"
            :step="tipo === 'numero' ? 'any' : undefined"
            :disabled="deshabilitado"
            :placeholder="placeholder"
            :aria-invalid="error ? 'true' : undefined"
            :aria-describedby="ayuda || error ? idAyuda : undefined"
          />
          <span v-if="sufijo" class="app-valor-sufijo__cod" aria-hidden="true">· {{ sufijo }}</span>
        </span>
      </span>
      <Icono v-if="tipo === 'select'" nombre="chevron" class="itu-field__chevron" />
    </span>
    <span v-if="error" :id="idAyuda" class="itu-field__help" style="color: var(--color-text-error)">{{ error }}</span>
    <span v-if="ayuda" :id="error ? undefined : idAyuda" class="itu-field__help">{{ ayuda }}</span>
  </label>
</template>
