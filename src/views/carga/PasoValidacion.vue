<script setup lang="ts">
import { computed, ref } from 'vue'
import EtiquetaEstado from '@/components/datos/EtiquetaEstado.vue'
import TablaDatos from '@/components/datos/TablaDatos.vue'
import TarjetasKpi from '@/components/datos/TarjetasKpi.vue'
import type { Columna, TarjetaKpi } from '@/components/datos/tipos'
import { usePermisos } from '@/composables/usePermisos'
import type { DocumentoValidado, EstadoDocumento } from '@/dominio/carga/quickbooks/tipos'
import { formatoMoneda } from '@/dominio/dinero'
import { useCargaStore } from '@/stores/carga'
import DiferenciaDocumento from './DiferenciaDocumento.vue'

const store = useCargaStore()
const { puede } = usePermisos()

type Filtro = 'todos' | EstadoDocumento

const CHIPS: { clave: Filtro; texto: string }[] = [
  { clave: 'todos', texto: 'Todos' },
  { clave: 'nuevo', texto: 'Nuevos' },
  { clave: 'con_cambios', texto: 'Con cambios' },
  { clave: 'sin_cambios', texto: 'Sin cambios' },
  { clave: 'error', texto: 'Errores' },
  { clave: 'rechazado', texto: 'Rechazados' },
]

const TEXTO_ESTADO: Record<EstadoDocumento, string> = {
  nuevo: 'Nuevo',
  sin_cambios: 'Sin cambios',
  con_cambios: 'Con cambios',
  error: 'Con error',
  rechazado: 'Rechazado',
}

const filtro = ref<Filtro>('todos')

const documentos = computed(() => store.validacion?.documentos ?? [])
const visibles = computed(() =>
  filtro.value === 'todos' ? documentos.value : documentos.value.filter((d) => d.estado === filtro.value),
)

const kpis = computed<TarjetaKpi[]>(() => {
  const r = store.validacion?.resumen
  if (!r) return []
  return [
    { etiqueta: 'documentos', valor: r.documentos, nota: `${r.sinCambios} sin cambios` },
    { etiqueta: 'nuevos', valor: r.nuevos },
    {
      etiqueta: 'con cambios',
      valor: r.conCambios,
      nota: `${r.conCambiosConfirmados} confirmados · ${r.conCambiosSinConfirmar} sin confirmar`,
    },
    { etiqueta: 'con error', valor: r.conError + r.rechazados, nota: `${r.rechazados} rechazados` },
    {
      etiqueta: 'se contabilizará',
      valor: formatoMoneda(r.montoNeto),
      nota: `${r.contabilizables} documentos (${r.facturasContabilizables} facturas, ${r.notasContabilizables} notas)`,
      clave: true,
    },
  ]
})

const columnas: Columna<DocumentoValidado>[] = [
  { clave: 'num', etiqueta: 'Documento', valor: (d) => d.numTexto, orden: (d) => d.num ?? 0 },
  { clave: 'tipo', etiqueta: 'Tipo', valor: (d) => d.tipoQbo },
  { clave: 'cliente', etiqueta: 'Cliente', valor: (d) => d.clienteNombre ?? d.clienteQbo },
  { clave: 'fecha', etiqueta: 'Fecha', valor: (d) => d.fecha ?? '—' },
  { clave: 'total', etiqueta: 'Total', numerica: true, valor: (d) => formatoMoneda(d.total), orden: (d) => d.total },
  { clave: 'estado', etiqueta: 'Estado', valor: (d) => TEXTO_ESTADO[d.estado] },
  { clave: 'detalle', etiqueta: 'Detalle', valor: () => '', sinOrden: true },
]

const textosHallazgos = (d: DocumentoValidado): string[] => d.hallazgos.map((h) => h.texto)

async function contabilizar(): Promise<void> {
  await store.contabilizar()
}
</script>

<template>
  <section class="itu-card itu-card--bordered app-sec w12">
    <div class="app-sec-head">
      <div>
        <h2 class="itu-section-title">3 · Validación</h2>
        <p>Revisa lo que se creará. Los documentos con cambios se actualizan solo si los confirmas uno por uno.</p>
      </div>
    </div>

    <TarjetasKpi :items="kpis" />

    <div v-if="store.errorContabilizar" class="itu-note itu-note--error" role="alert">
      <div>{{ store.errorContabilizar }} Se volvió a validar con los datos actuales de SiFi.</div>
    </div>
    <div v-if="store.error" class="itu-note itu-note--error" role="alert">
      <div>{{ store.error }}</div>
    </div>
    <div v-if="store.validacion?.resumen.mensajeSinNada" class="itu-note" role="status">
      <div>{{ store.validacion.resumen.mensajeSinNada }}</div>
    </div>

    <div class="app-chips" role="group" aria-label="Filtrar documentos">
      <button
        v-for="c in CHIPS"
        :key="c.clave"
        type="button"
        class="itu-chip"
        :class="{ 'itu-chip--on': filtro === c.clave }"
        :aria-pressed="filtro === c.clave"
        @click="filtro = c.clave"
      >
        {{ c.texto }}
      </button>
    </div>

    <TablaDatos
      :columnas="columnas"
      :filas="visibles"
      :clave-fila="(d) => d.clave"
      :tamano-pagina="25"
      :filas-abribles="false"
      :vacio="{ titulo: 'Sin documentos en este filtro' }"
    >
      <template #celda-estado="{ fila }">
        <EtiquetaEstado :texto="TEXTO_ESTADO[fila.estado]" :tono="fila.estado === 'sin_cambios' ? 'mut' : undefined" />
      </template>
      <template #celda-detalle="{ fila }">
        <div style="display: flex; flex-direction: column; gap: var(--space-8); min-width: 0">
          <span v-for="t in textosHallazgos(fila)" :key="t" class="ct" style="overflow-wrap: anywhere">{{ t }}</span>
          <template v-if="fila.estado === 'con_cambios'">
            <DiferenciaDocumento :diferencias="fila.diferencias" :solo-descripcion="fila.soloDescripcion" />
            <label
              v-if="fila.actualizable && puede('carga.contabilizar')"
              class="itu-check"
              :class="{ 'itu-check--on': fila.confirmado }"
            >
              <input type="checkbox" :checked="fila.confirmado" @change="store.alternarActualizar(fila.clave)" />
              <span class="itu-check__box"></span>
              <span>Actualizar con los datos de QuickBooks</span>
            </label>
          </template>
        </div>
      </template>
    </TablaDatos>

    <div class="app-acts">
      <button type="button" class="itu-btn itu-btn--secondary" :disabled="store.contabilizando" @click="store.retroceder()">
        Atrás
      </button>
      <button
        v-if="puede('carga.contabilizar')"
        type="button"
        class="itu-btn"
        :disabled="!store.puedeContabilizar"
        @click="contabilizar"
      >
        {{ store.contabilizando ? 'Contabilizando…' : store.textoBotonContabilizar }}
      </button>
    </div>
  </section>
</template>
