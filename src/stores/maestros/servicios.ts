import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { traducirError } from '@/dominio/errores'
import { agruparPorLinea, CHIP_TODAS, estadoDeChip, filtrarServicios, lineaDeChip } from '@/dominio/servicio'
import {
  actualizarServicio,
  actualizarSubservicio,
  crearServicio,
  crearSubservicio,
  listarServicios,
  listarSubservicios,
  type DatosServicio,
  type DatosSubservicio,
  type FilaServicio,
  type FilaSubservicio,
} from '@/servicios/servicios'

type EstadoCarga = 'inicial' | 'cargando' | 'lista' | 'error'

/** Catálogo de servicios y filtros: lo comparten el listado, su panel y los contratos. */
export const useServiciosStore = defineStore('servicios', () => {
  const filas = ref<FilaServicio[]>([])
  const subservicios = ref<FilaSubservicio[]>([])
  const estado = ref<EstadoCarga>('inicial')
  const error = ref<string | null>(null)
  const chip = ref(CHIP_TODAS)
  const busqueda = ref('')

  const visibles = computed(() => filtrarServicios(filas.value, lineaDeChip(chip.value), busqueda.value, estadoDeChip(chip.value)))

  /** Servicios visibles agrupados por línea y, dentro de cada una, por subservicio y tipo. */
  const grupos = computed(() => agruparPorLinea(visibles.value, subservicios.value))

  /** Sin `forzar`, solo carga la primera vez. */
  async function cargar(forzar = false): Promise<void> {
    if (!forzar && (estado.value === 'lista' || estado.value === 'cargando')) return
    estado.value = 'cargando'
    error.value = null
    try {
      const [servicios, subs] = await Promise.all([listarServicios(), listarSubservicios()])
      filas.value = servicios
      subservicios.value = subs
      estado.value = 'lista'
    } catch (e) {
      error.value = traducirError(e)
      estado.value = 'error'
    }
  }

  /** Crea o actualiza (según `existe`) y recarga. Los errores del servidor los muestra quien llama. */
  async function guardar(codigo: string, datos: DatosServicio, existe: boolean): Promise<void> {
    if (existe) await actualizarServicio(codigo, datos)
    else await crearServicio(codigo, datos)
    await cargar(true)
  }

  /** Alta de un subservicio nuevo (nivel 2) y recarga. */
  async function guardarSubservicioNuevo(linea: string, codigo: string, nombre: string): Promise<void> {
    await crearSubservicio(linea, codigo, nombre)
    await cargar(true)
  }

  /** Cambia el nombre o el estado de un subservicio y recarga. */
  async function actualizarSubservicioExistente(linea: string, codigo: string, datos: DatosSubservicio): Promise<void> {
    await actualizarSubservicio(linea, codigo, datos)
    await cargar(true)
  }

  return {
    filas,
    subservicios,
    estado,
    error,
    chip,
    busqueda,
    visibles,
    grupos,
    cargar,
    guardar,
    guardarSubservicioNuevo,
    actualizarSubservicioExistente,
  }
})
