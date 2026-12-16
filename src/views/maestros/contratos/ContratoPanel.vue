<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import Campo from '@/components/form/Campo.vue'
import PanelFormulario from '@/components/form/PanelFormulario.vue'
import ZonaEliminar from '@/components/form/ZonaEliminar.vue'
import EgresosDelOrigen from '@/views/egresos/EgresosDelOrigen.vue'
import FacturasDelOrigen from '@/views/facturacion/FacturasDelOrigen.vue'
import { usePermisos } from '@/composables/usePermisos'
import {
  etiquetaEstadoContrato,
  formContratoVacio,
  NOTA_CONTRATO_MIGRADO,
  opcionesCliente,
  textoValorAnual,
  validarContrato,
} from '@/dominio/contrato'
import { parsearNumero } from '@/dominio/dinero'
import { traducirError } from '@/dominio/errores'
import { serviciosOfrecibles } from '@/dominio/servicio'
import { conResumen } from '@/dominio/validacion'
import { useAvisosStore } from '@/stores/avisos'
import { useClientesStore } from '@/stores/maestros/clientes'
import { useContratosStore } from '@/stores/maestros/contratos'
import { useParametrosStore } from '@/stores/maestros/parametros'
import { useServiciosStore } from '@/stores/maestros/servicios'

const props = defineProps<{ id?: string }>()

const router = useRouter()
const store = useContratosStore()
const clientes = useClientesStore()
const servicios = useServiciosStore()
const parametros = useParametrosStore()
const avisos = useAvisosStore()
const { puede } = usePermisos()

const idActual = computed(() => (props.id ? Number(props.id) : null))
const esEdicion = computed(() => idActual.value !== null)
const soloLectura = computed(() => !puede('referencias.editar'))
const contratoActual = computed(() => store.filas.find((k) => k.id === idActual.value))
const form = reactive(formContratoVacio())
const guardando = ref(false)
const errorServidor = ref<string | null>(null)
let poblado = false

const opcionesDeCliente = computed(() => opcionesCliente(clientes.filas, form.clienteId))
const opcionesDeServicio = computed(() => [
  { valor: '', texto: 'Elige un servicio' },
  ...serviciosOfrecibles(servicios.filas, [form.servicio]).map((s) => ({
    valor: s.codigo,
    texto: `${s.codigo} · ${s.nombre}${s.activo ? '' : ' (inactivo)'}`,
  })),
])

function poblarSiHaceFalta(): void {
  if (poblado || idActual.value === null) return
  const contrato = contratoActual.value
  if (!contrato) return
  Object.assign(form, {
    clienteId: String(contrato.cliente_id),
    servicio: contrato.servicio_codigo,
    inicio: contrato.inicio,
    fin: contrato.fin ?? '',
    fee: String(contrato.fee),
    horas: contrato.horas_referenciales === null ? '' : String(contrato.horas_referenciales),
    notas: contrato.notas ?? '',
  })
  poblado = true
}

const hallazgos = computed(() =>
  conResumen(
    validarContrato(form, {
      clientesActivos: opcionesDeCliente.value.filter((o) => o.valor).map((o) => Number(o.valor)),
      codigosServicio: servicios.filas.map((s) => s.codigo),
      contratosDelCliente: store.filas
        .filter((k) => k.id !== idActual.value && String(k.cliente_id) === form.clienteId)
        .map((k) => ({ codigo: k.codigo, inicio: k.inicio, fin: k.fin })),
      migrado: contratoActual.value?.migrado ?? false,
    }),
  ),
)

const estadoCalculado = computed(() =>
  etiquetaEstadoContrato(form.fin, parametros.hoy, parametros.valores?.alerta_dias ?? null),
)

/** Tras eliminar, se recarga el listado de contratos y se vuelve a él. */
async function alEliminar(): Promise<void> {
  await store.cargar(true)
  cerrar()
}

function cerrar(): void {
  void router.push({ name: 'contratos' })
}

/** Número del formulario o null si está vacío. */
function numeroOpcional(texto: string): number | null {
  return texto.trim() === '' ? null : parsearNumero(texto)
}

async function guardar(): Promise<void> {
  guardando.value = true
  errorServidor.value = null
  try {
    await store.guardar(idActual.value, {
      cliente_id: Number(form.clienteId),
      servicio_codigo: form.servicio,
      inicio: form.inicio,
      fin: form.fin || null,
      fee: parsearNumero(form.fee),
      horas_referenciales: numeroOpcional(form.horas),
      notas: form.notas.trim() || null,
    })
    avisos.mostrar('Contrato guardado.')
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
    :titulo="esEdicion ? `Contrato ${contratoActual?.codigo ?? ''}`.trim() : 'Nuevo contrato'"
    kicker="Contratos"
    :hallazgos="hallazgos"
    :solo-lectura="soloLectura"
    :guardando="guardando"
    :error-servidor="errorServidor"
    @guardar="guardar"
    @cerrar="cerrar"
  >
    <div v-if="esEdicion && contratoActual" class="app-acts s2">
      <RouterLink
        v-if="puede('egreso.registrar')"
        :to="{ name: 'egresos-nuevo', query: { contrato: contratoActual.codigo } }"
        class="itu-btn itu-btn--secondary"
      >
        Registrar egreso
      </RouterLink>
      <RouterLink
        v-if="puede('factura.asignar')"
        :to="{ name: 'contratos-facturacion', params: { id: contratoActual.id } }"
        class="itu-btn itu-btn--secondary"
      >
        Facturación
      </RouterLink>
    </div>
    <div v-if="contratoActual?.migrado" class="itu-note s2" role="note">
      <div>{{ NOTA_CONTRATO_MIGRADO }}</div>
    </div>
    <Campo
      id="ctr-cliente"
      v-model="form.clienteId"
      etiqueta="Cliente"
      tipo="select"
      :opciones="opcionesDeCliente"
      requerido
      ancho2
      :deshabilitado="soloLectura"
    />
    <Campo
      id="ctr-servicio"
      v-model="form.servicio"
      etiqueta="Servicio base"
      tipo="select"
      :opciones="opcionesDeServicio"
      requerido
      ancho2
      :deshabilitado="soloLectura"
    />
    <Campo id="ctr-inicio" v-model="form.inicio" etiqueta="Inicio" tipo="fecha" requerido :deshabilitado="soloLectura" />
    <Campo id="ctr-fin" v-model="form.fin" etiqueta="Fin" tipo="fecha" :deshabilitado="soloLectura" />
    <Campo
      id="ctr-fee"
      v-model="form.fee"
      etiqueta="Fee mensual"
      tipo="numero"
      requerido
      :ayuda="textoValorAnual(form.fee)"
      :deshabilitado="soloLectura"
    />
    <Campo id="ctr-horas" v-model="form.horas" etiqueta="Horas referenciales al mes (informativo)" tipo="numero" :deshabilitado="soloLectura" />
    <Campo id="ctr-estado" :model-value="estadoCalculado" etiqueta="Estado" tipo="lectura" />
    <Campo id="ctr-notas" v-model="form.notas" etiqueta="Notas" tipo="area" ancho2 :deshabilitado="soloLectura" />
    <FacturasDelOrigen v-if="esEdicion && idActual !== null" tipo="contrato" :id="idActual" />
    <EgresosDelOrigen v-if="esEdicion && idActual !== null" tipo="contrato" :id="idActual" />
    <ZonaEliminar v-if="esEdicion" tipo="contrato" :clave="idActual" :nombre="contratoActual?.codigo" @eliminado="alEliminar" />
  </PanelFormulario>
</template>
