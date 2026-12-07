import { ref } from 'vue'
import { defineStore } from 'pinia'
import { traducirError } from '@/dominio/errores'
import { leerPendientesInicio, type FilaPendientesInicio } from '@/servicios/inicio'

type EstadoCarga = 'inicial' | 'cargando' | 'lista' | 'error'

/**
 * Los conteos pendientes que usan el menú (insignias) y el Inicio (tarjetas). Si dos lugares piden la
 * carga a la vez, comparten una sola lectura. Un error se guarda en `error` y no se propaga: el menú
 * no debe romper ninguna pantalla.
 */
export const usePendientesStore = defineStore('pendientes', () => {
  /** null mientras no hay datos o si el usuario no recibe fila. */
  const fila = ref<FilaPendientesInicio | null>(null)
  const estado = ref<EstadoCarga>('inicial')
  const error = ref<string | null>(null)

  let enCurso: Promise<void> | null = null

  async function leer(): Promise<void> {
    estado.value = 'cargando'
    error.value = null
    try {
      fila.value = await leerPendientesInicio()
      estado.value = 'lista'
    } catch (e) {
      error.value = traducirError(e)
      estado.value = 'error'
    } finally {
      enCurso = null
    }
  }

  /** Sin `forzar`, solo carga la primera vez. Nunca lanza. */
  function cargar(forzar = false): Promise<void> {
    if (enCurso) return enCurso
    if (!forzar && estado.value === 'lista') return Promise.resolve()
    enCurso = leer()
    return enCurso
  }

  return { fila, estado, error, cargar }
})
