import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { traducirError } from '@/dominio/errores'
import { filtrarFacturas, opcionesAnio, totalesListado } from '@/dominio/factura'
import { listarFacturas, listarLineas, type FilaFactura, type FilaLinea } from '@/servicios/facturas'
import { useParametrosStore } from './maestros/parametros'

type EstadoCarga = 'inicial' | 'cargando' | 'lista' | 'error'

const ANIO_RESPALDO = '2026'

export interface DetalleFactura {
  lineas: FilaLinea[]
}

/** Listado de facturas (solo lectura) con sus filtros y el detalle de líneas de una factura. */
export const useFacturacionStore = defineStore('facturacion', () => {
  const filas = ref<FilaFactura[]>([])
  const estado = ref<EstadoCarga>('inicial')
  const error = ref<string | null>(null)
  const busqueda = ref('')

  const parametros = useParametrosStore()

  // Mientras nadie elige un año, se usa el del "hoy" del servidor.
  const anioElegido = ref<string | null>(null)
  const anio = computed<string>({
    get: () => anioElegido.value ?? parametros.hoy?.slice(0, 4) ?? ANIO_RESPALDO,
    set: (valor) => {
      anioElegido.value = valor
    },
  })

  const visibles = computed(() => filtrarFacturas(filas.value, anio.value, busqueda.value))
  const totales = computed(() => totalesListado(visibles.value))
  const aniosDisponibles = computed(() => opcionesAnio(filas.value, parametros.hoy?.slice(0, 4) ?? ANIO_RESPALDO))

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

  return {
    filas,
    estado,
    error,
    anio,
    busqueda,
    visibles,
    totales,
    aniosDisponibles,
    cargar,
    cargarDetalle,
  }
})
