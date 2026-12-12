<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BarraFiltros from '@/components/datos/BarraFiltros.vue'
import EtiquetaEstado from '@/components/datos/EtiquetaEstado.vue'
import TablaDatos from '@/components/datos/TablaDatos.vue'
import TarjetasKpi from '@/components/datos/TarjetasKpi.vue'
import type { Columna, TarjetaKpi } from '@/components/datos/tipos'
import EncabezadoPantalla from '@/components/layout/EncabezadoPantalla.vue'
import { usePermisos } from '@/composables/usePermisos'
import { formatoMoneda, formatoMonedaEntera, formatoPorcentaje } from '@/dominio/dinero'
import { CHIPS_PROYECTO, textoEstadoProyecto, totales } from '@/dominio/proyecto'
import type { FilaProyecto } from '@/servicios/proyectos'
import { useProyectosStore } from '@/stores/maestros/proyectos'

const store = useProyectosStore()
const route = useRoute()
const router = useRouter()
const { puede } = usePermisos()

const suma = computed(() => totales(store.visibles))

const titulo = computed(() => {
  const t = suma.value
  return `${store.visibles.length} proyectos: facturado ${formatoMonedaEntera(t.facturado)}, costo ${formatoMonedaEntera(t.costoTotal)}, margen ${formatoPorcentaje(t.utilidad, t.facturado)}`
})

const kpis = computed<TarjetaKpi[]>(() => {
  const t = suma.value
  const delCosto = (monto: number): string => `${formatoPorcentaje(monto, t.costoTotal)} del costo`
  return [
    { etiqueta: 'facturado', valor: formatoMonedaEntera(t.facturado), nota: 'todas las facturas emitidas de proyectos', clave: true },
    {
      etiqueta: 'mano de obra',
      valor: formatoMonedaEntera(t.manoObra),
      nota: t.manoObra === 0 ? 'se calcula al registrar horas' : delCosto(t.manoObra),
    },
    { etiqueta: 'licencias', valor: formatoMonedaEntera(t.licencias), nota: delCosto(t.licencias) },
    { etiqueta: 'hardware y materiales', valor: formatoMonedaEntera(t.hardwareMateriales), nota: delCosto(t.hardwareMateriales) },
    {
      etiqueta: 'técnicos y subcontratistas',
      valor: formatoMonedaEntera(t.tecnicosSubcontratistas),
      nota: delCosto(t.tecnicosSubcontratistas),
    },
    { etiqueta: 'otros directos', valor: formatoMonedaEntera(t.otrosDirectos), nota: delCosto(t.otrosDirectos) },
    { etiqueta: 'utilidad', valor: formatoMonedaEntera(t.utilidad), nota: `margen ${formatoPorcentaje(t.utilidad, t.facturado)}` },
  ]
})

const negativo = (n: number): string => (n < 0 ? 'neg' : '')

function columnaMonto(clave: string, etiqueta: string, valor: (p: FilaProyecto) => number): Columna<FilaProyecto> {
  return { clave, etiqueta, numerica: true, valor: (p) => formatoMoneda(valor(p)), orden: valor }
}

