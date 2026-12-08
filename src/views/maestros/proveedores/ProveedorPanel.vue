<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { OpcionCampo } from '@/components/datos/tipos'
import Campo from '@/components/form/Campo.vue'
import PanelFormulario from '@/components/form/PanelFormulario.vue'
import ZonaEliminar from '@/components/form/ZonaEliminar.vue'
import { usePermisos } from '@/composables/usePermisos'
import { traducirError } from '@/dominio/errores'
import { formProveedorVacio, validarProveedor } from '@/dominio/proveedor'
import { conResumen } from '@/dominio/validacion'
import { useAvisosStore } from '@/stores/avisos'
import { useProveedoresStore } from '@/stores/maestros/proveedores'

const props = defineProps<{ id?: string }>()

const route = useRoute()
const router = useRouter()
const store = useProveedoresStore()
const avisos = useAvisosStore()
const { puede } = usePermisos()

const idActual = computed(() => (props.id ? Number(props.id) : null))
const esEdicion = computed(() => idActual.value !== null)
const soloLectura = computed(() => !puede('maestros.editar'))
const proveedorActual = computed(() => store.filas.find((p) => p.id === idActual.value))

// El egreso abre el alta con ?nombre=<lo escrito> para ahorrar el tecleo.
const nombreSugerido = typeof route.query.nombre === 'string' ? route.query.nombre : ''
const form = reactive(formProveedorVacio(idActual.value === null ? nombreSugerido : ''))
const guardando = ref(false)
const errorServidor = ref<string | null>(null)
let poblado = false

const OPCIONES_ESTADO: OpcionCampo[] = [
  { valor: 'activo', texto: 'Activo' },
  { valor: 'inactivo', texto: 'Inactivo' },
]

/** Al editar, el formulario se llena una sola vez con la fila ya cargada. */
function poblarSiHaceFalta(): void {
  if (poblado || idActual.value === null) return
  const proveedor = proveedorActual.value
  if (!proveedor) return
  Object.assign(form, { nombre: proveedor.nombre, estado: proveedor.activo ? 'activo' : 'inactivo' })
  poblado = true
}

const hallazgos = computed(() => conResumen(validarProveedor(form, store.filas, idActual.value)))

function cerrar(): void {
  void router.push({ name: 'proveedores' })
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
    await store.guardar(idActual.value, { nombre: form.nombre.trim(), activo: form.estado === 'activo' })
    avisos.mostrar('Proveedor guardado.')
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
    :titulo="esEdicion ? 'Editar proveedor' : 'Nuevo proveedor'"
    kicker="Proveedores"
    texto-guardar="Guardar proveedor"
    :hallazgos="hallazgos"
    :solo-lectura="soloLectura"
    :guardando="guardando"
    :error-servidor="errorServidor"
    @guardar="guardar"
    @cerrar="cerrar"
  >
    <Campo
      id="prv-codigo"
      :model-value="proveedorActual?.codigo ?? 'Se asigna al guardar'"
      etiqueta="Código"
      tipo="lectura"
    />
    <Campo id="prv-nombre" v-model="form.nombre" etiqueta="Nombre" requerido :deshabilitado="soloLectura" />
    <Campo
      v-if="esEdicion"
      id="prv-estado"
      v-model="form.estado"
      etiqueta="Estado"
      tipo="select"
      :opciones="OPCIONES_ESTADO"
      :deshabilitado="soloLectura"
    />
    <Campo
      v-if="esEdicion"
      id="prv-egresos"
      :model-value="String(proveedorActual?.egresos_n ?? 0)"
      etiqueta="Egresos registrados"
      tipo="lectura"
    />
    <ZonaEliminar tipo="proveedor" :clave="idActual" :nombre="proveedorActual?.nombre" @eliminado="alEliminar" />
  </PanelFormulario>
</template>
