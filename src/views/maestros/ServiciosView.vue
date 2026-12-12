<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import BarraFiltros from '@/components/datos/BarraFiltros.vue'
import EtiquetaEstado from '@/components/datos/EtiquetaEstado.vue'
import TablaDatos from '@/components/datos/TablaDatos.vue'
import type { Columna } from '@/components/datos/tipos'
import EncabezadoPantalla from '@/components/layout/EncabezadoPantalla.vue'
import { usePermisos } from '@/composables/usePermisos'
import { TIPOS_SERVICIO } from '@/dominio/catalogos'
import { formatoMoneda } from '@/dominio/dinero'
import { chipsServicio, nombreSubservicio } from '@/dominio/servicio'
import type { FilaServicio } from '@/servicios/servicios'
import { useServiciosStore } from '@/stores/maestros/servicios'

const store = useServiciosStore()
const router = useRouter()
const { puede } = usePermisos()

const subtitulo = computed(
  () => `${store.filas.length.toLocaleString('en-US')} códigos con formato LÍNEA:SUBSERVICIO:TIPO, agrupados por línea y subservicio.`,
)

/** Columnas de la tabla de cada línea (el orden ya viene por subservicio y tipo). */
const columnas = computed<Columna<FilaServicio>[]>(() => [
  {
    clave: 'subservicio',
    etiqueta: 'Subservicio',
    valor: (s) => `${nombreSubservicio(store.subservicios, s.linea, s.subservicio)} · ${s.subservicio}`,
  },
  { clave: 'tipo', etiqueta: 'Tipo', valor: (s) => TIPOS_SERVICIO[s.tipo] ?? s.tipo },
  { clave: 'codigo', etiqueta: 'Código', valor: (s) => s.codigo },
  { clave: 'nombre', etiqueta: 'Nombre', valor: (s) => s.nombre },
  { clave: 'unidad', etiqueta: 'Unidad', valor: (s) => s.unidad },
  {
    clave: 'precio',
    etiqueta: 'Precio ref.',
    numerica: true,
    valor: (s) => (s.precio_ref === null ? '—' : formatoMoneda(s.precio_ref)),
  },
  { clave: 'estado', etiqueta: 'Estado', valor: (s) => (s.activo ? 'activo' : 'inactivo') },
])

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
      <p v-if="store.estado !== 'cargando' && store.grupos.length === 0" class="itu-note">
        <span>No hay servicios con este filtro.</span>
      </p>
    </section>
    <section v-for="grupo in store.grupos" :key="grupo.linea" class="itu-card itu-card--bordered app-sec w12">
      <div class="app-sec-head"><div><h2 class="itu-section-title">{{ grupo.titulo }}</h2></div></div>
      <TablaDatos
        :columnas="columnas"
        :filas="grupo.filas"
        :clave-fila="(s) => s.codigo"
        :tamano-pagina="0"
        sin-orden
        :cargando="store.estado === 'cargando'"
        @abrir="abrir"
      >
        <template #celda-subservicio="{ fila }">
          <RouterLink
            v-if="puede('maestros.editar')"
            :to="{ name: 'servicios-subservicio', params: { linea: fila.linea, codigo: fila.subservicio } }"
            @click.stop
          >
            {{ nombreSubservicio(store.subservicios, fila.linea, fila.subservicio) }} · {{ fila.subservicio }}
          </RouterLink>
          <span v-else>{{ nombreSubservicio(store.subservicios, fila.linea, fila.subservicio) }} · {{ fila.subservicio }}</span>
        </template>
        <template #celda-estado="{ fila }">
          <EtiquetaEstado :texto="fila.activo ? 'activo' : 'inactivo'" />
        </template>
      </TablaDatos>
    </section>
  </div>
  <RouterView />
</template>
