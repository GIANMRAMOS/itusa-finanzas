<script setup lang="ts" generic="T">
import { computed, ref, watch } from 'vue'
import type { Columna } from './tipos'

const props = withDefaults(
  defineProps<{
    columnas: Columna<T>[]
    filas: T[]
    claveFila: (fila: T) => string | number
    pie?: string[]
    /** 0 = sin paginar. */
    tamanoPagina?: number
    vacio?: { titulo: string; sub?: string }
    cargando?: boolean
    /** Clases extra de la tabla (por ejemplo 'kv' o 'compact'); con 'kv' no se usa el modo tarjetas. */
    clase?: string
    /** Desactiva el orden por encabezado (tablas pequeñas de apoyo). */
    sinOrden?: boolean
    /** Las filas abren su detalle (clic y enlace con teclado). Falso en tablas informativas. */
    filasAbribles?: boolean
    /** Clase extra por fila (por ejemplo 'hl', 'rerr' o 'rwarn'); se suma a las clases del `<tr>`. */
    claseFila?: (fila: T) => string
  }>(),
  {
    pie: undefined,
    tamanoPagina: 25,
    vacio: undefined,
    cargando: false,
    clase: '',
    sinOrden: false,
    filasAbribles: true,
    claseFila: undefined,
  },
)

const emit = defineEmits<{ abrir: [fila: T] }>()
const slots = defineSlots<Record<string, (props: { fila: T }) => unknown>>()

/** Orden compartido por el encabezado y el selector "Ordenar por" de móvil. */
const orden = ref<{ clave: string; direccion: 1 | -1 } | null>(null)
const pagina = ref(0)

const modoTarjetas = computed(() => !/\b(kv|stmt)\b/.test(props.clase))
const columnasOrdenables = computed(() => (props.sinOrden ? [] : props.columnas.filter((c) => !c.sinOrden && c.etiqueta)))
const hayRanura = (clave: string): boolean => `celda-${clave}` in slots

/** La primera columna sin ranura propia se vuelve enlace para abrir la fila con teclado. */
const claveEnlace = computed(() =>
  props.filasAbribles ? (props.columnas.find((c) => !hayRanura(c.clave))?.clave ?? null) : null,
)

function valorDeOrden(columna: Columna<T>, fila: T): number | string {
  if (columna.orden) return columna.orden(fila)
  return columna.valor(fila) ?? ''
}

const filasOrdenadas = computed(() => {
  const actual = orden.value
  const columna = actual ? props.columnas.find((c) => c.clave === actual.clave) : undefined
  if (!actual || !columna) return props.filas
  return [...props.filas].sort((a, b) => {
    const x = valorDeOrden(columna, a)
    const y = valorDeOrden(columna, b)
    if (typeof x === 'number' && typeof y === 'number') return actual.direccion * (x - y)
    return actual.direccion * String(x).localeCompare(String(y), 'es', { numeric: true })
  })
})

const totalPaginas = computed(() =>
  props.tamanoPagina > 0 ? Math.max(1, Math.ceil(filasOrdenadas.value.length / props.tamanoPagina)) : 1,
)
const paginaActual = computed(() => Math.min(pagina.value, totalPaginas.value - 1))
const filasVisibles = computed(() =>
  props.tamanoPagina > 0
    ? filasOrdenadas.value.slice(paginaActual.value * props.tamanoPagina, (paginaActual.value + 1) * props.tamanoPagina)
    : filasOrdenadas.value,
)
const hayPaginador = computed(() => props.tamanoPagina > 0 && filasOrdenadas.value.length > props.tamanoPagina)
const textoPaginador = computed(() => {
  const desde = paginaActual.value * props.tamanoPagina + 1
  const hasta = Math.min(filasOrdenadas.value.length, (paginaActual.value + 1) * props.tamanoPagina)
  return `${desde}–${hasta} de ${filasOrdenadas.value.length.toLocaleString('en-US')}`
})

watch(
  () => props.filas.length,
  () => {
    pagina.value = 0
  },
)

function alternarOrden(clave: string): void {
  const actual = orden.value
  orden.value = { clave, direccion: actual?.clave === clave ? (actual.direccion === 1 ? -1 : 1) : 1 }
  pagina.value = 0
}

function flecha(clave: string): string {
  if (orden.value?.clave !== clave) return ''
  return orden.value.direccion === 1 ? '↑' : '↓'
}

function ariaOrden(clave: string): 'ascending' | 'descending' | undefined {
  if (orden.value?.clave !== clave) return undefined
  return orden.value.direccion === 1 ? 'ascending' : 'descending'
}

