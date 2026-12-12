<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import EtiquetaEstado from '@/components/datos/EtiquetaEstado.vue'
import TablaDatos from '@/components/datos/TablaDatos.vue'
import TarjetasKpi from '@/components/datos/TarjetasKpi.vue'
import type { Columna, OpcionCampo } from '@/components/datos/tipos'
import Campo from '@/components/form/Campo.vue'
import PanelLateral from '@/components/layout/PanelLateral.vue'
import { usePermisos } from '@/composables/usePermisos'
import { ESTADO_CONTRATO, ESTADO_EGRESO, GRUPO, NATURALEZA } from '@/dominio/catalogos'
import { formatoMoneda } from '@/dominio/dinero'
import { situacionEgreso, textoValidacion, textoVinculo } from '@/dominio/egreso'
import { traducirError } from '@/dominio/errores'
import { segmentoCorto, textoOrigen } from '@/dominio/factura'
import { validarMotivo } from '@/dominio/validacion'
import { useAvisosStore } from '@/stores/avisos'
import { useEgresosStore } from '@/stores/egresos'
import { useClientesStore } from '@/stores/maestros/clientes'
import { useContratosStore } from '@/stores/maestros/contratos'
import { useProyectosStore } from '@/stores/maestros/proyectos'

const props = defineProps<{ id: string }>()

type Seccion = 'rechazar' | 'eliminar' | 'anular' | 'vincular' | 'quitar'

const router = useRouter()
const store = useEgresosStore()
const avisos = useAvisosStore()
const clientes = useClientesStore()
const contratos = useContratosStore()
const proyectos = useProyectosStore()
const { puede } = usePermisos()

const seccion = ref<Seccion | null>(null)
const motivo = ref('')
const clienteId = ref('')
const referencia = ref('')
const errorServidor = ref<string | null>(null)
const trabajando = ref(false)

const egreso = computed(() => store.filas.find((f) => f.id === Number(props.id)))
const noExiste = computed(() => !egreso.value && (store.estado === 'lista' || store.estado === 'error'))
const situacion = computed(() => (egreso.value ? situacionEgreso(egreso.value) : null))
const validacionMotivo = computed(() => validarMotivo(motivo.value))

const puedeAprobar = computed(() => puede('egreso.aprobar') && !!situacion.value?.acciones.includes('aprobar'))
const puedeRechazar = computed(() => puede('egreso.aprobar') && !!situacion.value?.acciones.includes('rechazar'))
const puedeEliminar = computed(() => puede('egreso.eliminar') && !!situacion.value?.acciones.includes('eliminar'))
const puedeAnular = computed(() => puede('egreso.anular') && !!situacion.value?.acciones.includes('anular'))
const puedeVincular = computed(() => puede('egreso.vincular') && !!situacion.value?.acciones.includes('vincular'))
const puedeQuitar = computed(() => puede('egreso.vincular') && !!situacion.value?.acciones.includes('quitar_vinculo'))
const hayAcciones = computed(
  () => puedeAprobar.value || puedeRechazar.value || puedeEliminar.value || puedeAnular.value || puedeVincular.value || puedeQuitar.value,
)

const kpis = computed(() => {
  const f = egreso.value
  if (!f) return []
  return [
    { etiqueta: 'monto', valor: formatoMoneda(f.monto), nota: f.fecha, clave: true },
    { etiqueta: 'vínculo', valor: textoVinculo(f, 'no aplica'), nota: '' },
    { etiqueta: 'cliente', valor: f.cliente_efectivo_nombre ?? '—', nota: f.segmento ? segmentoCorto(f.segmento) : '' },
  ]
})

