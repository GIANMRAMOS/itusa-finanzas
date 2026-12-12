<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Campo from '@/components/form/Campo.vue'
import { traducirError } from '@/dominio/errores'
import { MAX_SELECCION_COBRO, validarFechaCobro } from '@/dominio/factura'
import { validarMotivo } from '@/dominio/validacion'
import { useAvisosStore } from '@/stores/avisos'
import { useFacturacionStore } from '@/stores/facturacion'
import { useParametrosStore } from '@/stores/maestros/parametros'

/*
 * Acciones masivas de pago (F11): selección de facturas, «Marcar como pagada» con fecha de cobro y «Quitar pagada» con
 * motivo. Solo se monta para quien puede `factura.cobro`. Cada botón actúa solo sobre su subconjunto de la selección.
 */
type Seccion = 'marcar' | 'quitar'

const store = useFacturacionStore()
const parametros = useParametrosStore()
const avisos = useAvisosStore()

const seccion = ref<Seccion | null>(null)
const fecha = ref('')
const motivo = ref('')
const errorServidor = ref<string | null>(null)
const trabajando = ref(false)

const marcables = computed(() => store.division.marcables)
const quitables = computed(() => store.division.quitables)
const nSeleccionadas = computed(() => store.seleccionadas.length)

const validacionFecha = computed(() => validarFechaCobro(fecha.value, parametros.hoy ?? '', marcables.value))
const validacionMotivo = computed(() => validarMotivo(motivo.value))

/** Aclara qué pasa con las facturas seleccionadas que el botón no toca. */
const notaMixta = computed(() => {
  if (marcables.value.length === 0 || quitables.value.length === 0) return null
  return `«Marcar como pagada» solo cambia las ${marcables.value.length} pendientes de pago; «Quitar pagada», solo las ${quitables.value.length} pagadas.`
})

const textoSeleccionar = computed(() => `Seleccionar las ${store.visibles.length.toLocaleString('en-US')} filtradas`)
const ayudaTope = computed(() =>
  store.visibles.length > MAX_SELECCION_COBRO
    ? `Hay más de ${MAX_SELECCION_COBRO} facturas filtradas: acota el año o la búsqueda para seleccionarlas.`
    : undefined,
)

function abrir(destino: Seccion): void {
  errorServidor.value = null
  if (destino === 'marcar') fecha.value = parametros.hoy ?? ''
  seccion.value = destino
}

function cancelarSeccion(): void {
  seccion.value = null
  motivo.value = ''
  fecha.value = ''
  errorServidor.value = null
}

function limpiar(): void {
  store.limpiarSeleccion()
  cancelarSeccion()
}

// Si la selección cambia y la sección abierta se queda sin facturas sobre las que actuar, se cierra.
watch([marcables, quitables], () => {
  if ((seccion.value === 'marcar' && marcables.value.length === 0) || (seccion.value === 'quitar' && quitables.value.length === 0)) {
    cancelarSeccion()
  }
})

/** Ejecuta la acción mostrando el error traducido si falla; con error se conserva la selección. */
async function ejecutar(accion: () => Promise<string>): Promise<void> {
  trabajando.value = true
  errorServidor.value = null
  try {
    avisos.mostrar(await accion())
    cancelarSeccion()
  } catch (e) {
    errorServidor.value = traducirError(e)
  } finally {
    trabajando.value = false
  }
}

async function confirmarMarcar(): Promise<void> {
  if (!validacionFecha.value.valido || trabajando.value) return
  await ejecutar(async () => {
    const n = await store.marcarPagadas(fecha.value)
    return n === 1 ? '1 factura marcada como pagada.' : `${n} facturas marcadas como pagadas.`
  })
}

async function confirmarQuitar(): Promise<void> {
  if (!validacionMotivo.value.valido || trabajando.value) return
  await ejecutar(async () => {
    const n = await store.quitarPagada(motivo.value.trim())
    return n === 1 ? '1 factura vuelve a pendiente de pago.' : `${n} facturas vuelven a pendiente de pago.`
  })
}
</script>

