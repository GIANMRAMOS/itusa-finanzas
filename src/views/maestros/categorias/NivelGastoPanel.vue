<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import Campo from '@/components/form/Campo.vue'
import PanelFormulario from '@/components/form/PanelFormulario.vue'
import { usePermisos } from '@/composables/usePermisos'
import { normalizar } from '@/dominio/texto'
import { traducirError } from '@/dominio/errores'
import { OPCIONES_ESTADO } from '@/dominio/estadoActivo'
import { conResumen, type Hallazgo } from '@/dominio/validacion'
import { useAvisosStore } from '@/stores/avisos'
import { useCategoriasStore } from '@/stores/maestros/categorias'

const props = defineProps<{ tipo: 'categoria' | 'subcategoria'; codigo: string }>()

const router = useRouter()
const store = useCategoriasStore()
const avisos = useAvisosStore()
const { puede } = usePermisos()

const esCategoria = computed(() => props.tipo === 'categoria')
const etiqueta = computed(() => (esCategoria.value ? 'categoría' : 'subcategoría'))
const soloLectura = computed(() => !puede('maestros.editar'))
const niveles = computed(() => (esCategoria.value ? store.categoriasGasto : store.subcategoriasGasto))
const original = computed(() => niveles.value.find((n) => n.codigo === props.codigo))
/** Combinaciones que se ven afectadas por renombrar o desactivar este nivel. */
const combinaciones = computed(() =>
  store.filas.filter((f) => (esCategoria.value ? f.categoria_codigo : f.subcategoria_codigo) === props.codigo).length,
)

const form = reactive({ nombre: '', estado: 'activo' })
const guardando = ref(false)
const errorServidor = ref<string | null>(null)
let poblado = false

function poblarSiHaceFalta(): void {
  if (poblado || !original.value) return
  form.nombre = original.value.nombre
  form.estado = original.value.activo ? 'activo' : 'inactivo'
  poblado = true
}

const hallazgos = computed(() => {
  const sueltos: Hallazgo[] = []
  const nombre = form.nombre.trim()
  if (nombre.length < 2) sueltos.push({ tipo: 'err', texto: `Indica el nombre de la ${etiqueta.value}.` })
  else if (niveles.value.some((n) => n.codigo !== props.codigo && normalizar(n.nombre) === normalizar(nombre))) {
    sueltos.push({ tipo: 'err', texto: `Ya existe otra ${etiqueta.value} llamada «${nombre}».` })
  }
  const cambia = original.value && (nombre !== original.value.nombre || (form.estado === 'activo') !== original.value.activo)
  if (cambia && combinaciones.value > 0) {
    sueltos.push({
      tipo: 'warn',
      texto: `El cambio alcanza a ${combinaciones.value} combinaciones de categoría y subcategoría.`,
    })
  }
  return conResumen(sueltos)
})

function cerrar(): void {
  void router.push({ name: 'categorias' })
}

async function guardar(): Promise<void> {
  guardando.value = true
  errorServidor.value = null
  try {
    await store.guardarNivel(esCategoria.value ? 'gasto_categorias' : 'gasto_subcategorias', props.codigo, {
      nombre: form.nombre.trim(),
      activo: form.estado === 'activo',
    })
    avisos.mostrar(`${esCategoria.value ? 'Categoría' : 'Subcategoría'} ${props.codigo} guardada.`)
    cerrar()
  } catch (e) {
    errorServidor.value = traducirError(e)
  } finally {
    guardando.value = false
  }
}

watch(() => niveles.value, poblarSiHaceFalta)
onMounted(async () => {
  try {
    await Promise.all([store.cargar(), store.cargarNiveles()])
  } catch (e) {
    errorServidor.value = traducirError(e)
  }
  poblarSiHaceFalta()
})
</script>

<template>
  <PanelFormulario
    :titulo="`${esCategoria ? 'Categoría' : 'Subcategoría'} ${codigo}`"
    kicker="Categorías de gasto"
    :hallazgos="hallazgos"
    :solo-lectura="soloLectura"
    :guardando="guardando"
    :error-servidor="errorServidor"
    @guardar="guardar"
    @cerrar="cerrar"
  >
    <Campo id="nivel-codigo" :model-value="codigo" etiqueta="Código" tipo="lectura" />
    <Campo id="nivel-nombre" v-model="form.nombre" etiqueta="Nombre" requerido ancho2 :deshabilitado="soloLectura" />
    <Campo id="nivel-estado" v-model="form.estado" etiqueta="Estado" tipo="select" :opciones="OPCIONES_ESTADO" :deshabilitado="soloLectura" />
    <Campo id="nivel-combinaciones" :model-value="String(combinaciones)" etiqueta="Combinaciones" tipo="lectura" />
  </PanelFormulario>
</template>
