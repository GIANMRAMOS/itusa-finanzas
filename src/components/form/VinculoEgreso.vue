<script setup lang="ts">
import { computed, watch } from 'vue'
import type { OpcionCampo } from '@/components/datos/tipos'
import Campo from '@/components/form/Campo.vue'
import { useBusquedaFactura } from '@/composables/useBusquedaFactura'
import { ESTADO_CONTRATO } from '@/dominio/catalogos'
import { formatoMoneda } from '@/dominio/dinero'
import {
  lineaPropuesta,
  resumenFactura,
  validarVinculoDetalle,
  type FacturaBuscada,
  type FormEgreso,
  type ModoVinculo,
} from '@/dominio/egreso'
import { useEgresosStore } from '@/stores/egresos'
import { useClientesStore } from '@/stores/maestros/clientes'
import { useContratosStore } from '@/stores/maestros/contratos'
import { useProyectosStore } from '@/stores/maestros/proyectos'

/** Campos del formulario de egreso que describen el vínculo del costo directo. */
export type VinculoForm = Pick<FormEgreso, 'modo' | 'facturaNum' | 'lineaN' | 'clienteId' | 'referencia'>

/** `grupo` es el grupo de la subcategoría elegida: define la línea que se propone. */
const props = defineProps<{ grupo: string | null }>()

const vinculo = defineModel<VinculoForm>({ required: true })
/** Última factura buscada; la validación del formulario la necesita. */
const factura = defineModel<FacturaBuscada | null>('factura', { default: null })

const store = useEgresosStore()
const clientes = useClientesStore()
const contratos = useContratosStore()
const proyectos = useProyectosStore()

const MODOS: { valor: ModoVinculo; texto: string }[] = [
  { valor: 'factura', texto: 'A una factura emitida' },
  { valor: 'referencia', texto: 'A un contrato o proyecto' },
  { valor: 'ninguno', texto: 'Todavía no tiene factura' },
]

const busqueda = useBusquedaFactura((numero) => store.buscarFactura(numero))

watch(busqueda.resultado, (encontrada) => {
  factura.value = encontrada
})
// Al abrir con un número ya escrito, también se busca.
watch(() => vinculo.value.facturaNum, (numero) => busqueda.programar(numero), { immediate: true })

function actualizar(cambios: Partial<VinculoForm>): void {
  vinculo.value = { ...vinculo.value, ...cambios }
}

/** Al cambiar el número de factura, la línea anterior ya no aplica. */
function cambiarFactura(numero: string): void {
  actualizar({ facturaNum: numero, lineaN: '' })
}

/** Al cambiar de cliente, la referencia anterior ya no aplica. */
function cambiarCliente(clienteId: string): void {
  actualizar({ clienteId, referencia: '' })
}

const buscada = computed(() => {
  const actual = factura.value
  return actual && actual.buscada === vinculo.value.facturaNum.trim() ? actual : null
})
const facturaEmitida = computed(() => (buscada.value?.fila?.estado === 'emitida' ? buscada.value.fila : null))
const estadoLinea = computed(() => validarVinculoDetalle(vinculo.value.facturaNum, vinculo.value.lineaN, buscada.value?.fila ?? null))

const lineaMostrada = computed(() => {
  if (vinculo.value.lineaN) return vinculo.value.lineaN
  const propuesta = lineaPropuesta(buscada.value?.lineas ?? [], props.grupo)
  return propuesta ? String(propuesta.n) : ''
})

const opcionesLinea = computed<OpcionCampo[]>(() => {
  const fila = facturaEmitida.value
  if (!fila) return []
  return (buscada.value?.lineas ?? []).map((l) => ({
    valor: String(l.n),
    texto: `${fila.num}-${l.n} · ${l.servicio_codigo ?? 'sin código'} · ${formatoMoneda(l.subtotal ?? 0)}`,
  }))
})

const resumen = computed(() => (facturaEmitida.value ? resumenFactura(facturaEmitida.value) : '—'))

const opcionesCliente = computed<OpcionCampo[]>(() => [
  { valor: '', texto: 'Elige un cliente' },
  ...clientes.filas
    .filter((c) => c.estado === 'activo' && c.unificado_en === null)
    .sort((a, b) => a.nombre.localeCompare(b.nombre))
    .map((c) => ({ valor: String(c.id), texto: c.nombre })),
])

const opcionesReferencia = computed<OpcionCampo[]>(() => {
  const cliente = Number(vinculo.value.clienteId)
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
</script>

<template>
  <div class="app-form">
    <div class="s2">
      <span class="itu-field__label">Tipo de vínculo</span>
      <div class="app-chips" role="group" aria-label="Tipo de vínculo">
        <button
          v-for="m in MODOS"
          :key="m.valor"
          type="button"
          class="itu-chip"
          :class="{ 'itu-chip--on': vinculo.modo === m.valor }"
          :aria-pressed="vinculo.modo === m.valor"
          @click="actualizar({ modo: m.valor })"
        >
          {{ m.texto }}
        </button>
      </div>
    </div>

    <template v-if="vinculo.modo === 'factura'">
      <Campo
        id="egr-factura"
        :model-value="vinculo.facturaNum"
        etiqueta="N° de factura"
        requerido
        :error="busqueda.error.value ?? undefined"
        @update:model-value="cambiarFactura"
      />
      <Campo
        v-if="facturaEmitida"
        id="egr-linea"
        :model-value="lineaMostrada"
        etiqueta="Línea (propuesta por el grupo)"
        tipo="select"
        :opciones="opcionesLinea"
        ayuda="Licencias→LI · Hardware→HW · Técnicos→LA"
        @update:model-value="(n) => actualizar({ lineaN: n })"
      />
      <Campo
        v-else
        id="egr-linea-lectura"
        :model-value="estadoLinea.textoLinea ?? ''"
        etiqueta="Línea (propuesta por el grupo)"
        tipo="lectura"
        ayuda="Licencias→LI · Hardware→HW · Técnicos→LA"
      />
      <Campo id="egr-resumen" :model-value="resumen" etiqueta="Resumen de la factura" tipo="lectura" ancho2 />
    </template>

    <template v-else-if="vinculo.modo === 'referencia'">
      <Campo
        id="egr-cliente"
        :model-value="vinculo.clienteId"
        etiqueta="Cliente"
        tipo="select"
        :opciones="opcionesCliente"
        requerido
        @update:model-value="cambiarCliente"
      />
      <Campo
        id="egr-referencia"
        :model-value="vinculo.referencia"
        etiqueta="Contrato o proyecto"
        tipo="select"
        :opciones="opcionesReferencia"
        requerido
        @update:model-value="(r) => actualizar({ referencia: r })"
      />
    </template>
  </div>
</template>
