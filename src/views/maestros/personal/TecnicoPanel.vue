<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import Campo from '@/components/form/Campo.vue'
import PanelFormulario from '@/components/form/PanelFormulario.vue'
import ZonaEliminar from '@/components/form/ZonaEliminar.vue'
import { usePermisos } from '@/composables/usePermisos'
import { TIPO_TECNICO } from '@/dominio/catalogos'
import { parsearNumero } from '@/dominio/dinero'
import { traducirError } from '@/dominio/errores'
import { esSubcontratado, formTecnicoVacio, textoCostoHora, validarTecnico } from '@/dominio/tecnico'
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
const soloLectura = computed(() => !puede('personal.editar'))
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
    costoHora: tecnico.costo_hora === null ? '' : String(tecnico.costo_hora),
    horasDisponibles: tecnico.horas_disponibles === null ? '' : String(tecnico.horas_disponibles),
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
      costo_hora: esSubcontratado(form.tipo) ? 0 : parsearNumero(form.costoHora),
      horas_disponibles: esSubcontratado(form.tipo) ? null : parsearNumero(form.horasDisponibles),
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
    <Campo
      id="tec-costo-hora"
      v-model="form.costoHora"
      etiqueta="Costo hora (USD)"
      tipo="numero"
      :requerido="!esSubcontratado(form.tipo)"
      :deshabilitado="soloLectura || esSubcontratado(form.tipo)"
      :ayuda="esSubcontratado(form.tipo) ? costoHoraTexto : undefined"
    />
    <Campo
      id="tec-horas"
      v-model="form.horasDisponibles"
      etiqueta="Horas disponibles al mes"
      tipo="numero"
      :deshabilitado="soloLectura || esSubcontratado(form.tipo)"
    />
    <Campo id="tec-notas" v-model="form.notas" etiqueta="Notas" tipo="area" ancho2 :deshabilitado="soloLectura" />
    <ZonaEliminar tipo="tecnico" :clave="idActual" :nombre="tecnicoActual?.nombre" @eliminado="alEliminar" />
  </PanelFormulario>
</template>
