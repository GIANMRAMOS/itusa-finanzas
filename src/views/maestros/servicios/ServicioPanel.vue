<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import Campo from '@/components/form/Campo.vue'
import PanelFormulario from '@/components/form/PanelFormulario.vue'
import ZonaEliminar from '@/components/form/ZonaEliminar.vue'
import type { OpcionCampo } from '@/components/datos/tipos'
import { usePermisos } from '@/composables/usePermisos'
import { UNIDADES } from '@/dominio/catalogos'
import { parsearNumero } from '@/dominio/dinero'
import { traducirError } from '@/dominio/errores'
import { deducirLineaTipo, formServicioVacio, normalizarCodigo, validarServicio } from '@/dominio/servicio'
import { conResumen } from '@/dominio/validacion'
import { useAvisosStore } from '@/stores/avisos'
import { useServiciosStore } from '@/stores/maestros/servicios'

const props = defineProps<{ codigo?: string }>()

const router = useRouter()
const store = useServiciosStore()
const avisos = useAvisosStore()
const { puede } = usePermisos()

const esEdicion = computed(() => !!props.codigo)
const soloLectura = computed(() => !puede('maestros.editar'))
const form = reactive(formServicioVacio())
const guardando = ref(false)
const errorServidor = ref<string | null>(null)
let poblado = false

const OPCIONES_ESTADO: OpcionCampo[] = [
  { valor: 'activo', texto: 'Activo' },
  { valor: 'inactivo', texto: 'Inactivo' },
]
const OPCIONES_UNIDAD: OpcionCampo[] = UNIDADES.map((u) => ({ valor: u, texto: u }))

function poblarSiHaceFalta(): void {
  if (poblado || !props.codigo) return
  const servicio = store.filas.find((s) => s.codigo === props.codigo)
  if (!servicio) return
  Object.assign(form, {
    codigo: servicio.codigo,
    nombre: servicio.nombre,
    unidad: servicio.unidad,
    precio: servicio.precio_ref === null ? '' : String(servicio.precio_ref),
    notas: servicio.notas ?? '',
    estado: servicio.activo ? 'activo' : 'inactivo',
  })
  poblado = true
}

const hallazgos = computed(() =>
  conResumen(
    validarServicio(
      form,
      store.filas.map((s) => s.codigo),
      props.codigo,
    ),
  ),
)

/** Tras eliminar, se recarga el catálogo y se vuelve al listado. */
async function alEliminar(): Promise<void> {
  await store.cargar(true)
  cerrar()
}

function cerrar(): void {
  void router.push({ name: 'servicios' })
}

async function guardar(): Promise<void> {
  guardando.value = true
  errorServidor.value = null
  try {
    const codigo = esEdicion.value ? (props.codigo ?? '') : normalizarCodigo(form.codigo)
    await store.guardar(
      codigo,
      {
        nombre: form.nombre.trim(),
        unidad: form.unidad,
        precio_ref: parsearNumero(form.precio),
        notas: form.notas.trim() || null,
        ...(esEdicion.value ? { activo: form.estado === 'activo' } : {}),
      },
      esEdicion.value,
    )
    avisos.mostrar(`Servicio ${codigo} guardado.`)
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
    :titulo="esEdicion ? `Servicio ${codigo}` : 'Nuevo servicio'"
    kicker="Servicios"
    :hallazgos="hallazgos"
    :solo-lectura="soloLectura"
    :guardando="guardando"
    :error-servidor="errorServidor"
    @guardar="guardar"
    @cerrar="cerrar"
  >
    <Campo
      id="srv-codigo"
      v-model="form.codigo"
      etiqueta="Código"
      :tipo="esEdicion ? 'lectura' : 'texto'"
      :requerido="!esEdicion"
      ayuda="LÍNEA:SUBSERVICIO:TIPO"
      :deshabilitado="soloLectura"
    />
    <Campo id="srv-linea" :model-value="deducirLineaTipo(form.codigo)" etiqueta="Línea (deducida)" tipo="lectura" />
    <Campo id="srv-nombre" v-model="form.nombre" etiqueta="Nombre comercial" requerido ancho2 :deshabilitado="soloLectura" />
    <Campo id="srv-unidad" v-model="form.unidad" etiqueta="Unidad" tipo="select" :opciones="OPCIONES_UNIDAD" :deshabilitado="soloLectura" />
    <Campo id="srv-precio" v-model="form.precio" etiqueta="Precio referencial" tipo="numero" requerido :deshabilitado="soloLectura" />
    <Campo
      v-if="esEdicion"
      id="srv-estado"
      v-model="form.estado"
      etiqueta="Estado"
      tipo="select"
      :opciones="OPCIONES_ESTADO"
      ayuda="Un servicio inactivo no se ofrece en facturas, contratos ni tickets."
      :deshabilitado="soloLectura"
    />
    <Campo id="srv-notas" v-model="form.notas" etiqueta="Notas" tipo="area" ancho2 :deshabilitado="soloLectura" />
    <ZonaEliminar v-if="esEdicion" tipo="servicio" :clave="codigo" :nombre="form.nombre" @eliminado="alEliminar" />
  </PanelFormulario>
</template>
