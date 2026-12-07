<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { OpcionCampo } from '@/components/datos/tipos'
import PanelValidacion from '@/components/feedback/PanelValidacion.vue'
import Campo from '@/components/form/Campo.vue'
import LineasFactura from '@/components/form/LineasFactura.vue'
import PanelLateral from '@/components/layout/PanelLateral.vue'
import { ESTADO_CONTRATO, ESTADO_PROYECTO } from '@/dominio/catalogos'
import { formatoMoneda } from '@/dominio/dinero'
import { traducirError } from '@/dominio/errores'
import {
  formFacturaVacio,
  puedeEmitir,
  segmentoDeReferencia,
  situacionDetalle,
  textoAyudaEmitir,
  textoSegmento,
  validarFactura,
  type FormFactura,
} from '@/dominio/factura'
import { listarLineas, type DatosFacturaRpc, type LineaFacturaRpc } from '@/servicios/facturas'
import { useAvisosStore } from '@/stores/avisos'
import { useFacturacionStore } from '@/stores/facturacion'
import { useClientesStore } from '@/stores/maestros/clientes'
import { useContratosStore } from '@/stores/maestros/contratos'
import { useParametrosStore } from '@/stores/maestros/parametros'
import { useProyectosStore } from '@/stores/maestros/proyectos'
import { useServiciosStore } from '@/stores/maestros/servicios'

/** `num` solo llega al editar un borrador (/facturacion/:num/editar). */
const props = defineProps<{ num?: string }>()

const router = useRouter()
const route = useRoute()
const store = useFacturacionStore()
const clientes = useClientesStore()
const contratos = useContratosStore()
const proyectos = useProyectosStore()
const servicios = useServiciosStore()
const parametros = useParametrosStore()
const avisos = useAvisosStore()

const form = reactive<FormFactura>(formFacturaVacio(''))
const listo = ref(false)
const confirmado = ref(false)
const guardando = ref(false)
const errorServidor = ref<string | null>(null)

const esEdicion = computed(() => props.num !== undefined)
const filaEdicion = computed(() => (esEdicion.value ? store.filas.find((f) => f.num === Number(props.num)) : undefined))
const idEdicion = computed(() => filaEdicion.value?.id ?? null)

/** Mensaje cuando la factura que se quiere editar no existe o ya no es un borrador editable. */
const motivoBloqueo = computed<string | null>(() => {
  if (!esEdicion.value || !listo.value) return null
  if (!filaEdicion.value) return 'La factura ya no existe'
  return situacionDetalle(filaEdicion.value).acciones.includes('editar') ? null : 'Esta factura ya no se puede editar'
})

const resultado = computed(() => {
  const contexto = store.contextoValidacion(idEdicion.value)
  return listo.value && contexto ? validarFactura(form, contexto) : null
})
const hallazgos = computed(() => resultado.value?.hallazgos ?? [])
const errores = computed(() => resultado.value?.errores ?? 0)
const advertencias = computed(() => resultado.value?.advertencias ?? 0)
const textosAdvertencia = computed(() => hallazgos.value.filter((h) => h.tipo === 'warn').map((h) => h.texto))

// Si cambian las advertencias, la confirmación anterior ya no vale.
watch(
  () => textosAdvertencia.value.join('|'),
  () => {
    confirmado.value = false
  },
)

const emitirHabilitado = computed(
  () => resultado.value !== null && puedeEmitir(hallazgos.value, confirmado.value) && !guardando.value,
)
const borradorHabilitado = computed(() => resultado.value?.borradorValido === true && !guardando.value)
const textoAyuda = computed(() => (resultado.value ? textoAyudaEmitir(errores.value, advertencias.value, confirmado.value) : null))

const segmento = computed(() => textoSegmento(segmentoDeReferencia(form.referencia)))
const resumenLineas = computed(() => `${form.lineas.length} líneas · ${segmento.value}`)

const opcionesCliente = computed<OpcionCampo[]>(() => {
  const vigentes = clientes.filas
    .filter((c) => c.estado === 'activo' && c.unificado_en === null)
    .sort((a, b) => a.nombre.localeCompare(b.nombre))
    .map((c) => ({ valor: String(c.id), texto: c.nombre }))
  const actual = clientes.filas.find((c) => String(c.id) === form.clienteId)
  if (actual && !vigentes.some((o) => o.valor === form.clienteId)) {
    vigentes.unshift({ valor: String(actual.id), texto: `${actual.nombre} (${actual.unificado_en ? 'unificado' : 'inactivo'})` })
  }
  return [{ valor: '', texto: 'Elige un cliente' }, ...vigentes]
})

