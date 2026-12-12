<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BarraFiltros from '@/components/datos/BarraFiltros.vue'
import TablaDatos from '@/components/datos/TablaDatos.vue'
import type { Columna } from '@/components/datos/tipos'
import EncabezadoPantalla from '@/components/layout/EncabezadoPantalla.vue'
import { formatoMoneda } from '@/dominio/dinero'
import { ANIO_TODOS, segmentoCorto, textoOrigen, vacioListado } from '@/dominio/factura'
import type { FilaFactura } from '@/servicios/facturas'
import { useFacturacionStore } from '@/stores/facturacion'
import { useParametrosStore } from '@/stores/maestros/parametros'

const store = useFacturacionStore()
const parametros = useParametrosStore()
const router = useRouter()
const route = useRoute()

const columnas: Columna<FilaFactura>[] = [
  { clave: 'num', etiqueta: 'Factura', valor: (f) => f.num, orden: (f) => f.num },
  { clave: 'fecha', etiqueta: 'Fecha', valor: (f) => f.fecha },
  { clave: 'cliente', etiqueta: 'Cliente', valor: (f) => f.cliente_efectivo_nombre },
  { clave: 'segmento', etiqueta: 'Segmento', valor: (f) => segmentoCorto(f.segmento) },
  { clave: 'origen', etiqueta: 'Origen', valor: (f) => textoOrigen(f.origen, f.lote_codigo) },
  { clave: 'lineas', etiqueta: 'Líneas', numerica: true, valor: (f) => f.n_lineas, orden: (f) => f.n_lineas },
  { clave: 'total', etiqueta: 'Total', numerica: true, valor: (f) => formatoMoneda(f.total), orden: (f) => f.total },
]

/** Pie con el total de las filas visibles; alineado con las columnas. */
const pie = computed(() => ['Total', '', '', '', '', '', formatoMoneda(store.totales.total)])

const resumen = computed(() => `${store.totales.n.toLocaleString('en-US')} facturas`)
const vacio = computed(() => {
  const { titulo, sugerencia } = vacioListado()
  return { titulo, sub: sugerencia }
})

function abrir(factura: FilaFactura): void {
  void router.push({ name: 'facturacion-detalle', params: { num: factura.num } })
}

onMounted(async () => {
  const anioDeLaRuta = route.query.anio
  void parametros.cargar()
  await store.cargar()
  // El año se valida contra los disponibles (ya con los datos cargados); si no existe, se ignora.
  if (typeof anioDeLaRuta === 'string' && (anioDeLaRuta === ANIO_TODOS || /^\d{4}$/.test(anioDeLaRuta)) && store.aniosDisponibles.includes(anioDeLaRuta)) {
    store.anio = anioDeLaRuta
  }
})
</script>

<template>
  <EncabezadoPantalla
    kicker="Operación"
    titulo="Facturación"
    subtitulo="Las facturas llegan por la carga de QuickBooks y son de solo lectura."
  />
  <div class="app-grid">
    <section class="itu-card itu-card--bordered app-sec w12">
      <div v-if="store.error" class="itu-note itu-note--error" role="alert">
        <div>{{ store.error }}</div>
      </div>
      <div class="app-sec-head">
        <div><p>{{ resumen }}</p></div>
      </div>
      <BarraFiltros v-model:busqueda="store.busqueda" placeholder="Número, cliente o texto">
        <label class="itu-filter app-fsel">
          <span class="itu-filter__label">Año:</span>
          <select v-model="store.anio">
            <option v-for="anio in store.aniosDisponibles" :key="anio" :value="anio">{{ anio }}</option>
          </select>
        </label>
      </BarraFiltros>
      <TablaDatos
        :columnas="columnas"
        :filas="store.visibles"
        :clave-fila="(f) => f.id"
        :pie="pie"
        :cargando="store.estado === 'cargando'"
        :vacio="vacio"
        @abrir="abrir"
      />
    </section>
  </div>
  <RouterView />
</template>