const filasAtributos = computed(() => {
  const f = egreso.value
  if (!f) return []
  const grupo = f.grupo ? (GRUPO[f.grupo] ?? f.grupo) : null
  const proveedor = `${f.proveedor} · ${f.proveedor_codigo}${f.proveedor_activo ? '' : ' (inactivo)'}`
  const filas: { atributo: string; valor: string }[] = [
    { atributo: 'Proveedor', valor: proveedor },
    { atributo: 'Categoría / subcategoría', valor: `${f.categoria} / ${f.subcategoria}` },
    { atributo: 'Concepto', valor: f.concepto ?? '—' },
    { atributo: 'Naturaleza · grupo', valor: [NATURALEZA[f.naturaleza] ?? f.naturaleza, grupo].filter(Boolean).join(' · ') },
    { atributo: 'Cliente', valor: f.cliente_efectivo_nombre ?? '—' },
    { atributo: 'Referencia', valor: f.referencia ?? '—' },
    { atributo: 'Segmento', valor: f.segmento ? segmentoCorto(f.segmento) : '—' },
    { atributo: 'Validación', valor: textoValidacion(f) },
    { atributo: 'Descripción', valor: f.descripcion ?? '—' },
  ]
  const deQuickBooks: [string, string | null][] = [
    ['Factura QBO', f.qbo_ref],
    ['Clase', f.qbo_clase],
    ['Aprobación (origen)', f.qbo_aprobacion],
    ['Método', f.metodo_pago],
    ['Cliente de origen', f.cliente_origen],
    ['Observación', f.observacion],
  ]
  // El texto original solo se muestra si difiere del nombre vigente (p. ej. migrados fusionados o renombrados).
  if (f.proveedor_original !== f.proveedor) filas.push({ atributo: 'Texto original', valor: f.proveedor_original })
  for (const [atributo, valor] of deQuickBooks) if (valor) filas.push({ atributo, valor })
  filas.push({ atributo: 'Origen', valor: textoOrigen(f.origen, f.lote_codigo) })
  return filas
})

const columnasAtributos: Columna<{ atributo: string; valor: string }>[] = [
  { clave: 'atributo', etiqueta: 'Atributo', valor: (f) => f.atributo },
  { clave: 'valor', etiqueta: 'Valor', valor: (f) => f.valor },
]

// --- Vincular a un contrato o proyecto ---
const opcionesCliente = computed<OpcionCampo[]>(() => [
  { valor: '', texto: 'Elige un cliente' },
  ...clientes.filas
    .filter((c) => c.estado === 'activo')
    .sort((a, b) => a.nombre.localeCompare(b.nombre))
    .map((c) => ({ valor: String(c.id), texto: c.nombre })),
])
const opcionesReferencia = computed<OpcionCampo[]>(() => {
  const cliente = Number(clienteId.value)
  return [
    { valor: '', texto: 'Elige una referencia' },
    ...contratos.filas
      .filter((k) => k.cliente_id === cliente)
      .map((k) => ({ valor: k.codigo, texto: `${k.codigo} · ${ESTADO_CONTRATO[k.estado] ?? k.estado}` })),
    ...proyectos.filas
      .filter((p) => p.cliente_id === cliente && p.estado !== 'cerrado')
      .map((p) => ({ valor: p.codigo, texto: `${p.codigo} · ${p.nombre}` })),
  ]
})
const hayCambioDeVinculo = computed(() => referencia.value !== (egreso.value?.vinculo ?? ''))
const guardarVinculoHabilitado = computed(() => clienteId.value !== '' && referencia.value !== '' && hayCambioDeVinculo.value && !trabajando.value)

/** Al cambiar de cliente, la referencia anterior ya no aplica. */
function cambiarCliente(id: string): void {
  clienteId.value = id
  referencia.value = ''
}

function abrir(destino: Seccion): void {
  errorServidor.value = null
  seccion.value = destino
}

function cancelarSeccion(): void {
  seccion.value = null
  motivo.value = ''
  clienteId.value = ''
  referencia.value = ''
}

function cerrar(): void {
  void router.push({ name: 'egresos' })
}

/** Ejecuta una acción del servidor mostrando el error traducido si falla. */
async function ejecutar(accion: () => Promise<void>, aviso: string): Promise<void> {
  trabajando.value = true
  errorServidor.value = null
  try {
    await accion()
    avisos.mostrar(aviso)
    cerrar()
  } catch (e) {
    errorServidor.value = traducirError(e)
  } finally {
    trabajando.value = false
  }
}

async function aprobar(): Promise<void> {
  const f = egreso.value
  if (!f) return
  await ejecutar(() => store.aprobar(f.id), 'Egreso aprobado: ya afecta el resultado.')
}

async function confirmarRechazo(): Promise<void> {
  const f = egreso.value
  if (!f || !validacionMotivo.value.valido) return
  await ejecutar(() => store.rechazar(f.id, motivo.value.trim()), 'Egreso rechazado.')
}

async function confirmarEliminacion(): Promise<void> {
  const f = egreso.value
  if (!f) return
  await ejecutar(() => store.eliminar(f.id), `Egreso ${f.codigo} eliminado.`)
}

