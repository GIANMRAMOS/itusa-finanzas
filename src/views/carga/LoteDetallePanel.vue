<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import EtiquetaEstado from '@/components/datos/EtiquetaEstado.vue'
import TablaDatos from '@/components/datos/TablaDatos.vue'
import TarjetasKpi from '@/components/datos/TarjetasKpi.vue'
import type { Columna, TarjetaKpi } from '@/components/datos/tipos'
import Campo from '@/components/form/Campo.vue'
import PanelLateral from '@/components/layout/PanelLateral.vue'
import { usePermisos } from '@/composables/usePermisos'
import { formatoMoneda } from '@/dominio/dinero'
import { textoBloqueoReversion, traducirError } from '@/dominio/errores'
import { validarMotivo } from '@/dominio/validacion'
import type { FilaLoteDocumento } from '@/servicios/carga'
import { useAvisosStore } from '@/stores/avisos'
import { useCargaStore } from '@/stores/carga'

const props = defineProps<{ id: string }>()

const router = useRouter()
const store = useCargaStore()
const avisos = useAvisosStore()
const { puede } = usePermisos()

const motivo = ref('')
const errorServidor = ref<string | null>(null)
const revirtiendo = ref(false)

const lote = computed(() => (store.detalle?.lote.id === Number(props.id) ? store.detalle.lote : null))
const documentos = computed(() => (lote.value ? store.detalle?.documentos ?? [] : []))
const noExiste = computed(() => !lote.value && store.estadoDetalle === 'lista')
const textoBloqueo = computed(() => (lote.value ? textoBloqueoReversion(lote.value.bloqueo_reversion, lote.value.bloqueo_detalle) : null))
const validacionMotivo = computed(() => validarMotivo(motivo.value))
const puedeRevertir = computed(
  () => puede('lote.revertir') && lote.value?.estado === 'contabilizado' && lote.value.bloqueo_reversion === null,
)

const ROTULO_ESTADO = { en_proceso: 'En proceso', contabilizado: 'Contabilizado', revertido: 'Revertido' } as const

const kpis = computed<TarjetaKpi[]>(() => {
  const l = lote.value
  if (!l) return []
  return [
    { etiqueta: 'monto neto', valor: formatoMoneda(l.monto), nota: `${formatoMoneda(l.monto_facturas)} facturas − ${formatoMoneda(l.monto_notas)} notas`, clave: true },
    { etiqueta: 'facturas', valor: l.facturas_creadas + l.facturas_actualizadas, nota: `${l.facturas_creadas} creadas · ${l.facturas_actualizadas} actualizadas` },
    { etiqueta: 'notas de crédito', valor: l.notas_creadas + l.notas_actualizadas, nota: `${l.notas_creadas} creadas · ${l.notas_actualizadas} actualizadas` },
    { etiqueta: 'omitidas / rechazadas', valor: `${l.omitidas} / ${l.rechazadas}` },
  ]
})

const filasAtributos = computed(() => {
  const l = lote.value
  if (!l) return []
  const filas = [
    { atributo: 'Archivo', valor: l.archivo },
    { atributo: 'Periodo del reporte', valor: l.periodo_reporte ?? '—' },
    { atributo: 'Cargado', valor: `${l.cargado_en.slice(0, 10)} por ${l.cargado_por_nombre ?? '—'}` },
  ]
  if (l.estado === 'revertido') {
    filas.push(
      { atributo: 'Revertido', valor: `${l.revertido_en?.slice(0, 10) ?? ''} por ${l.revertido_por_nombre ?? '—'}` },
      { atributo: 'Motivo de la reversión', valor: l.motivo_reversion ?? '—' },
    )
  }
  return filas
})

const columnasAtributos: Columna<{ atributo: string; valor: string }>[] = [
  { clave: 'atributo', etiqueta: 'Atributo', valor: (f) => f.atributo },
  { clave: 'valor', etiqueta: 'Valor', valor: (f) => f.valor },
]

