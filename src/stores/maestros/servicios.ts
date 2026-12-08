import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { traducirError } from '@/dominio/errores'
import { CHIP_TODAS, estadoDeChip, filtrarServicios, lineaDeChip } from '@/dominio/servicio'
import {
  actualizarServicio,
  crearServicio,
  listarServicios,
  type DatosServicio,
  type FilaServicio,
} from '@/servicios/servicios'

type EstadoCarga = 'inicial' | 'cargando' | 'lista' | 'error'

/** Catálogo de servicios y filtros: lo comparten el listado, su panel y los contratos. */
export const useServiciosStore = defineStore('servicios', () => {
  const filas = ref<FilaServicio[]>([])
  const estado = ref<EstadoCarga>('inicial')
  const error = ref<string | null>(null)
  const chip = ref(CHIP_TODAS)
  const busqueda = ref('')

  const visibles = computed(() => filtrarServicios(filas.value, lineaDeChip(chip.value), busqueda.value, estadoDeChip(chip.value)))

  /** Sin `forzar`, solo carga la primera vez. */
  async function cargar(forzar = false): Promise<void> {
    if (!forzar && (estado.value === 'lista' || estado.value === 'cargando')) return
    estado.value = 'cargando'
    error.value = null
    try {
      filas.value = await listarServicios()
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

  return { filas, estado, error, chip, busqueda, visibles, cargar, guardar }
})
