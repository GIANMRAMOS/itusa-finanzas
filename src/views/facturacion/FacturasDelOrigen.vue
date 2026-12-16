<script setup lang="ts">
/**
 * Líneas de factura asignadas a un proyecto o contrato, para su ficha: qué factura y qué línea forman su facturado.
 * Se lee al montar (la ficha se vuelve a montar al regresar de «Facturación», así que lo cargado aparece sin recargar).
 */
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import TablaDatos from '@/components/datos/TablaDatos.vue'
import type { Columna } from '@/components/datos/tipos'
import { formatoMoneda, redondear2 } from '@/dominio/dinero'
import { traducirError } from '@/dominio/errores'
import { listarLineasDeOrigen, type FilaLinea } from '@/servicios/facturas'

const props = defineProps<{ tipo: 'proyecto' | 'contrato'; id: number }>()

const router = useRouter()
const filas = ref<FilaLinea[]>([])
const cargando = ref(false)
const error = ref<string | null>(null)

const total = computed(() => redondear2(filas.value.reduce((s, l) => s + (l.subtotal ?? 0), 0)))
const nFacturas = computed(() => new Set(filas.value.map((l) => l.factura_id)).size)
const titulo = computed(() => (props.tipo === 'proyecto' ? 'Facturas del proyecto' : 'Facturas del contrato'))

const columnas: Columna<FilaLinea>[] = [
  { clave: 'num', etiqueta: 'Factura', valor: (l) => l.num, orden: (l) => l.num },
  { clave: 'fecha', etiqueta: 'Fecha', valor: (l) => l.fecha },
  { clave: 'n', etiqueta: 'Línea', numerica: true, valor: (l) => l.n },
  { clave: 'servicio', etiqueta: 'Servicio', valor: (l) => l.servicio_codigo ?? '—' },
  { clave: 'descripcion', etiqueta: 'Descripción', valor: (l) => l.descripcion },
  { clave: 'subtotal', etiqueta: 'Subtotal', numerica: true, valor: (l) => formatoMoneda(l.subtotal ?? 0), orden: (l) => l.subtotal ?? 0 },
]

const pie = computed(() => ['Total facturado', '', '', '', '', formatoMoneda(total.value)])

async function cargar(): Promise<void> {
  cargando.value = true
  error.value = null
  try {
    filas.value = await listarLineasDeOrigen(props.tipo, props.id)
  } catch (e) {
    error.value = traducirError(e)
  } finally {
    cargando.value = false
  }
}

function abrir(linea: FilaLinea): void {
  void router.push({ name: 'facturacion-detalle', params: { num: linea.num } })
}

watch(() => [props.tipo, props.id], () => void cargar(), { immediate: true })
</script>

<template>
  <section class="itu-card itu-card--bordered app-sec w12 s2" aria-labelledby="facturas-origen-titulo">
    <div class="app-sec-head">
      <div>
        <h2 id="facturas-origen-titulo" class="itu-section-title">{{ titulo }}</h2>
      </div>
      <span v-if="!cargando && !error" class="app-paso__meta">
        {{ nFacturas }} {{ nFacturas === 1 ? 'factura' : 'facturas' }} · {{ filas.length }} {{ filas.length === 1 ? 'línea' : 'líneas' }}
      </span>
    </div>
    <div v-if="error" class="itu-note itu-note--error" role="alert">{{ error }}</div>
    <TablaDatos
      v-else
      :columnas="columnas"
      :filas="filas"
      :clave-fila="(l) => l.id"
      :pie="filas.length ? pie : undefined"
      :cargando="cargando"
      :tamano-pagina="10"
      :vacio="{ titulo: 'Todavía no hay líneas de factura', sub: 'Usa «Facturación» para cargar líneas de una factura.' }"
      @abrir="abrir"
    >
      <template #celda-descripcion="{ fila }">
        <span class="fac-origen-desc" :title="fila.descripcion">{{ fila.descripcion }}</span>
      </template>
    </TablaDatos>
  </section>
</template>

<style scoped>
/* La descripción de la línea puede ser larga: dos líneas como máximo (el texto completo queda en el título). */
.fac-origen-desc {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  min-width: 8rem;
}
</style>
