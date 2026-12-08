<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import BarraFiltros from '@/components/datos/BarraFiltros.vue'
import EtiquetaEstado from '@/components/datos/EtiquetaEstado.vue'
import TablaDatos from '@/components/datos/TablaDatos.vue'
import type { Columna } from '@/components/datos/tipos'
import EncabezadoPantalla from '@/components/layout/EncabezadoPantalla.vue'
import { usePermisos } from '@/composables/usePermisos'
import { CHIPS_PROVEEDOR } from '@/dominio/proveedor'
import type { FilaProveedor } from '@/servicios/proveedores'
import { useProveedoresStore } from '@/stores/maestros/proveedores'

const store = useProveedoresStore()
const router = useRouter()
const { puede } = usePermisos()

const subtitulo = computed(
  () =>
    `${store.filas.length.toLocaleString('en-US')} proveedores · ${store.activos.length.toLocaleString('en-US')} activos`,
)

const columnas: Columna<FilaProveedor>[] = [
  { clave: 'codigo', etiqueta: 'Código', valor: (p) => p.codigo },
  { clave: 'nombre', etiqueta: 'Nombre', valor: (p) => p.nombre },
  { clave: 'estado', etiqueta: 'Estado', valor: (p) => (p.activo ? 'activo' : 'inactivo') },
  { clave: 'egresos', etiqueta: 'Egresos', numerica: true, valor: (p) => p.egresos_n },
  { clave: 'ultimo', etiqueta: 'Último egreso', valor: (p) => p.ultimo_egreso ?? '—' },
  { clave: 'origen', etiqueta: 'Origen', valor: (p) => (p.migrado ? 'Migrado' : '') },
]

function abrir(proveedor: FilaProveedor): void {
  void router.push({ name: 'proveedores-detalle', params: { id: proveedor.id } })
}

onMounted(() => {
  void store.cargar()
})
</script>

<template>
  <EncabezadoPantalla kicker="Maestros" titulo="Proveedores" :subtitulo="subtitulo">
    <template #acciones>
      <RouterLink v-if="puede('maestros.editar')" :to="{ name: 'proveedores-nuevo' }" class="itu-btn">
        Nuevo proveedor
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
        placeholder="Nombre o código"
        :chips="[...CHIPS_PROVEEDOR]"
      />
      <TablaDatos
        :columnas="columnas"
        :filas="store.visibles"
        :clave-fila="(p) => p.id"
        :cargando="store.estado === 'cargando'"
        :vacio="{ titulo: 'No hay proveedores con este filtro' }"
        @abrir="abrir"
      >
        <template #celda-estado="{ fila }">
          <EtiquetaEstado :texto="fila.activo ? 'activo' : 'inactivo'" />
        </template>
        <template #celda-origen="{ fila }">
          <EtiquetaEstado v-if="fila.migrado" texto="Migrado" />
        </template>
      </TablaDatos>
    </section>
  </div>
  <RouterView />
</template>
