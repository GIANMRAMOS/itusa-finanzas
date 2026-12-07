<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import EtiquetaEstado from '@/components/datos/EtiquetaEstado.vue'
import TablaDatos from '@/components/datos/TablaDatos.vue'
import type { Columna } from '@/components/datos/tipos'
import EncabezadoPantalla from '@/components/layout/EncabezadoPantalla.vue'
import { celdaConteo, claseConteo, etiquetaMes, SUBTITULO_CIERRE, subtituloMeses, ymDe } from '@/dominio/cierre'
import { formatoMoneda } from '@/dominio/dinero'
import type { FilaMesCierre } from '@/servicios/cierre'
import { useCierreStore } from '@/stores/cierre'

const store = useCierreStore()
const router = useRouter()

const subtituloDeMeses = computed(() => subtituloMeses(store.filas))

const columnas: Columna<FilaMesCierre>[] = [
  { clave: 'mes', etiqueta: 'Mes', valor: (f) => etiquetaMes(f.mes), orden: (f) => f.mes },
  { clave: 'estado', etiqueta: 'Estado', valor: (f) => (f.estado === 'abierto' ? 'Abierto' : 'Cerrado') },
  {
    clave: 'bloqueos',
    etiqueta: 'Bloqueos',
    numerica: true,
    valor: (f) => celdaConteo(f.bloqueos),
    orden: (f) => f.bloqueos ?? -1,
    clase: (f) => claseConteo('bloqueos', f.bloqueos),
  },
  {
    clave: 'observaciones',
    etiqueta: 'Observaciones',
    numerica: true,
    valor: (f) => celdaConteo(f.observaciones),
    orden: (f) => f.observaciones ?? -1,
    clase: (f) => claseConteo('observaciones', f.observaciones),
  },
  { clave: 'ingresos', etiqueta: 'Ingresos', numerica: true, valor: (f) => formatoMoneda(f.ingresos), orden: (f) => f.ingresos },
  {
    clave: 'utilidad',
    etiqueta: 'Utilidad operativa',
    numerica: true,
    valor: (f) => formatoMoneda(f.utilidad_operativa),
    orden: (f) => f.utilidad_operativa,
  },
  { clave: 'nota', etiqueta: 'Nota', valor: (f) => f.nota ?? '—' },
]

const claseFila = (f: FilaMesCierre): string => (f.estado === 'abierto' ? 'hl' : '')

function abrirMes(fila: FilaMesCierre): void {
  void router.push({ name: 'cierre-mes', params: { ym: ymDe(fila.mes) } })
}

onMounted(() => void store.cargar(true))
</script>

<template>
  <EncabezadoPantalla kicker="Control" titulo="Cierre de periodo" :subtitulo="SUBTITULO_CIERRE" />
  <div class="app-grid">
    <section v-if="store.error" class="itu-card itu-card--bordered app-sec w12">
      <div class="itu-note itu-note--error" role="alert">
        <div>{{ store.error }}</div>
      </div>
    </section>
    <section id="cie-meses" class="itu-card itu-card--bordered app-sec w12">
      <div class="app-sec-head">
        <div>
          <h2 class="itu-section-title">Meses</h2>
          <p>{{ subtituloDeMeses }}</p>
        </div>
      </div>
      <TablaDatos
        :columnas="columnas"
        :filas="store.filas"
        :clave-fila="(f) => f.mes"
        :tamano-pagina="0"
        :cargando="store.estado === 'cargando'"
        :clase-fila="claseFila"
        :vacio="{ titulo: 'Sin meses' }"
        @abrir="abrirMes"
      >
        <template #celda-estado="{ fila }">
          <EtiquetaEstado :texto="fila.estado === 'abierto' ? 'Abierto' : 'Cerrado'" />
        </template>
      </TablaDatos>
    </section>
  </div>
  <RouterView />
</template>
