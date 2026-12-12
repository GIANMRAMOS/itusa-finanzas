import { ref } from 'vue'
import { defineStore } from 'pinia'
import { traducirError } from '@/dominio/errores'
import {
  actualizarTecnico,
  crearTecnico,
  listarTecnicos,
  type DatosTecnico,
  type FilaTecnico,
} from '@/servicios/tecnicos'

type EstadoCarga = 'inicial' | 'cargando' | 'lista' | 'error'

/** Personal con su costo hora registrado: lo comparten el listado y su panel. */
export const useTecnicosStore = defineStore('tecnicos', () => {
  const filas = ref<FilaTecnico[]>([])
  const estado = ref<EstadoCarga>('inicial')
  const error = ref<string | null>(null)

  /** Sin `forzar`, solo carga la primera vez. */
  async function cargar(forzar = false): Promise<void> {
    if (!forzar && (estado.value === 'lista' || estado.value === 'cargando')) return
    estado.value = 'cargando'
    error.value = null
    try {
      filas.value = await listarTecnicos()
      estado.value = 'lista'
    } catch (e) {
      error.value = traducirError(e)
      estado.value = 'error'
    }
  }

  /** Crea (id null) o actualiza y recarga. Los errores del servidor los muestra quien llama. */
  async function guardar(id: number | null, datos: DatosTecnico): Promise<void> {
    if (id === null) await crearTecnico(datos)
    else await actualizarTecnico(id, datos)
    await cargar(true)
  }

  return { filas, estado, error, cargar, guardar }
})
