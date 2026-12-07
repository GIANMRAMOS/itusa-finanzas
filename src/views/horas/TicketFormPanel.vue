<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import BarraConsumo from '@/components/datos/BarraConsumo.vue'
import type { OpcionCampo } from '@/components/datos/tipos'
import PanelValidacion from '@/components/feedback/PanelValidacion.vue'
import Campo from '@/components/form/Campo.vue'
import PanelLateral from '@/components/layout/PanelLateral.vue'
import { useBusquedaFactura } from '@/composables/useBusquedaFactura'
import { ESTADO_CONTRATO, ORIGEN_TICKET } from '@/dominio/catalogos'
import { formatoMoneda } from '@/dominio/dinero'
import { traducirError } from '@/dominio/errores'
import { rolDeTecnico } from '@/dominio/tecnico'
import { formatoHoras, formTicketVacio, origenDeReferencia, validarTicket, type FormTicket } from '@/dominio/ticket'
import { puedeGuardar } from '@/dominio/validacion'
import type { DatosTicketRpc } from '@/servicios/tickets'
import { useAvisosStore } from '@/stores/avisos'
import { useHorasStore } from '@/stores/horas'
import { useClientesStore } from '@/stores/maestros/clientes'
import { useContratosStore } from '@/stores/maestros/contratos'
import { useParametrosStore } from '@/stores/maestros/parametros'
import { useProyectosStore } from '@/stores/maestros/proyectos'
import { useServiciosStore } from '@/stores/maestros/servicios'
import { useTecnicosStore } from '@/stores/maestros/tecnicos'

const router = useRouter()
const store = useHorasStore()
const tecnicos = useTecnicosStore()
const clientes = useClientesStore()
const contratos = useContratosStore()
const proyectos = useProyectosStore()
const servicios = useServiciosStore()
const parametros = useParametrosStore()
const avisos = useAvisosStore()

const form = reactive<FormTicket>(formTicketVacio(''))
const listo = ref(false)
const confirmado = ref(false)
const guardando = ref(false)
const errorServidor = ref<string | null>(null)

const busqueda = useBusquedaFactura((numero) => store.buscarFactura(numero))

/** Solo se consulta la factura cuando lo escrito antes del guion es un número. */
function numeroDeFactura(linea: string): string {
  const numero = linea.split('-')[0]?.trim() ?? ''
  return /^\d{1,9}$/.test(numero) ? numero : ''
}

watch(() => form.lineaFactura, (linea) => busqueda.programar(numeroDeFactura(linea)), { immediate: true })

const resultado = computed(() => {
  const contexto = store.contextoValidacion(busqueda.resultado.value)
  return listo.value && contexto ? validarTicket(form, contexto) : null
})
const hallazgos = computed(() => resultado.value?.hallazgos ?? [])
const errores = computed(() => resultado.value?.errores ?? 0)
const advertencias = computed(() => resultado.value?.advertencias ?? 0)
const textosAdvertencia = computed(() => hallazgos.value.filter((h) => h.tipo === 'warn').map((h) => h.texto))
const calculo = computed(() => resultado.value?.calculo ?? null)
const bolsa = computed(() => resultado.value?.bolsa ?? null)

// Si cambian las advertencias, la confirmación anterior ya no vale.
watch(
  () => textosAdvertencia.value.join('|'),
  () => {
    confirmado.value = false
  },
)

const registrarHabilitado = computed(
  () => resultado.value !== null && puedeGuardar(hallazgos.value, confirmado.value) && !guardando.value,
)

const textoAyuda = computed<string | null>(() => {
  if (!resultado.value) return null
  if (errores.value > 0) return `Registrar está deshabilitado: corrige ${errores.value} ${errores.value === 1 ? 'error' : 'errores'}.`
  if (advertencias.value > 0 && !confirmado.value) return 'Marca «Revisé las advertencias…» para habilitar el registro.'
  return null
})

const origenTexto = computed(() => ORIGEN_TICKET[origenDeReferencia(form.referencia)] ?? '')

