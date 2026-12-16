<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import EtiquetaEstado from '@/components/datos/EtiquetaEstado.vue'
import TablaDatos from '@/components/datos/TablaDatos.vue'
import type { Columna } from '@/components/datos/tipos'
import Campo from '@/components/form/Campo.vue'
import PanelLateral from '@/components/layout/PanelLateral.vue'
import { usePermisos } from '@/composables/usePermisos'
import { formatoMoneda } from '@/dominio/dinero'
import { traducirError } from '@/dominio/errores'
import { esSeleccionable, textoAsignacion, type DestinoLineas } from '@/dominio/factura'
import { validarMotivo } from '@/dominio/validacion'
import type { FilaLinea } from '@/servicios/facturas'
import { useAvisosStore } from '@/stores/avisos'
import { useContratosStore } from '@/stores/maestros/contratos'
import { useProyectosStore } from '@/stores/maestros/proyectos'
import { useVinculoLineasStore } from '@/stores/vinculoLineas'

/*
 * Facturación de un proyecto o contrato: muestra las líneas de factura de su cliente en meses abiertos. Las libres se
 * asignan a este destino, las propias se quitan (con motivo) y las que son de otro destino quedan bloqueadas: para
 * moverlas hay que quitarlas primero desde su destino actual.
 */
const props = defineProps<{ tipo: 'proyecto' | 'contrato'; id: string }>()

const router = useRouter()
const store = useVinculoLineasStore()
const proyectos = useProyectosStore()
const contratos = useContratosStore()
const avisos = useAvisosStore()
const { puede } = usePermisos()

const puedeAsignar = computed(() => puede('factura.asignar'))
const esProyecto = computed(() => props.tipo === 'proyecto')
const nombreTipo = computed(() => (esProyecto.value ? 'Proyecto' : 'Contrato'))
const maestro = computed(() =>
  esProyecto.value ? proyectos.filas.find((p) => p.id === Number(props.id)) : contratos.filas.find((k) => k.id === Number(props.id)),
)
const destino = computed<DestinoLineas | null>(() =>
  maestro.value ? { tipo: props.tipo, id: maestro.value.id, codigo: maestro.value.codigo } : null,
)
const noExiste = computed(() => {
  const listo = (esProyecto.value ? proyectos.estado : contratos.estado) === 'lista'
  return listo && !maestro.value
})

const motivo = ref('')
const quitando = ref(false)
const errorServidor = ref<string | null>(null)
const trabajando = ref(false)
const validacionMotivo = computed(() => validarMotivo(motivo.value))

const asignables = computed(() => store.division.asignables)
const quitables = computed(() => store.division.quitables)

const columnas = computed<Columna<FilaLinea>[]>(() => [
  ...(puedeAsignar.value ? [{ clave: 'sel', etiqueta: '', sinOrden: true, valor: () => '' }] : []),
  { clave: 'factura', etiqueta: 'Factura', valor: (l) => l.num, orden: (l) => l.num },
  { clave: 'fecha', etiqueta: 'Fecha', valor: (l) => l.fecha },
  { clave: 'n', etiqueta: 'Línea', numerica: true, valor: (l) => l.n },
  { clave: 'servicio', etiqueta: 'Servicio', valor: (l) => l.servicio_codigo ?? '—' },
  { clave: 'descripcion', etiqueta: 'Descripción', valor: (l) => l.descripcion },
  { clave: 'subtotal', etiqueta: 'Subtotal', numerica: true, valor: (l) => formatoMoneda(l.subtotal ?? 0), orden: (l) => l.subtotal ?? 0 },
  { clave: 'destino', etiqueta: 'Destino', valor: (l) => (destino.value ? textoAsignacion(store.estadoDe(l), l, destino.value) : '') },
])

const seleccionable = (l: FilaLinea): boolean => esSeleccionable(store.estadoDe(l))
/** Propia = azul; ajena = gris (bloqueada); libre y mes cerrado, según el texto. */
const tonoDe = (l: FilaLinea): 'ink' | 'mut' | undefined => {
  const estado = store.estadoDe(l)
  return estado === 'propia' ? 'ink' : estado === 'libre' ? undefined : 'mut'
}

function cerrar(): void {
  void router.push({ name: esProyecto.value ? 'proyectos-detalle' : 'contratos-detalle', params: { id: props.id } })
}

function cancelarQuitar(): void {
  quitando.value = false
  motivo.value = ''
  errorServidor.value = null
}

/** Ejecuta la acción mostrando el error traducido si falla; con error se conserva la selección. */
async function ejecutar(accion: () => Promise<string>): Promise<void> {
  trabajando.value = true
  errorServidor.value = null
  try {
    avisos.mostrar(await accion())
    cancelarQuitar()
  } catch (e) {
    errorServidor.value = traducirError(e)
  } finally {
    trabajando.value = false
  }
}