const valorSelector = computed(() => (orden.value ? `${orden.value.clave}:${orden.value.direccion}` : ''))

function elegirDesdeSelector(evento: Event): void {
  const valor = (evento.target as HTMLSelectElement).value
  if (!valor) {
    orden.value = null
    return
  }
  const separador = valor.lastIndexOf(':')
  orden.value = { clave: valor.slice(0, separador), direccion: valor.slice(separador + 1) === '-1' ? -1 : 1 }
  pagina.value = 0
}

function textoCelda(columna: Columna<T>, fila: T): string {
  const valor = columna.valor(fila)
  return valor === null || valor === undefined ? '' : String(valor)
}

function claseCelda(columna: Columna<T>, fila: T): string {
  return [columna.numerica ? 'num' : '', columna.clase?.(fila) ?? ''].filter(Boolean).join(' ')
}
</script>

<template>
  <label v-if="modoTarjetas && columnasOrdenables.length && filas.length > 1" class="app-msort">
    <span>Ordenar por</span>
    <select :value="valorSelector" @change="elegirDesdeSelector">
      <option value="">Sin orden</option>
      <template v-for="c in columnasOrdenables" :key="c.clave">
        <option :value="`${c.clave}:1`">{{ c.etiqueta }} ↑</option>
        <option :value="`${c.clave}:-1`">{{ c.etiqueta }} ↓</option>
      </template>
    </select>
  </label>
  <div class="app-tblwrap">
    <table class="itu-table" :class="[clase, { 'app-cards': modoTarjetas }]">
      <thead>
        <tr>
          <th
            v-for="c in columnas"
            :key="c.clave"
            scope="col"
            :class="{ num: c.numerica }"
            :aria-sort="ariaOrden(c.clave)"
          >
            <button
              v-if="!sinOrden && !c.sinOrden && c.etiqueta"
              type="button"
              class="app-th"
              @click="alternarOrden(c.clave)"
            >
              {{ c.etiqueta }}<span class="arr">{{ flecha(c.clave) }}</span>
            </button>
            <template v-else>{{ c.etiqueta }}</template>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="fila in filasVisibles"
          :key="claveFila(fila)"
          :class="[{ click: filasAbribles }, claseFila?.(fila) ?? '']"
          @click="filasAbribles && emit('abrir', fila)"
        >
          <td v-for="c in columnas" :key="c.clave" :class="claseCelda(c, fila)" :data-label="c.etiqueta">
            <span class="app-cv">
              <slot v-if="hayRanura(c.clave)" :name="`celda-${c.clave}`" :fila="fila" />
              <button
                v-else-if="c.clave === claveEnlace && textoCelda(c, fila).trim()"
                type="button"
                class="app-lnk"
                @click.stop="emit('abrir', fila)"
              >
                {{ textoCelda(c, fila) }}
              </button>
              <span v-else class="ct">{{ textoCelda(c, fila) }}</span>
              <span v-if="c.sub && c.sub(fila)" class="csub">{{ c.sub(fila) }}</span>
            </span>
          </td>
        </tr>
        <tr v-if="cargando">
          <td class="app-emptycell" :colspan="columnas.length">
            <div class="app-empty"><b>Cargando…</b></div>
          </td>
        </tr>
        <tr v-else-if="filas.length === 0">
          <td class="app-emptycell" :colspan="columnas.length">
            <div class="app-empty">
              <b>{{ vacio?.titulo ?? 'No hay registros' }}</b>
              <span v-if="vacio?.sub">{{ vacio.sub }}</span>
            </div>
          </td>
        </tr>
      </tbody>
      <tfoot v-if="pie && filas.length > 0">
        <tr>
          <td
            v-for="(texto, i) in pie"
            :key="i"
            :class="{ num: columnas[i]?.numerica }"
            :data-label="texto ? (columnas[i]?.etiqueta ?? '') : ''"
          >
            <span class="app-cv"><span class="ct nw">{{ texto }}</span></span>
          </td>
        </tr>
      </tfoot>
    </table>
  </div>
  <div v-if="hayPaginador" class="app-pager">
    <span>{{ textoPaginador }}</span>
    <button
      type="button"
      class="itu-btn itu-btn--secondary itu-btn--s"
      :disabled="paginaActual === 0"
      @click="pagina = paginaActual - 1"
    >
      Anterior
    </button>
    <button
      type="button"
      class="itu-btn itu-btn--secondary itu-btn--s"
      :disabled="paginaActual >= totalPaginas - 1"
      @click="pagina = paginaActual + 1"
    >
      Siguiente
    </button>
  </div>
</template>
