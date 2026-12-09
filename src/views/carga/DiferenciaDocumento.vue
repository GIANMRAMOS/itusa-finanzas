<script setup lang="ts">
import { computed } from 'vue'
import type { Diferencia, LineaComparable } from '@/dominio/carga/quickbooks/tipos'
import { formatoMoneda } from '@/dominio/dinero'

const props = defineProps<{ diferencias: Diferencia[]; soloDescripcion: boolean }>()

const ETIQUETA_CAMPO = {
  servicio_codigo: 'servicio',
  descripcion: 'descripción',
  cantidad: 'cantidad',
  precio: 'precio',
} as const

const resumenLinea = (l: LineaComparable): string =>
  `${l.servicio_codigo} · ${l.cantidad} × ${formatoMoneda(l.precio)} · ${l.descripcion}`

function texto(d: Diferencia): string {
  switch (d.tipo) {
    case 'fecha':
      return `Fecha: ${d.antes} → ${d.despues}`
    case 'cliente':
      return `Cliente: ${d.antes} → ${d.despues}`
    case 'linea_agregada':
      return `Línea ${d.n} agregada: ${resumenLinea(d.linea)}`
    case 'linea_quitada':
      return `Línea ${d.n} quitada: ${resumenLinea(d.linea)}`
    case 'linea_cambiada':
      return `Línea ${d.n}, ${ETIQUETA_CAMPO[d.campo]}: ${formatoValor(d.campo, d.antes)} → ${formatoValor(d.campo, d.despues)}`
    case 'total':
      return `Total: ${formatoMoneda(d.antes)} → ${formatoMoneda(d.despues)}`
  }
}

const formatoValor = (campo: string, valor: string | number): string =>
  campo === 'precio' && typeof valor === 'number' ? formatoMoneda(valor) : String(valor)

const lineas = computed(() => props.diferencias.map((d, i) => ({ clave: i, texto: texto(d) })))
</script>

<template>
  <div>
    <p v-if="soloDescripcion" class="app-txt">Solo cambia el texto de la descripción (antes → después).</p>
    <ul class="app-txt" style="margin: 0; padding-left: var(--space-16)">
      <li v-for="l in lineas" :key="l.clave" style="overflow-wrap: anywhere">{{ l.texto }}</li>
    </ul>
  </div>
</template>
