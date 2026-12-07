<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import EtiquetaEstado from '@/components/datos/EtiquetaEstado.vue'
import TablaDatos from '@/components/datos/TablaDatos.vue'
import TarjetasKpi from '@/components/datos/TarjetasKpi.vue'
import type { Columna } from '@/components/datos/tipos'
import Campo from '@/components/form/Campo.vue'
import PanelLateral from '@/components/layout/PanelLateral.vue'
import { usePermisos } from '@/composables/usePermisos'
import { ESTADO_FACTURA, TIPOS_SERVICIO } from '@/dominio/catalogos'
import { formatoMoneda, formatoPorcentaje } from '@/dominio/dinero'
import { traducirError } from '@/dominio/errores'
import { segmentoCorto, situacionDetalle, textoOrigen, validarMotivo } from '@/dominio/factura'
import type { FilaEgresoVinculado, FilaLinea } from '@/servicios/facturas'
import { useAvisosStore } from '@/stores/avisos'
import { useFacturacionStore } from '@/stores/facturacion'

const props = defineProps<{ num: string }>()

const router = useRouter()
const store = useFacturacionStore()
const avisos = useAvisosStore()
const { puede } = usePermisos()

const lineas = ref<FilaLinea[]>([])
const egresos = ref<FilaEgresoVinculado[]>([])
const errorServidor = ref<string | null>(null)
const trabajando = ref(false)
const anulando = ref(false)
const motivo = ref('')

const factura = computed(() => store.filas.find((f) => f.num === Number(props.num)))
const noExiste = computed(() => !factura.value && (store.estado === 'lista' || store.estado === 'error'))
const situacion = computed(() => (factura.value ? situacionDetalle(factura.value) : null))
const validacionMotivo = computed(() => validarMotivo(motivo.value))
const hayEgresoEnlazable = computed(() => router.hasRoute('egresos-detalle'))

const puedeEditar = computed(() => puede('factura.registrar') && !!situacion.value?.acciones.includes('editar'))
const puedeEliminar = computed(() => puede('factura.registrar') && !!situacion.value?.acciones.includes('eliminar'))
const puedeAnular = computed(() => puede('factura.anular') && !!situacion.value?.acciones.includes('anular'))

const kpis = computed(() => {
  const f = factura.value
  if (!f) return []
  return [
    { etiqueta: 'total', valor: formatoMoneda(f.total), nota: `${f.n_lineas} líneas`, clave: true },
    { etiqueta: 'costo vinculado', valor: formatoMoneda(f.costo_directo), nota: `${egresos.value.length} egresos` },
    { etiqueta: 'mano de obra vinculada', valor: formatoMoneda(f.mano_obra), nota: 'horas con esta línea' },
    { etiqueta: 'margen', valor: formatoMoneda(f.margen), nota: formatoPorcentaje(f.margen, f.total) },
  ]
})

const filasAtributos = computed(() => {
  const f = factura.value
  if (!f) return []
  const filas = [
    { atributo: 'Cliente', valor: f.cliente_efectivo_nombre },
    { atributo: 'Fecha', valor: f.fecha },
    { atributo: 'Segmento', valor: segmentoCorto(f.segmento) },
    { atributo: 'Referencia', valor: f.referencia ?? 'Sin referencia' },
    { atributo: 'Origen', valor: textoOrigen(f.origen, f.lote_codigo) },
  ]
  if (f.motivo_anulacion) filas.push({ atributo: 'Motivo de anulación', valor: f.motivo_anulacion })
  return filas
})

const columnasAtributos: Columna<{ atributo: string; valor: string }>[] = [
  { clave: 'atributo', etiqueta: 'Atributo', valor: (f) => f.atributo },
  { clave: 'valor', etiqueta: 'Valor', valor: (f) => f.valor },
]

const dinero = (n: number | null): string => (n === null ? '—' : formatoMoneda(n))
const claseMargen = (l: FilaLinea): string => (l.margen < 0 ? 'neg' : '')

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
    { clave: 'costo', etiqueta: 'Costo directo', numerica: true, valor: (l) => formatoMoneda(l.costo_directo) },
    { clave: 'mano', etiqueta: 'Mano de obra', numerica: true, valor: (l) => formatoMoneda(l.mano_obra) },
    { clave: 'margen', etiqueta: 'Margen', numerica: true, valor: (l) => formatoMoneda(l.margen), clase: claseMargen },
    {
      clave: 'margen-pct',
      etiqueta: 'Margen %',
      numerica: true,
      valor: (l) => formatoPorcentaje(l.margen, l.subtotal ?? 0),
      clase: claseMargen,
    },
  ]
})

const pieLineas = computed(() => {
  const f = factura.value
  if (!f) return []
  return ['', '', '', '', '', '', '', 'Total', formatoMoneda(f.total), formatoMoneda(f.costo_directo), formatoMoneda(f.mano_obra), formatoMoneda(f.margen), formatoPorcentaje(f.margen, f.total)]
})

/** "3884-2": número de la factura y de la línea a la que está vinculado el egreso. */
function etiquetaLinea(egreso: FilaEgresoVinculado): string {
  const linea = lineas.value.find((l) => l.id === egreso.factura_linea_id)
  return `${props.num}-${linea?.n ?? ''}`
}

