<script setup lang="ts">
import { onMounted, onUnmounted, ref, useId } from 'vue'
import Icono from './Icono.vue'

defineProps<{ titulo: string; kicker?: string }>()
const emit = defineEmits<{ cerrar: [] }>()

const idTitulo = useId()
const modal = ref<HTMLElement | null>(null)
const botonCerrar = ref<HTMLButtonElement | null>(null)

const SELECTOR_ENFOCABLES = 'button, select, input, textarea, a[href], [tabindex]:not([tabindex="-1"])'

let origenDelFoco: HTMLElement | null = null
let overflowPrevio = ''

function enfocables(): HTMLElement[] {
  if (!modal.value) return []
  return [...modal.value.querySelectorAll<HTMLElement>(SELECTOR_ENFOCABLES)].filter(
    (el) => !el.hasAttribute('disabled') && el.getClientRects().length > 0,
  )
}

/** Mantiene el foco dentro del modal con Tab y Shift+Tab. */
function atraparFoco(evento: KeyboardEvent): void {
  const lista = enfocables()
  const primero = lista[0]
  const ultimo = lista[lista.length - 1]
  if (!primero || !ultimo) return
  const activo = document.activeElement
  const dentro = modal.value?.contains(activo) ?? false
  if (evento.shiftKey && (activo === primero || !dentro)) {
    evento.preventDefault()
    ultimo.focus()
  } else if (!evento.shiftKey && (activo === ultimo || !dentro)) {
    evento.preventDefault()
    primero.focus()
  }
}

/**
 * Escape no cierra el modal y se frena en window (captura) para que no llegue al
 * Escape del panel lateral que hay debajo.
 */
function alTeclear(evento: KeyboardEvent): void {
  if (evento.key === 'Escape') {
    evento.preventDefault()
    evento.stopPropagation()
  } else if (evento.key === 'Tab') {
    atraparFoco(evento)
  }
}

onMounted(() => {
  origenDelFoco = document.activeElement instanceof HTMLElement ? document.activeElement : null
  overflowPrevio = document.body.style.overflow
  document.body.style.overflow = 'hidden'
  botonCerrar.value?.focus()
  window.addEventListener('keydown', alTeclear, { capture: true })
})

onUnmounted(() => {
  window.removeEventListener('keydown', alTeclear, { capture: true })
  document.body.style.overflow = overflowPrevio
  if (origenDelFoco && document.contains(origenDelFoco)) origenDelFoco.focus()
})
</script>

<template>
  <!-- Sin cierre por fondo ni por Escape: solo la X (o la acción del contenido) lo cierra. -->
  <Teleport defer to="#paneles">
    <div class="app-mscrim"></div>
    <div ref="modal" class="app-modal" role="dialog" aria-modal="true" :aria-labelledby="idTitulo" tabindex="-1">
      <div class="app-dhead">
        <div>
          <span v-if="kicker" class="itu-kicker">{{ kicker }}</span>
          <h2 :id="idTitulo">{{ titulo }}</h2>
        </div>
        <button ref="botonCerrar" type="button" class="app-x" aria-label="Cerrar" @click="emit('cerrar')">
          <Icono nombre="x" />
        </button>
      </div>
      <div class="app-mbody"><slot /></div>
    </div>
  </Teleport>
</template>
