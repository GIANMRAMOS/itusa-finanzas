<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import EtiquetaEstado from '@/components/datos/EtiquetaEstado.vue'
import TablaDatos from '@/components/datos/TablaDatos.vue'
import TarjetasKpi from '@/components/datos/TarjetasKpi.vue'
import type { Columna } from '@/components/datos/tipos'
import ZonaEliminar from '@/components/form/ZonaEliminar.vue'
import PanelLateral from '@/components/layout/PanelLateral.vue'
import { usePermisos } from '@/composables/usePermisos'
import { ESTADO_CLIENTE, ESTADO_FACTURA, SEGMENTO_FACTURA, TIPO_CLIENTE } from '@/dominio/catalogos'
import { textoUnificacion } from '@/dominio/cliente'
import { formatoMoneda } from '@/dominio/dinero'
import { traducirError } from '@/dominio/errores'
import { listarContratosDeCliente, listarFacturasDeCliente, type FilaCliente, type FilaFacturaDeCliente } from '@/servicios/clientes'
import { useAvisosStore } from '@/stores/avisos'
import { useClientesStore } from '@/stores/maestros/clientes'

const props = defineProps<{ id: string }>()

const router = useRouter()
const store = useClientesStore()
const avisos = useAvisosStore()
const { puede } = usePermisos()

const facturas = ref<FilaFacturaDeCliente[]>([])
const contratos = ref<string[]>([])
const errorServidor = ref<string | null>(null)
const unificando = ref(false)

const cliente = computed(() => store.filas.find((c) => c.id === Number(props.id)))
const parecidos = computed(() => (cliente.value ? (store.porId.get(cliente.value.id) ?? []) : []))
const estaUnificado = computed(() => !!cliente.value?.unificado_en)
const estadoTexto = computed(() =>
  cliente.value?.unificado_en ? 'Unificado' : (ESTADO_CLIENTE[cliente.value?.estado ?? ''] ?? ''),
)
const tipoTexto = computed(() => TIPO_CLIENTE[cliente.value?.tipo ?? ''] ?? 'sin tipo')

const kpis = computed(() => [
  { etiqueta: 'facturas', valor: (cliente.value?.facturas ?? 0).toLocaleString('en-US'), nota: 'incluye unificados' },
  { etiqueta: 'facturado histórico', valor: formatoMoneda(cliente.value?.facturado ?? 0), nota: 'solo emitidas', clave: true },
  { etiqueta: 'contratos', valor: contratos.value.length, nota: contratos.value.join(', ') || 'ninguno' },
])

const filasAtributos = computed(() => {
  const c = cliente.value
  if (!c) return []
  return [
    { atributo: 'Tipo', valor: tipoTexto.value },
    { atributo: 'Estado', valor: c.unificado_en ? `Unificado en ${c.unificado_en_nombre ?? ''}` : (ESTADO_CLIENTE[c.estado] ?? c.estado) },
    { atributo: 'Industria', valor: c.industria ?? '' },
    { atributo: 'Contacto', valor: c.contacto ?? '' },
    { atributo: 'Correo', valor: c.correo ?? '' },
    { atributo: 'Alias', valor: c.alias.join(', ') || '—' },
    { atributo: 'Notas', valor: c.notas || '—' },
  ]
})

const columnasAtributos: Columna<{ atributo: string; valor: string }>[] = [
  { clave: 'atributo', etiqueta: 'Atributo', valor: (f) => f.atributo },
  { clave: 'valor', etiqueta: 'Valor', valor: (f) => f.valor },
]

const columnasParecidos: Columna<FilaCliente>[] = [
  { clave: 'nombre', etiqueta: 'Cliente parecido', valor: (c) => c.nombre },
  { clave: 'facturas', etiqueta: 'Facturas', numerica: true, valor: (c) => c.facturas },
  { clave: 'facturado', etiqueta: 'Facturado', numerica: true, valor: (c) => formatoMoneda(c.facturado), orden: (c) => c.facturado },
  { clave: 'estado', etiqueta: 'Estado', valor: (c) => ESTADO_CLIENTE[c.estado] ?? c.estado },
  { clave: 'accion', etiqueta: '', valor: () => '', sinOrden: true },
]

const columnasFacturas: Columna<FilaFacturaDeCliente>[] = [
  { clave: 'num', etiqueta: 'Factura', valor: (f) => f.num },
  { clave: 'fecha', etiqueta: 'Fecha', valor: (f) => f.fecha },
  { clave: 'segmento', etiqueta: 'Segmento', valor: (f) => SEGMENTO_FACTURA[f.segmento] ?? f.segmento },
  { clave: 'estado', etiqueta: 'Estado', valor: (f) => ESTADO_FACTURA[f.estado] ?? f.estado },
  { clave: 'total', etiqueta: 'Total', numerica: true, valor: (f) => formatoMoneda(f.total), orden: (f) => f.total },
]