async function confirmarAnulacion(): Promise<void> {
  const f = egreso.value
  if (!f || !validacionMotivo.value.valido) return
  await ejecutar(() => store.anular(f.id, motivo.value.trim()), `Egreso ${f.codigo} anulado: ya no afecta el resultado.`)
}

async function guardarVinculo(): Promise<void> {
  const f = egreso.value
  if (!f || !guardarVinculoHabilitado.value) return
  const contrato = referencia.value.startsWith('CTR') ? contratos.filas.find((k) => k.codigo === referencia.value) : undefined
  const proyecto = referencia.value.startsWith('PRY') ? proyectos.filas.find((p) => p.codigo === referencia.value) : undefined
  await ejecutar(
    () =>
      store.vincular(f.id, {
        modo: 'referencia',
        cliente_id: Number(clienteId.value),
        contrato_id: contrato?.id ?? null,
        proyecto_id: proyecto?.id ?? null,
      }),
    'Vínculo actualizado.',
  )
}

async function confirmarQuitarVinculo(): Promise<void> {
  const f = egreso.value
  if (!f) return
  await ejecutar(() => store.quitarVinculo(f.id), 'Vínculo quitado.')
}

onMounted(() => Promise.all([store.cargar(), clientes.cargar(), contratos.cargar(), proyectos.cargar()]))
</script>

