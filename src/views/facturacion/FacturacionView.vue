<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BarraFiltros from '@/components/datos/BarraFiltros.vue'
import EtiquetaEstado from '@/components/datos/EtiquetaEstado.vue'
import TablaDatos from '@/components/datos/TablaDatos.vue'
import type { Columna } from '@/components/datos/tipos'
import EncabezadoPantalla from '@/components/layout/EncabezadoPantalla.vue'
import { usePermisos } from '@/composables/usePermisos'
import { formatoMoneda } from '@/dominio/dinero'
import {
  ANIO_TODOS,
  claseFilaCobro,
  estadoCobro,
  ETIQUETA_COBRO,
  FILTRO_COBRO,
  segmentoCorto,
  textoOrigen,
  vacioListado,
} from '@/dominio/factura'
import type { FilaFactura } from '@/servicios/facturas'
import { useFacturacionStore } from '@/stores/facturacion'
import { useParametrosStore } from '@/stores/maestros/parametros'
import AccionesCobro from './AccionesCobro.vue'

const store = useFacturacionStore()
const parametros = useParametrosStore()
const router = useRouter()
const route = useRoute()
const { puede } = usePermisos()

/** Solo finanzas y admin marcan o quitan «pagada»; el resto ve los colores y la columna «Pago». */
const puedeCobrar = computed(() => puede('factura.cobro'))

const columnasBase: Columna<FilaFactura>[] = [
  { clave: 'num', etiqueta: 'Factura', valor: (f) => f.num, orden: (f) => f.num },
  { clave: 'fecha', etiqueta: 'Fecha', valor: (f) => f.fecha },
  { clave: 'cliente', etiqueta: 'Cliente', valor: (f) => f.cliente_efectivo_nombre },
  { clave: 'segmento', etiqueta: 'Segmento', valor: (f) => segmentoCorto(f.segmento) },
  { clave: 'origen', etiqueta: 'Origen', valor: (f) => textoOrigen(f.origen, f.lote_codigo) },
  { clave: 'lineas', etiqueta: 'Líneas', numerica: true, valor: (f) => f.n_lineas, orden: (f) => f.n_lineas },
  { clave: 'total', etiqueta: 'Total', numerica: true, valor: (f) => formatoMoneda(f.total), orden: (f) => f.total },
  {
    clave: 'cobro',
    etiqueta: 'Pago',
    valor: (f) => ETIQUETA_COBRO[estadoCobro(f)],
    sub: (f) => (f.cobrada_el ? `el ${f.cobrada_el}` : ''),
    orden: (f) => f.cobrada_el ?? '',
  },
]

/** Columna de selección (sin encabezado ni orden), solo para quien puede marcar o quitar «pagada». */
const columnaSeleccion: Columna<FilaFactura> = { clave: 'sel', etiqueta: '', sinOrden: true, valor: () => '' }

const columnas = computed(() => (puedeCobrar.value ? [columnaSeleccion, ...columnasBase] : columnasBase))

/** Pie con el total de las filas visibles; alineado con las columnas. */
const pie = computed(() =>
  columnas.value.map((c) => (c.clave === 'num' ? 'Total' : c.clave === 'total' ? formatoMoneda(store.totales.total) : '')),
)

const resumen = computed(() => {
  const { n, pendientes, pagadas } = store.totales
  return `${n.toLocaleString('en-US')} facturas · ${pendientes.toLocaleString('en-US')} pendientes de pago · ${pagadas.toLocaleString('en-US')} pagadas`
})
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
    subtitulo="Las facturas llegan por la carga de QuickBooks; solo se puede marcar si están pagadas."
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
        <label class="itu-filter app-fsel">
          <span class="itu-filter__label">Pago:</span>
          <select v-model="store.filtroCobro">
            <option v-for="o in FILTRO_COBRO" :key="o.valor" :value="o.valor">{{ o.texto }}</option>
          </select>
        </label>
      </BarraFiltros>
      <AccionesCobro v-if="puedeCobrar" />
      <TablaDatos
        :columnas="columnas"
        :filas="store.visibles"
        :clave-fila="(f) => f.id"
        :clase-fila="claseFilaCobro"
        :pie="pie"
        :cargando="store.estado === 'cargando'"
        :vacio="vacio"
        @abrir="abrir"
      >
        <template #celda-sel="{ fila }">
          <label class="itu-check" :class="{ 'itu-check--on': store.seleccion.has(fila.id) }" @click.stop>
            <input
              type="checkbox"
              :checked="store.seleccion.has(fila.id)"
              :aria-label="`Seleccionar factura ${fila.num}`"
              @change="store.alternar(fila.id)"
            />
            <span class="itu-check__box"></span>
          </label>
        </template>
        <template #celda-cobro="{ fila }">
          <EtiquetaEstado :texto="ETIQUETA_COBRO[estadoCobro(fila)]" :tono="fila.cobrada_el ? 'ink' : undefined" />
        </template>
      </TablaDatos>
    </section>
  </div>
  <RouterView />
</template>
