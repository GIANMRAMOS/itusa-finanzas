<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import EtiquetaEstado from '@/components/datos/EtiquetaEstado.vue'
import TablaDatos from '@/components/datos/TablaDatos.vue'
import TarjetasKpi from '@/components/datos/TarjetasKpi.vue'
import type { Columna, TarjetaKpi } from '@/components/datos/tipos'
import ZonaEliminar from '@/components/form/ZonaEliminar.vue'
import PanelLateral from '@/components/layout/PanelLateral.vue'
import EgresosDelOrigen from '@/views/egresos/EgresosDelOrigen.vue'
import FacturasDelOrigen from '@/views/facturacion/FacturasDelOrigen.vue'
import { usePermisos } from '@/composables/usePermisos'
import { formatoMoneda, formatoPorcentaje } from '@/dominio/dinero'
import {
  alertaFicha,
  composicionCosto,
  filasPresupuesto,
  textoEstadoProyecto,
  type ComponenteCosto,
  type FilaPresupuesto,
} from '@/dominio/proyecto'
import { useProyectosStore } from '@/stores/maestros/proyectos'

const props = defineProps<{ id: string }>()

const router = useRouter()
const store = useProyectosStore()
const { puede } = usePermisos()

const proyecto = computed(() => store.filas.find((p) => p.id === Number(props.id)))
const cerrado = computed(() => proyecto.value?.estado === 'cerrado')
const alerta = computed(() => (proyecto.value ? alertaFicha(proyecto.value) : null))
const presupuesto = computed(() => (proyecto.value ? filasPresupuesto(proyecto.value) : []))
const composicion = computed(() => (proyecto.value ? composicionCosto(proyecto.value) : []))

const kpis = computed<TarjetaKpi[]>(() => {
  const p = proyecto.value
  if (!p) return []
  return [
    { etiqueta: 'facturado', valor: formatoMoneda(p.facturado), nota: `${p.n_facturas} facturas`, clave: true },
    {
      etiqueta: 'costo total',
      valor: formatoMoneda(p.costo_total),
      nota: p.pendientes > 0 ? `+ ${formatoMoneda(p.pendientes)} pendientes de aprobación` : 'sin pendientes',
      clase: p.sobrecosto ? 'errc' : undefined,
    },
    { etiqueta: 'utilidad', valor: formatoMoneda(p.utilidad), nota: `margen ${formatoPorcentaje(p.utilidad, p.facturado)}` },
  ]
})

/** Presupuesto o diferencia; null se pinta como 'falta' en la celda. */
const monto = (valor: number | null): string => (valor === null ? '' : formatoMoneda(valor))

const columnasPresupuesto: Columna<FilaPresupuesto>[] = [
  { clave: 'concepto', etiqueta: 'Concepto', valor: (f) => f.concepto },
  { clave: 'presupuesto', etiqueta: 'Presupuesto', numerica: true, valor: (f) => monto(f.presupuesto) },
  { clave: 'real', etiqueta: 'Real', numerica: true, valor: (f) => formatoMoneda(f.real) },
  { clave: 'diferencia', etiqueta: 'Diferencia', numerica: true, valor: (f) => monto(f.diferencia) },
  { clave: 'avance', etiqueta: 'Avance', numerica: true, valor: (f) => f.avance },
]

const columnasComposicion: Columna<ComponenteCosto>[] = [
  { clave: 'componente', etiqueta: 'Componente', valor: (c) => c.componente },
  { clave: 'monto', etiqueta: 'Monto', numerica: true, valor: (c) => formatoMoneda(c.monto) },
  { clave: 'porCosto', etiqueta: '% del costo', numerica: true, valor: (c) => c.porCosto },
  { clave: 'porFacturado', etiqueta: '% de lo facturado', numerica: true, valor: (c) => c.porFacturado },
]

const pieComposicion = computed(() => ['Costo total', formatoMoneda(proyecto.value?.costo_total ?? 0), '', ''])

const COLORES_BARRA = [
  'var(--color-bg-brand)',
  'var(--color-bg-accent)',
  'var(--color-status-pendiente-text)',
  'var(--color-text-secondary)',
  'var(--color-border-default)',
]

const textoBarra = computed(() =>
  composicion.value.map((c) => `${c.componente} ${c.porCosto}`).join(', '),
)

/** Tras eliminar, se recarga el listado de proyectos y se vuelve a él. */
async function alEliminar(): Promise<void> {
  await store.cargar(true)
  cerrarPanel()
}

