import { ref } from 'vue'
import { defineStore } from 'pinia'

const DURACION_MS = 3400

/** Aviso breve de confirmación ("Cliente actualizado."). Desaparece solo. */
export const useAvisosStore = defineStore('avisos', () => {
  const texto = ref<string | null>(null)
  let temporizador: ReturnType<typeof setTimeout> | null = null

  function mostrar(mensaje: string): void {
    texto.value = mensaje
    if (temporizador) clearTimeout(temporizador)
    temporizador = setTimeout(() => {
      texto.value = null
      temporizador = null
    }, DURACION_MS)
  }

  return { texto, mostrar }
})
