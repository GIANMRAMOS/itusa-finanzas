<script setup lang="ts">
import { computed } from 'vue'

/** Trazos de los íconos del IT USA DS (constantes internas; no hay entrada del usuario). */
const TRAZOS: Record<string, string> = {
  home: '<path d="M4 10.5L12 4l8 6.5V20h-5v-6H9v6H4z"/>',
  receipt: '<path d="M6 3.5h12v17l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 11.5h6M9 15h4"/>',
  wallet: '<rect x="3.5" y="6" width="17" height="13" rx="1.5"/><path d="M3.5 9.5h17M15 14h2"/>',
  ticket: '<path d="M4 7.5A1.5 1.5 0 015.5 6h13A1.5 1.5 0 0120 7.5V10a2 2 0 000 4v2.5a1.5 1.5 0 01-1.5 1.5h-13A1.5 1.5 0 014 16.5V14a2 2 0 000-4z"/><path d="M14 6v12" stroke-dasharray="2 2"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
  building: '<path d="M5 20.5V4.5h9v16M14 9.5h5v11M3.5 20.5h17"/><path d="M8 8h3M8 11.5h3M8 15h3M16.5 13h.01M16.5 16.5h.01"/>',
  grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1"/>',
  file: '<path d="M14 3.5H6.5v17h11V7z"/><path d="M14 3.5V7h3.5M9 12h6M9 15.5h6"/>',
  network: '<rect x="9.5" y="3.5" width="5" height="4" rx="1"/><rect x="3.5" y="16.5" width="5" height="4" rx="1"/><rect x="15.5" y="16.5" width="5" height="4" rx="1"/><path d="M12 7.5V12M6 16.5V12h12v4.5"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M3 19c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/><path d="M15.5 4.8a3.5 3.5 0 010 6.4M17.5 13.8c2 .7 3.5 2.6 3.5 5.2"/>',
  filter: '<path d="M4 5h16l-6 7.5V19l-4-2v-4.5z"/>',
  sliders: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="1.5"/><path d="M8 10.5V8a4 4 0 018 0v2.5"/>',
  chart: '<path d="M4 20h16M7 16v-5M12 16V6M17 16v-8"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  warning: '<path d="M12 3.5l9.5 16.5h-19z"/><path d="M12 10v4.5M12 17.5v.5"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/>',
  xcircle: '<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  chevron: '<path d="M6 9l6 6 6-6"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  sparkle: '<path d="M12 4l1.8 5.2L19 11l-5.2 1.8L12 18l-1.8-5.2L5 11l5.2-1.8z"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
}

const props = defineProps<{ nombre: string; chico?: boolean }>()

const trazos = computed(() => TRAZOS[props.nombre] ?? '')
</script>

<template>
  <svg
    class="itu-icon"
    :class="{ 'itu-icon--s': chico }"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.75"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    v-html="trazos"
  />
</template>
