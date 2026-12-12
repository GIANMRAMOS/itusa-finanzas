import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { traducirError } from '@/dominio/errores'
import { filtrarTickets, totalesTickets } from '@/dominio/ticket'
import { listarTickets, type FilaTicket } from '@/servicios/tickets'

type EstadoCarga = 'inicial' | 'cargando' | 'lista' | 'error'

/** Registro de horas (solo lectura) con su búsqueda y sus totales. */
export const useHorasStore = defineStore('horas', () => {
  const filas = ref<FilaTicket[]>([])
  const estado = ref<EstadoCarga>('inicial')
  const error = ref<string | null>(null)
  const busqueda = ref('')

  const visibles = computed(() => filtrarTickets(filas.value, busqueda.value))
  const totales = computed(() => totalesTickets(visibles.value))

  /** Sin `forzar`, solo carga la primera vez. */
  async function cargar(forzar = false): Promise<void> {
    if (!forzar && (estado.value === 'lista' || estado.value === 'cargando')) return
    estado.value = 'cargando'
    error.value = null
    try {
      filas.value = await listarTickets()
      estado.value = 'lista'
    } catch (e) {
      error.value = traducirError(e)
      estado.value = 'error'
    }
  }

  return { filas, estado, error, busqueda, visibles, totales, cargar }
})
