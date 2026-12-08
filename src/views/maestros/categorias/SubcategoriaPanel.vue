<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import Campo from '@/components/form/Campo.vue'
import PanelFormulario from '@/components/form/PanelFormulario.vue'
import ZonaEliminar from '@/components/form/ZonaEliminar.vue'
import { usePermisos } from '@/composables/usePermisos'
import { GRUPO, NATURALEZA } from '@/dominio/catalogos'
import {
  CATEGORIA_NUEVA,
  categoriaElegida,
  formSubcategoriaVacio,
  grupoDeGuardado,
  validarSubcategoria,
} from '@/dominio/categoria'
import { traducirError } from '@/dominio/errores'
import { OPCIONES_ESTADO, textoEstado } from '@/dominio/estadoActivo'
import { conResumen } from '@/dominio/validacion'
import { useAvisosStore } from '@/stores/avisos'
import { useCategoriasStore } from '@/stores/maestros/categorias'

const props = defineProps<{ id?: string }>()

const router = useRouter()
const store = useCategoriasStore()
const avisos = useAvisosStore()
const { puede } = usePermisos()

const idActual = computed(() => (props.id ? Number(props.id) : null))
const esEdicion = computed(() => idActual.value !== null)
const soloLectura = computed(() => !puede('maestros.editar'))
const original = computed(() => store.filas.find((c) => c.id === idActual.value))
const form = reactive(formSubcategoriaVacio())
const guardando = ref(false)
const errorServidor = ref<string | null>(null)
let poblado = false

const opcionesDeCategoria = computed(() => {
  const nombres = [...new Set(store.filas.map((c) => c.categoria))].sort((a, b) => a.localeCompare(b))
  return [
    { valor: '', texto: 'Elige una categoría' },
    ...nombres.map((n) => ({ valor: n, texto: n })),
    { valor: CATEGORIA_NUEVA, texto: 'Nueva categoría…' },
  ]
})
const opcionesDeNaturaleza = Object.entries(NATURALEZA).map(([valor, texto]) => ({ valor, texto }))
const opcionesDeGrupo = [
  { valor: '', texto: 'Elige un grupo' },
  ...Object.entries(GRUPO).map(([valor, texto]) => ({ valor, texto })),
]

function poblarSiHaceFalta(): void {
  if (poblado || idActual.value === null) return
  const fila = original.value
  if (!fila) return
  Object.assign(form, {
    categoria: fila.categoria,
    categoriaNueva: '',
    subcategoria: fila.subcategoria,
    naturaleza: fila.naturaleza,
    grupo: fila.grupo ?? '',
    estado: textoEstado(fila.activo),
  })
  poblado = true
}

// Solo los directos llevan grupo: al cambiar de naturaleza se limpia.
watch(
  () => form.naturaleza,
  (naturaleza) => {
    if (naturaleza !== 'directo') form.grupo = ''
  },
)

const hallazgos = computed(() =>
  conResumen(
    validarSubcategoria(
      form,
      store.filas,
      original.value ?? null,
      original.value ?? null,
    ),
  ),
)

function cerrar(): void {
  void router.push({ name: 'categorias' })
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
      categoria: categoriaElegida(form),
      subcategoria: form.subcategoria.trim(),
      naturaleza: form.naturaleza,
      grupo: grupoDeGuardado(form),
      activo: form.estado === 'activo',
    })
    avisos.mostrar('Subcategoría guardada.')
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
    :titulo="esEdicion ? `Subcategoría ${original?.subcategoria ?? ''}`.trim() : 'Nueva subcategoría'"
    kicker="Categorías de gasto"
    :hallazgos="hallazgos"
    :solo-lectura="soloLectura"
    :guardando="guardando"
    :error-servidor="errorServidor"
    @guardar="guardar"
    @cerrar="cerrar"
  >
    <Campo
      id="cat-categoria"
      v-model="form.categoria"
      etiqueta="Categoría"
      tipo="select"
      :opciones="opcionesDeCategoria"
      requerido
      :deshabilitado="soloLectura"
    />
    <Campo
      v-if="form.categoria === CATEGORIA_NUEVA"
      id="cat-categoria-nueva"
      v-model="form.categoriaNueva"
      etiqueta="Nombre de la nueva categoría"
      requerido
      :deshabilitado="soloLectura"
    />
    <Campo
      v-else-if="original"
      id="cat-registros"
      :model-value="String(original.registros)"
      etiqueta="Registros"
      tipo="lectura"
    />
    <Campo id="cat-sub" v-model="form.subcategoria" etiqueta="Subcategoría" requerido :deshabilitado="soloLectura" />
    <Campo
      id="cat-naturaleza"
      v-model="form.naturaleza"
      etiqueta="Naturaleza"
      tipo="select"
      :opciones="opcionesDeNaturaleza"
      requerido
      :deshabilitado="soloLectura"
    />
    <Campo
      v-if="form.naturaleza === 'directo'"
      id="cat-grupo"
      v-model="form.grupo"
      etiqueta="Grupo"
      tipo="select"
      :opciones="opcionesDeGrupo"
      requerido
      :deshabilitado="soloLectura"
    />
    <Campo v-else id="cat-grupo-lectura" model-value="Solo para directos" etiqueta="Grupo" tipo="lectura" />
    <Campo
      v-if="esEdicion"
      id="cat-estado"
      v-model="form.estado"
      etiqueta="Estado"
      tipo="select"
      :opciones="OPCIONES_ESTADO"
      :deshabilitado="soloLectura"
    />
    <ZonaEliminar tipo="subcategoria" :clave="idActual" :nombre="original?.subcategoria" @eliminado="alEliminar" />
  </PanelFormulario>
</template>
