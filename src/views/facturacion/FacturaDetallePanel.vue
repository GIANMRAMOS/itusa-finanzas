<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import EtiquetaEstado from '@/components/datos/EtiquetaEstado.vue'
import TablaDatos from '@/components/datos/TablaDatos.vue'
import TarjetasKpi from '@/components/datos/TarjetasKpi.vue'
import type { Columna } from '@/components/datos/tipos'
import PanelLateral from '@/components/layout/PanelLateral.vue'
import { TIPOS_SERVICIO } from '@/dominio/catalogos'
import { formatoMoneda } from '@/dominio/dinero'
import { traducirError } from '@/dominio/errores'
import { estadoCobro, ETIQUETA_COBRO, segmentoFactura, textoDestino, textoOrigen } from '@/dominio/factura'
import type { FilaFactura, FilaLinea } from '@/servicios/facturas'
import { useFacturacionStore } from '@/stores/facturacion'

const props = defineProps<{ num: string }>()

const router = useRouter()
const store = useFacturacionStore()

const lineas = ref<FilaLinea[]>([])
const errorServidor = ref<string | null>(null)

const factura = computed(() => store.filas.find((f) => f.num === Number(props.num)))
const noExiste = computed(() => !factura.value && (store.estado === 'lista' || store.estado === 'error'))

const kpis = computed(() => {
  const f = factura.value
  if (!f) return []
  return [{ etiqueta: 'total', valor: formatoMoneda(f.total), nota: `${f.n_lineas} líneas`, clave: true }]
})

/** 'Pagada el 2026-11-28 · por Nombre' o 'Pendiente de pago'. */
function textoPago(f: FilaFactura): string {
  if (!f.cobrada_el) return ETIQUETA_COBRO.pendiente
  return f.cobro_registrado_por_nombre ? `Pagada el ${f.cobrada_el} · por ${f.cobro_registrado_por_nombre}` : `Pagada el ${f.cobrada_el}`
}

const filasAtributos = computed(() => {
  const f = factura.value
  if (!f) return []
  return [
    { atributo: 'Cliente', valor: f.cliente_efectivo_nombre },
    { atributo: 'Fecha', valor: f.fecha },
    { atributo: 'Segmento', valor: segmentoFactura(f) },
    { atributo: 'Referencia', valor: f.referencia ?? (f.destino === 'repartida' ? 'Repartida entre varios destinos' : 'Sin referencia') },
    { atributo: 'Origen', valor: textoOrigen(f.origen, f.lote_codigo) },
    { atributo: 'Pago', valor: textoPago(f) },
  ]
})

const columnasAtributos: Columna<{ atributo: string; valor: string }>[] = [
  { clave: 'atributo', etiqueta: 'Atributo', valor: (f) => f.atributo },
  { clave: 'valor', etiqueta: 'Valor', valor: (f) => f.valor },
]

const dinero = (n: number | null): string => (n === null ? '—' : formatoMoneda(n))

const columnasLineas = computed<Columna<FilaLinea>[]>(() => {
  const f = factura.value
  const periodo = f?.desde ? `${f.desde} a ${f.hasta ?? ''}` : '—'
  return [
    { clave: 'n', etiqueta: 'N°', valor: (l) => l.n },
    { clave: 'codigo', etiqueta: 'Código', valor: (l) => l.servicio_codigo ?? '—' },
    { clave: 'linea', etiqueta: 'Línea de servicio', valor: (l) => l.linea_nombre_corto ?? '—' },
    { clave: 'tipo', etiqueta: 'Tipo', valor: (l) => TIPOS_SERVICIO[l.tipo ?? ''] ?? '—' },
    { clave: 'descripcion', etiqueta: 'Descripción', valor: (l) => l.descripcion },
    { clave: 'periodo', etiqueta: 'Periodo de servicio', valor: () => periodo },
    { clave: 'cantidad', etiqueta: 'Cant.', numerica: true, valor: (l) => l.cantidad ?? '—' },
    { clave: 'precio', etiqueta: 'Precio', numerica: true, valor: (l) => dinero(l.precio) },
    { clave: 'subtotal', etiqueta: 'Subtotal', numerica: true, valor: (l) => dinero(l.subtotal) },
    { clave: 'destino', etiqueta: 'Destino', valor: (l) => textoDestino(l) },
  ]
})

const pieLineas = computed(() => {
  const f = factura.value
  if (!f) return []
  return ['', '', '', '', '', '', '', 'Total', formatoMoneda(f.total), '']
})

function cerrar(): void {
  void router.push({ name: 'facturacion' })
}

async function cargarDetalle(): Promise<void> {
  const f = factura.value
  if (!f) return
  try {
    const detalle = await store.cargarDetalle(f.id)
    lineas.value = detalle.lineas
  } catch (e) {
    errorServidor.value = traducirError(e)
  }
}

watch(() => factura.value?.id, () => void cargarDetalle())
onMounted(async () => {
  await store.cargar()
  await cargarDetalle()
})
</script>

<template>
  <PanelLateral kicker="Facturación" :titulo="`Factura ${num}`" @cerrar="cerrar">
    <div v-if="noExiste" class="app-empty">
      <b>La factura ya no existe</b>
      <span>Recarga la lista.</span>
    </div>
    <template v-else-if="factura">
      <div v-if="errorServidor" class="itu-note itu-note--error" role="alert">
        <div>{{ errorServidor }}</div>
      </div>
      <section class="itu-card itu-card--bordered app-sec w12">
        <div class="app-acts">
          <EtiquetaEstado :texto="segmentoFactura(factura)" />
          <EtiquetaEstado :texto="textoOrigen(factura.origen, factura.lote_codigo)" />
          <EtiquetaEstado :texto="ETIQUETA_COBRO[estadoCobro(factura)]" :tono="factura.cobrada_el ? 'ink' : undefined" />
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

      <section class="itu-card itu-card--bordered app-sec w12">
        <div class="app-sec-head"><div><h2 class="itu-section-title">Líneas</h2></div></div>
        <TablaDatos
          :columnas="columnasLineas"
          :filas="lineas"
          :clave-fila="(l) => l.id"
          :pie="pieLineas"
          sin-orden
          :tamano-pagina="0"
          :filas-abribles="false"
          :vacio="{ titulo: 'Sin líneas' }"
        />
      </section>
    </template>
  </PanelLateral>
</template>
