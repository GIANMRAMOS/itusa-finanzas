<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import EtiquetaEstado from '@/components/datos/EtiquetaEstado.vue'
import TablaDatos from '@/components/datos/TablaDatos.vue'
import TarjetasKpi from '@/components/datos/TarjetasKpi.vue'
import type { Columna, TarjetaKpi } from '@/components/datos/tipos'
import Campo from '@/components/form/Campo.vue'
import PanelLateral from '@/components/layout/PanelLateral.vue'
import { usePermisos } from '@/composables/usePermisos'
import {
  alertaCerrado,
  AYUDA_BLOQUEOS,
  AYUDA_REAPERTURA,
  avisoCierre,
  avisoReapertura,
  destinoItem,
  estadoCierre,
  estadoReapertura,
  etiquetaMes,
  itemsCierre,
  kpisMes,
  pildorasMes,
  TEXTO_INMUTABLE,
  type ItemCierre,
} from '@/dominio/cierre'
import { formatoMoneda } from '@/dominio/dinero'
import { traducirError } from '@/dominio/errores'
import { useAvisosStore } from '@/stores/avisos'
import { useCierreStore } from '@/stores/cierre'

const props = defineProps<{ ym: string }>()

const router = useRouter()
const store = useCierreStore()
const avisos = useAvisosStore()
const { puede } = usePermisos()

const justificacion = ref('')
const motivo = ref('')
const errorServidor = ref<string | null>(null)
const trabajando = ref(false)

const fila = computed(() => store.porYm.get(props.ym))
const noExiste = computed(() => !fila.value && (store.estado === 'lista' || store.estado === 'error'))
const mes = computed(() => (fila.value ? etiquetaMes(fila.value.mes) : props.ym))
const abierto = computed(() => fila.value?.estado === 'abierto')

const items = computed(() => (fila.value ? itemsCierre(fila.value) : []))
const pildoras = computed(() => (fila.value ? pildorasMes(fila.value) : []))
// El mes en curso no se puede cerrar (decisión GATE 1).
const cierre = computed(() => (fila.value ? estadoCierre(fila.value, justificacion.value, { enCursoBloquea: true }) : null))
const reapertura = computed(() => (fila.value ? estadoReapertura(fila.value, motivo.value) : null))
const notaCierre = computed(() => fila.value?.nota ?? null)

const puedeCerrar = computed(() => puede('mes.cerrar'))
const puedeReabrir = computed(() => puede('mes.reabrir'))

const kpis = computed<TarjetaKpi[]>(() =>
  fila.value
    ? kpisMes(fila.value).map((k) => ({
        etiqueta: k.etiqueta,
        valor: k.etiqueta === 'ingresos' || k.etiqueta === 'utilidad operativa' ? formatoMoneda(k.valor) : k.valor,
        nota: k.nota,
        clave: k.etiqueta === 'ingresos',
      }))
    : [],
)

const columnasItems: Columna<ItemCierre>[] = [
  { clave: 'texto', etiqueta: 'Ítem', valor: (i) => i.texto },
  { clave: 'tipo', etiqueta: 'Tipo', valor: (i) => i.etiqueta },
  { clave: 'conteo', etiqueta: 'Conteo', numerica: true, valor: (i) => i.conteo },
  { clave: 'monto', etiqueta: 'Monto', numerica: true, valor: (i) => (i.monto === null ? '—' : formatoMoneda(i.monto)) },
  { clave: 'accion', etiqueta: '', valor: () => '' },
]

function cerrarPanel(): void {
  void router.push({ name: 'cierre' })
}

/** Ejecuta la acción del servidor; si falla deja el error traducido a la vista. */
async function ejecutar(accion: () => Promise<void>, aviso: string): Promise<void> {
  trabajando.value = true
  errorServidor.value = null
  try {
    await accion()
    avisos.mostrar(aviso)
    cerrarPanel()
  } catch (e) {
    errorServidor.value = traducirError(e)
    // El rechazo suele deberse a datos viejos (otro usuario cerró, apareció un bloqueo): se refresca la lista.
    void store.cargar(true)
  } finally {
    trabajando.value = false
  }
}

async function cerrarMes(): Promise<void> {
  const f = fila.value
  if (!f || !cierre.value?.puedeCerrar) return
  await ejecutar(() => store.cerrar(props.ym, justificacion.value.trim()), avisoCierre(f))
}