const plural = (n: number, uno: string, varios: string): string => `${n} ${n === 1 ? uno : varios}`

const asignar = (): Promise<void> =>
  ejecutar(async () => `${plural(await store.asignar(), 'línea asignada', 'líneas asignadas')} a ${destino.value?.codigo ?? ''}.`)

const confirmarQuitar = (): Promise<void> =>
  ejecutar(async () => `${plural(await store.quitar(motivo.value.trim()), 'línea quitada', 'líneas quitadas')}.`)

// Si la selección cambia y no quedan propias, la sección de quitar se cierra.
watch(quitables, () => {
  if (quitando.value && quitables.value.length === 0) cancelarQuitar()
})

onMounted(async () => {
  await (esProyecto.value ? proyectos.cargar() : contratos.cargar())
  if (maestro.value && destino.value) await store.cargar(maestro.value.cliente_id, destino.value)
})
</script>

<template>
  <PanelLateral
    :kicker="`${nombreTipo}s · ${maestro?.cliente_nombre ?? ''}`"
    :titulo="`Facturación · ${maestro?.codigo ?? nombreTipo}`"
    @cerrar="cerrar"
  >
    <div v-if="noExiste" class="app-empty">
      <b>{{ esProyecto ? 'El proyecto ya no existe' : 'El contrato ya no existe' }}</b>
      <span>Recarga la lista.</span>
    </div>
    <template v-else-if="maestro && destino">
      <section class="itu-card itu-card--bordered app-sec w12">
        <p class="app-txt">
          Líneas de facturas de {{ maestro.cliente_nombre }} en meses abiertos. Una línea va completa a un solo destino:
          para moverla, quítala primero.
        </p>
        <div v-if="store.error || errorServidor" class="itu-note itu-note--error" role="alert">
          <div>{{ errorServidor ?? store.error }}</div>
        </div>

        <div
          v-if="puedeAsignar && (asignables.length > 0 || quitables.length > 0) && !quitando"
          class="app-acts"
          role="group"
          aria-label="Acciones sobre las líneas seleccionadas"
        >
          <button type="button" class="itu-btn itu-btn--s" :disabled="asignables.length === 0 || trabajando" @click="asignar">
            Asignar a {{ destino.codigo }} ({{ asignables.length }} · {{ formatoMoneda(store.totalAsignar) }})
          </button>
          <button
            type="button"
            class="itu-btn itu-btn--secondary itu-btn--s"
            :disabled="quitables.length === 0 || trabajando"
            @click="quitando = true"
          >
            Quitar de {{ destino.codigo }} ({{ quitables.length }} · {{ formatoMoneda(store.totalQuitar) }})
          </button>
          <button type="button" class="itu-btn itu-btn--secondary itu-btn--s" @click="store.limpiarSeleccion()">Limpiar selección</button>
        </div>

        <div v-if="quitando" class="app-form">
          <p class="app-txt s2">
            {{ plural(quitables.length, 'línea queda', 'líneas quedan') }} sin asignar. El motivo queda en la bitácora.
          </p>
          <Campo id="vinc-motivo" v-model="motivo" etiqueta="Motivo" tipo="area" requerido ancho2 :error="validacionMotivo.error ?? undefined" />
          <div class="app-acts s2">
            <button
              type="button"
              class="itu-btn itu-btn--secondary app-dan"
              :disabled="!validacionMotivo.valido || trabajando"
              @click="confirmarQuitar"
            >
              Confirmar quitar
            </button>
            <button type="button" class="itu-btn itu-btn--secondary" :disabled="trabajando" @click="cancelarQuitar">Cancelar</button>
          </div>
        </div>

        <TablaDatos
          :columnas="columnas"
          :filas="store.lineas"
          :clave-fila="(l) => l.id"
          :cargando="store.estado === 'cargando'"
          :filas-abribles="false"
          :vacio="{ titulo: 'Sin líneas', sub: 'Este cliente no tiene líneas de factura en meses abiertos.' }"
        >
          <template #celda-sel="{ fila }">
            <label v-if="seleccionable(fila)" class="itu-check" :class="{ 'itu-check--on': store.seleccion.has(fila.id) }">
              <input
                type="checkbox"
                :checked="store.seleccion.has(fila.id)"
                :aria-label="`Seleccionar la línea ${fila.n} de la factura ${fila.num}`"
                @change="store.alternar(fila)"
              />
              <span class="itu-check__box"></span>
            </label>
          </template>
          <template #celda-destino="{ fila }">
            <EtiquetaEstado
              :texto="destino ? textoAsignacion(store.estadoDe(fila), fila, destino) : ''"
              :tono="tonoDe(fila)"
            />
          </template>
        </TablaDatos>
      </section>
    </template>
  </PanelLateral>
</template>
