<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import EtiquetaEstado from '@/components/datos/EtiquetaEstado.vue'
import BarraFiltros from '@/components/datos/BarraFiltros.vue'
import TablaDatos from '@/components/datos/TablaDatos.vue'
import type { Columna } from '@/components/datos/tipos'
import EncabezadoPantalla from '@/components/layout/EncabezadoPantalla.vue'
import { usePermisos } from '@/composables/usePermisos'
import { formatoMoneda } from '@/dominio/dinero'
import { CHIPS_ESTADO, filtrarPorEstado, textoEstado } from '@/dominio/estadoActivo'
import { costoMensualDeFila, esSubcontratado, rolDeTecnico, totalPlanilla } from '@/dominio/tecnico'
import type { FilaTecnico } from '@/servicios/tecnicos'
import { useTecnicosStore } from '@/stores/maestros/tecnicos'

const store = useTecnicosStore()
const router = useRouter()
const { puede } = usePermisos()

const chip = ref('Todos')
const visibles = computed(() => filtrarPorEstado(store.filas, chip.value))

const subtitulo = computed(
  () =>
    `${store.filas.length} técnicos. Costo hora = (pago × (1 + cargas) + otros) / horas productivas. Los subcontratados se costean por sus pagos en egresos.`,
)

const columnas: Columna<FilaTecnico>[] = [
  { clave: 'nombre', etiqueta: 'Técnico', valor: (t) => t.nombre },
  { clave: 'rol', etiqueta: 'Rol', valor: (t) => rolDeTecnico(t.puesto, t.tipo) },
  { clave: 'pago', etiqueta: 'Pago mensual', numerica: true, valor: (t) => formatoMoneda(t.pago), orden: (t) => t.pago },
  { clave: 'cargas', etiqueta: '% cargas', numerica: true, valor: (t) => `${t.cargas_pct}%`, orden: (t) => t.cargas_pct },
  { clave: 'otros', etiqueta: 'Otros costos', numerica: true, valor: (t) => formatoMoneda(t.otros), orden: (t) => t.otros },
  {
    clave: 'mensual',
    etiqueta: 'Costo mensual total',
    numerica: true,
    valor: (t) => formatoMoneda(costoMensualDeFila(t)),
    orden: costoMensualDeFila,
  },
  {
    clave: 'horas',
    etiqueta: 'Horas prod.',
    numerica: true,
    valor: (t) => (esSubcontratado(t.tipo) ? '—' : (t.horas_productivas ?? '')),
    orden: (t) => t.horas_productivas ?? 0,
  },
  {
    clave: 'costo_hora',
    etiqueta: 'Costo hora',
    numerica: true,
    valor: (t) => (t.costo_hora === null ? '' : formatoMoneda(t.costo_hora)),
    orden: (t) => t.costo_hora ?? 0,
  },
  { clave: 'estado', etiqueta: 'Estado', valor: (t) => textoEstado(t.activo) },
  { clave: 'notas', etiqueta: 'Notas', valor: (t) => t.notas ?? '' },
]

const pie = computed(() => {
  const planilla = totalPlanilla(visibles.value)
  return ['Planilla', '', formatoMoneda(planilla.pago), '', '', formatoMoneda(planilla.costoMensual), '', '', '', '']
})

function abrir(tecnico: FilaTecnico): void {
  void router.push({ name: 'personal-detalle', params: { id: tecnico.id } })
}

onMounted(() => {
  void store.cargar()
})
</script>

<template>
  <EncabezadoPantalla kicker="Maestros" titulo="Personal" :subtitulo="subtitulo">
    <template #acciones>
      <RouterLink v-if="puede('maestros.editar')" :to="{ name: 'personal-nuevo' }" class="itu-btn">
        Nuevo técnico
      </RouterLink>
    </template>
  </EncabezadoPantalla>
  <div class="app-grid">
    <section class="itu-card itu-card--bordered app-sec w12">
      <div v-if="store.error" class="itu-note itu-note--error" role="alert">
        <div>{{ store.error }}</div>
      </div>
      <BarraFiltros v-model:chip="chip" sin-busqueda :chips="[...CHIPS_ESTADO]" />
      <TablaDatos
        :columnas="columnas"
        :filas="visibles"
        :clave-fila="(t) => t.id"
        :pie="pie"
        :tamano-pagina="0"
        :cargando="store.estado === 'cargando'"
        :vacio="{ titulo: 'No hay técnicos registrados' }"
        @abrir="abrir"
      >
        <template #celda-horas="{ fila }">
          <span v-if="esSubcontratado(fila.tipo)" class="ct">—</span>
          <EtiquetaEstado v-else-if="fila.horas_productivas === null" texto="falta" />
          <span v-else class="ct">{{ fila.horas_productivas }}</span>
        </template>
        <template #celda-estado="{ fila }">
          <EtiquetaEstado :texto="textoEstado(fila.activo)" />
        </template>
        <template #celda-costo_hora="{ fila }">
          <EtiquetaEstado v-if="esSubcontratado(fila.tipo)" texto="vía egresos" />
          <span v-else-if="fila.costo_hora === null" class="itu-tag itu-tag--s itu-tag--error">falta</span>
          <span v-else class="ct">{{ formatoMoneda(fila.costo_hora) }}</span>
        </template>
      </TablaDatos>
    </section>
  </div>
  <RouterView />
</template>