<template>
  <div class="app-cobro">
    <div class="app-acts">
      <button
        type="button"
        class="itu-btn itu-btn--secondary itu-btn--s"
        :disabled="!store.puedeSeleccionarTodas"
        @click="store.seleccionarFiltradas()"
      >
        {{ textoSeleccionar }}
      </button>
      <span v-if="ayudaTope" class="app-txt mut">{{ ayudaTope }}</span>
    </div>

    <div v-if="nSeleccionadas > 0 && seccion === null" class="app-acts" role="group" aria-label="Acciones sobre las facturas seleccionadas">
      <span class="app-txt">{{ nSeleccionadas.toLocaleString('en-US') }} seleccionadas</span>
      <button type="button" class="itu-btn itu-btn--s" :disabled="marcables.length === 0" @click="abrir('marcar')">
        Marcar como pagada ({{ marcables.length }})
      </button>
      <button type="button" class="itu-btn itu-btn--secondary itu-btn--s" :disabled="quitables.length === 0" @click="abrir('quitar')">
        Quitar pagada ({{ quitables.length }})
      </button>
      <button type="button" class="itu-btn itu-btn--secondary itu-btn--s" @click="limpiar">Limpiar selección</button>
    </div>
    <p v-if="nSeleccionadas > 0 && seccion === null && notaMixta" class="app-txt mut">{{ notaMixta }}</p>

    <section v-if="seccion === 'marcar'" class="itu-card itu-card--bordered app-sec w12">
      <div class="app-sec-head"><div><h2 class="itu-section-title">Marcar como pagada</h2></div></div>
      <div v-if="errorServidor" class="itu-note itu-note--error" role="alert">
        <div>{{ errorServidor }}</div>
      </div>
      <p class="app-txt">
        Se marcarán {{ marcables.length }} {{ marcables.length === 1 ? 'factura' : 'facturas' }} como pagadas con la misma fecha
        de cobro. Se permite aunque el mes esté cerrado; no cambia montos.
      </p>
      <p v-if="quitables.length > 0" class="app-txt mut">
        {{ quitables.length }} {{ quitables.length === 1 ? 'ya estaba pagada y no cambia' : 'ya estaban pagadas y no cambian' }}.
      </p>
      <div class="app-form">
        <Campo
          id="cobro-fecha"
          v-model="fecha"
          etiqueta="Fecha de cobro"
          tipo="fecha"
          requerido
          :error="validacionFecha.error ?? undefined"
        />
      </div>
      <div class="app-acts">
        <button type="button" class="itu-btn" :disabled="!validacionFecha.valido || trabajando" @click="confirmarMarcar">
          Confirmar
        </button>
        <button type="button" class="itu-btn itu-btn--secondary" :disabled="trabajando" @click="cancelarSeccion">Cancelar</button>
      </div>
    </section>

    <section v-if="seccion === 'quitar'" class="itu-card itu-card--bordered app-sec w12">
      <div class="app-sec-head"><div><h2 class="itu-section-title">Quitar pagada</h2></div></div>
      <div v-if="errorServidor" class="itu-note itu-note--error" role="alert">
        <div>{{ errorServidor }}</div>
      </div>
      <p class="app-txt">
        {{ quitables.length === 1 ? 'La factura pagada vuelve' : `Las ${quitables.length} facturas pagadas vuelven` }} a pendiente
        de pago. El motivo queda en la bitácora.
      </p>
      <p v-if="marcables.length > 0" class="app-txt mut">
        {{ marcables.length }} {{ marcables.length === 1 ? 'ya estaba pendiente de pago y no cambia' : 'ya estaban pendientes de pago y no cambian' }}.
      </p>
      <div class="app-form">
        <Campo
          id="cobro-motivo"
          v-model="motivo"
          etiqueta="Motivo"
          tipo="area"
          requerido
          ancho2
          :error="validacionMotivo.error ?? undefined"
        />
      </div>
      <div class="app-acts">
        <button
          type="button"
          class="itu-btn itu-btn--secondary app-dan"
          :disabled="!validacionMotivo.valido || trabajando"
          @click="confirmarQuitar"
        >
          Confirmar quitar pagada
        </button>
        <button type="button" class="itu-btn itu-btn--secondary" :disabled="trabajando" @click="cancelarSeccion">Cancelar</button>
      </div>
    </section>
  </div>
</template>
