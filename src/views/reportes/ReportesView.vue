<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, ref, watch, type Component } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BarraFiltros from '@/components/datos/BarraFiltros.vue'
import Icono from '@/components/layout/Icono.vue'
import EncabezadoPantalla from '@/components/layout/EncabezadoPantalla.vue'
import { descargarTexto } from '@/composables/useDescargaArchivo'
import { usePermisos } from '@/composables/usePermisos'
import { reporteACsv } from '@/dominio/reportes/csv'
import {
  aviso2025,
  avisoCsv,
  esPestana,
  MESES_OPCIONES,
  nombreArchivoCsv,
  notaFuente,
  PESTANAS,
  SUBTITULO_REPORTES,
  subtituloReportes,
  textoPeriodo,
  usaPeriodo,
  type Pestana,
} from '@/dominio/reportes/periodo'
import { useAvisosStore } from '@/stores/avisos'
import { useReportesStore } from '@/stores/reportes'

const PESTANA_POR_DEFECTO: Pestana = 'resumen'

/** Cada pestaña se carga solo cuando se abre. */
const COMPONENTES: Record<Pestana, Component> = {
  resumen: defineAsyncComponent(() => import('./pestanas/PestanaResumen.vue')),
  servicio: defineAsyncComponent(() => import('./pestanas/PestanaServicio.vue')),
  contratos: defineAsyncComponent(() => import('./pestanas/PestanaContratos.vue')),
  productividad: defineAsyncComponent(() => import('./pestanas/PestanaProductividad.vue')),
  cuadre: defineAsyncComponent(() => import('./pestanas/PestanaCuadre.vue')),
}

const store = useReportesStore()
const avisos = useAvisosStore()
const route = useRoute()
const router = useRouter()
const { puede } = usePermisos()

/** Pestaña de la ruta; sin pestaña o con una desconocida se muestra el Resumen. */
const pestana = computed<Pestana>(() => {
  const tab = route.params.tab
  return typeof tab === 'string' && esPestana(tab) ? tab : PESTANA_POR_DEFECTO
})

const chips = PESTANAS.map(([, texto]) => texto)
/** El chip activo es el de la ruta; al pulsar otro se navega a su pestaña. */
const chip = computed<string>({
  get: () => PESTANAS.find(([clave]) => clave === pestana.value)?.[1] ?? '',
  set: (texto) => {
    const destino = PESTANAS.find(([, etiqueta]) => etiqueta === texto)?.[0]
    if (destino && destino !== pestana.value) void router.push({ name: 'reportes', params: { tab: destino } })
  },
})

const conPeriodo = computed(() => usaPeriodo(pestana.value))
const subtitulo = computed(() => (store.anio ? (conPeriodo.value ? subtituloReportes(store.rango) : SUBTITULO_REPORTES) : undefined))
const periodo = computed(() => textoPeriodo(store.rango))
const alerta = computed(() => aviso2025(store.anio, pestana.value))
const nota = computed(() => (conPeriodo.value ? notaFuente(store.rango) : null))
const componente = computed(() => COMPONENTES[pestana.value])

/** Falso hasta que se conoce el periodo por defecto; antes de eso no se lee ninguna vista. */
const listo = ref(false)
const cargando = computed(() => !listo.value || store.estado === 'cargando')

function cambiarAnio(evento: Event): void {
  store.cambiarAnio((evento.target as HTMLSelectElement).value)
}
function cambiarDesde(evento: Event): void {
  store.cambiarDesde((evento.target as HTMLSelectElement).value)
}
function cambiarHasta(evento: Event): void {
  store.cambiarHasta((evento.target as HTMLSelectElement).value)
}

function descargarCsv(): void {
  const nombre = nombreArchivoCsv(pestana.value, store.rango)
  descargarTexto(nombre, reporteACsv(store.armado.tablas))
  avisos.mostrar(avisoCsv(nombre))
}

// Una pestaña desconocida en la URL vuelve al Resumen sin dejar rastro en el historial.
watch(
  () => route.params.tab,
  (tab) => {
    if (tab !== undefined && !(typeof tab === 'string' && esPestana(tab))) {
      void router.replace({ name: 'reportes', params: { tab: PESTANA_POR_DEFECTO } })
    }
  },
  { immediate: true },
)

watch([pestana, () => store.rango.desde, () => store.rango.hasta], () => {
  if (listo.value) void store.cargar(pestana.value)
})

onMounted(async () => {
  await store.inicializar()
  listo.value = true
  await store.cargar(pestana.value)
})
</script>

<template>
  <EncabezadoPantalla kicker="Control" titulo="Reportes" :subtitulo="subtitulo">
    <template #acciones>
      <button v-if="puede('reportes.descargar')" type="button" class="itu-btn itu-btn--secondary" :disabled="cargando" @click="descargarCsv">
        Descargar CSV
      </button>
    </template>
  </EncabezadoPantalla>
  <div class="app-grid">
    <section class="itu-card itu-card--bordered app-sec w12">
      <BarraFiltros v-model:chip="chip" sin-busqueda :chips="chips">
        <template v-if="conPeriodo">
          <label class="itu-filter app-fsel">
            <span class="itu-filter__label">Año:</span>
            <select :value="store.anio" @change="cambiarAnio">
              <option v-for="anio in store.aniosDisponibles" :key="anio" :value="anio">{{ anio }}</option>
            </select>
          </label>
          <label class="itu-filter app-fsel">
            <span class="itu-filter__label">Mes desde:</span>
            <select :value="store.desde" @change="cambiarDesde">
              <option v-for="mes in MESES_OPCIONES" :key="mes.valor" :value="mes.valor">{{ mes.texto }}</option>
            </select>
          </label>
          <label class="itu-filter app-fsel">
            <span class="itu-filter__label">Mes hasta:</span>
            <select :value="store.hasta" @change="cambiarHasta">
              <option v-for="mes in MESES_OPCIONES" :key="mes.valor" :value="mes.valor">{{ mes.texto }}</option>
            </select>
          </label>
        </template>
      </BarraFiltros>
      <div v-if="store.error" class="itu-note itu-note--error" role="alert">
        <Icono nombre="xcircle" class="itu-note__icon" />
        <div>{{ store.error }}</div>
      </div>
      <div v-if="alerta" class="itu-note itu-note--warning" role="status">
        <Icono nombre="warning" class="itu-note__icon" />
        <div>
          <p class="itu-note__title">{{ alerta.titulo }}</p>
          {{ alerta.detalle }}
        </div>
      </div>
      <p v-if="nota" class="app-txt mut">{{ nota }}</p>
    </section>
    <component :is="componente" :armado="store.armado" :cargando="cargando" v-bind="pestana === 'resumen' ? { periodo } : {}" />
  </div>
</template>
