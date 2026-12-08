<script setup lang="ts" generic="T">
/*
 * Combobox accesible (WAI-ARIA 1.2, lista con autocompletado): el usuario escribe, ve opciones y elige una.
 * Escribir después de elegir descarta la elección (el modelo vuelve a null).
 */
import { computed, ref } from 'vue'
import type { ResultadoBusqueda, TextoOpcion } from './busqueda'

const props = withDefaults(
  defineProps<{
    id: string
    etiqueta: string
    buscar: (texto: string) => ResultadoBusqueda<T>
    textoOpcion: (opcion: T) => TextoOpcion
    claveOpcion: (opcion: T) => string | number
    mensajeCorto: string
    mensajeVacio: string
    /** Cómo se anuncia la cantidad de resultados a los lectores de pantalla. */
    anunciarResultados?: (cantidad: number) => string
    requerido?: boolean
    deshabilitado?: boolean
    error?: string
    placeholder?: string
    ayuda?: string
    ancho2?: boolean
    /** Espera (ms) tras la última tecla antes de buscar; 0 busca al instante. */
    retardo?: number
  }>(),
  {
    anunciarResultados: (cantidad: number) => (cantidad === 1 ? '1 resultado' : `${cantidad} resultados`),
    requerido: false,
    deshabilitado: false,
    error: undefined,
    placeholder: undefined,
    ayuda: undefined,
    ancho2: false,
    retardo: 0,
  },
)

const elegido = defineModel<T | null>({ default: null })
const texto = defineModel<string>('texto', { default: '' })

const abierto = ref(false)
const activo = ref(-1)
// Texto con el que se calcula el resultado; con `retardo` > 0 se actualiza tras la espera.
const consulta = ref(texto.value)
let temporizador: ReturnType<typeof setTimeout> | null = null

const idLista = computed(() => `${props.id}-lista`)
const idEstado = computed(() => `${props.id}-estado`)
const idAyuda = computed(() => `${props.id}-ayuda`)
const idOpcion = (indice: number): string => `${props.id}-opcion-${indice}`

const resultado = computed<ResultadoBusqueda<T> | null>(() =>
  elegido.value !== null || consulta.value.trim() === '' ? null : props.buscar(consulta.value),
)
const opciones = computed<T[]>(() => (resultado.value?.estado === 'resultados' ? resultado.value.filas : []))
const hayLista = computed(() => abierto.value && opciones.value.length > 0)
const mensaje = computed<string | null>(() => {
  if (!abierto.value) return null
  if (resultado.value?.estado === 'corto') return props.mensajeCorto
  if (resultado.value?.estado === 'sin_coincidencias') return props.mensajeVacio
  return null
})
const anuncio = computed(() => (hayLista.value ? props.anunciarResultados(opciones.value.length) : null))
const sinCoincidencias = computed(() => abierto.value && resultado.value?.estado === 'sin_coincidencias')
const descripcion = computed(() => (props.error || props.ayuda ? idAyuda.value : undefined))

function programarConsulta(valor: string): void {
  if (temporizador) clearTimeout(temporizador)
  if (props.retardo <= 0) {
    consulta.value = valor
    return
  }
  temporizador = setTimeout(() => {
    consulta.value = valor
  }, props.retardo)
}

function alEscribir(evento: Event): void {
  const valor = (evento.target as HTMLInputElement).value
  texto.value = valor
  elegido.value = null
  activo.value = -1
  abierto.value = true
  programarConsulta(valor)
}

function alEnfocar(evento: FocusEvent): void {
  if (elegido.value === null && texto.value.trim() !== '') abierto.value = true
  const campo = evento.target as HTMLElement
  if (typeof campo.scrollIntoView === 'function') campo.scrollIntoView({ block: 'nearest' })
}

function cerrar(): void {
  abierto.value = false
  activo.value = -1
}

function elegir(opcion: T): void {
  const { principal, secundario } = props.textoOpcion(opcion)
  elegido.value = opcion
  texto.value = `${principal} · ${secundario}`
  consulta.value = texto.value
  cerrar()
}

