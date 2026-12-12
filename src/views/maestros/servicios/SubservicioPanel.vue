<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import Campo from '@/components/form/Campo.vue'
import PanelFormulario from '@/components/form/PanelFormulario.vue'
import type { OpcionCampo } from '@/components/datos/tipos'
import { usePermisos } from '@/composables/usePermisos'
import { LINEAS } from '@/dominio/catalogos'
import { traducirError } from '@/dominio/errores'
import { conResumen, type Hallazgo } from '@/dominio/validacion'
import { useAvisosStore } from '@/stores/avisos'
import { useServiciosStore } from '@/stores/maestros/servicios'

const props = defineProps<{ linea: string; codigo: string }>()

const router = useRouter()
const store = useServiciosStore()
const avisos = useAvisosStore()
const { puede } = usePermisos()

const soloLectura = computed(() => !puede('maestros.editar'))
const form = reactive({ nombre: '', estado: 'activo' })
const guardando = ref(false)
const errorServidor = ref<string | null>(null)
let poblado = false

const OPCIONES_ESTADO: OpcionCampo[] = [
  { valor: 'activo', texto: 'Activo' },
  { valor: 'inactivo', texto: 'Inactivo' },
]
const original = computed(() => store.subservicios.find((s) => s.linea === props.linea && s.codigo === props.codigo))
const usados = computed(() => store.filas.filter((s) => s.linea === props.linea && s.subservicio === props.codigo).length)

function poblarSiHaceFalta(): void {
  if (poblado || !original.value) return
  form.nombre = original.value.nombre
  form.estado = original.value.activo ? 'activo' : 'inactivo'
  poblado = true
}

const hallazgos = computed(() => {
  const sueltos: Hallazgo[] = []
  if (form.nombre.trim().length < 2) sueltos.push({ tipo: 'err', texto: 'Indica el nombre del subservicio.' })
  if (form.estado === 'inactivo' && usados.value > 0) {
    sueltos.push({ tipo: 'info', texto: `Sus ${usados.value} servicios siguen activos: desactívalos aparte si ya no se ofrecen.` })
  }
  return conResumen(sueltos)
})

function cerrar(): void {
  void router.push({ name: 'servicios' })
}

async function guardar(): Promise<void> {
  guardando.value = true
  errorServidor.value = null
  try {
    await store.actualizarSubservicioExistente(props.linea, props.codigo, {
      nombre: form.nombre.trim(),
      activo: form.estado === 'activo',
    })
    avisos.mostrar(`Subservicio ${props.codigo} guardado.`)
    cerrar()
  } catch (e) {
    errorServidor.value = traducirError(e)
  } finally {
    guardando.value = false
  }
}

watch(() => store.subservicios, poblarSiHaceFalta)
onMounted(async () => {
  await store.cargar()
  poblarSiHaceFalta()
})
</script>

<template>
  <PanelFormulario
    :titulo="`Subservicio ${codigo}`"
    kicker="Servicios"
    :hallazgos="hallazgos"
    :solo-lectura="soloLectura"
    :guardando="guardando"
    :error-servidor="errorServidor"
    @guardar="guardar"
    @cerrar="cerrar"
  >
    <Campo id="sub-linea" :model-value="`${LINEAS[linea] ?? linea} (${linea})`" etiqueta="Línea" tipo="lectura" />
    <Campo id="sub-codigo" :model-value="codigo" etiqueta="Código" tipo="lectura" />
    <Campo id="sub-nombre" v-model="form.nombre" etiqueta="Nombre" requerido ancho2 :deshabilitado="soloLectura" />
    <Campo id="sub-estado" v-model="form.estado" etiqueta="Estado" tipo="select" :opciones="OPCIONES_ESTADO" :deshabilitado="soloLectura" />
    <Campo id="sub-servicios" :model-value="String(usados)" etiqueta="Servicios" tipo="lectura" />
  </PanelFormulario>
</template>
