import { ref } from 'vue'
import { defineStore } from 'pinia'
import { traducirError } from '@/dominio/errores'
import {
  fechaHoy,
  guardarParametros,
  leerParametros,
  type CambiosParametros,
  type FilaParametros,
} from '@/servicios/parametros'

type EstadoCarga = 'inicial' | 'cargando' | 'lista' | 'error'

/** Parámetros del sistema y "hoy" del servidor. Lo usan contratos y la pantalla de parámetros. */
export const useParametrosStore = defineStore('parametros', () => {
  const valores = ref<FilaParametros | null>(null)
  const hoy = ref<string | null>(null)
  const estado = ref<EstadoCarga>('inicial')
  const error = ref<string | null>(null)

  let carga: Promise<void> | null = null

  /** Idempotente: si ya está cargado o cargando no vuelve a pedir. `forzar` recarga. */
  function cargar(forzar = false): Promise<void> {
    if (!forzar && (estado.value === 'lista' || carga)) return carga ?? Promise.resolve()
    estado.value = 'cargando'
    error.value = null
    carga = Promise.all([leerParametros(), fechaHoy()])
      .then(([filaParametros, fecha]) => {
        valores.value = filaParametros
        hoy.value = fecha
        estado.value = 'lista'
      })
      .catch((e: unknown) => {
        error.value = traducirError(e)
        estado.value = 'error'
      })
      .finally(() => {
        carga = null
      })
    return carga
  }

  async function guardar(cambios: CambiosParametros): Promise<void> {
    await guardarParametros(cambios)
    await cargar(true)
  }

  return { valores, hoy, estado, error, cargar, guardar }
})

export type ParametrosStore = ReturnType<typeof useParametrosStore>
