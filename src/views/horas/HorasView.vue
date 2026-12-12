<script setup lang="ts">
import { computed, onMounted } from 'vue'
import BarraFiltros from '@/components/datos/BarraFiltros.vue'
import TablaDatos from '@/components/datos/TablaDatos.vue'
import type { Columna } from '@/components/datos/tipos'
import EncabezadoPantalla from '@/components/layout/EncabezadoPantalla.vue'
import { ORIGEN_TICKET } from '@/dominio/catalogos'
import { formatoMoneda } from '@/dominio/dinero'
import { segmentoCorto } from '@/dominio/factura'
import { formatoHoras, subtituloHoras, textoCostoHoraTicket } from '@/dominio/ticket'
import type { FilaTicket } from '@/servicios/tickets'
import { useHorasStore } from '@/stores/horas'

const store = useHorasStore()

const columnasRegistro: Columna<FilaTicket>[] = [
  { clave: 'ticket', etiqueta: 'Ticket', valor: (t) => t.codigo },
  { clave: 'fecha', etiqueta: 'Fecha', valor: (t) => t.fecha },
  { clave: 'origen', etiqueta: 'Origen', valor: (t) => t.lote_codigo ?? ORIGEN_TICKET[t.origen] ?? t.origen },
  { clave: 'tecnico', etiqueta: 'Técnico', valor: (t) => t.tecnico_nombre },
  { clave: 'cliente', etiqueta: 'Cliente', valor: (t) => t.cliente_efectivo_nombre },
  { clave: 'referencia', etiqueta: 'Referencia', valor: (t) => t.referencia ?? '—' },
  { clave: 'servicio', etiqueta: 'Servicio', valor: (t) => t.servicio_codigo },
  { clave: 'linea-servicio', etiqueta: 'Línea de servicio', valor: (t) => t.linea_nombre_corto ?? '—' },
  { clave: 'segmento', etiqueta: 'Segmento', valor: (t) => segmentoCorto(t.segmento) },
  { clave: 'descripcion', etiqueta: 'Descripción', valor: (t) => t.descripcion ?? '' },
  { clave: 'horas', etiqueta: 'Invertidas', numerica: true, valor: (t) => formatoHoras(t.horas), orden: (t) => t.horas },
  { clave: 'costo-hora', etiqueta: 'Costo hora', numerica: true, valor: (t) => textoCostoHoraTicket(t), orden: (t) => t.costo_hora ?? 0 },
  { clave: 'costo', etiqueta: 'Costo', numerica: true, valor: (t) => formatoMoneda(t.costo), orden: (t) => t.costo },
]

/** Pie alineado con las columnas: los totales quedan bajo sus cifras. */
const pieRegistro = computed(() => [
  'Total',
  ...Array.from({ length: 9 }, () => ''),
  formatoHoras(store.totales.horas),
  '',
  formatoMoneda(store.totales.costo),
])

const resumen = computed(() => {
  const n = store.visibles.length
  return `${n.toLocaleString('en-US')} ${n === 1 ? 'ticket' : 'tickets'}`
})

onMounted(() => {
  void store.cargar(true)
})
</script>

<template>
  <EncabezadoPantalla kicker="Operación" titulo="Horas y tickets" :subtitulo="subtituloHoras()" />
  <div class="app-grid">
    <section v-if="store.error" class="itu-card itu-card--bordered app-sec w12">
      <div class="itu-note itu-note--error" role="alert">
        <div>{{ store.error }}</div>
      </div>
    </section>
    <section id="hor-registro" class="itu-card itu-card--bordered app-sec w12">
      <div class="app-sec-head">
        <div>
          <h2 class="itu-section-title">Registro de horas</h2>
          <p>{{ resumen }}</p>
        </div>
      </div>
      <BarraFiltros v-model:busqueda="store.busqueda" placeholder="Ticket, cliente, técnico o descripción" />
      <TablaDatos
        :columnas="columnasRegistro"
        :filas="store.visibles"
        :clave-fila="(t) => t.id"
        :pie="pieRegistro"
        :cargando="store.estado === 'cargando'"
        :filas-abribles="false"
        :vacio="{ titulo: 'No hay tickets registrados' }"
      />
    </section>
  </div>
  <RouterView />
</template>
