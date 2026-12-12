<script setup lang="ts">
import { computed } from 'vue'
import type { OpcionCampo } from '@/components/datos/tipos'
import Campo from '@/components/form/Campo.vue'
import { ESTADO_CONTRATO } from '@/dominio/catalogos'
import type { FormEgreso, ModoVinculo } from '@/dominio/egreso'
import { useClientesStore } from '@/stores/maestros/clientes'
import { useContratosStore } from '@/stores/maestros/contratos'
import { useProyectosStore } from '@/stores/maestros/proyectos'

/** Campos del formulario de egreso que describen el vínculo del costo directo. */
export type VinculoForm = Pick<FormEgreso, 'modo' | 'clienteId' | 'referencia'>

const vinculo = defineModel<VinculoForm>({ required: true })

const clientes = useClientesStore()
const contratos = useContratosStore()
const proyectos = useProyectosStore()

const MODOS: { valor: ModoVinculo; texto: string }[] = [
  { valor: 'referencia', texto: 'A un contrato o proyecto' },
  { valor: 'ninguno', texto: 'Sin vínculo' },
]

function actualizar(cambios: Partial<VinculoForm>): void {
  vinculo.value = { ...vinculo.value, ...cambios }
}

/** Al cambiar de cliente, la referencia anterior ya no aplica. */
function cambiarCliente(clienteId: string): void {
  actualizar({ clienteId, referencia: '' })
}

const opcionesCliente = computed<OpcionCampo[]>(() => [
  { valor: '', texto: 'Elige un cliente' },
  ...clientes.filas
    .filter((c) => c.estado === 'activo')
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

    <template v-if="vinculo.modo === 'referencia'">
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