/** Tras eliminar, se recarga el listado de clientes y se vuelve a él. */
async function alEliminar(): Promise<void> {
  await store.cargar(true)
  cerrar()
}

function cerrar(): void {
  void router.push({ name: 'clientes' })
}

async function cargarDetalle(): Promise<void> {
  const idNumerico = Number(props.id)
  try {
    const [listaFacturas, listaContratos] = await Promise.all([
      listarFacturasDeCliente(idNumerico),
      listarContratosDeCliente(idNumerico),
    ])
    facturas.value = listaFacturas
    contratos.value = listaContratos
  } catch (e) {
    errorServidor.value = traducirError(e)
  }
}

async function unificar(destino: FilaCliente): Promise<void> {
  const origen = cliente.value
  if (!origen) return
  unificando.value = true
  errorServidor.value = null
  try {
    await store.unificar(origen.id, destino.id)
    avisos.mostrar(`${origen.nombre} unificado en ${destino.nombre}.`)
    cerrar()
  } catch (e) {
    errorServidor.value = traducirError(e)
  } finally {
    unificando.value = false
  }
}

watch(() => props.id, () => void cargarDetalle())
onMounted(() => {
  void store.cargar()
  void cargarDetalle()
})
</script>

<template>
  <PanelLateral kicker="Clientes" :titulo="cliente?.nombre ?? 'Cliente'" @cerrar="cerrar">
    <div v-if="!cliente && store.estado !== 'cargando' && store.estado !== 'inicial'" class="app-empty">
      <b>El cliente ya no existe</b>
      <span>Recarga la lista.</span>
    </div>
    <template v-else-if="cliente">
      <div v-if="errorServidor" class="itu-note itu-note--error" role="alert">
        <div>{{ errorServidor }}</div>
      </div>
      <section class="itu-card itu-card--bordered app-sec w12">
        <div class="app-acts">
          <EtiquetaEstado :texto="estadoTexto" />
          <EtiquetaEstado :texto="tipoTexto" />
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
        <div v-if="puede('maestros.editar') && !estaUnificado" class="app-acts">
          <RouterLink :to="{ name: 'clientes-editar', params: { id: cliente.id } }" class="itu-btn itu-btn--secondary">
            Editar cliente
          </RouterLink>
        </div>
      </section>

      <section v-if="!estaUnificado" class="itu-card itu-card--bordered app-sec w12">
        <div class="app-sec-head"><div><h2 class="itu-section-title">Posibles duplicados</h2></div></div>
        <template v-if="parecidos.length">
          <p class="app-txt">
            Unificar suma el historial de «{{ cliente.nombre }}» al destino y guarda su nombre como alias. Queda en la bitácora.
          </p>
          <p class="app-txt">{{ textoUnificacion(cliente.nombre, cliente.facturas, cliente.facturado) }}.</p>
        </template>
        <TablaDatos
          :columnas="columnasParecidos"
          :filas="parecidos"
          :clave-fila="(c) => c.id"
          sin-orden
          :tamano-pagina="0"
          :filas-abribles="false"
          :vacio="{ titulo: 'Sin parecidos', sub: 'Ningún otro cliente se parece a este nombre.' }"
        >
          <template #celda-estado="{ fila }">
            <EtiquetaEstado :texto="ESTADO_CLIENTE[fila.estado] ?? fila.estado" />
          </template>
          <template #celda-accion="{ fila }">
            <button
              v-if="puede('maestros.editar')"
              type="button"
              class="itu-btn itu-btn--s"
              :disabled="unificando"
              @click.stop="unificar(fila)"
            >
              Unificar en {{ fila.nombre }}
            </button>
          </template>
        </TablaDatos>
      </section>

      <section class="itu-card itu-card--bordered app-sec w12">
        <div class="app-sec-head"><div><h2 class="itu-section-title">Facturas</h2></div></div>
        <TablaDatos
          :columnas="columnasFacturas"
          :filas="facturas"
          :clave-fila="(f) => f.num"
          :tamano-pagina="10"
          :filas-abribles="false"
          :vacio="{ titulo: 'Sin facturas' }"
        />
      </section>

      <ZonaEliminar tipo="cliente" :clave="cliente.id" :nombre="cliente.nombre" @eliminado="alEliminar" />
    </template>
  </PanelLateral>
</template>
