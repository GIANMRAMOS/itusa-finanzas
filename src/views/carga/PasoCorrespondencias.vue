<script setup lang="ts">
import { computed } from 'vue'
import EtiquetaEstado from '@/components/datos/EtiquetaEstado.vue'
import TablaDatos from '@/components/datos/TablaDatos.vue'
import type { Columna } from '@/components/datos/tipos'
import Campo from '@/components/form/Campo.vue'
import type {
  ClienteCarga,
  CorrespondenciaCliente,
  CorrespondenciaServicio,
  EstadoCorrespondencia,
  ServicioCarga,
} from '@/dominio/carga/quickbooks/tipos'
import { useCargaStore } from '@/stores/carga'

const store = useCargaStore()

const TEXTO_ESTADO: Record<EstadoCorrespondencia | 'inexistente', string> = {
  automatica: 'Automática',
  elegida: 'Elegida',
  pendiente: 'Pendiente',
  inexistente: 'Rechazado',
}

/** Los pendientes van primero. */
const porPendiente = <T extends { estado: string }>(a: T, b: T): number =>
  Number(b.estado === 'pendiente') - Number(a.estado === 'pendiente')

const clientes = computed(() => [...(store.validacion?.clientes ?? [])].sort(porPendiente))
const servicios = computed(() => [...(store.validacion?.servicios ?? [])].sort(porPendiente))

/** Clientes elegibles: activos y no unificados; las sugerencias van primero. */
function opcionesCliente(fila: CorrespondenciaCliente): { valor: string; texto: string }[] {
  const sugeridos = new Set(fila.sugerencias.map((c) => c.id))
  const elegibles = (store.contexto?.clientes ?? []).filter((c) => c.estado === 'activo' && c.unificadoEn === null)
  const ordenados: ClienteCarga[] = [...fila.sugerencias, ...elegibles.filter((c) => !sugeridos.has(c.id))]
  return [
    { valor: '', texto: 'Elegir cliente de SiFi…' },
    ...ordenados.map((c) => ({ valor: String(c.id), texto: sugeridos.has(c.id) ? `${c.nombre} (sugerido)` : c.nombre })),
  ]
}

function opcionesServicio(fila: CorrespondenciaServicio): { valor: string; texto: string }[] {
  const sugeridos = new Set(fila.sugeridos.map((s) => s.codigo))
  const activos = (store.contexto?.servicios ?? []).filter((s) => s.activo)
  const ordenados: ServicioCarga[] = [...fila.sugeridos, ...activos.filter((s) => !sugeridos.has(s.codigo))]
  return [
    { valor: '', texto: 'Elegir servicio de SiFi…' },
    ...ordenados.map((s) => ({
      valor: s.codigo,
      texto: `${s.codigo} · ${s.nombre}${sugeridos.has(s.codigo) ? ' (sugerido)' : ''}`,
    })),
  ]
}

const elegirCliente = (fila: CorrespondenciaCliente, valor: string): void =>
  store.elegirCliente(fila.nombreQbo, valor === '' ? null : Number(valor))

const elegirServicio = (fila: CorrespondenciaServicio, valor: string): void =>
  store.elegirServicio(fila.productoQbo, valor === '' ? null : valor)

const columnasClientes: Columna<CorrespondenciaCliente>[] = [
  { clave: 'qbo', etiqueta: 'Cliente en QuickBooks', valor: (f) => f.nombreQbo },
  { clave: 'estado', etiqueta: 'Estado', valor: (f) => TEXTO_ESTADO[f.estado], sinOrden: true },
  { clave: 'sifi', etiqueta: 'Cliente en SiFi', valor: (f) => f.cliente?.nombre ?? '', sinOrden: true },
]

const columnasServicios: Columna<CorrespondenciaServicio>[] = [
  { clave: 'qbo', etiqueta: 'Producto/Servicio en QuickBooks', valor: (f) => f.productoQbo },
  { clave: 'estado', etiqueta: 'Estado', valor: (f) => TEXTO_ESTADO[f.estado], sinOrden: true },
  { clave: 'sifi', etiqueta: 'Servicio en SiFi', valor: (f) => f.servicio?.codigo ?? '', sinOrden: true },
]
</script>

<template>
  <section class="itu-card itu-card--bordered app-sec w12">
    <div class="app-sec-head">
      <div>
        <h2 class="itu-section-title">2 · Correspondencias</h2>
        <p>
          {{
            store.pendientesCorrespondencia === 0
              ? 'Todo quedó resuelto. Puedes validar los documentos.'
              : `Faltan ${store.pendientesCorrespondencia} por resolver. Lo que elijas se recuerda para las próximas cargas.`
          }}
        </p>
      </div>
    </div>

    <h3 class="itu-section-title">Clientes</h3>
    <TablaDatos
      :columnas="columnasClientes"
      :filas="clientes"
      :clave-fila="(f) => f.nombreQbo"
      :tamano-pagina="0"
      sin-orden
      :filas-abribles="false"
      :vacio="{ titulo: 'Sin clientes' }"
    >
      <template #celda-estado="{ fila }">
        <EtiquetaEstado :texto="TEXTO_ESTADO[fila.estado]" />
      </template>
      <template #celda-sifi="{ fila }">
        <template v-if="fila.estado === 'automatica'">
          <span class="ct">{{ fila.cliente?.nombre }}</span>
          <span v-if="fila.advertencia" class="csub">{{ fila.advertencia }}</span>
        </template>
        <template v-else>
          <Campo
            :id="`carga-cli-${fila.nombreQbo}`"
            etiqueta="Cliente de SiFi"
            tipo="select"
            :opciones="opcionesCliente(fila)"
            :model-value="fila.cliente ? String(fila.cliente.id) : ''"
            @update:model-value="elegirCliente(fila, $event)"
          />
          <RouterLink
            v-if="fila.estado === 'pendiente'"
            :to="{ name: 'clientes-nuevo' }"
            target="_blank"
            class="app-lnk"
          >
            ¿Es nuevo? Crear cliente (otra pestaña)
          </RouterLink>
        </template>
      </template>
    </TablaDatos>

    <h3 class="itu-section-title">Servicios</h3>
    <TablaDatos
      :columnas="columnasServicios"
      :filas="servicios"
      :clave-fila="(f) => f.productoQbo"
      :tamano-pagina="0"
      sin-orden
      :filas-abribles="false"
      :vacio="{ titulo: 'Sin servicios' }"
    >
      <template #celda-estado="{ fila }">
        <EtiquetaEstado :texto="TEXTO_ESTADO[fila.estado]" />
      </template>
      <template #celda-sifi="{ fila }">
        <template v-if="fila.estado === 'automatica'">
          <span class="ct">{{ fila.servicio?.codigo }} · {{ fila.servicio?.nombre }}</span>
        </template>
        <span v-else-if="fila.estado === 'inexistente'" class="ct">
          Código que no existe en SiFi: el documento quedará con error.
        </span>
        <Campo
          v-else
          :id="`carga-srv-${fila.productoQbo}`"
          etiqueta="Servicio de SiFi"
          tipo="select"
          :opciones="opcionesServicio(fila)"
          :model-value="fila.servicio?.codigo ?? ''"
          @update:model-value="elegirServicio(fila, $event)"
        />
      </template>
    </TablaDatos>

    <div class="app-acts">
      <button type="button" class="itu-btn itu-btn--secondary" @click="store.retroceder()">Atrás</button>
      <button type="button" class="itu-btn" :disabled="!store.puedeAvanzar" @click="store.avanzar()">Validar</button>
    </div>
  </section>
</template>
