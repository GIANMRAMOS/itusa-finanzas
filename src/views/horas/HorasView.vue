<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import BarraFiltros from '@/components/datos/BarraFiltros.vue'
import EtiquetaEstado from '@/components/datos/EtiquetaEstado.vue'
import TablaDatos from '@/components/datos/TablaDatos.vue'
import type { Columna } from '@/components/datos/tipos'
import EncabezadoPantalla from '@/components/layout/EncabezadoPantalla.vue'
import { usePermisos } from '@/composables/usePermisos'
import { ORIGEN_TICKET } from '@/dominio/catalogos'
import { formatoMoneda } from '@/dominio/dinero'
import { segmentoCorto } from '@/dominio/factura'
import { mesDeFecha, nombreMes } from '@/dominio/fechas'
import { accionBolsa, formatoHoras, subtituloHoras, textoCostoHoraTicket, textoFacturado } from '@/dominio/ticket'
import type { FilaADemanda, FilaBolsa, FilaTicket } from '@/servicios/tickets'
import { useHorasStore } from '@/stores/horas'
import { useParametrosStore } from '@/stores/maestros/parametros'

const store = useHorasStore()
const parametros = useParametrosStore()
const router = useRouter()
const { puede } = usePermisos()

const puedeFacturar = computed(() => puede('factura.registrar'))

const subtitulo = computed(() => {
  const valores = parametros.valores
  return valores ? subtituloHoras({ fraccion: valores.fraccion, minimo: valores.minimo, tarifa: valores.tarifa }) : ''
})

const mesDeBolsa = (b: FilaBolsa): string => mesDeFecha(b.mes)

const columnasADemanda: Columna<FilaADemanda>[] = [
  { clave: 'cliente', etiqueta: 'Cliente', valor: (g) => g.cliente_efectivo_nombre },
  { clave: 'tickets', etiqueta: 'Tickets', numerica: true, valor: (g) => g.tickets },
  { clave: 'horas', etiqueta: 'Horas a cobrar', numerica: true, valor: (g) => formatoHoras(g.horas_cobrar), orden: (g) => g.horas_cobrar },
  { clave: 'monto', etiqueta: 'Por facturar', numerica: true, valor: (g) => formatoMoneda(g.monto), orden: (g) => g.monto },
  { clave: 'accion', etiqueta: '', valor: () => '', sinOrden: true },
]

const pieADemanda = computed(() => [
  'Total',
  String(store.totalADemanda.tickets),
  formatoHoras(store.totalADemanda.horasCobrar),
  formatoMoneda(store.totalADemanda.monto),
  '',
])

const columnasBolsas: Columna<FilaBolsa>[] = [
  { clave: 'mes', etiqueta: 'Mes', valor: (b) => nombreMes(mesDeBolsa(b)) ?? b.mes, orden: (b) => b.mes },
  { clave: 'contrato', etiqueta: 'Contrato', valor: (b) => b.contrato_codigo },
  { clave: 'cliente', etiqueta: 'Cliente', valor: (b) => b.cliente_efectivo_nombre },
  { clave: 'incluidas', etiqueta: 'Incluidas', numerica: true, valor: (b) => formatoHoras(b.incluidas), orden: (b) => b.incluidas },
  { clave: 'consumidas', etiqueta: 'Consumidas', numerica: true, valor: (b) => formatoHoras(b.consumidas), orden: (b) => b.consumidas },
  {
    clave: 'excedente',
    etiqueta: 'Excedente',
    numerica: true,
    valor: (b) => (b.excedente > 0 ? `${formatoHoras(b.excedente)} h` : '0.00'),
    orden: (b) => b.excedente,
    clase: (b) => (b.excedente > 0 ? 'neg' : ''),
  },
  {
    clave: 'monto',
    etiqueta: 'Monto',
    numerica: true,
    valor: (b) => (b.excedente > 0 ? formatoMoneda(b.monto) : '—'),
    orden: (b) => b.monto,
    clase: (b) => (b.excedente > 0 && !b.facturado ? 'neg' : ''),
  },
]

