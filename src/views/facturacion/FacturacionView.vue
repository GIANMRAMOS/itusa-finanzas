<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BarraFiltros from '@/components/datos/BarraFiltros.vue'
import EtiquetaEstado from '@/components/datos/EtiquetaEstado.vue'
import TablaDatos from '@/components/datos/TablaDatos.vue'
import type { Columna } from '@/components/datos/tipos'
import EncabezadoPantalla from '@/components/layout/EncabezadoPantalla.vue'
import { usePermisos } from '@/composables/usePermisos'
import { ESTADO_FACTURA } from '@/dominio/catalogos'
import { formatoMoneda, formatoPorcentaje } from '@/dominio/dinero'
import { ANIO_TODOS, CHIPS_FACTURA, segmentoCorto, textoOrigen, vacioListado } from '@/dominio/factura'
import type { FilaFactura } from '@/servicios/facturas'
import { useFacturacionStore } from '@/stores/facturacion'
import { useParametrosStore } from '@/stores/maestros/parametros'

const store = useFacturacionStore()
const parametros = useParametrosStore()
const router = useRouter()
const route = useRoute()
const { puede } = usePermisos()

const esEmitida = (f: FilaFactura): boolean => f.estado === 'emitida'
const margenNegativo = (f: FilaFactura): string => (esEmitida(f) && f.margen < 0 ? 'neg' : '')

const columnas: Columna<FilaFactura>[] = [
  { clave: 'num', etiqueta: 'Factura', valor: (f) => f.num, orden: (f) => f.num },
  { clave: 'fecha', etiqueta: 'Fecha', valor: (f) => f.fecha },
  { clave: 'cliente', etiqueta: 'Cliente', valor: (f) => f.cliente_efectivo_nombre },
  { clave: 'segmento', etiqueta: 'Segmento', valor: (f) => segmentoCorto(f.segmento) },
  { clave: 'estado', etiqueta: 'Estado', valor: (f) => ESTADO_FACTURA[f.estado] ?? f.estado },
  { clave: 'origen', etiqueta: 'Origen', valor: (f) => textoOrigen(f.origen, f.lote_codigo) },
  { clave: 'lineas', etiqueta: 'Líneas', numerica: true, valor: (f) => f.n_lineas, orden: (f) => f.n_lineas },
  { clave: 'total', etiqueta: 'Total', numerica: true, valor: (f) => formatoMoneda(f.total), orden: (f) => f.total },
  {
    clave: 'costo',
    etiqueta: 'Costo vinculado',
    numerica: true,
    valor: (f) => formatoMoneda(f.costo_vinculado),
    orden: (f) => f.costo_vinculado,
  },
  {
    clave: 'margen',
    etiqueta: 'Margen',
    numerica: true,
    valor: (f) => (esEmitida(f) ? formatoMoneda(f.margen) : '—'),
    orden: (f) => f.margen,
    clase: margenNegativo,
  },
  {
    clave: 'margen-pct',
    etiqueta: 'Margen %',
    numerica: true,
    valor: (f) => (esEmitida(f) ? formatoPorcentaje(f.margen, f.total) : '—'),
    orden: (f) => f.margen_pct ?? 0,
    clase: margenNegativo,
  },
]

/** Pie con lo emitido de las filas visibles; alineado con las columnas. */
const pie = computed(() => {
  const t = store.totales
  return [
    'Total emitido', '', '', '', '', '', '',
    formatoMoneda(t.total),
    formatoMoneda(t.costo),
    formatoMoneda(t.margen),
    formatoPorcentaje(t.margen, t.total),
  ]
})

const resumen = computed(
  () => `${store.totales.n.toLocaleString('en-US')} facturas · ${store.totales.emitidas.toLocaleString('en-US')} emitidas`,
)
const vacio = computed(() => {
  const { titulo, sugerencia } = vacioListado(store.chip)
  return { titulo, sub: sugerencia }
})

function abrir(factura: FilaFactura): void {
  void router.push({ name: 'facturacion-detalle', params: { num: factura.num } })
}

onMounted(async () => {
  // Las pantallas de Cierre abren la lista con ?chip=Borrador&anio=Todos.
  const chipDeLaRuta = route.query.chip
  if (typeof chipDeLaRuta === 'string' && (CHIPS_FACTURA as readonly string[]).includes(chipDeLaRuta)) store.chip = chipDeLaRuta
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
    subtitulo="Solo las facturas emitidas cuentan como ingreso. El histórico migrado es de solo lectura."
  >
    <template #acciones>
      <RouterLink v-if="puede('factura.registrar')" :to="{ name: 'facturacion-nueva' }" class="itu-btn">
        Nueva factura
      </RouterLink>
    </template>
  </EncabezadoPantalla>
  <div class="app-grid">
    <section class="itu-card itu-card--bordered app-sec w12">
      <div v-if="store.error" class="itu-note itu-note--error" role="alert">
        <div>{{ store.error }}</div>
      </div>
      <div class="app-sec-head">
        <div><p>{{ resumen }}</p></div>
      </div>
      <BarraFiltros
        v-model:busqueda="store.busqueda"
        v-model:chip="store.chip"
        placeholder="Número, cliente o texto"
        :chips="[...CHIPS_FACTURA]"
      >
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
      >
        <template #celda-estado="{ fila }">
          <EtiquetaEstado :texto="ESTADO_FACTURA[fila.estado] ?? fila.estado" />
        </template>
      </TablaDatos>
    </section>
  </div>
  <RouterView />
</template>
