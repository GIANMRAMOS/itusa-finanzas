<script setup lang="ts">
import { computed, ref } from 'vue'
import TablaDatos from '@/components/datos/TablaDatos.vue'
import type { Columna } from '@/components/datos/tipos'
import BuscadorServicio from '@/components/form/BuscadorServicio.vue'
import Icono from '@/components/layout/Icono.vue'
import { formatoMoneda } from '@/dominio/dinero'
import {
  aplicarServicio,
  lineaVacia,
  subtotalLinea,
  totalFactura,
  type FormLinea,
} from '@/dominio/factura'
import type { ServicioBuscable } from '@/dominio/servicio'

const props = defineProps<{ servicios: readonly ServicioBuscable[] }>()

const lineas = defineModel<FormLinea[]>({ required: true })

interface FilaEditable {
  indice: number
  linea: FormLinea
}

const filas = computed<FilaEditable[]>(() => lineas.value.map((linea, indice) => ({ indice, linea })))
/** Índice de la línea cuyo servicio se está buscando en el modal; null si está cerrado. */
const lineaBuscando = ref<number | null>(null)
const total = computed(() => formatoMoneda(totalFactura(lineas.value)))

const opcionesServicio = computed(() => [
  { valor: '', texto: 'Elige un servicio' },
  ...props.servicios.map((s) => ({ valor: s.codigo, texto: `${s.codigo} · ${s.nombre}` })),
])

const columnas: Columna<FilaEditable>[] = [
  { clave: 'n', etiqueta: 'N°', valor: (f) => f.indice + 1 },
  { clave: 'servicio', etiqueta: 'Servicio', valor: () => '' },
  { clave: 'descripcion', etiqueta: 'Descripción', valor: () => '' },
  { clave: 'cantidad', etiqueta: 'Cant.', numerica: true, valor: () => '' },
  { clave: 'precio', etiqueta: 'Precio', numerica: true, valor: () => '' },
  {
    clave: 'subtotal',
    etiqueta: 'Subtotal',
    numerica: true,
    valor: (f) => {
      const subtotal = subtotalLinea(f.linea)
      return subtotal === null ? '—' : formatoMoneda(subtotal)
    },
  },
  { clave: 'quitar', etiqueta: '', valor: () => '' },
]

const pie = computed(() => ['', '', '', '', 'Total', total.value, ''])

/** Reemplaza una línea sin mutar la lista que llega por v-model. */
function reemplazar(indice: number, linea: FormLinea): void {
  lineas.value = lineas.value.map((actual, i) => (i === indice ? linea : actual))
}

function cambiarCampo(indice: number, campo: 'descripcion' | 'cantidad' | 'precio', evento: Event): void {
  const linea = lineas.value[indice]
  if (!linea) return
  reemplazar(indice, { ...linea, [campo]: (evento.target as HTMLInputElement).value })
}

/** Al elegir un código se completa el precio de referencia y, si falta, la descripción. */
function aplicarCodigo(indice: number, codigo: string): void {
  const linea = lineas.value[indice]
  if (!linea) return
  const servicio = props.servicios.find((s) => s.codigo === codigo)
  reemplazar(indice, servicio ? aplicarServicio(linea, servicio) : { ...linea, servicio: codigo })
}

function elegirServicio(indice: number, evento: Event): void {
  aplicarCodigo(indice, (evento.target as HTMLSelectElement).value)
}

function elegirDesdeBuscador(codigo: string): void {
  if (lineaBuscando.value !== null) aplicarCodigo(lineaBuscando.value, codigo)
  lineaBuscando.value = null
}

function quitar(indice: number): void {
  lineas.value = lineas.value.filter((_, i) => i !== indice)
}

function agregar(): void {
  lineas.value = [...lineas.value, lineaVacia()]
}
</script>

<template>
  <TablaDatos
    :columnas="columnas"
    :filas="filas"
    :clave-fila="(f) => f.indice"
    clase="edit"
    sin-orden
    :tamano-pagina="0"
    :filas-abribles="false"
    :pie="pie"
    :vacio="{ titulo: 'Sin líneas', sub: 'Agrega al menos una línea.' }"
  >
    <template #celda-servicio="{ fila }">
      <div class="app-cserv">
        <select
          class="app-cin"
          :value="fila.linea.servicio"
          :aria-label="`Servicio de la línea ${fila.indice + 1}`"
          @change="elegirServicio(fila.indice, $event)"
        >
          <option v-for="o in opcionesServicio" :key="o.valor" :value="o.valor">{{ o.texto }}</option>
        </select>
        <button
          type="button"
          class="app-ibtn"
          :aria-label="`Buscar servicio de la línea ${fila.indice + 1}`"
          aria-haspopup="dialog"
          @click="lineaBuscando = fila.indice"
        >
          <Icono nombre="search" />
        </button>
      </div>
    </template>
    <template #celda-descripcion="{ fila }">
      <input
        class="app-cin wide"
        type="text"
        :value="fila.linea.descripcion"
        :aria-label="`Descripción de la línea ${fila.indice + 1}`"
        @input="cambiarCampo(fila.indice, 'descripcion', $event)"
      />
    </template>
    <template #celda-cantidad="{ fila }">
      <input
        class="app-cin short"
        type="text"
        inputmode="decimal"
        :value="fila.linea.cantidad"
        :aria-label="`Cantidad de la línea ${fila.indice + 1}`"
        @input="cambiarCampo(fila.indice, 'cantidad', $event)"
      />
    </template>
    <template #celda-precio="{ fila }">
      <input
        class="app-cin short"
        type="text"
        inputmode="decimal"
        :value="fila.linea.precio"
        :aria-label="`Precio de la línea ${fila.indice + 1}`"
        @input="cambiarCampo(fila.indice, 'precio', $event)"
      />
    </template>
    <template #celda-quitar="{ fila }">
      <button type="button" class="itu-btn itu-btn--secondary itu-btn--s" @click="quitar(fila.indice)">Quitar</button>
    </template>
  </TablaDatos>
  <div class="app-acts">
    <button type="button" class="itu-btn itu-btn--secondary" @click="agregar">Agregar línea</button>
  </div>
  <BuscadorServicio
    v-if="lineaBuscando !== null"
    :servicios="servicios"
    :contexto="`Línea ${lineaBuscando + 1}`"
    @elegir="elegirDesdeBuscador"
    @cerrar="lineaBuscando = null"
  />
</template>