const opcionesReferencia = computed<OpcionCampo[]>(() => {
  const cliente = Number(form.clienteId)
  const opciones: OpcionCampo[] = [
    { valor: '', texto: 'Sin referencia (servicio a demanda)' },
    ...contratos.filas
      .filter((k) => k.cliente_id === cliente)
      .map((k) => ({ valor: k.codigo, texto: `${k.codigo} · ${k.servicio_nombre} · ${ESTADO_CONTRATO[k.estado] ?? k.estado}` })),
    ...proyectos.filas
      .filter((p) => p.cliente_id === cliente && (p.estado !== 'cerrado' || p.codigo === form.referencia))
      .map((p) => ({ valor: p.codigo, texto: `${p.codigo} · ${p.nombre} · ${ESTADO_PROYECTO[p.estado] ?? p.estado}` })),
  ]
  if (form.referencia && !opciones.some((o) => o.valor === form.referencia)) {
    opciones.push({ valor: form.referencia, texto: `${form.referencia} · de otro cliente` })
  }
  return opciones
})

/** Al cambiar de cliente, la referencia anterior ya no aplica. */
function cambiarCliente(clienteId: string): void {
  form.clienteId = clienteId
  form.referencia = ''
}

const primero = (valor: unknown): string => (typeof valor === 'string' ? valor : '')

/** Formulario nuevo: número sugerido, hoy del servidor y, si viene de un proyecto, su cliente y referencia. */
function poblarNueva(): void {
  Object.assign(form, formFacturaVacio(parametros.hoy ?? '', String(store.numeroSugerido)))
  const proyecto = proyectos.filas.find((p) => String(p.id) === primero(route.query.proyecto))
  if (proyecto) {
    form.clienteId = String(proyecto.cliente_id)
    form.referencia = proyecto.codigo
  } else {
    form.clienteId = primero(route.query.cliente)
  }
}

/** Edición: el formulario se llena con la fila y sus líneas guardadas (los campos nulos quedan vacíos). */
async function poblarEdicion(): Promise<void> {
  const fila = filaEdicion.value
  if (!fila) return
  const lineas = await listarLineas(fila.id)
  Object.assign(form, {
    num: String(fila.num),
    fecha: fila.fecha,
    clienteId: String(fila.cliente_id),
    referencia: fila.referencia ?? '',
    desde: fila.desde ?? '',
    hasta: fila.hasta ?? '',
    lineas: lineas.map((l) => ({
      servicio: l.servicio_codigo ?? '',
      descripcion: l.descripcion,
      cantidad: l.cantidad === null ? '' : String(l.cantidad),
      precio: l.precio === null ? '' : String(l.precio),
    })),
  })
}

function cerrar(): void {
  void router.push({ name: 'facturacion' })
}

function armarDatos(): DatosFacturaRpc {
  const referencia = form.referencia
  const contrato = referencia.startsWith('CTR') ? contratos.filas.find((k) => k.codigo === referencia) : undefined
  const proyecto = referencia.startsWith('PRY') ? proyectos.filas.find((p) => p.codigo === referencia) : undefined
  return {
    num: form.num,
    fecha: form.fecha,
    cliente_id: form.clienteId ? Number(form.clienteId) : null,
    contrato_id: contrato?.id ?? null,
    proyecto_id: proyecto?.id ?? null,
    desde: form.desde,
    hasta: form.hasta,
  }
}

function armarLineas(): LineaFacturaRpc[] {
  return form.lineas.map((l) => ({
    servicio_codigo: l.servicio,
    descripcion: l.descripcion,
    cantidad: l.cantidad,
    precio: l.precio,
  }))
}

