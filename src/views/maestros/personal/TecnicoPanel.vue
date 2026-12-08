<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import Campo from '@/components/form/Campo.vue'
import PanelFormulario from '@/components/form/PanelFormulario.vue'
import ZonaEliminar from '@/components/form/ZonaEliminar.vue'
import { usePermisos } from '@/composables/usePermisos'
import { TIPO_TECNICO } from '@/dominio/catalogos'
import { formatoMoneda, parsearNumero } from '@/dominio/dinero'
import { traducirError } from '@/dominio/errores'
import {
  costoMensual,
  esSubcontratado,
  formTecnicoVacio,
  textoCostoHora,
  validarTecnico,
} from '@/dominio/tecnico'
import { OPCIONES_ESTADO, textoEstado } from '@/dominio/estadoActivo'
import { conResumen } from '@/dominio/validacion'
import { useAvisosStore } from '@/stores/avisos'
import { useTecnicosStore } from '@/stores/maestros/tecnicos'

const props = defineProps<{ id?: string }>()

const router = useRouter()
const store = useTecnicosStore()
const avisos = useAvisosStore()
const { puede } = usePermisos()

const idActual = computed(() => (props.id ? Number(props.id) : null))
const esEdicion = computed(() => idActual.value !== null)
const soloLectura = computed(() => !puede('maestros.editar'))
const tecnicoActual = computed(() => store.filas.find((t) => t.id === idActual.value))
const form = reactive(formTecnicoVacio())
const guardando = ref(false)
const errorServidor = ref<string | null>(null)
let poblado = false

const opcionesDeTipo = Object.entries(TIPO_TECNICO).map(([valor, texto]) => ({ valor, texto }))

function poblarSiHaceFalta(): void {
  if (poblado || idActual.value === null) return
  const tecnico = tecnicoActual.value
  if (!tecnico) return
  Object.assign(form, {
    nombre: tecnico.nombre,
    puesto: tecnico.puesto ?? '',
    tipo: tecnico.tipo,
    pago: String(tecnico.pago),
    cargas: String(tecnico.cargas_pct),
    otros: String(tecnico.otros),
    horas: tecnico.horas_productivas === null ? '' : String(tecnico.horas_productivas),
    notas: tecnico.notas ?? '',
    estado: textoEstado(tecnico.activo),
  })
  poblado = true
}

const hallazgos = computed(() =>
  conResumen(
    validarTecnico(form, store.filas, {
      migrado: tecnicoActual.value?.migrado ?? false,
      idActual: idActual.value,
    }),
  ),
)

/** Valor numérico del formulario; vacío o inválido cuenta como 0 en la vista previa. */
const numeroOCero = (texto: string): number => {
  const valor = parsearNumero(texto)
  return Number.isFinite(valor) ? valor : 0
}

const costoMensualTexto = computed(() =>
  formatoMoneda(costoMensual(numeroOCero(form.pago), numeroOCero(form.cargas), numeroOCero(form.otros))),
)
const costoHoraTexto = computed(() => textoCostoHora(form))

function cerrar(): void {
  void router.push({ name: 'personal' })
}

/** Tras eliminar, se recarga el listado y se vuelve a él (el aviso lo muestra la zona). */
async function alEliminar(): Promise<void> {
  await store.cargar(true)
  cerrar()
}

async function guardar(): Promise<void> {
  guardando.value = true
  errorServidor.value = null
  try {
    await store.guardar(idActual.value, {
      nombre: form.nombre.trim(),
      puesto: form.puesto.trim() || null,
      tipo: form.tipo,
      pago: parsearNumero(form.pago),
      cargas_pct: numeroOCero(form.cargas),
      otros: numeroOCero(form.otros),
      horas_productivas: esSubcontratado(form.tipo) ? null : parsearNumero(form.horas),
      notas: form.notas.trim() || null,
      activo: form.estado === 'activo',
    })
    avisos.mostrar('Técnico guardado.')
    cerrar()
  } catch (e) {
    errorServidor.value = traducirError(e)
  } finally {
    guardando.value = false
  }
}

watch(() => store.filas, poblarSiHaceFalta)
onMounted(async () => {
  await store.cargar()
  poblarSiHaceFalta()
})
</script>

<template>
  <PanelFormulario
    :titulo="esEdicion ? 'Editar técnico' : 'Nuevo técnico'"
    kicker="Personal"
    :hallazgos="hallazgos"
    :solo-lectura="soloLectura"
    :guardando="guardando"
    :error-servidor="errorServidor"
    @guardar="guardar"
    @cerrar="cerrar"
  >
    <Campo id="tec-nombre" v-model="form.nombre" etiqueta="Nombre" requerido :deshabilitado="soloLectura" />
    <Campo id="tec-puesto" v-model="form.puesto" etiqueta="Puesto" :deshabilitado="soloLectura" />
    <Campo
      v-if="esEdicion"
      id="tec-estado"
      v-model="form.estado"
      etiqueta="Estado"
      tipo="select"
      :opciones="OPCIONES_ESTADO"
      :deshabilitado="soloLectura"
    />
    <Campo
      id="tec-tipo"
      v-model="form.tipo"
      etiqueta="Tipo"
      tipo="select"
      :opciones="opcionesDeTipo"
      requerido
      :deshabilitado="soloLectura"
    />
    <Campo id="tec-pago" v-model="form.pago" etiqueta="Pago mensual" tipo="numero" requerido :deshabilitado="soloLectura" />
    <Campo
      id="tec-cargas"
      v-model="form.cargas"
      etiqueta="% cargas y beneficios"
      tipo="numero"
      :deshabilitado="soloLectura"
    />
    <Campo
      id="tec-otros"
      v-model="form.otros"
      etiqueta="Otros costos mensuales"
      tipo="numero"
      :deshabilitado="soloLectura"
    />
    <Campo
      id="tec-horas"
      v-model="form.horas"
      etiqueta="Horas productivas al mes"
      tipo="numero"
      :deshabilitado="soloLectura || esSubcontratado(form.tipo)"
    />
    <Campo id="tec-mensual" :model-value="costoMensualTexto" etiqueta="Costo mensual total" tipo="lectura" />
    <Campo id="tec-costo-hora" :model-value="costoHoraTexto" etiqueta="Costo hora" tipo="lectura" />
    <Campo id="tec-notas" v-model="form.notas" etiqueta="Notas" tipo="area" ancho2 :deshabilitado="soloLectura" />
    <ZonaEliminar tipo="tecnico" :clave="idActual" :nombre="tecnicoActual?.nombre" @eliminado="alEliminar" />
  </PanelFormulario>
</template>
