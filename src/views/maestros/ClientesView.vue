<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BarraFiltros from '@/components/datos/BarraFiltros.vue'
import EtiquetaEstado from '@/components/datos/EtiquetaEstado.vue'
import TablaDatos from '@/components/datos/TablaDatos.vue'
import type { Columna } from '@/components/datos/tipos'
import EncabezadoPantalla from '@/components/layout/EncabezadoPantalla.vue'
import { usePermisos } from '@/composables/usePermisos'
import { CHIPS_CLIENTE } from '@/dominio/cliente'
import { ESTADO_CLIENTE, TIPO_CLIENTE } from '@/dominio/catalogos'
import { formatoMoneda } from '@/dominio/dinero'
import type { FilaCliente } from '@/servicios/clientes'
import { useClientesStore } from '@/stores/maestros/clientes'

const store = useClientesStore()
const route = useRoute()
const router = useRouter()
const { puede } = usePermisos()

const subtitulo = computed(
  () => `${store.filas.length.toLocaleString('en-US')} clientes · ${store.duplicados.pares.length.toLocaleString('en-US')} pares posiblemente duplicados`,
)

const columnas: Columna<FilaCliente>[] = [
  {
    clave: 'cliente',
    etiqueta: 'Cliente',
    valor: (c) => c.nombre,
    sub: (c) => (c.alias.length ? `alias: ${c.alias.join(', ')}` : ''),
  },
  { clave: 'tipo', etiqueta: 'Tipo', valor: (c) => TIPO_CLIENTE[c.tipo ?? ''] ?? 'sin tipo' },
  { clave: 'estado', etiqueta: 'Estado', valor: (c) => (c.unificado_en ? 'Unificado' : (ESTADO_CLIENTE[c.estado] ?? c.estado)) },
  { clave: 'facturas', etiqueta: 'Facturas', numerica: true, valor: (c) => c.facturas },
  {
    clave: 'facturado',
    etiqueta: 'Facturado histórico',
    numerica: true,
    valor: (c) => formatoMoneda(c.facturado),
    orden: (c) => c.facturado,
  },
  {
    clave: 'parecidos',
    etiqueta: 'Parecidos',
    valor: (c) => (store.porId.get(c.id) ?? []).map((p) => p.nombre).join(' · ') || '—',
  },
  {
    clave: 'notas',
    etiqueta: 'Notas',
    valor: (c) => (c.unificado_en ? `Unificado en ${c.unificado_en_nombre ?? ''}` : (c.notas ?? '')),
  },
]

function abrir(cliente: FilaCliente): void {
  void router.push({ name: 'clientes-detalle', params: { id: cliente.id } })
}

onMounted(() => {
  // Las tarjetas de Inicio abren la lista ya filtrada (?chip=...); un chip desconocido se ignora.
  const chipDeLaRuta = route.query.chip
  if (typeof chipDeLaRuta === 'string' && (CHIPS_CLIENTE as readonly string[]).includes(chipDeLaRuta)) store.chip = chipDeLaRuta
  void store.cargar()
})
</script>

<template>
  <EncabezadoPantalla kicker="Maestros" titulo="Clientes" :subtitulo="subtitulo">
    <template #acciones>
      <RouterLink v-if="puede('maestros.editar')" :to="{ name: 'clientes-nuevo' }" class="itu-btn">
        Nuevo cliente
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
        placeholder="Nombre o alias"
        :chips="[...CHIPS_CLIENTE]"
      />
      <TablaDatos
        :columnas="columnas"
        :filas="store.visibles"
        :clave-fila="(c) => c.id"
        :cargando="store.estado === 'cargando'"
        :vacio="{ titulo: 'No hay clientes con este filtro' }"
        @abrir="abrir"
      >
        <template #celda-tipo="{ fila }">
          <EtiquetaEstado :texto="TIPO_CLIENTE[fila.tipo ?? ''] ?? 'sin tipo'" />
        </template>
        <template #celda-estado="{ fila }">
          <EtiquetaEstado :texto="fila.unificado_en ? 'Unificado' : (ESTADO_CLIENTE[fila.estado] ?? fila.estado)" />
        </template>
      </TablaDatos>
    </section>
  </div>
  <RouterView />
</template>