<template>
  <PanelLateral :kicker="egreso ? `Egresos · ${egreso.codigo}` : 'Egresos'" :titulo="egreso?.proveedor ?? 'Egreso'" @cerrar="cerrar">
    <div v-if="noExiste" class="app-empty">
      <b>Egreso no encontrado</b>
      <span>Recarga la lista.</span>
    </div>
    <template v-else-if="egreso">
      <div v-if="errorServidor" class="itu-note itu-note--error" role="alert">
        <div>{{ errorServidor }}</div>
      </div>
      <section class="itu-card itu-card--bordered app-sec w12">
        <div class="app-acts">
          <EtiquetaEstado :texto="ESTADO_EGRESO[egreso.estado] ?? egreso.estado" />
          <EtiquetaEstado :texto="NATURALEZA[egreso.naturaleza] ?? egreso.naturaleza" />
          <EtiquetaEstado :texto="egreso.mes_cerrado ? 'Cerrado' : 'Abierto'" />
        </div>
        <TarjetasKpi :items="kpis" />
        <TablaDatos
          :columnas="columnasAtributos"
          :filas="filasAtributos"
          :clave-fila="(f) => f.atributo"
          clase="kv"
          sin-orden
          :tamano-pagina="0"
          :filas-abribles="false"
        />
      </section>

      <section v-if="situacion?.alerta" class="itu-card itu-card--bordered app-sec w12">
        <div
          class="itu-note"
          :class="{ 'itu-note--error': situacion.alerta.tipo === 'err' }"
          :role="situacion.alerta.tipo === 'err' ? 'alert' : 'status'"
        >
          <div>
            <b>{{ situacion.alerta.texto }}</b>
            <div v-if="situacion.alerta.detalle">{{ situacion.alerta.detalle }}</div>
          </div>
        </div>
      </section>

      <section v-if="seccion === 'rechazar' && puedeRechazar" class="itu-card itu-card--bordered app-sec w12">
        <div class="app-sec-head"><div><h2 class="itu-section-title">Rechazar egreso</h2></div></div>
        <p class="app-txt">El egreso rechazado no afecta el resultado; el motivo queda en la bitácora.</p>
        <div class="app-form">
          <Campo
            id="egr-motivo"
            v-model="motivo"
            etiqueta="Motivo del rechazo"
            tipo="area"
            requerido
            ancho2
            :error="validacionMotivo.error ?? undefined"
          />
        </div>
        <div class="app-acts">
          <button
            type="button"
            class="itu-btn itu-btn--secondary app-dan"
            :disabled="!validacionMotivo.valido || trabajando"
            @click="confirmarRechazo"
          >
            Confirmar rechazo
          </button>
          <button type="button" class="itu-btn itu-btn--secondary" @click="cancelarSeccion">Cancelar</button>
        </div>
      </section>

      <section v-if="seccion === 'eliminar' && puedeEliminar" class="itu-card itu-card--bordered app-sec w12">
        <div class="app-sec-head"><div><h2 class="itu-section-title">Eliminar egreso</h2></div></div>
        <p class="app-txt">
          ¿Eliminar el egreso {{ egreso.codigo }}? Es un pendiente sin efecto en el resultado; no se puede deshacer y queda en la
          bitácora.
        </p>
        <div class="app-acts">
          <button type="button" class="itu-btn itu-btn--secondary app-dan" :disabled="trabajando" @click="confirmarEliminacion">
            Sí, eliminar
          </button>
          <button type="button" class="itu-btn itu-btn--secondary" @click="cancelarSeccion">Cancelar</button>
        </div>
      </section>

      <section v-if="seccion === 'anular' && puedeAnular" class="itu-card itu-card--bordered app-sec w12">
        <div class="app-sec-head"><div><h2 class="itu-section-title">Anular egreso</h2></div></div>
        <p class="app-txt">
          El egreso anulado deja de afectar el resultado y pierde su vínculo; el motivo y el vínculo anterior quedan en la bitácora.
        </p>
        <div class="app-form">
          <Campo
            id="egr-motivo-anular"
            v-model="motivo"
            etiqueta="Motivo de la anulación"
            tipo="area"
            requerido
            ancho2
            :error="validacionMotivo.error ?? undefined"
          />
        </div>
        <div class="app-acts">
          <button
            type="button"
            class="itu-btn itu-btn--secondary app-dan"
            :disabled="!validacionMotivo.valido || trabajando"
            @click="confirmarAnulacion"
          >
            Confirmar anulación
          </button>
          <button type="button" class="itu-btn itu-btn--secondary" @click="cancelarSeccion">Cancelar</button>
        </div>
      </section>

      <section v-if="seccion === 'vincular' && puedeVincular" class="itu-card itu-card--bordered app-sec w12">
        <div class="app-sec-head"><div><h2 class="itu-section-title">Vínculo a contrato o proyecto</h2></div></div>
        <div class="app-form">
          <Campo
            id="egr-det-cliente"
            :model-value="clienteId"
            etiqueta="Cliente"
            tipo="select"
            :opciones="opcionesCliente"
            requerido
            @update:model-value="cambiarCliente"
          />
          <Campo
            id="egr-det-referencia"
            v-model="referencia"
            etiqueta="Contrato o proyecto"
            tipo="select"
            :opciones="opcionesReferencia"
            requerido
          />
        </div>
        <div class="app-acts">
          <button type="button" class="itu-btn" :disabled="!guardarVinculoHabilitado" @click="guardarVinculo">Guardar vínculo</button>
          <button type="button" class="itu-btn itu-btn--secondary" @click="cancelarSeccion">Cancelar</button>
        </div>
      </section>

      <section v-if="seccion === 'quitar' && puedeQuitar" class="itu-card itu-card--bordered app-sec w12">
        <div class="app-sec-head"><div><h2 class="itu-section-title">Quitar vínculo</h2></div></div>
        <p class="app-txt">
          El egreso quedará sin vínculo ({{ egreso.vinculo }}) y aparecerá como observación en el cierre del mes. El cambio queda en la
          bitácora.
        </p>
        <div class="app-acts">
          <button type="button" class="itu-btn itu-btn--secondary app-dan" :disabled="trabajando" @click="confirmarQuitarVinculo">
            Confirmar quitar vínculo
          </button>
          <button type="button" class="itu-btn itu-btn--secondary" @click="cancelarSeccion">Cancelar</button>
        </div>
      </section>

      <section v-if="hayAcciones && seccion === null" class="itu-card itu-card--bordered app-sec w12">
        <div class="app-acts">
          <button v-if="puedeAprobar" type="button" class="itu-btn" :disabled="trabajando" @click="aprobar">Aprobar</button>
          <button v-if="puedeRechazar" type="button" class="itu-btn itu-btn--secondary app-dan" @click="abrir('rechazar')">
            Rechazar
          </button>
          <button v-if="puedeEliminar" type="button" class="itu-btn itu-btn--secondary app-dan" @click="abrir('eliminar')">
            Eliminar egreso
          </button>
          <button v-if="puedeAnular" type="button" class="itu-btn itu-btn--secondary app-dan" @click="abrir('anular')">
            Anular egreso
          </button>
          <button v-if="puedeVincular" type="button" class="itu-btn itu-btn--secondary" @click="abrir('vincular')">
            {{ situacion?.textoVincular }}
          </button>
          <button v-if="puedeQuitar" type="button" class="itu-btn itu-btn--secondary app-dan" @click="abrir('quitar')">
            Quitar vínculo
          </button>
        </div>
      </section>
    </template>
  </PanelLateral>
</template>
