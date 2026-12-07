import { ref } from 'vue'
import { defineStore } from 'pinia'
import { traducirError } from '@/dominio/errores'
import type { PeriodoMes } from '@/dominio/periodos'
import { listarPeriodos } from '@/servicios/periodos'

type EstadoCarga = 'inicial' | 'cargando' | 'lista' | 'error'

/** Meses abiertos y cerrados: los usan facturación, egresos, tickets y el cierre de periodo. */
export const usePeriodosStore = defineStore('periodos', () => {
  const filas = ref<PeriodoMes[]>([])
  const estado = ref<EstadoCarga>('inicial')
  const error = ref<string | null>(null)

  /** Sin `forzar`, solo carga la primera vez. */
  async function cargar(forzar = false): Promise<void> {
    if (!forzar && (estado.value === 'lista' || estado.value === 'cargando')) return
    estado.value = 'cargando'
    error.value = null
    try {
      filas.value = await listarPeriodos()
      estado.value = 'lista'
    } catch (e) {
      error.value = traducirError(e)
      estado.value = 'error'
    }
  }

  return { filas, estado, error, cargar }
})