const opcionesTecnico = computed<OpcionCampo[]>(() => [
  { valor: '', texto: 'Elige un técnico' },
  ...tecnicos.filas
    .filter((t) => t.activo)
    .map((t) => ({ valor: String(t.id), texto: `${t.nombre} · ${rolDeTecnico(t.puesto, t.tipo)}` })),
])

const opcionesCliente = computed<OpcionCampo[]>(() => {
  const vigentes = clientes.filas
    .filter((c) => c.estado === 'activo' && c.unificado_en === null)
    .sort((a, b) => a.nombre.localeCompare(b.nombre))
    .map((c) => ({ valor: String(c.id), texto: c.nombre }))
  return [{ valor: '', texto: 'Elige un cliente' }, ...vigentes]
})

const opcionesReferencia = computed<OpcionCampo[]>(() => {
  const cliente = Number(form.clienteId)
  const opciones: OpcionCampo[] = [
    { valor: '', texto: 'Sin referencia (a demanda)' },
    ...contratos.filas
      .filter((k) => k.cliente_id === cliente)
      .map((k) => ({ valor: k.codigo, texto: `${k.codigo} · ${ESTADO_CONTRATO[k.estado] ?? k.estado}` })),
    ...proyectos.filas
      .filter((p) => p.cliente_id === cliente && p.estado === 'en_curso')
      .map((p) => ({ valor: p.codigo, texto: `${p.codigo} · ${p.nombre}` })),
  ]
  if (form.referencia && !opciones.some((o) => o.valor === form.referencia)) {
    opciones.push({ valor: form.referencia, texto: `${form.referencia} · de otro cliente` })
  }
  return opciones
})

const opcionesServicio = computed<OpcionCampo[]>(() => {
  const opciones: OpcionCampo[] = [
    { valor: '', texto: 'Elige un código de servicio' },
    ...servicios.filas.filter((s) => s.activo).map((s) => ({ valor: s.codigo, texto: `${s.codigo} · ${s.nombre}` })),
  ]
  if (form.servicio && !opciones.some((o) => o.valor === form.servicio)) {
    opciones.push({ valor: form.servicio, texto: `${form.servicio} (no existe)` })
  }
  return opciones
})

/** Al cambiar de cliente, la referencia anterior ya no aplica. */
function cambiarCliente(clienteId: string): void {
  form.clienteId = clienteId
  form.referencia = ''
}

const textoGrande = computed(() => `${formatoHoras(calculo.value?.horasCobrar ?? 0)} h`)
const notaCalculo = computed(() => {
  const c = calculo.value
  if (!c) return ''
  const costo = c.subcontratado ? 'vía egresos' : formatoMoneda(c.costo)
  return `${formatoMoneda(c.tarifa)}/h · valor ${formatoMoneda(c.valor)} · costo ${costo} · margen ${formatoMoneda(c.margen)}`
})

function cerrar(): void {
  void router.push({ name: 'horas' })
}

function armarDatos(): DatosTicketRpc {
  const referencia = form.referencia
  const contrato = referencia.startsWith('CTR') ? contratos.filas.find((k) => k.codigo === referencia) : undefined
  const proyecto = referencia.startsWith('PRY') ? proyectos.filas.find((p) => p.codigo === referencia) : undefined
  return {
    codigo: form.codigo,
    fecha: form.fecha,
    tecnico_id: form.tecnicoId ? Number(form.tecnicoId) : null,
    cliente_id: form.clienteId ? Number(form.clienteId) : null,
    contrato_id: contrato?.id ?? null,
    proyecto_id: proyecto?.id ?? null,
    servicio_codigo: form.servicio,
    horas: form.horas,
    ajuste: form.ajuste,
    descripcion: form.descripcion,
    linea_factura: form.lineaFactura,
  }
}

