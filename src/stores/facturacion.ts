import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { traducirError } from '@/dominio/errores'
import {
  dividirSeleccion,
  filtrarFacturas,
  MAX_SELECCION_COBRO,
  opcionesAnio,
  totalesListado,
  type FiltroCobro,
} from '@/dominio/factura'
import {
  listarFacturas,
  listarLineas,
  marcarFacturasPagadas,
  quitarPagoFacturas,
  type FilaFactura,
  type FilaLinea,
} from '@/servicios/facturas'
import { useParametrosStore } from './maestros/parametros'

type EstadoCarga = 'inicial' | 'cargando' | 'lista' | 'error'

const ANIO_RESPALDO = '2026'

export interface DetalleFactura {
  lineas: FilaLinea[]
}

/** Listado de facturas con sus filtros, la selección para marcar o quitar «pagada» y el detalle de líneas de una factura. */
export const useFacturacionStore = defineStore('facturacion', () => {
  const filas = ref<FilaFactura[]>([])
  const estado = ref<EstadoCarga>('inicial')
  const error = ref<string | null>(null)
  const busqueda = ref('')
  const filtroCobro = ref<FiltroCobro>('todas')
  /** Ids de las facturas seleccionadas para una acción masiva de pago. */
  const seleccion = ref<Set<number>>(new Set())

  const parametros = useParametrosStore()

  // Mientras nadie elige un año, se usa el del "hoy" del servidor.
  const anioElegido = ref<string | null>(null)
  const anio = computed<string>({
    get: () => anioElegido.value ?? parametros.hoy?.slice(0, 4) ?? ANIO_RESPALDO,
    set: (valor) => {
      anioElegido.value = valor
    },
  })

  const visibles = computed(() => filtrarFacturas(filas.value, anio.value, busqueda.value, filtroCobro.value))
  const totales = computed(() => totalesListado(visibles.value))
  const aniosDisponibles = computed(() => opcionesAnio(filas.value, parametros.hoy?.slice(0, 4) ?? ANIO_RESPALDO))

  /** Solo cuentan las seleccionadas que siguen visibles; marcables = pendientes de pago, quitables = pagadas. */
  const seleccionadas = computed(() => visibles.value.filter((f) => seleccion.value.has(f.id)))
  const division = computed(() => dividirSeleccion(visibles.value, seleccion.value))
  const puedeSeleccionarTodas = computed(() => visibles.value.length > 0 && visibles.value.length <= MAX_SELECCION_COBRO)

  function alternar(id: number): void {
    const nueva = new Set(seleccion.value)
    if (nueva.has(id)) nueva.delete(id)
    else nueva.add(id)
    seleccion.value = nueva
  }

  /** Selecciona todas las filtradas; si superan el tope de la acción masiva no selecciona ninguna. */
  function seleccionarFiltradas(): void {
    if (!puedeSeleccionarTodas.value) return
    seleccion.value = new Set(visibles.value.map((f) => f.id))
  }

  function limpiarSeleccion(): void {
    seleccion.value = new Set()
  }

  // Al cambiar de filtro se limpia la selección para no actuar sobre filas ocultas.
  watch([anio, busqueda, filtroCobro], limpiarSeleccion)

  /** Sin `forzar`, solo carga la primera vez. */
  async function cargar(forzar = false): Promise<void> {
    if (!forzar && (estado.value === 'lista' || estado.value === 'cargando')) return
    estado.value = 'cargando'
    error.value = null
    try {
      filas.value = await listarFacturas()
      estado.value = 'lista'
    } catch (e) {
      error.value = traducirError(e)
      estado.value = 'error'
    }
  }

  /** Líneas de la factura. */
  async function cargarDetalle(id: number): Promise<DetalleFactura> {
    return { lineas: await listarLineas(id) }
  }

  /** Marca como pagadas las pendientes de la selección con una sola fecha; recarga y limpia. Relanza el error. */
  async function marcarPagadas(fecha: string): Promise<number> {
    const ids = division.value.marcables.map((f) => f.id)
    if (ids.length === 0) return 0
    const n = await marcarFacturasPagadas(ids, fecha)
    await cargar(true)
    limpiarSeleccion()
    return n
  }

  /** Quita la marca de pagada a las pagadas de la selección; recarga y limpia. Relanza el error. */
  async function quitarPagada(motivo: string): Promise<number> {
    const ids = division.value.quitables.map((f) => f.id)
    if (ids.length === 0) return 0
    const n = await quitarPagoFacturas(ids, motivo)
    await cargar(true)
    limpiarSeleccion()
    return n
  }

  return {
    filas,
    estado,
    error,
    anio,
    busqueda,
    filtroCobro,
    seleccion,
    seleccionadas,
    division,
    puedeSeleccionarTodas,
    visibles,
    totales,
    aniosDisponibles,
    cargar,
    cargarDetalle,
    alternar,
    seleccionarFiltradas,
    limpiarSeleccion,
    marcarPagadas,
    quitarPagada,
  }
})