const columnasRegistro: Columna<FilaTicket>[] = [
  { clave: 'ticket', etiqueta: 'Ticket', valor: (t) => t.codigo },
  { clave: 'fecha', etiqueta: 'Fecha', valor: (t) => t.fecha },
  { clave: 'origen', etiqueta: 'Origen', valor: (t) => t.lote_codigo ?? ORIGEN_TICKET[t.origen] ?? t.origen },
  { clave: 'tecnico', etiqueta: 'Técnico', valor: (t) => t.tecnico_nombre },
  { clave: 'cliente', etiqueta: 'Cliente', valor: (t) => t.cliente_efectivo_nombre },
  { clave: 'referencia', etiqueta: 'Referencia', valor: (t) => t.referencia ?? '—' },
  { clave: 'linea-factura', etiqueta: 'Línea de factura', valor: (t) => t.linea_factura ?? '' },
  { clave: 'servicio', etiqueta: 'Servicio', valor: (t) => t.servicio_codigo },
  { clave: 'linea-servicio', etiqueta: 'Línea de servicio', valor: (t) => t.linea_nombre_corto ?? '—' },
  { clave: 'segmento', etiqueta: 'Segmento', valor: (t) => segmentoCorto(t.segmento) },
  { clave: 'descripcion', etiqueta: 'Descripción', valor: (t) => t.descripcion ?? '' },
  { clave: 'horas', etiqueta: 'Invertidas', numerica: true, valor: (t) => formatoHoras(t.horas), orden: (t) => t.horas },
  { clave: 'cobrar', etiqueta: 'A cobrar', numerica: true, valor: (t) => formatoHoras(t.horas_cobrar), orden: (t) => t.horas_cobrar },
  { clave: 'tarifa', etiqueta: 'Tarifa', numerica: true, valor: (t) => formatoMoneda(t.tarifa), orden: (t) => t.tarifa },
  { clave: 'valor', etiqueta: 'Valor a cobrar', numerica: true, valor: (t) => formatoMoneda(t.valor), orden: (t) => t.valor },
  { clave: 'costo-hora', etiqueta: 'Costo hora', numerica: true, valor: (t) => textoCostoHoraTicket(t), orden: (t) => t.costo_hora ?? 0 },
  { clave: 'costo', etiqueta: 'Costo', numerica: true, valor: (t) => formatoMoneda(t.costo), orden: (t) => t.costo },
  { clave: 'margen', etiqueta: 'Margen del ticket', numerica: true, valor: (t) => formatoMoneda(t.margen), orden: (t) => t.margen },
  { clave: 'facturado', etiqueta: 'Facturado', valor: (t) => textoFacturado(t.estado_facturacion) },
]

/** Pie alineado con las columnas: los totales quedan bajo sus cifras. */
const pieRegistro = computed(() => {
  const t = store.totales
  return [
    'Total',
    ...Array.from({ length: 10 }, () => ''),
    formatoHoras(t.horas),
    formatoHoras(t.horasCobrar),
    '',
    formatoMoneda(t.valor),
    '',
    formatoMoneda(t.costo),
    formatoMoneda(t.margen),
    '',
  ]
})

const resumen = computed(() => {
  const n = store.visibles.length
  return `${n.toLocaleString('en-US')} ${n === 1 ? 'ticket' : 'tickets'}`
})

/** Abre una factura con una línea por ticket pendiente del cliente. */
function facturarCliente(grupo: FilaADemanda): void {
  if (!puedeFacturar.value) return
  void router.push({ name: 'facturacion-nueva', query: { tickets: grupo.ticket_ids.join(','), volver: 'horas' } })
}

/** Solo una bolsa con excedente sin facturar abre su factura; las demás no hacen nada. */
function facturarExcedente(bolsa: FilaBolsa): void {
  if (!puedeFacturar.value || accionBolsa(bolsa) === null) return
  void router.push({
    name: 'facturacion-nueva',
    query: { excedente: `${bolsa.contrato_id}:${mesDeBolsa(bolsa)}`, volver: 'horas' },
  })
}

