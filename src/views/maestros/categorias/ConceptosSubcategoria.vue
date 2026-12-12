<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Campo from '@/components/form/Campo.vue'
import EtiquetaEstado from '@/components/datos/EtiquetaEstado.vue'
import { siguienteCodigo, validarConcepto } from '@/dominio/categoria'
import { traducirError } from '@/dominio/errores'
import { textoEstado } from '@/dominio/estadoActivo'
import { useAvisosStore } from '@/stores/avisos'
import { useCategoriasStore } from '@/stores/maestros/categorias'

const props = defineProps<{ categoriaGastoId: number; soloLectura: boolean }>()

const store = useCategoriasStore()
const avisos = useAvisosStore()

const existente = ref('')
const nuevoCodigo = ref('')
const nuevoNombre = ref('')
const trabajando = ref(false)
const error = ref<string | null>(null)

const propios = computed(() =>
  store.conceptosCombinaciones
    .filter((c) => c.categoria_gasto_id === props.categoriaGastoId)
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
)
/** Conceptos activos del maestro que esta combinación todavía no tiene. */
const opcionesExistentes = computed(() => [
  { valor: '', texto: 'Elige un concepto existente' },
  ...store.conceptosGasto
    .filter((c) => c.activo && !propios.value.some((p) => p.concepto_codigo === c.codigo))
    .map((c) => ({ valor: c.codigo, texto: `${c.nombre} · ${c.codigo}` })),
])
const hallazgosNuevo = computed(() =>
  nuevoNombre.value.trim() ? validarConcepto(nuevoCodigo.value, nuevoNombre.value, store.conceptosGasto) : [],
)

/** Ejecuta una acción sobre los conceptos mostrando el error traducido si falla. */
async function ejecutar(accion: () => Promise<void>, aviso: string): Promise<void> {
  trabajando.value = true
  error.value = null
  try {
    await accion()
    avisos.mostrar(aviso)
  } catch (e) {
    error.value = traducirError(e)
  } finally {
    trabajando.value = false
  }
}

async function agregarExistente(): Promise<void> {
  if (!existente.value) return
  const codigo = existente.value
  await ejecutar(() => store.agregarConceptoACombinacion(props.categoriaGastoId, codigo), 'Concepto agregado.')
  existente.value = ''
}

async function crearYAgregar(): Promise<void> {
  if (hallazgosNuevo.value.length > 0 || !nuevoNombre.value.trim()) return
  const codigo = nuevoCodigo.value.trim()
  const nombre = nuevoNombre.value.trim()
  await ejecutar(async () => {
    await store.crearNivel('gasto_conceptos', codigo, nombre)
    await store.agregarConceptoACombinacion(props.categoriaGastoId, codigo)
  }, 'Concepto creado y agregado.')
  if (!error.value) {
    nuevoCodigo.value = siguienteCodigo('C', store.conceptosGasto.map((c) => c.codigo))
    nuevoNombre.value = ''
  }
}

/** El concepto nuevo propone el siguiente código libre (el usuario puede cambiarlo). */
watch(
  () => store.conceptosGasto,
  (conceptos) => {
    if (!nuevoCodigo.value) nuevoCodigo.value = siguienteCodigo('C', conceptos.map((c) => c.codigo))
  },
  { immediate: true },
)
</script>

<template>
  <section class="app-sec" aria-labelledby="conceptos-titulo">
    <h3 id="conceptos-titulo" class="itu-section-title">Conceptos (nivel 3)</h3>
    <p v-if="propios.length === 0" class="itu-note"><span>Esta subcategoría no tiene conceptos.</span></p>
    <ul v-else class="app-lista-conceptos">
      <li v-for="c in propios" :key="c.concepto_codigo">
        <span>{{ c.nombre }} · {{ c.concepto_codigo }}</span>
        <EtiquetaEstado :texto="textoEstado(c.activo)" />
        <template v-if="!soloLectura">
          <button
            type="button"
            class="itu-btn itu-btn--secondary itu-btn--s"
            :disabled="trabajando"
            @click="ejecutar(() => store.cambiarEstadoDeConcepto(categoriaGastoId, c.concepto_codigo, !c.activo), 'Concepto actualizado.')"
          >
            {{ c.activo ? 'Desactivar' : 'Activar' }}
          </button>
          <button
            type="button"
            class="itu-btn itu-btn--secondary itu-btn--s"
            :disabled="trabajando"
            @click="ejecutar(() => store.quitarConceptoDeCombinacion(categoriaGastoId, c.concepto_codigo), 'Concepto quitado.')"
          >
            Quitar
          </button>
        </template>
      </li>
    </ul>
    <div v-if="error" class="itu-note itu-note--error" role="alert">
      <div>{{ error }}</div>
    </div>
    <template v-if="!soloLectura">
      <Campo id="cat-concepto-existente" v-model="existente" etiqueta="Agregar un concepto existente" tipo="select" :opciones="opcionesExistentes" />
      <button type="button" class="itu-btn itu-btn--secondary itu-btn--s" :disabled="trabajando || !existente" @click="agregarExistente">
        Agregar concepto
      </button>
      <Campo id="cat-concepto-codigo" v-model="nuevoCodigo" etiqueta="Código del concepto nuevo" ayuda="Por ejemplo C248" />
      <Campo id="cat-concepto-nombre" v-model="nuevoNombre" etiqueta="Nombre del concepto nuevo" />
      <p v-for="h in hallazgosNuevo" :key="h.texto" class="itu-field__help">{{ h.texto }}</p>
      <button
        type="button"
        class="itu-btn itu-btn--secondary itu-btn--s"
        :disabled="trabajando || !nuevoNombre.trim() || hallazgosNuevo.length > 0"
        @click="crearYAgregar"
      >
        Crear y agregar concepto
      </button>
    </template>
  </section>
</template>
