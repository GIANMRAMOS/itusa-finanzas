<script setup lang="ts">
import { computed, onMounted } from 'vue'
import TablaBitacora from '@/components/datos/TablaBitacora.vue'
import TarjetasKpi from '@/components/datos/TarjetasKpi.vue'
import TarjetasPendientes from '@/components/datos/TarjetasPendientes.vue'
import EncabezadoPantalla from '@/components/layout/EncabezadoPantalla.vue'
import { usePermisos } from '@/composables/usePermisos'
import {
  anioDe,
  contarDuplicados,
  kpisAnio,
  NOTA_KPI,
  SUBTITULO_PENDIENTES,
  subtituloInicio,
  tarjetasPendientes,
  TITULO_INICIO,
  tituloKpi,
} from '@/dominio/inicio'
import { useInicioStore } from '@/stores/inicio'
import { useClientesStore } from '@/stores/maestros/clientes'
import { usePendientesStore } from '@/stores/pendientes'

const pendientes = usePendientesStore()
const inicio = useInicioStore()
const clientes = useClientesStore()
const { puede } = usePermisos()

const subtitulo = computed(() =>
  pendientes.fila ? subtituloInicio(pendientes.fila.hoy, pendientes.fila.meses_abiertos) : undefined,
)

const tarjetas = computed(() =>
  pendientes.fila ? tarjetasPendientes(pendientes.fila, contarDuplicados(clientes.duplicados)) : [],
)

const anio = computed(() => (pendientes.fila ? anioDe(pendientes.fila.hoy) : null))
const kpis = computed(() => (anio.value ? kpisAnio(inicio.resultados, anio.value) : []))

/** Errores de las tres cargas; las secciones que sí cargaron se siguen mostrando. */
const errores = computed(() => [pendientes.error, inicio.error, clientes.error].filter((e): e is string => !!e))

onMounted(() => {
  void pendientes.cargar(true)
  void inicio.cargar()
  void clientes.cargar()
})
</script>

<template>
  <EncabezadoPantalla kicker="Operación" :titulo="TITULO_INICIO" :subtitulo="subtitulo">
    <template #acciones>
      <RouterLink v-if="puede('factura.registrar')" :to="{ name: 'facturacion-nueva' }" class="itu-btn">Nueva factura</RouterLink>
      <RouterLink v-if="puede('egreso.registrar')" :to="{ name: 'egresos-nuevo' }" class="itu-btn itu-btn--secondary">Registrar egreso</RouterLink>
      <RouterLink v-if="puede('horas.registrar')" :to="{ name: 'horas-nuevo' }" class="itu-btn itu-btn--secondary">Registrar horas</RouterLink>
      <RouterLink v-if="puede('carga.contabilizar')" :to="{ name: 'carga' }" class="itu-btn itu-btn--secondary">Carga masiva</RouterLink>
    </template>
  </EncabezadoPantalla>
  <div class="app-grid">
    <section v-if="errores.length" class="itu-card itu-card--bordered app-sec w12">
      <div v-for="mensaje in errores" :key="mensaje" class="itu-note itu-note--error" role="alert">
        <div>{{ mensaje }}</div>
      </div>
    </section>
    <section id="ini-pendientes" class="itu-card itu-card--bordered app-sec w12">
      <div class="app-sec-head">
        <div>
          <h2 class="itu-section-title">Pendientes</h2>
          <p>{{ SUBTITULO_PENDIENTES }}</p>
        </div>
      </div>
      <TarjetasPendientes :items="tarjetas" />
    </section>
    <section v-if="anio" id="ini-kpi" class="itu-card itu-card--bordered app-sec w12">
      <div class="app-sec-head">
        <div>
          <h2 class="itu-section-title">{{ tituloKpi(anio) }}</h2>
        </div>
      </div>
      <TarjetasKpi :items="kpis" />
      <p class="app-txt mut">{{ NOTA_KPI }}</p>
    </section>
    <section id="ini-movimientos" class="itu-card itu-card--bordered app-sec w12">
      <div class="app-sec-head">
        <div><h2 class="itu-section-title">Últimos movimientos</h2></div>
        <RouterLink :to="{ name: 'bitacora' }" class="itu-btn itu-btn--tertiary itu-btn--s">Ver bitácora</RouterLink>
      </div>
      <TablaBitacora :filas="inicio.movimientos" :tamano-pagina="0" sin-orden :cargando="inicio.estado === 'cargando'" />
    </section>
  </div>
</template>
