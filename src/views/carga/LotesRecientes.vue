<script setup lang="ts">
import { useRouter } from 'vue-router'
import EtiquetaEstado from '@/components/datos/EtiquetaEstado.vue'
import TablaDatos from '@/components/datos/TablaDatos.vue'
import type { Columna } from '@/components/datos/tipos'
import { formatoMoneda } from '@/dominio/dinero'
import type { FilaLote } from '@/servicios/carga'
import { useCargaStore } from '@/stores/carga'

const store = useCargaStore()
const router = useRouter()

const ROTULO_ESTADO: Record<FilaLote['estado'], string> = {
  en_proceso: 'En proceso',
  contabilizado: 'Contabilizado',
  revertido: 'Revertido',
}

const columnas: Columna<FilaLote>[] = [
  { clave: 'codigo', etiqueta: 'Lote', valor: (l) => l.codigo, orden: (l) => l.id },
  { clave: 'fecha', etiqueta: 'Fecha', valor: (l) => l.cargado_en.slice(0, 10) },
  { clave: 'archivo', etiqueta: 'Archivo', valor: (l) => l.archivo },
  { clave: 'documentos', etiqueta: 'Documentos', numerica: true, valor: (l) => l.documentos_n, orden: (l) => l.documentos_n },
  { clave: 'monto', etiqueta: 'Monto', numerica: true, valor: (l) => formatoMoneda(l.monto), orden: (l) => l.monto },
  { clave: 'estado', etiqueta: 'Estado', valor: (l) => ROTULO_ESTADO[l.estado] },
]

function abrir(lote: FilaLote): void {
  void router.push({ name: 'carga-lote', params: { id: lote.id } })
}
</script>

<template>
  <section class="itu-card itu-card--bordered app-sec w12">
    <div class="app-sec-head">
      <div>
        <h2 class="itu-section-title">Lotes recientes</h2>
        <p>Abre un lote para ver sus documentos o revertirlo.</p>
      </div>
    </div>
    <div v-if="store.errorLotes" class="itu-note itu-note--error" role="alert">
      <div>{{ store.errorLotes }}</div>
    </div>
    <TablaDatos
      :columnas="columnas"
      :filas="store.lotes"
      :clave-fila="(l) => l.id"
      :tamano-pagina="10"
      :cargando="store.estadoLotes === 'cargando'"
      :vacio="{ titulo: 'Aún no hay lotes', sub: 'Los lotes aparecen al contabilizar una carga.' }"
      @abrir="abrir"
    >
      <template #celda-estado="{ fila }">
        <EtiquetaEstado :texto="ROTULO_ESTADO[fila.estado]" :tono="fila.estado === 'revertido' ? 'mut' : 'ink'" />
      </template>
    </TablaDatos>
  </section>
</template>
