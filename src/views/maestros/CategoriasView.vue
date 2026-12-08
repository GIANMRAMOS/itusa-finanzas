<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import EtiquetaEstado from '@/components/datos/EtiquetaEstado.vue'
import BarraFiltros from '@/components/datos/BarraFiltros.vue'
import TablaDatos from '@/components/datos/TablaDatos.vue'
import type { Columna } from '@/components/datos/tipos'
import EncabezadoPantalla from '@/components/layout/EncabezadoPantalla.vue'
import { usePermisos } from '@/composables/usePermisos'
import { GRUPO, NATURALEZA } from '@/dominio/catalogos'
import { formatoMoneda } from '@/dominio/dinero'
import { CHIPS_ESTADO, filtrarPorEstado, textoEstado } from '@/dominio/estadoActivo'
import type { FilaCategoria } from '@/servicios/categorias'
import { useCategoriasStore } from '@/stores/maestros/categorias'

const store = useCategoriasStore()
const router = useRouter()
const { puede } = usePermisos()

const chip = ref('Todos')
const visibles = computed(() => filtrarPorEstado(store.filas, chip.value))

const columnas: Columna<FilaCategoria>[] = [
  { clave: 'categoria', etiqueta: 'Categoría', valor: (c) => c.categoria },
  { clave: 'subcategoria', etiqueta: 'Subcategoría', valor: (c) => c.subcategoria },
  { clave: 'naturaleza', etiqueta: 'Naturaleza', valor: (c) => NATURALEZA[c.naturaleza] ?? c.naturaleza },
  { clave: 'grupo', etiqueta: 'Grupo', valor: (c) => (c.grupo ? (GRUPO[c.grupo] ?? c.grupo) : '—') },
  { clave: 'estado', etiqueta: 'Estado', valor: (c) => textoEstado(c.activo) },
  { clave: 'registros', etiqueta: 'Registros', numerica: true, valor: (c) => c.registros },
  {
    clave: 'monto',
    etiqueta: 'Monto total',
    numerica: true,
    valor: (c) => formatoMoneda(c.monto_aprobado),
    orden: (c) => c.monto_aprobado,
  },
]

const pie = computed(() => [
  'Total',
  '',
  '',
  '',
  '',
  visibles.value.reduce((suma, c) => suma + c.registros, 0).toLocaleString('en-US'),
  formatoMoneda(visibles.value.reduce((suma, c) => suma + c.monto_aprobado, 0)),
])

function abrir(fila: FilaCategoria): void {
  void router.push({ name: 'categorias-detalle', params: { id: fila.id } })
}

onMounted(() => {
  void store.cargar()
})
</script>

<template>
  <EncabezadoPantalla
    kicker="Maestros"
    titulo="Categorías de gasto"
    subtitulo="La naturaleza decide dónde cae cada egreso en el resultado. Reclasificar mueve montos entre directos y generales sin cambiar la utilidad operativa."
  >
    <template #acciones>
      <RouterLink v-if="puede('maestros.editar')" :to="{ name: 'categorias-nueva' }" class="itu-btn">
        Nueva subcategoría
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
        :clave-fila="(c) => c.id"
        :pie="pie"
        :tamano-pagina="0"
        :cargando="store.estado === 'cargando'"
        :vacio="{ titulo: 'No hay subcategorías registradas' }"
        @abrir="abrir"
      >
        <template #celda-estado="{ fila }">
          <EtiquetaEstado :texto="textoEstado(fila.activo)" />
        </template>
        <template #celda-naturaleza="{ fila }">
          <EtiquetaEstado :texto="NATURALEZA[fila.naturaleza] ?? fila.naturaleza" :tono="fila.naturaleza === 'directo' ? 'ink' : 'mut'" />
        </template>
      </TablaDatos>
    </section>
  </div>
  <RouterView />
</template>