async function registrar(): Promise<void> {
  guardando.value = true
  errorServidor.value = null
  try {
    const horasCobrar = calculo.value?.horasCobrar ?? 0
    const revisadas = confirmado.value ? textosAdvertencia.value : []
    await store.registrar(armarDatos(), revisadas)
    avisos.mostrar(`Horas registradas: ${formatoHoras(horasCobrar)} h a cobrar.`)
    cerrar()
  } catch (e) {
    errorServidor.value = traducirError(e)
  } finally {
    guardando.value = false
  }
}

onMounted(async () => {
  // El registro se recarga para que el aviso de duplicado y el de jornada usen datos al día.
  await Promise.all([store.cargar(true), store.cargarApoyo()])
  Object.assign(form, formTicketVacio(parametros.hoy ?? ''))
  listo.value = true
})
</script>

<template>
  <PanelLateral kicker="Horas y tickets" titulo="Registrar horas" dos-columnas @cerrar="cerrar">
    <section class="itu-card itu-card--bordered app-sec w12">
      <div class="app-sec-head"><div><h2 class="itu-section-title">Ticket</h2></div></div>
      <div class="app-form">
        <Campo id="hor-codigo" v-model="form.codigo" etiqueta="Ticket" requerido />
        <Campo id="hor-fecha" v-model="form.fecha" etiqueta="Fecha" tipo="fecha" requerido ayuda="Debe caer en un mes abierto" />
        <Campo id="hor-origen" :model-value="origenTexto" etiqueta="Origen" tipo="lectura" ayuda="Se deduce de la referencia" />
        <Campo id="hor-tecnico" v-model="form.tecnicoId" etiqueta="Técnico" tipo="select" :opciones="opcionesTecnico" requerido />
        <Campo
          id="hor-cliente"
          :model-value="form.clienteId"
          etiqueta="Cliente"
          tipo="select"
          :opciones="opcionesCliente"
          requerido
          @update:model-value="cambiarCliente"
        />
        <Campo id="hor-referencia" v-model="form.referencia" etiqueta="Referencia" tipo="select" :opciones="opcionesReferencia" />
        <Campo id="hor-servicio" v-model="form.servicio" etiqueta="Código de servicio" tipo="select" :opciones="opcionesServicio" requerido />
        <Campo
          id="hor-linea"
          v-model="form.lineaFactura"
          etiqueta="ID de línea de factura (opcional)"
          placeholder="ej. 3883-1"
          :error="busqueda.error.value ?? undefined"
        />
        <Campo id="hor-horas" v-model="form.horas" etiqueta="Horas invertidas" requerido ayuda="Entre 0 y 12 h" />
        <Campo
          id="hor-ajuste"
          v-model="form.ajuste"
          etiqueta="Ajuste manual de horas a cobrar"
          ayuda="Vacío: se calcula con fracción y mínimo"
        />
        <Campo id="hor-descripcion" v-model="form.descripcion" etiqueta="Descripción" tipo="area" ancho2 />
      </div>
    </section>

    <template #lateral>
      <section class="itu-card itu-card--bordered app-sec sticky">
        <div class="app-big">
          <span class="lbl">a cobrar</span>
          <span class="itu-kpi__value">{{ textoGrande }}</span>
          <span class="note">{{ notaCalculo }}</span>
        </div>
        <BarraConsumo
          v-if="bolsa"
          :ancho-previo="bolsa.anchoPrevio"
          :ancho-nuevo="bolsa.anchoNuevo"
          :texto="bolsa.texto"
          :excedente="bolsa.excedente > 0"
        />
        <PanelValidacion v-model:confirmado="confirmado" :hallazgos="hallazgos" />
        <div v-if="errorServidor" class="itu-note itu-note--error" role="alert">
          <div>{{ errorServidor }}</div>
        </div>
        <div class="app-acts">
          <button type="button" class="itu-btn" :disabled="!registrarHabilitado" @click="registrar">Registrar horas</button>
          <button type="button" class="itu-btn itu-btn--secondary" @click="cerrar">Cancelar</button>
        </div>
        <p v-if="textoAyuda" class="app-txt mut">{{ textoAyuda }}</p>
      </section>
    </template>
  </PanelLateral>
</template>
