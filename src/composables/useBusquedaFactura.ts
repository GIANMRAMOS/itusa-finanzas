import { onScopeDispose, ref, type Ref } from 'vue'
import type { FacturaBuscada } from '@/dominio/egreso'
import { traducirError } from '@/dominio/errores'

/** Espera tras la última tecla antes de consultar la factura. */
export const RETARDO_BUSQUEDA_MS = 250

/**
 * Búsqueda de una factura por número con espera corta (debounce). Solo vale la última consulta:
 * si llega una respuesta vieja, se descarta. Un número vacío se resuelve al instante, sin consultar.
 */
export function useBusquedaFactura(buscar: (numero: string) => Promise<FacturaBuscada>): {
  resultado: Ref<FacturaBuscada | null>
  error: Ref<string | null>
  programar: (numero: string) => void
} {
  const resultado = ref<FacturaBuscada | null>(null)
  const error = ref<string | null>(null)
  let temporizador: ReturnType<typeof setTimeout> | null = null
  let consulta = 0

  function cancelarPendiente(): void {
    if (temporizador) clearTimeout(temporizador)
    temporizador = null
  }

  async function consultar(numero: string, orden: number): Promise<void> {
    try {
      const encontrada = await buscar(numero)
      if (orden !== consulta) return
      resultado.value = encontrada
      error.value = null
    } catch (e) {
      if (orden !== consulta) return
      resultado.value = null
      error.value = traducirError(e)
    }
  }

  function programar(numero: string): void {
    cancelarPendiente()
    consulta += 1
    const orden = consulta
    const limpio = numero.trim()
    if (!limpio) {
      resultado.value = { buscada: '', fila: null, lineas: [] }
      error.value = null
      return
    }
    temporizador = setTimeout(() => {
      temporizador = null
      void consultar(limpio, orden)
    }, RETARDO_BUSQUEDA_MS)
  }

  onScopeDispose(cancelarPendiente)

  return { resultado, error, programar }
}
