import { ref } from 'vue'
import { defineStore } from 'pinia'
import { traducirError } from '@/dominio/errores'
import { ultimosMovimientos, type FilaBitacora } from '@/servicios/bitacora'
import { listarResultadoMeses, type FilaResultadoMes } from '@/servicios/inicio'

type EstadoCarga = 'inicial' | 'cargando' | 'lista' | 'error'

/** Lo que el Inicio lee además de los pendientes: el resultado mensual (para los KPI) y los últimos movimientos. */
export const useInicioStore = defineStore('inicio', () => {
  const resultados = ref<FilaResultadoMes[]>([])
  const movimientos = ref<FilaBitacora[]>([])
  const estado = ref<EstadoCarga>('inicial')
  const error = ref<string | null>(null)

  /**
   * Lee las dos fuentes en paralelo y conserva la que sí respondió: si una falla, deja el mensaje traducido
   * en `error` (el de la primera que falló) sin tirar los datos de la otra.
   */
  async function cargar(): Promise<void> {
    estado.value = 'cargando'
    error.value = null
    const [meses, ultimos] = await Promise.allSettled([listarResultadoMeses(), ultimosMovimientos()])
    if (meses.status === 'fulfilled') resultados.value = meses.value
    if (ultimos.status === 'fulfilled') movimientos.value = ultimos.value
    const fallo = meses.status === 'rejected' ? meses.reason : ultimos.status === 'rejected' ? ultimos.reason : null
    if (fallo !== null) {
      error.value = traducirError(fallo)
      estado.value = 'error'
    } else {
      estado.value = 'lista'
    }
  }

  return { resultados, movimientos, estado, error, cargar }
})
