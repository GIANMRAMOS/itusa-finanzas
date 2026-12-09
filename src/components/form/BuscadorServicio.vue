<script setup lang="ts">
import { computed, ref } from 'vue'
import TablaDatos from '@/components/datos/TablaDatos.vue'
import type { Columna } from '@/components/datos/tipos'
import Campo from '@/components/form/Campo.vue'
import ModalDialogo from '@/components/layout/ModalDialogo.vue'
import { formatoMoneda } from '@/dominio/dinero'
import {
  cambiarFiltroServicio,
  filtroServicioVacio,
  opcionesBuscadorServicio,
  type FiltroServicio,
  type ServicioBuscable,
} from '@/dominio/servicio'

const props = withDefaults(
  defineProps<{ servicios: readonly ServicioBuscable[]; titulo?: string; contexto?: string }>(),
  { titulo: 'Buscar servicio', contexto: undefined },
)
const emit = defineEmits<{ elegir: [codigo: string]; cerrar: [] }>()

const filtro = ref<FiltroServicio>(filtroServicioVacio())
const opciones = computed(() => opcionesBuscadorServicio(props.servicios, filtro.value))
const conteo = computed(() => {
  const n = opciones.value.resultados.length
  return n === 1 ? '1 servicio' : `${n} servicios`
})

function cambiar(campo: keyof FiltroServicio, valor: string): void {
  filtro.value = cambiarFiltroServicio(filtro.value, campo, valor)
}

const columnas: Columna<ServicioBuscable>[] = [
  { clave: 'codigo', etiqueta: 'Código', valor: (s) => s.codigo },
  { clave: 'nombre', etiqueta: 'Nombre', valor: (s) => s.nombre },
  {
    clave: 'precio',
    etiqueta: 'Precio ref.',
    numerica: true,
    valor: (s) => (s.precio_ref === null ? '—' : formatoMoneda(s.precio_ref)),
  },
  { clave: 'elegir', etiqueta: '', valor: () => '' },
]
</script>

<template>
  <ModalDialogo :titulo="titulo" :kicker="contexto" @cerrar="emit('cerrar')">
    <div class="app-form">
      <Campo id="bsv-linea" etiqueta="Línea" tipo="select" :opciones="opciones.lineas" :model-value="filtro.linea" @update:model-value="cambiar('linea', $event)" />
      <Campo id="bsv-tipo" etiqueta="Tipo" tipo="select" :opciones="opciones.tipos" :model-value="filtro.tipo" @update:model-value="cambiar('tipo', $event)" />
      <Campo id="bsv-unidad" etiqueta="Unidad" tipo="select" :opciones="opciones.unidades" :model-value="filtro.unidad" @update:model-value="cambiar('unidad', $event)" />
    </div>
    <p class="app-conteo" role="status" aria-live="polite">{{ conteo }}</p>
    <TablaDatos
      :columnas="columnas"
      :filas="opciones.resultados"
      :clave-fila="(s) => s.codigo"
      sin-orden
      :tamano-pagina="0"
      :filas-abribles="false"
      :vacio="{ titulo: 'Sin servicios', sub: 'Cambia la línea, el tipo o la unidad.' }"
    >
      <template #celda-elegir="{ fila }">
        <button
          type="button"
          class="itu-btn itu-btn--secondary itu-btn--s"
          :aria-label="`Elegir ${fila.codigo} · ${fila.nombre}`"
          @click="emit('elegir', fila.codigo)"
        >
          Elegir
        </button>
      </template>
    </TablaDatos>
  </ModalDialogo>
</template>
