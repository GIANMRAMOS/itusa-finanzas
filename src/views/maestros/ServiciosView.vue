<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import BarraFiltros from '@/components/datos/BarraFiltros.vue'
import EtiquetaEstado from '@/components/datos/EtiquetaEstado.vue'
import TablaDatos from '@/components/datos/TablaDatos.vue'
import type { Columna } from '@/components/datos/tipos'
import EncabezadoPantalla from '@/components/layout/EncabezadoPantalla.vue'
import { usePermisos } from '@/composables/usePermisos'
import { LINEAS, TIPOS_SERVICIO } from '@/dominio/catalogos'
import { formatoMoneda } from '@/dominio/dinero'
import { chipsServicio } from '@/dominio/servicio'
import type { FilaServicio } from '@/servicios/servicios'
import { useServiciosStore } from '@/stores/maestros/servicios'

const store = useServiciosStore()
const router = useRouter()
const { puede } = usePermisos()

const subtitulo = computed(
  () => `${store.filas.length.toLocaleString('en-US')} códigos con formato LÍNEA:SUBSERVICIO:TIPO. La línea se deduce del prefijo.`,
)

const columnas: Columna<FilaServicio>[] = [
  { clave: 'codigo', etiqueta: 'Código', valor: (s) => s.codigo },
  { clave: 'nombre', etiqueta: 'Nombre', valor: (s) => s.nombre },
  { clave: 'linea', etiqueta: 'Línea', valor: (s) => LINEAS[s.linea] ?? s.linea },
  { clave: 'tipo', etiqueta: 'Tipo', valor: (s) => TIPOS_SERVICIO[s.tipo] ?? s.tipo },
  { clave: 'unidad', etiqueta: 'Unidad', valor: (s) => s.unidad },
  {
    clave: 'precio',
    etiqueta: 'Precio ref.',
    numerica: true,
    valor: (s) => (s.precio_ref === null ? '—' : formatoMoneda(s.precio_ref)),
    orden: (s) => s.precio_ref ?? 0,
  },
  { clave: 'estado', etiqueta: 'Estado', valor: (s) => (s.activo ? 'activo' : 'inactivo') },
  { clave: 'notas', etiqueta: 'Notas', valor: (s) => s.notas ?? '' },
]

function abrir(servicio: FilaServicio): void {
  void router.push({ name: 'servicios-detalle', params: { codigo: servicio.codigo } })
}

onMounted(() => {
  void store.cargar()
})
</script>

<template>
  <EncabezadoPantalla kicker="Maestros" titulo="Servicios" :subtitulo="subtitulo">
    <template #acciones>
      <RouterLink v-if="puede('maestros.editar')" :to="{ name: 'servicios-nuevo' }" class="itu-btn">
        Nuevo servicio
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
        placeholder="Código o nombre"
        :chips="chipsServicio()"
      />
      <TablaDatos
        :columnas="columnas"
        :filas="store.visibles"
        :clave-fila="(s) => s.codigo"
        :tamano-pagina="40"
        :cargando="store.estado === 'cargando'"
        :vacio="{ titulo: 'No hay servicios con este filtro' }"
        @abrir="abrir"
      >
        <template #celda-estado="{ fila }">
          <EtiquetaEstado :texto="fila.activo ? 'activo' : 'inactivo'" />
        </template>
      </TablaDatos>
    </section>
  </div>
  <RouterView />
</template>
