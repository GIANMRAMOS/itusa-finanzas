<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import Campo from '@/components/form/Campo.vue'
import PanelValidacion from '@/components/feedback/PanelValidacion.vue'
import EncabezadoPantalla from '@/components/layout/EncabezadoPantalla.vue'
import { usePermisos } from '@/composables/usePermisos'
import { traducirError } from '@/dominio/errores'
import { nombreMes } from '@/dominio/fechas'
import {
  aPayload,
  formDesdeValores,
  hayCambios,
  tablasDeReferencia,
  validarParametros,
  type FormParametros,
} from '@/dominio/parametros'
import { hayErrores } from '@/dominio/validacion'
import { useAvisosStore } from '@/stores/avisos'
import { useParametrosStore } from '@/stores/maestros/parametros'

const store = useParametrosStore()
const avisos = useAvisosStore()
const { puede } = usePermisos()

const form = reactive<FormParametros>({ fraccion: '', minimo: '', tarifa: '', umbral: '', alertaDias: '' })
const guardando = ref(false)
const errorServidor = ref<string | null>(null)

const soloLectura = computed(() => !puede('maestros.editar'))
const hallazgos = computed(() => validarParametros(form))
const cambios = computed(() => (store.valores ? hayCambios(form, store.valores) : false))
const guardarHabilitado = computed(() => cambios.value && !hayErrores(hallazgos.value) && !guardando.value)
const mesesMigrados = computed(() => (store.valores?.migrado_hasta ? nombreMes(store.valores.migrado_hasta.slice(0, 7)) : null) ?? '—')
const tablas = tablasDeReferencia()

/** Copia los valores guardados al formulario (al cargar, al guardar y al descartar). */
function restaurarFormulario(): void {
  if (store.valores) Object.assign(form, formDesdeValores(store.valores))
}

async function guardar(): Promise<void> {
  guardando.value = true
  errorServidor.value = null
  try {
    await store.guardar(aPayload(form))
    restaurarFormulario()
    avisos.mostrar('Parámetros guardados.')
  } catch (e) {
    errorServidor.value = traducirError(e)
  } finally {
    guardando.value = false
  }
}

watch(() => store.valores, restaurarFormulario)
onMounted(async () => {
  await store.cargar()
  restaurarFormulario()
})
</script>

<template>
  <EncabezadoPantalla
    kicker="Maestros"
    titulo="Parámetros"
    subtitulo="Valores que usan los cálculos y las validaciones. Cada cambio queda en la bitácora."
  />
  <div class="app-grid">
    <section class="itu-card itu-card--bordered app-sec w6">
      <div class="app-sec-head"><div><h2 class="itu-section-title">Reglas de cálculo</h2></div></div>
      <div v-if="store.error" class="itu-note itu-note--error" role="alert">
        <div>{{ store.error }}</div>
      </div>
      <div class="app-form">
        <Campo
          id="par-fraccion"
          v-model="form.fraccion"
          etiqueta="Fracción facturable (h)"
          tipo="numero"
          ayuda="Las horas a cobrar se redondean hacia arriba a esta fracción"
          :deshabilitado="soloLectura"
        />
        <Campo id="par-minimo" v-model="form.minimo" etiqueta="Mínimo por ticket (h)" tipo="numero" :deshabilitado="soloLectura" />
        <Campo
          id="par-tarifa"
          v-model="form.tarifa"
          etiqueta="Tarifa estándar ($/h)"
          tipo="numero"
          ayuda="Se usa si el contrato no tiene tarifa extra"
          :deshabilitado="soloLectura"
        />
        <Campo
          id="par-umbral"
          v-model="form.umbral"
          etiqueta="Umbral de aprobación de egresos ($)"
          tipo="numero"
          :deshabilitado="soloLectura"
        />
        <Campo
          id="par-alerta"
          v-model="form.alertaDias"
          etiqueta="Alerta de vencimiento de contratos (días)"
          tipo="numero"
          :deshabilitado="soloLectura"
        />
        <Campo
          id="par-migrado"
          :model-value="mesesMigrados"
          etiqueta="Meses migrados cerrados hasta"
          tipo="lectura"
          ayuda="Fijado por la migración; los meses se reabren desde Cierre de periodo"
        />
      </div>
      <template v-if="!soloLectura">
        <PanelValidacion :hallazgos="hallazgos" :pedir-confirmacion="false" />
        <div v-if="errorServidor" class="itu-note itu-note--error" role="alert">
          <div>{{ errorServidor }}</div>
        </div>
        <div class="app-acts">
          <button type="button" class="itu-btn" :disabled="!guardarHabilitado" @click="guardar">Guardar parámetros</button>
          <button v-if="cambios" type="button" class="itu-btn itu-btn--secondary" @click="restaurarFormulario">
            Descartar cambios
          </button>
        </div>
      </template>
    </section>

    <section class="itu-card itu-card--bordered app-sec w6">
      <div class="app-sec-head"><div><h2 class="itu-section-title">Listas y equivalencias</h2></div></div>
      <div v-for="tabla in tablas" :key="tabla.titulo" class="app-tblwrap">
        <table class="itu-table compact">
          <caption class="app-vh">{{ tabla.titulo }}</caption>
          <thead>
            <tr>
              <th v-for="encabezado in tabla.encabezados" :key="encabezado" scope="col">{{ encabezado }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="fila in tabla.filas" :key="fila[0]">
              <td>{{ fila[0] }}</td>
              <td>{{ fila[1] }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>