async function reabrirMes(): Promise<void> {
  const f = fila.value
  if (!f || !reapertura.value?.puedeReabrir) return
  await ejecutar(() => store.reabrir(props.ym, motivo.value.trim()), avisoReapertura(f))
}

onMounted(() => void store.cargar())
</script>

<template>
  <PanelLateral kicker="Cierre de periodo" :titulo="mes" @cerrar="cerrarPanel">
    <div v-if="noExiste" class="app-empty">
      <b>No se encontró el mes {{ ym }}.</b>
    </div>
    <template v-else-if="fila && cierre && reapertura">
      <div v-if="errorServidor" class="itu-note itu-note--error" role="alert">
        <div>{{ errorServidor }}</div>
      </div>

      <section class="itu-card itu-card--bordered app-sec w12">
        <div class="app-acts">
          <EtiquetaEstado v-for="p in pildoras" :key="p" :texto="p" />
        </div>
        <div v-if="!abierto" class="itu-note itu-note--success" role="status">
          <div>
            <b>{{ alertaCerrado(fila) }}</b>
            <div v-if="notaCierre">{{ notaCierre }}</div>
          </div>
        </div>
        <TarjetasKpi :items="kpis" />
      </section>

      <template v-if="abierto">
        <section id="cie-lista" class="itu-card itu-card--bordered app-sec w12">
          <div class="app-sec-head"><div><h2 class="itu-section-title">Lista de cierre</h2></div></div>
          <TablaDatos
            :columnas="columnasItems"
            :filas="items"
            :clave-fila="(i) => i.clave"
            :clase-fila="(i) => i.claseFila"
            sin-orden
            :tamano-pagina="0"
            :filas-abribles="false"
          >
            <template #celda-tipo="{ fila: item }">
              <EtiquetaEstado :texto="item.etiqueta" />
            </template>
            <template #celda-accion="{ fila: item }">
              <RouterLink v-if="item.conteo > 0" :to="destinoItem(item.clave, fila)" class="app-lnk">ir a resolver</RouterLink>
            </template>
          </TablaDatos>
        </section>

        <section v-if="puedeCerrar" class="itu-card itu-card--bordered app-sec w12">
          <div class="app-sec-head"><div><h2 class="itu-section-title">Cerrar {{ mes }}</h2></div></div>
          <div v-if="cierre.alertaBloqueos" class="itu-note itu-note--error" role="alert">
            <div>
              <b>{{ cierre.alertaBloqueos }}</b>
              <div>{{ AYUDA_BLOQUEOS }}</div>
            </div>
          </div>
          <div v-if="cierre.alertaEnCurso" class="itu-note itu-note--warning" role="status">
            <div>{{ cierre.alertaEnCurso }}</div>
          </div>
          <div class="app-form">
            <Campo
              id="cie-justificacion"
              v-model="justificacion"
              :etiqueta="cierre.etiquetaJustificacion"
              tipo="area"
              ancho2
              :requerido="cierre.exigeJustificacion"
              :error="cierre.campoConError ? (cierre.mensajeFaltan ?? undefined) : undefined"
              :ayuda="cierre.campoConError ? undefined : (cierre.mensajeFaltan ?? undefined)"
            />
          </div>
          <div class="app-acts">
            <button type="button" class="itu-btn" :disabled="!cierre.puedeCerrar || trabajando" @click="cerrarMes">
              Cerrar {{ mes }}
            </button>
          </div>
          <p class="app-txt">{{ TEXTO_INMUTABLE }}</p>
        </section>
      </template>

      <section v-else-if="puedeReabrir" class="itu-card itu-card--bordered app-sec w12">
        <div class="app-sec-head"><div><h2 class="itu-section-title">Reabrir mes</h2></div></div>
        <div v-if="reapertura.alertaPosterior" class="itu-note itu-note--error" role="alert">
          <div>{{ reapertura.alertaPosterior }}</div>
        </div>
        <div class="app-form">
          <Campo id="cie-motivo" v-model="motivo" etiqueta="Motivo (obligatorio)" tipo="area" requerido ancho2 />
        </div>
        <div class="app-acts">
          <button
            type="button"
            class="itu-btn itu-btn--secondary app-dan"
            :disabled="!reapertura.puedeReabrir || trabajando"
            @click="reabrirMes"
          >
            Reabrir mes
          </button>
        </div>
        <p class="app-txt">{{ AYUDA_REAPERTURA }}</p>
      </section>
    </template>
  </PanelLateral>
</template>