function mover(paso: 1 | -1): void {
  const total = opciones.value.length
  if (total === 0) return
  if (!abierto.value) {
    abierto.value = true
    activo.value = paso === 1 ? 0 : total - 1
    return
  }
  // Sin opción activa: la flecha abajo va a la primera y la flecha arriba a la última.
  if (activo.value < 0) {
    activo.value = paso === 1 ? 0 : total - 1
    return
  }
  activo.value = (activo.value + paso + total) % total
}

function alPulsarTecla(evento: KeyboardEvent): void {
  switch (evento.key) {
    case 'ArrowDown':
      evento.preventDefault()
      mover(1)
      break
    case 'ArrowUp':
      evento.preventDefault()
      mover(-1)
      break
    case 'Enter': {
      // Nunca envía el formulario desde aquí.
      evento.preventDefault()
      const opcion = hayLista.value ? opciones.value[activo.value] : undefined
      if (opcion !== undefined) elegir(opcion)
      break
    }
    case 'Escape':
      if (abierto.value) {
        evento.preventDefault()
        cerrar()
      } else if (texto.value !== '') {
        evento.preventDefault()
        texto.value = ''
        consulta.value = ''
        elegido.value = null
      }
      break
    case 'Tab':
      cerrar()
      break
  }
}
</script>

<template>
  <div class="app-combo" :class="{ s2: ancho2 }">
    <label class="itu-field" :class="{ 'itu-field--error': error }" :for="id">
      <span class="itu-field__box">
        <span class="itu-field__text">
          <span class="itu-field__label">
            {{ etiqueta }}<span v-if="requerido" class="req" aria-hidden="true"> *</span>
          </span>
          <input
            :id="id"
            :value="texto"
            class="itu-field__value"
            type="text"
            role="combobox"
            aria-autocomplete="list"
            :aria-expanded="hayLista ? 'true' : 'false'"
            :aria-controls="idLista"
            :aria-activedescendant="hayLista && activo >= 0 ? idOpcion(activo) : undefined"
            :aria-describedby="descripcion"
            :aria-invalid="error ? 'true' : undefined"
            :aria-required="requerido ? 'true' : undefined"
            :disabled="deshabilitado"
            :placeholder="placeholder"
            autocomplete="off"
            autocapitalize="off"
            autocorrect="off"
            spellcheck="false"
            enterkeyhint="search"
            @input="alEscribir"
            @focus="alEnfocar"
            @blur="cerrar"
            @keydown="alPulsarTecla"
          />
        </span>
      </span>
      <span v-if="error" :id="idAyuda" class="itu-field__help" style="color: var(--color-text-error)">{{ error }}</span>
      <span v-if="ayuda" :id="error ? undefined : idAyuda" class="itu-field__help">{{ ayuda }}</span>
    </label>
    <ul v-if="hayLista" :id="idLista" class="app-combo__lista" role="listbox" :aria-label="etiqueta">
      <li
        v-for="(opcion, indice) in opciones"
        :id="idOpcion(indice)"
        :key="claveOpcion(opcion)"
        class="app-combo__opcion"
        :class="{ 'app-combo__opcion--activa': indice === activo }"
        role="option"
        :aria-selected="indice === activo ? 'true' : 'false'"
        @mousedown.prevent
        @click="elegir(opcion)"
      >
        <b>{{ textoOpcion(opcion).principal }}</b>
        <span class="app-combo__codigo">{{ textoOpcion(opcion).secundario }}</span>
      </li>
    </ul>
    <div :id="idEstado" class="app-combo__estado" role="status" aria-live="polite">
      <span v-if="mensaje" class="itu-field__help">{{ mensaje }}</span>
      <span v-else-if="anuncio" class="app-vh">{{ anuncio }}</span>
    </div>
    <div v-if="sinCoincidencias" class="app-combo__vacio" @mousedown.prevent>
      <slot name="vacio" :texto="texto" />
    </div>
  </div>
</template>
