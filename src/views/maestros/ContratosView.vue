<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BarraFiltros from '@/components/datos/BarraFiltros.vue'
import EtiquetaEstado from '@/components/datos/EtiquetaEstado.vue'
import TablaDatos from '@/components/datos/TablaDatos.vue'
import type { Columna } from '@/components/datos/tipos'
import EncabezadoPantalla from '@/components/layout/EncabezadoPantalla.vue'
import { usePermisos } from '@/composables/usePermisos'
import { ESTADO_CONTRATO } from '@/dominio/catalogos'
import { CHIPS_CONTRATO } from '@/dominio/contrato'
import { formatoMoneda } from '@/dominio/dinero'
import type { FilaContrato } from '@/servicios/contratos'
import { useContratosStore } from '@/stores/maestros/contratos'

const store = useContratosStore()
const route = useRoute()
const router = useRouter()
const { puede } = usePermisos()

const titulo = computed(() => `${store.incompletos} de ${store.filas.length} contratos tienen datos incompletos`)

const columnas: Columna<FilaContrato>[] = [
  { clave: 'codigo', etiqueta: 'Contrato', valor: (k) => k.codigo },
  { clave: 'cliente', etiqueta: 'Cliente', valor: (k) => k.cliente_nombre },
  { clave: 'servicio', etiqueta: 'Servicio', valor: (k) => k.servicio_codigo },
  { clave: 'inicio', etiqueta: 'Inicio', valor: (k) => k.inicio },
  { clave: 'fin', etiqueta: 'Fin', valor: (k) => k.fin ?? '' },
  { clave: 'fee', etiqueta: 'Fee mensual', numerica: true, valor: (k) => formatoMoneda(k.fee), orden: (k) => k.fee },
  { clave: 'anual', etiqueta: 'Valor anual', numerica: true, valor: (k) => formatoMoneda(k.valor_anual), orden: (k) => k.valor_anual },
  { clave: 'horas', etiqueta: 'Horas/mes', numerica: true, valor: (k) => (k.horas_incluidas ?? '').toString(), orden: (k) => k.horas_incluidas ?? 0 },
  {
    clave: 'extra',
    etiqueta: 'Tarifa extra',
    numerica: true,
    valor: (k) => (k.tarifa_extra ? formatoMoneda(k.tarifa_extra) : '—'),
    orden: (k) => k.tarifa_extra ?? 0,
  },
  { clave: 'estado', etiqueta: 'Estado', valor: (k) => ESTADO_CONTRATO[k.estado] ?? k.estado },
  { clave: 'notas', etiqueta: 'Notas', valor: (k) => k.notas ?? '' },
]

const pie = computed(() => {
  const fee = store.visibles.reduce((suma, k) => suma + k.fee, 0)
  const anual = store.visibles.reduce((suma, k) => suma + k.valor_anual, 0)
  return ['Total', '', '', '', '', formatoMoneda(fee), formatoMoneda(anual), '', '', '', '']
})

function abrir(contrato: FilaContrato): void {
  void router.push({ name: 'contratos-detalle', params: { id: contrato.id } })
}

onMounted(() => {
  // Las tarjetas de Inicio abren la lista ya filtrada (?chip=...); un chip desconocido se ignora.
  const chipDeLaRuta = route.query.chip
  if (typeof chipDeLaRuta === 'string' && (CHIPS_CONTRATO as readonly string[]).includes(chipDeLaRuta)) store.chip = chipDeLaRuta
  void store.cargar()
})
</script>

<template>
  <EncabezadoPantalla
    kicker="Maestros"
    :titulo="titulo"
    subtitulo="Los contratos migrados traen el fee derivado de QuickBooks, sin fecha fin ni bolsa de horas."
  >
    <template #acciones>
      <RouterLink v-if="puede('maestros.editar')" :to="{ name: 'contratos-nuevo' }" class="itu-btn">
        Nuevo contrato
      </RouterLink>
    </template>
  </EncabezadoPantalla>
  <div class="app-grid">
    <section class="itu-card itu-card--bordered app-sec w12">
      <div v-if="store.error" class="itu-note itu-note--error" role="alert">
        <div>{{ store.error }}</div>
      </div>
      <BarraFiltros
        v-model:busqueda="store.busqueda"
        v-model:chip="store.chip"
        placeholder="Contrato o cliente"
        :chips="[...CHIPS_CONTRATO]"
      />
      <TablaDatos
        :columnas="columnas"
        :filas="store.visibles"
        :clave-fila="(k) => k.id"
        :pie="pie"
        :cargando="store.estado === 'cargando'"
        :vacio="{ titulo: 'No hay contratos con este filtro' }"
        @abrir="abrir"
      >
        <template #celda-fin="{ fila }">
          <EtiquetaEstado v-if="!fila.fin" texto="falta" />
          <span v-else class="ct">{{ fila.fin }}</span>
        </template>
        <template #celda-horas="{ fila }">
          <EtiquetaEstado v-if="fila.horas_incluidas === null" texto="falta" />
          <span v-else class="ct">{{ fila.horas_incluidas.toFixed(2) }}</span>
        </template>
        <template #celda-estado="{ fila }">
          <EtiquetaEstado :texto="ESTADO_CONTRATO[fila.estado] ?? fila.estado" />
        </template>
      </TablaDatos>
    </section>
  </div>
  <RouterView />
</template>
