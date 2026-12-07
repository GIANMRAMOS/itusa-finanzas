import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { filtrarBitacora, ordenarBitacora } from '@/dominio/bitacora'
import { traducirError } from '@/dominio/errores'
import { listarBitacora, type FilaBitacora } from '@/servicios/bitacora'
import { useSesionStore } from './sesion'

type EstadoCarga = 'inicial' | 'cargando' | 'lista' | 'error'

/** La bitácora completa (más reciente primero) con su chip y búsqueda; el filtrado se hace en el navegador. */
export const useBitacoraStore = defineStore('bitacora', () => {
  const filas = ref<FilaBitacora[]>([])
  const estado = ref<EstadoCarga>('inicial')
  const error = ref<string | null>(null)
  const chip = ref('Todos')
  const busqueda = ref('')

  const visibles = computed(() =>
    filtrarBitacora(filas.value, chip.value, busqueda.value, useSesionStore().usuarioId),
  )

  /** Sin `forzar`, solo carga la primera vez. */
  async function cargar(forzar = false): Promise<void> {
    if (!forzar && (estado.value === 'lista' || estado.value === 'cargando')) return
    estado.value = 'cargando'
    error.value = null
    try {
      filas.value = ordenarBitacora(await listarBitacora())
      estado.value = 'lista'
    } catch (e) {
      error.value = traducirError(e)
      estado.value = 'error'
    }
  }

  return { filas, estado, error, chip, busqueda, visibles, cargar }
})