onMounted(() => {
  // Se vuelve a pedir siempre: al regresar de facturar, los pendientes y las bolsas cambiaron.
  void parametros.cargar()
  void store.cargar(true)
})
</script>

<template>
  <EncabezadoPantalla kicker="Operación" titulo="Horas y tickets" :subtitulo="subtitulo">
    <template #acciones>
      <RouterLink v-if="puede('horas.registrar')" :to="{ name: 'horas-nuevo' }" class="itu-btn">Registrar horas</RouterLink>
    </template>
  </EncabezadoPantalla>
  <div class="app-grid">
    <section v-if="store.error" class="itu-card itu-card--bordered app-sec w12">
      <div class="itu-note itu-note--error" role="alert">
        <div>{{ store.error }}</div>
      </div>
    </section>
    <section id="hor-a-demanda" class="itu-card itu-card--bordered app-sec w6" :class="{ attn: store.aDemanda.length > 0 }">
      <div class="app-sec-head">
        <div>
          <h2 class="itu-section-title">A demanda sin facturar</h2>
          <p>Clic en un cliente: abre una factura con una línea por ticket</p>
        </div>
      </div>
      <TablaDatos
        :columnas="columnasADemanda"
        :filas="store.aDemanda"
        :clave-fila="(g) => g.cliente_efectivo_id"
        :pie="pieADemanda"
        :tamano-pagina="0"
        :cargando="store.estado === 'cargando'"
        :filas-abribles="puedeFacturar"
        :vacio="{ titulo: 'Al día', sub: 'No hay horas a demanda pendientes de facturar.' }"
        @abrir="facturarCliente"
      >
        <template #celda-accion="{ fila }">
          <button v-if="puedeFacturar" type="button" class="itu-btn itu-btn--s" @click.stop="facturarCliente(fila)">Facturar</button>
        </template>
      </TablaDatos>
    </section>
    <section id="hor-bolsas" class="itu-card itu-card--bordered app-sec w6">
      <div class="app-sec-head">
        <div>
          <h2 class="itu-section-title">Bolsas de horas del mes</h2>
          <p>Clic en una fila con excedente: crea la factura de horas excedentes</p>
        </div>
      </div>
      <TablaDatos
        :columnas="columnasBolsas"
        :filas="store.bolsas"
        :clave-fila="(b) => `${b.contrato_id}-${b.mes}`"
        :tamano-pagina="0"
        :cargando="store.estado === 'cargando'"
        :filas-abribles="puedeFacturar"
        :vacio="{ titulo: 'Sin contratos con bolsa' }"
        @abrir="facturarExcedente"
      >
        <template #celda-monto="{ fila }">
          <EtiquetaEstado v-if="fila.excedente > 0 && fila.facturado" texto="facturado" />
          <span v-else class="ct">{{ fila.excedente > 0 ? formatoMoneda(fila.monto) : '—' }}</span>
        </template>
      </TablaDatos>
    </section>
    <section id="hor-registro" class="itu-card itu-card--bordered app-sec w12">
      <div class="app-sec-head">
        <div>
          <h2 class="itu-section-title">Registro de horas</h2>
          <p>{{ resumen }}</p>
        </div>
      </div>
      <BarraFiltros v-model:busqueda="store.busqueda" placeholder="Ticket, cliente, técnico o descripción" />
      <TablaDatos
        :columnas="columnasRegistro"
        :filas="store.visibles"
        :clave-fila="(t) => t.id"
        :pie="pieRegistro"
        :cargando="store.estado === 'cargando'"
        :filas-abribles="false"
        :vacio="{ titulo: 'No hay tickets registrados' }"
      >
        <template #celda-facturado="{ fila }">
          <EtiquetaEstado :texto="textoFacturado(fila.estado_facturacion)" />
        </template>
      </TablaDatos>
    </section>
  </div>
  <RouterView />
</template>
