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
  avisoCsv,
  esPestana,
  MESES_OPCIONES,
  nombreArchivoCsv,
  notaFuente,
  PESTANAS,
  pestanasVisibles,
  subtituloReportes,
  textoPeriodo,
  type Pestana,
} from '@/dominio/reportes/periodo'
import { useAvisosStore } from '@/stores/avisos'
import { useReportesStore } from '@/stores/reportes'

/** Cada pestaña se carga solo cuando se abre. */
const COMPONENTES: Record<Pestana, Component> = {
  servicio: defineAsyncComponent(() => import('./pestanas/PestanaServicio.vue')),
  contratos: defineAsyncComponent(() => import('./pestanas/PestanaContratos.vue')),
  productividad: defineAsyncComponent(() => import('./pestanas/PestanaProductividad.vue')),
}

const store = useReportesStore()
const avisos = useAvisosStore()
const route = useRoute()
const router = useRouter()
const { puede } = usePermisos()

/** Pestañas que puede ver la persona; la primera es la de entrada. */
const visibles = computed(() => pestanasVisibles(puede('reportes.financieros')))
const pestanaPorDefecto = computed<Pestana>(() => visibles.value[0] ?? 'productividad')
const etiquetasVisibles = computed(() => PESTANAS.filter(([clave]) => visibles.value.includes(clave)))

const esPestanaVisible = (valor: unknown): valor is Pestana => esPestana(valor) && visibles.value.includes(valor)

/** Pestaña de la ruta; sin pestaña, desconocida o no visible se muestra la primera visible. */
const pestana = computed<Pestana>(() => {
  const tab = route.params.tab
  return esPestanaVisible(tab) ? tab : pestanaPorDefecto.value
})

const chips = computed(() => etiquetasVisibles.value.map(([, texto]) => texto))
/** El chip activo es el de la ruta; al pulsar otro se navega a su pestaña. */
const chip = computed<string>({
  get: () => PESTANAS.find(([clave]) => clave === pestana.value)?.[1] ?? '',
  set: (texto) => {
    const destino = etiquetasVisibles.value.find(([, etiqueta]) => etiqueta === texto)?.[0]
    if (destino && destino !== pestana.value) void router.push({ name: 'reportes', params: { tab: destino } })
  },
})

const subtitulo = computed(() => (store.anio ? subtituloReportes(store.rango) : undefined))
const nota = computed(() => notaFuente(store.rango))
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

// Una pestaña desconocida o no visible en la URL vuelve a la primera visible sin dejar rastro en el historial.
watch(
  () => route.params.tab,
  (tab) => {
    if (tab !== undefined && !esPestanaVisible(tab)) {
      void router.replace({ name: 'reportes', params: { tab: pestanaPorDefecto.value } })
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
      </BarraFiltros>
      <div v-if="store.error" class="itu-note itu-note--error" role="alert">
        <Icono nombre="xcircle" class="itu-note__icon" />
        <div>{{ store.error }}</div>
      </div>
      <p v-if="nota" class="app-txt mut">{{ nota }}</p>
    </section>
    <component :is="componente" :armado="store.armado" :cargando="cargando" />
  </div>
</template>
