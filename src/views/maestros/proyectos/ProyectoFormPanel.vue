<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import Campo from '@/components/form/Campo.vue'
import PanelFormulario from '@/components/form/PanelFormulario.vue'
import { usePermisos } from '@/composables/usePermisos'
import { ESTADO_PROYECTO } from '@/dominio/catalogos'
import { opcionesCliente } from '@/dominio/contrato'
import { parsearNumero } from '@/dominio/dinero'
import { traducirError } from '@/dominio/errores'
import { formProyectoVacio, textoMargenPresupuestado, validarProyecto } from '@/dominio/proyecto'
import { conResumen } from '@/dominio/validacion'
import { useAvisosStore } from '@/stores/avisos'
import { useClientesStore } from '@/stores/maestros/clientes'
import { useProyectosStore } from '@/stores/maestros/proyectos'

const props = defineProps<{ id?: string }>()

const router = useRouter()
const store = useProyectosStore()
const clientes = useClientesStore()
const avisos = useAvisosStore()
const { puede } = usePermisos()

const idActual = computed(() => (props.id ? Number(props.id) : null))
const esEdicion = computed(() => idActual.value !== null)
const soloLectura = computed(() => !puede('referencias.editar'))
const proyectoActual = computed(() => store.filas.find((p) => p.id === idActual.value))
const form = reactive(formProyectoVacio())
const guardando = ref(false)
const errorServidor = ref<string | null>(null)
let poblado = false

const opcionesDeCliente = computed(() => opcionesCliente(clientes.filas, form.clienteId))
// El orden del select es el del prototipo: En curso, Cerrado, Suspendido.
const opcionesDeEstado = Object.entries(ESTADO_PROYECTO).map(([valor, texto]) => ({ valor, texto }))

function poblarSiHaceFalta(): void {
  if (poblado || idActual.value === null) return
  const proyecto = proyectoActual.value
  if (!proyecto) return
  Object.assign(form, {
    clienteId: String(proyecto.cliente_id),
    nombre: proyecto.nombre,
    inicio: proyecto.inicio,
    fin: proyecto.fin ?? '',
    venta: proyecto.venta_presup === null ? '' : String(proyecto.venta_presup),
    costo: proyecto.costo_presup === null ? '' : String(proyecto.costo_presup),
    estado: proyecto.estado,
  })
  poblado = true
}

const hallazgos = computed(() =>
  conResumen(
    validarProyecto(form, {
      migrado: proyectoActual.value?.migrado ?? false,
      pendientes: proyectoActual.value?.pendientes ?? 0,
      idActual: idActual.value,
    }),
  ),
)

const margenTexto = computed(() => textoMargenPresupuestado(form.venta, form.costo))

function cerrar(): void {
  void router.push({ name: 'proyectos' })
}

/** Venta o costo vacío o menor o igual a cero se guardan como null (sin presupuesto). */
function montoPresupuestado(texto: string): number | null {
  const valor = parsearNumero(texto)
  return valor > 0 ? valor : null
}

async function guardar(): Promise<void> {
  guardando.value = true
  errorServidor.value = null
  try {
    await store.guardar(idActual.value, {
      cliente_id: Number(form.clienteId),
      nombre: form.nombre.trim(),
      inicio: form.inicio,
      fin: form.fin || null,
      venta_presup: montoPresupuestado(form.venta),
      costo_presup: montoPresupuestado(form.costo),
      estado: form.estado,
    })
    avisos.mostrar('Proyecto guardado.')
    cerrar()
  } catch (e) {
    errorServidor.value = traducirError(e)
  } finally {
    guardando.value = false
  }
}

watch(() => store.filas, poblarSiHaceFalta)
onMounted(async () => {
  await Promise.all([store.cargar(), store.cargarApoyo()])
  poblarSiHaceFalta()
})
</script>

<template>
  <PanelFormulario
    :titulo="esEdicion ? `Editar ${proyectoActual?.codigo ?? ''}`.trim() : 'Nuevo proyecto'"
    kicker="Proyectos"
    :hallazgos="hallazgos"
    :solo-lectura="soloLectura"
    :guardando="guardando"
    :error-servidor="errorServidor"
    @guardar="guardar"
    @cerrar="cerrar"
  >
    <Campo
      id="pry-cliente"
      v-model="form.clienteId"
      etiqueta="Cliente"
      tipo="select"
      :opciones="opcionesDeCliente"
      requerido
      ancho2
      :deshabilitado="soloLectura"
    />
    <Campo id="pry-nombre" v-model="form.nombre" etiqueta="Nombre" requerido ancho2 :deshabilitado="soloLectura" />
    <Campo id="pry-inicio" v-model="form.inicio" etiqueta="Inicio" tipo="fecha" requerido :deshabilitado="soloLectura" />
    <Campo id="pry-fin" v-model="form.fin" etiqueta="Fin" tipo="fecha" :deshabilitado="soloLectura" />
    <Campo
      id="pry-venta"
      v-model="form.venta"
      etiqueta="Venta presupuestada"
      tipo="numero"
      requerido
      :deshabilitado="soloLectura"
    />
    <Campo id="pry-costo" v-model="form.costo" etiqueta="Costo presupuestado" tipo="numero" :deshabilitado="soloLectura" />
    <Campo
      id="pry-estado"
      v-model="form.estado"
      etiqueta="Estado"
      tipo="select"
      :opciones="opcionesDeEstado"
      :deshabilitado="soloLectura"
    />
    <Campo id="pry-margen" :model-value="margenTexto" etiqueta="Margen presupuestado" tipo="lectura" />
  </PanelFormulario>
</template>
