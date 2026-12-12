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
  SUBCATEGORIA_NUEVA,
  categoriaCodigoElegido,
  formSubcategoriaVacio,
  grupoDeGuardado,
  siguienteCodigo,
  subcategoriaCodigoElegido,
  validarSubcategoria,
} from '@/dominio/categoria'
import { traducirError } from '@/dominio/errores'
import { OPCIONES_ESTADO, textoEstado } from '@/dominio/estadoActivo'
import { conResumen } from '@/dominio/validacion'
import { useAvisosStore } from '@/stores/avisos'
import { useCategoriasStore } from '@/stores/maestros/categorias'
import ConceptosSubcategoria from './ConceptosSubcategoria.vue'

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

const opcionesDeCategoria = computed(() => [
  { valor: '', texto: 'Elige una categoría' },
  ...store.categoriasGasto
    .filter((c) => c.activo)
    .map((c) => ({ valor: c.codigo, texto: `${c.nombre} · ${c.codigo}` }))
    .sort((a, b) => a.texto.localeCompare(b.texto, 'es')),
  { valor: CATEGORIA_NUEVA, texto: 'Nueva categoría…' },
])
const opcionesDeSubcategoria = computed(() => [
  { valor: '', texto: 'Elige una subcategoría' },
  ...store.subcategoriasGasto
    .filter((c) => c.activo)
    .map((c) => ({ valor: c.codigo, texto: `${c.nombre} · ${c.codigo}` }))
    .sort((a, b) => a.texto.localeCompare(b.texto, 'es')),
  { valor: SUBCATEGORIA_NUEVA, texto: 'Nueva subcategoría…' },
])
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
    categoriaCodigo: fila.categoria_codigo,
    subcategoriaCodigo: fila.subcategoria_codigo,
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
// Un nivel nuevo propone el siguiente código libre (se puede cambiar).
watch(
  () => form.subcategoriaCodigo,
  (valor) => {
    if (valor === SUBCATEGORIA_NUEVA && !form.subcategoriaNuevaCodigo) {
      form.subcategoriaNuevaCodigo = siguienteCodigo('SUB', store.subcategoriasGasto.map((s) => s.codigo))
    }
  },
)

const hallazgos = computed(() =>
  conResumen(
    validarSubcategoria(
      form,
      store.filas,
      original.value ?? null,
      original.value ?? null,
      { categorias: store.categoriasGasto, subcategorias: store.subcategoriasGasto },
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
    const grupo = grupoDeGuardado(form)
    const activo = form.estado === 'activo'
    if (idActual.value !== null) {
      await store.guardar(idActual.value, { naturaleza: form.naturaleza, grupo, activo })
    } else {
      // Los niveles nuevos se crean antes que la combinación que los usa.
      if (form.categoriaCodigo === CATEGORIA_NUEVA) {
        await store.crearNivel('gasto_categorias', categoriaCodigoElegido(form), form.categoriaNuevaNombre.trim())
      }
      if (form.subcategoriaCodigo === SUBCATEGORIA_NUEVA) {
        await store.crearNivel('gasto_subcategorias', subcategoriaCodigoElegido(form), form.subcategoriaNuevaNombre.trim())
      }
      await store.crear({
        categoria_codigo: categoriaCodigoElegido(form),
        subcategoria_codigo: subcategoriaCodigoElegido(form),
        naturaleza: form.naturaleza,
        grupo,
        activo: true,
      })
    }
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
  try {
    await Promise.all([store.cargar(), store.cargarNiveles(), store.cargarConceptos()])
  } catch (e) {
    errorServidor.value = traducirError(e)
  }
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
      v-if="esEdicion"
      id="cat-categoria-lectura"
      :model-value="original ? `${original.categoria} · ${original.categoria_codigo}` : ''"
      etiqueta="Categoría"
      tipo="lectura"
      ayuda="Para cambiar su nombre usa «Editar categoría» en el listado."
    />
    <Campo
      v-else
      id="cat-categoria"
      v-model="form.categoriaCodigo"
      etiqueta="Categoría"
      tipo="select"
      :opciones="opcionesDeCategoria"
      requerido
      :deshabilitado="soloLectura"
    />
    <template v-if="form.categoriaCodigo === CATEGORIA_NUEVA">
      <Campo id="cat-categoria-nueva-codigo" v-model="form.categoriaNuevaCodigo" etiqueta="Código de la nueva categoría" requerido ayuda="3 caracteres, por ejemplo GAD" :deshabilitado="soloLectura" />
      <Campo id="cat-categoria-nueva" v-model="form.categoriaNuevaNombre" etiqueta="Nombre de la nueva categoría" requerido :deshabilitado="soloLectura" />
    </template>
    <Campo
      v-if="esEdicion"
      id="cat-sub-lectura"
      :model-value="original ? `${original.subcategoria} · ${original.subcategoria_codigo}` : ''"
      etiqueta="Subcategoría"
      tipo="lectura"
    />
    <Campo
      v-else
      id="cat-sub"
      v-model="form.subcategoriaCodigo"
      etiqueta="Subcategoría"
      tipo="select"
      :opciones="opcionesDeSubcategoria"
      requerido
      :deshabilitado="soloLectura"
    />
    <template v-if="form.subcategoriaCodigo === SUBCATEGORIA_NUEVA">
      <Campo id="cat-sub-nueva-codigo" v-model="form.subcategoriaNuevaCodigo" etiqueta="Código de la nueva subcategoría" requerido ayuda="Por ejemplo SUB047" :deshabilitado="soloLectura" />
      <Campo id="cat-sub-nueva" v-model="form.subcategoriaNuevaNombre" etiqueta="Nombre de la nueva subcategoría" requerido :deshabilitado="soloLectura" />
    </template>
    <Campo v-if="original" id="cat-registros" :model-value="String(original.registros)" etiqueta="Registros" tipo="lectura" />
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
    <ConceptosSubcategoria v-if="esEdicion && idActual !== null" :categoria-gasto-id="idActual" :solo-lectura="soloLectura" />
    <ZonaEliminar tipo="subcategoria" :clave="idActual" :nombre="original?.subcategoria" @eliminado="alEliminar" />
  </PanelFormulario>
</template>