const columnasEgresos: Columna<FilaEgresoVinculado>[] = [
  { clave: 'fecha', etiqueta: 'Fecha', valor: (e) => e.fecha },
  { clave: 'proveedor', etiqueta: 'Proveedor', valor: (e) => e.proveedor },
  { clave: 'subcategoria', etiqueta: 'Subcategoría', valor: (e) => e.subcategoria },
  { clave: 'linea', etiqueta: 'Línea', valor: etiquetaLinea },
  { clave: 'estado', etiqueta: 'Estado', valor: (e) => textoEstadoEgreso(e.estado) },
  { clave: 'monto', etiqueta: 'Monto', numerica: true, valor: (e) => formatoMoneda(e.monto), orden: (e) => e.monto },
]

function textoEstadoEgreso(estado: string): string {
  return estado.charAt(0).toUpperCase() + estado.slice(1)
}

function cerrar(): void {
  void router.push({ name: 'facturacion' })
}

async function cargarDetalle(): Promise<void> {
  const f = factura.value
  if (!f) return
  try {
    const detalle = await store.cargarDetalle(f.id)
    lineas.value = detalle.lineas
    egresos.value = detalle.egresos
  } catch (e) {
    errorServidor.value = traducirError(e)
  }
}

/** Ejecuta una acción del servidor mostrando el error traducido si falla. */
async function ejecutar(accion: () => Promise<void>, aviso: string): Promise<void> {
  trabajando.value = true
  errorServidor.value = null
  try {
    await accion()
    avisos.mostrar(aviso)
    cerrar()
  } catch (e) {
    errorServidor.value = traducirError(e)
  } finally {
    trabajando.value = false
  }
}

async function eliminar(): Promise<void> {
  const f = factura.value
  if (!f) return
  await ejecutar(() => store.eliminarBorrador(f.id), `Borrador ${f.num} eliminado.`)
}

async function confirmarAnulacion(): Promise<void> {
  const f = factura.value
  if (!f || !validacionMotivo.value.valido) return
  await ejecutar(() => store.anular(f.id, motivo.value.trim()), `Factura ${f.num} anulada.`)
}

function cancelarAnulacion(): void {
  anulando.value = false
  motivo.value = ''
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
          <EtiquetaEstado :texto="ESTADO_FACTURA[factura.estado] ?? factura.estado" />
          <EtiquetaEstado :texto="segmentoCorto(factura.segmento)" />
          <EtiquetaEstado :texto="textoOrigen(factura.origen, factura.lote_codigo)" />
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

      <section v-if="situacion?.alerta" class="itu-card itu-card--bordered app-sec w12">
        <div
          class="itu-note"
          :class="{ 'itu-note--error': situacion.alerta.tipo === 'err' }"
          :role="situacion.alerta.tipo === 'err' ? 'alert' : 'status'"
        >
          <div>
            <b>{{ situacion.alerta.texto }}</b>
            <div v-if="situacion.alerta.detalle">{{ situacion.alerta.detalle }}</div>
          </div>
        </div>
      </section>

      <section v-if="anulando && puedeAnular" class="itu-card itu-card--bordered app-sec w12">
        <div class="app-sec-head"><div><h2 class="itu-section-title">Anular factura</h2></div></div>
        <p class="app-txt">La factura queda en la bitácora con su motivo; sus tickets vuelven a «sin facturar».</p>
        <div class="app-form">
          <Campo
            id="fac-motivo"
            v-model="motivo"
            etiqueta="Motivo"
            tipo="area"
            requerido
            ancho2
            :error="validacionMotivo.error ?? undefined"
          />
        </div>
        <div class="app-acts">
          <button
            type="button"
            class="itu-btn itu-btn--secondary app-dan"
            :disabled="!validacionMotivo.valido || trabajando"
            @click="confirmarAnulacion"
          >
            Confirmar anulación
          </button>
          <button type="button" class="itu-btn itu-btn--secondary" @click="cancelarAnulacion">Cancelar</button>
        </div>
      </section>

      <section v-if="puedeEditar || puedeEliminar || (puedeAnular && !anulando)" class="itu-card itu-card--bordered app-sec w12">
        <div class="app-acts">
          <RouterLink
            v-if="puedeEditar"
            :to="{ name: 'facturacion-editar', params: { num: factura.num } }"
            class="itu-btn"
          >
            Editar y emitir
          </RouterLink>
          <button v-if="puedeEliminar" type="button" class="itu-btn itu-btn--secondary app-dan" :disabled="trabajando" @click="eliminar">
            Eliminar borrador
          </button>
          <button v-if="puedeAnular && !anulando" type="button" class="itu-btn itu-btn--secondary app-dan" @click="anulando = true">
            Anular factura
          </button>
        </div>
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

      <section class="itu-card itu-card--bordered app-sec w12">
        <div class="app-sec-head"><div><h2 class="itu-section-title">Egresos vinculados</h2></div></div>
        <TablaDatos
          :columnas="columnasEgresos"
          :filas="egresos"
          :clave-fila="(e) => e.id"
          sin-orden
          :tamano-pagina="0"
          :filas-abribles="false"
          :vacio="{ titulo: 'Sin egresos vinculados' }"
        >
          <template #celda-proveedor="{ fila }">
            <RouterLink v-if="hayEgresoEnlazable" :to="{ name: 'egresos-detalle', params: { id: fila.id } }" class="app-lnk">
              {{ fila.proveedor }}
            </RouterLink>
            <span v-else class="ct">{{ fila.proveedor }}</span>
          </template>
          <template #celda-estado="{ fila }">
            <EtiquetaEstado :texto="textoEstadoEgreso(fila.estado)" />
          </template>
        </TablaDatos>
      </section>
    </template>
  </PanelLateral>
</template>
