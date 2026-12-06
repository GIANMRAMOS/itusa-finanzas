import { ref } from 'vue'
import { defineStore } from 'pinia'
import { traducirError } from '@/dominio/errores'
import {
  actualizarSubcategoria,
  crearSubcategoria,
  listarCategorias,
  type DatosSubcategoria,
  type FilaCategoria,
} from '@/servicios/categorias'

type EstadoCarga = 'inicial' | 'cargando' | 'lista' | 'error'

/** Subcategorías de gasto con su uso: lo comparten el listado y su panel. */
export const useCategoriasStore = defineStore('categorias', () => {
  const filas = ref<FilaCategoria[]>([])
  const estado = ref<EstadoCarga>('inicial')
  const error = ref<string | null>(null)

  /** Sin `forzar`, solo carga la primera vez. */
  async function cargar(forzar = false): Promise<void> {
    if (!forzar && (estado.value === 'lista' || estado.value === 'cargando')) return
    estado.value = 'cargando'
    error.value = null
    try {
      filas.value = await listarCategorias()
      estado.value = 'lista'
    } catch (e) {
      error.value = traducirError(e)
      estado.value = 'error'
    }
  }

  /** Crea (id null) o actualiza y recarga. Los errores del servidor los muestra quien llama. */
  async function guardar(id: number | null, datos: DatosSubcategoria): Promise<void> {
    if (id === null) await crearSubcategoria(datos)
    else await actualizarSubcategoria(id, datos)
    await cargar(true)
  }

  return { filas, estado, error, cargar, guardar }
})
