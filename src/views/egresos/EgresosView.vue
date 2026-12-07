<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BarraFiltros from '@/components/datos/BarraFiltros.vue'
import EtiquetaEstado from '@/components/datos/EtiquetaEstado.vue'
import TablaDatos from '@/components/datos/TablaDatos.vue'
import type { Columna } from '@/components/datos/tipos'
import EncabezadoPantalla from '@/components/layout/EncabezadoPantalla.vue'
import { usePermisos } from '@/composables/usePermisos'
import { ESTADO_EGRESO, NATURALEZA } from '@/dominio/catalogos'
import { formatoMoneda, formatoMonedaEntera } from '@/dominio/dinero'
import { CHIPS_EGRESO, NATURALEZAS_FILTRO, textoVinculo } from '@/dominio/egreso'
import type { FilaEgreso } from '@/servicios/egresos'
import { useEgresosStore } from '@/stores/egresos'
import { useParametrosStore } from '@/stores/maestros/parametros'

const store = useEgresosStore()
const parametros = useParametrosStore()
const router = useRouter()
const route = useRoute()
const { puede } = usePermisos()

const subtitulo = computed(() => {
  const umbral = parametros.valores?.umbral
  const desde = umbral === undefined ? 'Los egresos sobre el umbral' : `Desde ${formatoMonedaEntera(umbral)}`
  return `${desde} requiere aprobación; solo los aprobados afectan el resultado.`
})

const monto = (f: FilaEgreso): string => formatoMoneda(f.monto)

const columnasPorAprobar: Columna<FilaEgreso>[] = [
  { clave: 'fecha', etiqueta: 'Fecha', valor: (f) => f.fecha },
  { clave: 'proveedor', etiqueta: 'Proveedor', valor: (f) => f.proveedor },
  { clave: 'subcategoria', etiqueta: 'Subcategoría', valor: (f) => f.subcategoria },
  { clave: 'registro', etiqueta: 'Registrado por', valor: (f) => f.registrado_por_nombre ?? '—' },
  { clave: 'monto', etiqueta: 'Monto', numerica: true, valor: monto, orden: (f) => f.monto },
]

const columnas: Columna<FilaEgreso>[] = [
  { clave: 'fecha', etiqueta: 'Fecha', valor: (f) => f.fecha },
  { clave: 'proveedor', etiqueta: 'Proveedor', valor: (f) => f.proveedor },
  { clave: 'categoria', etiqueta: 'Categoría', valor: (f) => f.categoria },
  { clave: 'subcategoria', etiqueta: 'Subcategoría', valor: (f) => f.subcategoria },
  { clave: 'naturaleza', etiqueta: 'Naturaleza', valor: (f) => NATURALEZA[f.naturaleza] ?? f.naturaleza },
  { clave: 'cliente', etiqueta: 'Cliente', valor: (f) => f.cliente_efectivo_nombre ?? '—' },
  { clave: 'linea', etiqueta: 'Línea de servicio', valor: (f) => f.linea_nombre_corto ?? '—' },
  { clave: 'vinculo', etiqueta: 'Vínculo', valor: (f) => textoVinculo(f) },
  { clave: 'estado', etiqueta: 'Estado', valor: (f) => ESTADO_EGRESO[f.estado] ?? f.estado },
  { clave: 'monto', etiqueta: 'Monto', numerica: true, valor: monto, orden: (f) => f.monto },
]

/** Pie alineado con las columnas: el total aprobado queda bajo «Monto». */
const pie = computed(() => ['Total aprobado', ...columnas.slice(1, -1).map(() => ''), formatoMoneda(store.totalAprobado)])

const resumen = computed(() => {
  const n = store.visibles.length
  return `${n.toLocaleString('en-US')} ${n === 1 ? 'egreso' : 'egresos'}`
})

function abrir(egreso: FilaEgreso): void {
  void router.push({ name: 'egresos-detalle', params: { id: egreso.id } })
}

onMounted(() => {
  // Las tarjetas de Inicio abren la lista ya filtrada con ?chip=Por aprobar.
  const chipDeLaRuta = route.query.chip
  if (typeof chipDeLaRuta === 'string' && (CHIPS_EGRESO as readonly string[]).includes(chipDeLaRuta)) store.chip = chipDeLaRuta
  void parametros.cargar()
  void store.cargar()
})
</script>

<template>
  <EncabezadoPantalla kicker="Operación" titulo="Egresos" :subtitulo="subtitulo">
    <template #acciones>
      <RouterLink v-if="puede('egreso.registrar')" :to="{ name: 'egresos-nuevo' }" class="itu-btn">Registrar egreso</RouterLink>
    </template>
  </EncabezadoPantalla>
  <div class="app-grid">
    <section v-if="store.error" class="itu-card itu-card--bordered app-sec w12">
      <div class="itu-note itu-note--error" role="alert">
        <div>{{ store.error }}</div>
      </div>
    </section>
    <section id="egr-por-aprobar" class="itu-card itu-card--bordered app-sec w12" :class="{ attn: store.porAprobar.length > 0 }">
      <div class="app-sec-head">
        <div><h2 class="itu-section-title">Por aprobar ({{ store.porAprobar.length }})</h2></div>
      </div>
      <TablaDatos
        :columnas="columnasPorAprobar"
        :filas="store.porAprobar"
        :clave-fila="(f) => f.id"
        :tamano-pagina="0"
        :cargando="store.estado === 'cargando'"
        :vacio="{ titulo: 'No hay egresos por aprobar', sub: 'Todo lo registrado sobre el umbral ya fue revisado.' }"
        @abrir="abrir"
      />
    </section>
    <section id="egr-registro" class="itu-card itu-card--bordered app-sec w12">
      <div class="app-sec-head">
        <div>
          <h2 class="itu-section-title">Registro</h2>
          <p>{{ resumen }}</p>
        </div>
      </div>
      <BarraFiltros
        v-model:busqueda="store.busqueda"
        v-model:chip="store.chip"
        placeholder="Proveedor, descripción o ID"
        :chips="[...CHIPS_EGRESO]"
      >
        <label class="itu-filter app-fsel">
          <span class="itu-filter__label">Naturaleza:</span>
          <select v-model="store.naturaleza">
            <option v-for="n in NATURALEZAS_FILTRO" :key="n" :value="n">{{ n }}</option>
          </select>
        </label>
      </BarraFiltros>
      <TablaDatos
        :columnas="columnas"
        :filas="store.visibles"
        :clave-fila="(f) => f.id"
        :pie="pie"
        :cargando="store.estado === 'cargando'"
        :vacio="{ titulo: 'No hay egresos con estos filtros', sub: 'Prueba con otra naturaleza o limpia la búsqueda.' }"
        @abrir="abrir"
      >
        <template #celda-naturaleza="{ fila }">
          <EtiquetaEstado :texto="NATURALEZA[fila.naturaleza] ?? fila.naturaleza" tono="mut" />
        </template>
        <template #celda-vinculo="{ fila }">
          <EtiquetaEstado v-if="textoVinculo(fila) === 'sin vínculo'" texto="sin vínculo" />
          <span v-else class="ct">{{ textoVinculo(fila) }}</span>
        </template>
        <template #celda-estado="{ fila }">
          <EtiquetaEstado :texto="ESTADO_EGRESO[fila.estado] ?? fila.estado" />
        </template>
      </TablaDatos>
    </section>
  </div>
  <RouterView />
</template>