const columnasDocumentos: Columna<FilaLoteDocumento>[] = [
  { clave: 'num', etiqueta: 'Número', valor: (d) => d.num, orden: (d) => d.num },
  { clave: 'tipo', etiqueta: 'Tipo', valor: (d) => (d.tipo === 'factura' ? 'Factura' : 'Nota de crédito') },
  { clave: 'accion', etiqueta: 'Acción', valor: (d) => (d.accion === 'crear' ? 'Creado' : 'Actualizado') },
  { clave: 'cliente', etiqueta: 'Cliente', valor: (d) => d.cliente_nombre ?? 'Ya no existe', sub: (d) => (d.cliente_antes_nombre ? `Antes: ${d.cliente_antes_nombre}` : '') },
  { clave: 'fecha', etiqueta: 'Fecha', valor: (d) => d.fecha ?? '—', sub: (d) => (d.fecha_antes ? `Antes: ${d.fecha_antes}` : '') },
  { clave: 'total', etiqueta: 'Total', numerica: true, valor: (d) => formatoMoneda(d.total), orden: (d) => d.total, sub: (d) => (d.total_antes === null ? '' : `Antes: ${formatoMoneda(d.total_antes)}`) },
  { clave: 'vigente', etiqueta: 'Situación', valor: (d) => (d.vigente ? 'Vigente' : 'Superado') },
]

function cerrar(): void {
  void router.push({ name: 'carga' })
}

async function revertir(): Promise<void> {
  const l = lote.value
  if (!l || !validacionMotivo.value.valido) return
  revirtiendo.value = true
  errorServidor.value = null
  try {
    await store.revertir(l.id, motivo.value.trim())
    avisos.mostrar(`Lote ${l.codigo} revertido.`)
    motivo.value = ''
  } catch (e) {
    errorServidor.value = traducirError(e)
  } finally {
    revirtiendo.value = false
  }
}

const cargar = (): Promise<void> => store.cargarDetalle(Number(props.id))

watch(() => props.id, () => void cargar())
onMounted(() => void cargar())
</script>

<template>
  <PanelLateral kicker="Carga masiva" :titulo="lote ? `Lote ${lote.codigo}` : 'Lote'" @cerrar="cerrar">
    <div v-if="store.errorDetalle" class="itu-note itu-note--error" role="alert">
      <div>{{ store.errorDetalle }}</div>
    </div>
    <div v-else-if="noExiste" class="app-empty">
      <b>El lote ya no existe</b>
      <span>Recarga la lista.</span>
    </div>
    <p v-else-if="!lote" class="app-txt" role="status">Cargando…</p>
    <template v-else>
      <div v-if="errorServidor" class="itu-note itu-note--error" role="alert">
        <div>{{ errorServidor }}</div>
      </div>
      <section class="itu-card itu-card--bordered app-sec w12">
        <div class="app-acts">
          <EtiquetaEstado :texto="ROTULO_ESTADO[lote.estado]" :tono="lote.estado === 'revertido' ? 'mut' : 'ink'" />
        </div>
        <TarjetasKpi :items="kpis" />
        <TablaDatos
          :columnas="columnasAtributos"
          :filas="filasAtributos"
          :clave-fila="(f) => f.atributo"
          clase="kv"
          sin-orden
          :tamano-pagina="0"
          :filas-abribles="false"
        />
      </section>

      <section v-if="lote.estado === 'contabilizado' && textoBloqueo" class="itu-card itu-card--bordered app-sec w12">
        <div class="itu-note itu-note--error" role="alert">
          <div>{{ textoBloqueo }}</div>
        </div>
      </section>

      <section v-if="puedeRevertir" class="itu-card itu-card--bordered app-sec w12">
        <div class="app-sec-head"><div><h2 class="itu-section-title">Revertir lote</h2></div></div>
        <p class="app-txt">
          Las facturas y notas creadas se eliminan y las actualizadas vuelven a su estado anterior. Queda en la bitácora con tu motivo.
        </p>
        <div class="app-form">
          <Campo
            id="lote-motivo"
            v-model="motivo"
            etiqueta="Motivo"
            tipo="area"
            requerido
            ancho2
            :error="validacionMotivo.error ?? undefined"
          />
        </div>
        <div class="app-acts">
          <button type="button" class="itu-btn itu-btn--secondary app-dan" :disabled="!validacionMotivo.valido || revirtiendo" @click="revertir">
            Revertir lote
          </button>
        </div>
      </section>

      <section class="itu-card itu-card--bordered app-sec w12">
        <div class="app-sec-head"><div><h2 class="itu-section-title">Documentos</h2></div></div>
        <TablaDatos
          :columnas="columnasDocumentos"
          :filas="documentos"
          :clave-fila="(d) => `${d.tipo}-${d.num}`"
          :tamano-pagina="25"
          :filas-abribles="false"
          :vacio="{ titulo: 'Sin documentos' }"
        />
      </section>
    </template>
  </PanelLateral>
</template>