function cerrarPanel(): void {
  void router.push({ name: 'proyectos' })
}

onMounted(() => {
  void store.cargar()
})
</script>

<template>
  <PanelLateral
    :kicker="`Proyectos · ${proyecto?.cliente_nombre ?? ''}`"
    :titulo="proyecto ? `${proyecto.codigo} · ${proyecto.nombre}` : 'Proyecto'"
    @cerrar="cerrarPanel"
  >
    <div v-if="!proyecto && store.estado !== 'cargando' && store.estado !== 'inicial'" class="app-empty">
      <b>El proyecto ya no existe</b>
      <span>Recarga la lista.</span>
    </div>
    <template v-else-if="proyecto">
      <section class="itu-card itu-card--bordered app-sec w12">
        <div class="app-acts">
          <EtiquetaEstado :texto="textoEstadoProyecto(proyecto.estado)" />
          <RouterLink
            v-if="puede('referencias.editar')"
            :to="{ name: 'proyectos-editar', params: { id: proyecto.id } }"
            class="itu-btn itu-btn--secondary"
          >
            Editar proyecto
          </RouterLink>
          <RouterLink
            v-if="puede('egreso.registrar')"
            :to="{ name: 'egresos-nuevo', query: { proyecto: proyecto.codigo } }"
            class="itu-btn itu-btn--secondary"
          >
            Registrar egreso
          </RouterLink>
          <RouterLink
            v-if="puede('factura.asignar')"
            :to="{ name: 'proyectos-facturacion', params: { id: proyecto.id } }"
            class="itu-btn itu-btn--secondary"
          >
            Facturación
          </RouterLink>
        </div>
        <TarjetasKpi :items="kpis" />
      </section>

      <section class="itu-card itu-card--bordered app-sec w12">
        <div class="app-sec-head"><div><h2 class="itu-section-title">Presupuesto contra real</h2></div></div>
        <div
          v-if="alerta"
          class="itu-note"
          :class="alerta.tipo === 'err' ? 'itu-note--error' : 'itu-note--warning'"
          :role="alerta.tipo === 'err' ? 'alert' : 'status'"
        >
          <div>
            <b>{{ alerta.titulo }}</b>
            <div v-if="alerta.sub">{{ alerta.sub }}</div>
          </div>
        </div>
        <TablaDatos
          :columnas="columnasPresupuesto"
          :filas="presupuesto"
          :clave-fila="(f) => f.concepto"
          sin-orden
          :tamano-pagina="0"
          :filas-abribles="false"
        >
          <template #celda-presupuesto="{ fila }">
            <EtiquetaEstado v-if="fila.presupuesto === null" texto="falta" />
            <span v-else class="ct">{{ formatoMoneda(fila.presupuesto) }}</span>
          </template>
        </TablaDatos>
      </section>

      <section class="itu-card itu-card--bordered app-sec w12">
        <div class="app-sec-head"><div><h2 class="itu-section-title">Composición del costo</h2></div></div>
        <template v-if="proyecto.costo_total > 0">
          <div class="app-sbar" role="img" :aria-label="textoBarra">
            <span
              v-for="(c, i) in composicion"
              :key="c.componente"
              :style="{ width: `${c.parte}%`, background: COLORES_BARRA[i] }"
            ></span>
          </div>
          <div class="itu-chart__legend">
            <span v-for="(c, i) in composicion" :key="c.componente">
              <i :style="{ background: COLORES_BARRA[i] }"></i>{{ c.componente }}
            </span>
          </div>
        </template>
        <TablaDatos
          :columnas="columnasComposicion"
          :filas="composicion"
          :clave-fila="(c) => c.componente"
          :pie="pieComposicion"
          sin-orden
          :tamano-pagina="0"
          :filas-abribles="false"
        />
      </section>

      <FacturasDelOrigen tipo="proyecto" :id="proyecto.id" />

      <EgresosDelOrigen tipo="proyecto" :id="proyecto.id" />

      <ZonaEliminar tipo="proyecto" :clave="proyecto.id" :nombre="proyecto.codigo" @eliminado="alEliminar" />
    </template>
  </PanelLateral>
</template>

<style scoped>
/* Costo total en rojo cuando hay sobrecosto. */
:deep(.itu-kpi.errc .itu-kpi__value) {
  color: var(--color-text-error);
}
</style>