const columnas: Columna<FilaProyecto>[] = [
  { clave: 'codigo', etiqueta: 'Proyecto', valor: (p) => p.codigo, sub: (p) => p.nombre },
  { clave: 'cliente', etiqueta: 'Cliente', valor: (p) => p.cliente_nombre },
  { clave: 'estado', etiqueta: 'Estado', valor: (p) => textoEstadoProyecto(p.estado) },
  columnaMonto('facturado', 'Facturado', (p) => p.facturado),
  { clave: 'horas', etiqueta: 'Horas', numerica: true, valor: (p) => p.horas.toFixed(2), orden: (p) => p.horas },
  columnaMonto('mano_obra', 'Mano de obra', (p) => p.mano_obra),
  columnaMonto('licencias', 'Licencias', (p) => p.licencias),
  columnaMonto('hardware', 'Hardware y mat.', (p) => p.hardware_materiales),
  columnaMonto('tecnicos', 'Técnicos y subc.', (p) => p.tecnicos_subcontratistas),
  columnaMonto('otros', 'Otros', (p) => p.otros_directos),
  columnaMonto('costo', 'Costo total', (p) => p.costo_total),
  { ...columnaMonto('utilidad', 'Utilidad', (p) => p.utilidad), clase: (p) => negativo(p.utilidad) },
  {
    clave: 'margen',
    etiqueta: 'Margen',
    numerica: true,
    valor: (p) => formatoPorcentaje(p.utilidad, p.facturado),
    orden: (p) => p.margen ?? 0,
  },
  {
    clave: 'venta_presup',
    etiqueta: 'Venta presup.',
    numerica: true,
    valor: (p) => (p.venta_presup ? formatoMoneda(p.venta_presup) : ''),
    orden: (p) => p.venta_presup ?? 0,
  },
  {
    clave: 'desvio',
    etiqueta: 'Desv. costo',
    numerica: true,
    valor: (p) => (p.desvio_costo === null ? '—' : formatoMoneda(p.desvio_costo)),
    orden: (p) => p.desvio_costo ?? 0,
    clase: (p) => (p.desvio_costo !== null && p.desvio_costo > 0 ? 'neg' : ''),
  },
  {
    clave: 'avance',
    etiqueta: '% facturado',
    numerica: true,
    valor: (p) => (p.avance_venta === null ? '—' : `${(p.avance_venta * 100).toFixed(1)}%`),
    orden: (p) => p.avance_venta ?? 0,
  },
]

const pie = computed(() => {
  const t = suma.value
  return [
    'Total',
    '',
    '',
    formatoMoneda(t.facturado),
    t.horas.toFixed(2),
    formatoMoneda(t.manoObra),
    formatoMoneda(t.licencias),
    formatoMoneda(t.hardwareMateriales),
    formatoMoneda(t.tecnicosSubcontratistas),
    formatoMoneda(t.otrosDirectos),
    formatoMoneda(t.costoTotal),
    formatoMoneda(t.utilidad),
    formatoPorcentaje(t.utilidad, t.facturado),
    '',
    '',
    '',
  ]
})

function abrir(proyecto: FilaProyecto): void {
  void router.push({ name: 'proyectos-detalle', params: { id: proyecto.id } })
}

onMounted(() => {
  // Las tarjetas de Inicio abren la lista ya filtrada (?chip=...); un chip desconocido se ignora.
  const chipDeLaRuta = route.query.chip
  if (typeof chipDeLaRuta === 'string' && (CHIPS_PROYECTO as readonly string[]).includes(chipDeLaRuta)) store.chip = chipDeLaRuta
  void store.cargar()
})
</script>

<template>
  <EncabezadoPantalla
    kicker="Maestros"
    :titulo="titulo"
    subtitulo="Costo del proyecto = mano de obra + licencias + hardware y materiales + técnicos y subcontratistas + otros directos."
  >
    <template #acciones>
      <RouterLink v-if="puede('referencias.editar')" :to="{ name: 'proyectos-nuevo' }" class="itu-btn">
        Nuevo proyecto
      </RouterLink>
    </template>
  </EncabezadoPantalla>
  <div class="app-grid">
    <section class="itu-card itu-card--bordered app-sec w12">
      <div v-if="store.error" class="itu-note itu-note--error" role="alert">
        <div>{{ store.error }}</div>
      </div>
      <TarjetasKpi :items="kpis" />
      <BarraFiltros
        v-model:busqueda="store.busqueda"
        v-model:chip="store.chip"
        placeholder="Proyecto, nombre o cliente"
        :chips="[...CHIPS_PROYECTO]"
      />
      <TablaDatos
        :columnas="columnas"
        :filas="store.visibles"
        :clave-fila="(p) => p.id"
        :pie="pie"
        :cargando="store.estado === 'cargando'"
        :vacio="{ titulo: 'No hay proyectos con este filtro' }"
        @abrir="abrir"
      >
        <template #celda-estado="{ fila }">
          <EtiquetaEstado :texto="textoEstadoProyecto(fila.estado)" />
        </template>
        <template #celda-venta_presup="{ fila }">
          <EtiquetaEstado v-if="!fila.venta_presup" texto="falta" />
          <span v-else class="ct">{{ formatoMoneda(fila.venta_presup) }}</span>
        </template>
      </TablaDatos>
    </section>
  </div>
  <RouterView />
</template>