async function guardar(emitir: boolean): Promise<void> {
  guardando.value = true
  errorServidor.value = null
  try {
    const revisadas = confirmado.value ? textosAdvertencia.value : []
    const numero = form.num.trim()
    if (emitir) {
      await store.emitir(idEdicion.value, armarDatos(), armarLineas(), revisadas)
      avisos.mostrar(`Factura ${numero} emitida.`)
    } else {
      await store.guardarBorrador(idEdicion.value, armarDatos(), armarLineas(), revisadas)
      avisos.mostrar(`Borrador ${numero} guardado: no cuenta hasta emitirse.`)
    }
    cerrar()
  } catch (e) {
    errorServidor.value = traducirError(e)
  } finally {
    guardando.value = false
  }
}

onMounted(async () => {
  // La lista se recarga para que el aviso de posible duplicado use datos al día.
  await Promise.all([store.cargar(true), store.cargarApoyo()])
  try {
    if (esEdicion.value) await poblarEdicion()
    else poblarNueva()
  } catch (e) {
    errorServidor.value = traducirError(e)
  }
  listo.value = true
})
</script>

<template>
  <PanelLateral v-if="motivoBloqueo" kicker="Facturación" titulo="Editar factura" @cerrar="cerrar">
    <div class="app-empty">
      <b>{{ motivoBloqueo }}</b>
      <span>Vuelve al listado y revisa su estado.</span>
    </div>
  </PanelLateral>
  <PanelLateral
    v-else
    kicker="Facturación"
    :titulo="esEdicion ? `Editar y emitir ${num}` : 'Nueva factura'"
    dos-columnas
    @cerrar="cerrar"
  >
    <div v-if="esEdicion" class="itu-note" role="status">
      <div>Editando el borrador {{ num }}.</div>
    </div>
    <section class="itu-card itu-card--bordered app-sec w12">
      <div class="app-sec-head"><div><h2 class="itu-section-title">Datos de la factura</h2></div></div>
      <div class="app-form">
        <Campo id="fac-num" v-model="form.num" etiqueta="N° de factura" requerido ayuda="Sugerido: el máximo + 1" />
        <Campo id="fac-fecha" v-model="form.fecha" etiqueta="Fecha" tipo="fecha" requerido ayuda="Debe caer en un mes abierto" />
        <Campo
          id="fac-cliente"
          :model-value="form.clienteId"
          etiqueta="Cliente"
          tipo="select"
          :opciones="opcionesCliente"
          requerido
          ancho2
          ayuda="Solo clientes activos y no unificados"
          @update:model-value="cambiarCliente"
        />
        <Campo
          id="fac-ref"
          v-model="form.referencia"
          etiqueta="Contrato o proyecto"
          tipo="select"
          :opciones="opcionesReferencia"
          ancho2
        />
        <Campo id="fac-segmento" :model-value="segmento" etiqueta="Segmento" tipo="lectura" ayuda="Se deduce de la referencia" />
        <Campo id="fac-origen" model-value="Sistema" etiqueta="Origen" tipo="lectura" />
        <Campo id="fac-desde" v-model="form.desde" etiqueta="Periodo de servicio desde" tipo="fecha" />
        <Campo id="fac-hasta" v-model="form.hasta" etiqueta="Periodo de servicio hasta" tipo="fecha" />
      </div>
    </section>
    <section class="itu-card itu-card--bordered app-sec w12">
      <div class="app-sec-head"><div><h2 class="itu-section-title">Líneas</h2></div></div>
      <LineasFactura v-model="form.lineas" :servicios="servicios.filas" />
    </section>

    <template #lateral>
      <section class="itu-card itu-card--bordered app-sec sticky">
        <div class="app-big">
          <span class="lbl">total de la factura</span>
          <span class="itu-kpi__value">{{ formatoMoneda(resultado?.total ?? 0) }}</span>
          <span class="note">{{ resumenLineas }}</span>
        </div>
        <PanelValidacion v-model:confirmado="confirmado" :hallazgos="hallazgos" />
        <div v-if="errorServidor" class="itu-note itu-note--error" role="alert">
          <div>{{ errorServidor }}</div>
        </div>
        <div class="app-acts">
          <button type="button" class="itu-btn" :disabled="!emitirHabilitado" @click="guardar(true)">Emitir factura</button>
          <button type="button" class="itu-btn itu-btn--secondary" :disabled="!borradorHabilitado" @click="guardar(false)">
            Guardar borrador
          </button>
        </div>
        <p v-if="textoAyuda" class="app-txt mut">{{ textoAyuda }}</p>
      </section>
    </template>
  </PanelLateral>
</template>
