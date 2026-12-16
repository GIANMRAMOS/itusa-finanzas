<script setup lang="ts">
/**
 * Lista de egresos vinculados a un proyecto o contrato, para su ficha. Se lee al montar (la ficha se
 * vuelve a montar al regresar de «Registrar egreso», así que el egreso nuevo aparece sin recargar).
 */
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import EtiquetaEstado from '@/components/datos/EtiquetaEstado.vue'
import TablaDatos from '@/components/datos/TablaDatos.vue'
import type { Columna } from '@/components/datos/tipos'
import { ESTADO_EGRESO } from '@/dominio/catalogos'
import { formatoMoneda } from '@/dominio/dinero'
import { traducirError } from '@/dominio/errores'
import { listarEgresosDeOrigen, type FilaEgreso } from '@/servicios/egresos'

const props = defineProps<{ tipo: 'proyecto' | 'contrato'; id: number }>()

const router = useRouter()
const filas = ref<FilaEgreso[]>([])
const cargando = ref(false)
const error = ref<string | null>(null)

/** Solo los aprobados suman al costo, igual que en los totales de la ficha. */
const totalAprobado = computed(() => filas.value.filter((f) => f.estado === 'aprobado').reduce((s, f) => s + f.monto, 0))
const titulo = computed(() => (props.tipo === 'proyecto' ? 'Egresos del proyecto' : 'Egresos del contrato'))

const columnas: Columna<FilaEgreso>[] = [
  { clave: 'fecha', etiqueta: 'Fecha', valor: (f) => f.fecha },
  { clave: 'codigo', etiqueta: 'Código', valor: (f) => f.codigo },
  { clave: 'proveedor', etiqueta: 'Proveedor', valor: (f) => f.proveedor },
  { clave: 'subcategoria', etiqueta: 'Subcategoría', valor: (f) => f.subcategoria },
  { clave: 'estado', etiqueta: 'Estado', valor: (f) => ESTADO_EGRESO[f.estado] ?? f.estado },
  { clave: 'monto', etiqueta: 'Monto', numerica: true, valor: (f) => formatoMoneda(f.monto), orden: (f) => f.monto },
]

const pie = computed(() => ['Total aprobado', '', '', '', '', formatoMoneda(totalAprobado.value)])

async function cargar(): Promise<void> {
  cargando.value = true
  error.value = null
  try {
    filas.value = await listarEgresosDeOrigen(props.tipo, props.id)
  } catch (e) {
    error.value = traducirError(e)
  } finally {
    cargando.value = false
  }
}

function abrir(egreso: FilaEgreso): void {
  void router.push({ name: 'egresos-detalle', params: { id: egreso.id } })
}

watch(() => [props.tipo, props.id], () => void cargar(), { immediate: true })
</script>

<template>
  <section class="itu-card itu-card--bordered app-sec w12 s2" aria-labelledby="egresos-origen-titulo">
    <div class="app-sec-head">
      <div>
        <h2 id="egresos-origen-titulo" class="itu-section-title">{{ titulo }}</h2>
      </div>
      <span v-if="!cargando && !error" class="app-paso__meta">{{ filas.length }} {{ filas.length === 1 ? 'egreso' : 'egresos' }}</span>
    </div>
    <div v-if="error" class="itu-note itu-note--error" role="alert">{{ error }}</div>
    <TablaDatos
      v-else
      :columnas="columnas"
      :filas="filas"
      :clave-fila="(f) => f.id"
      :pie="filas.length ? pie : undefined"
      :cargando="cargando"
      :tamano-pagina="10"
      :vacio="{ titulo: 'Todavía no hay egresos vinculados', sub: 'Usa «Registrar egreso» para agregar el primero.' }"
      @abrir="abrir"
    >
      <template #celda-codigo="{ fila }">
        <span class="egr-origen-cod">{{ fila.codigo }}</span>
      </template>
      <template #celda-estado="{ fila }">
        <EtiquetaEstado :texto="ESTADO_EGRESO[fila.estado] ?? fila.estado" />
      </template>
    </TablaDatos>
  </section>
</template>

<style scoped>
/* El código (E-24427) no se parte en dos líneas. */
.egr-origen-cod {
  white-space: nowrap;
}
</style>
