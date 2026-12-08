import { computed, ref, toValue, watch, type MaybeRefOrGetter } from 'vue'
import { traducirError } from '@/dominio/errores'
import { ENTIDAD_MAESTRO, explicacionNoEliminable, type TipoMaestro, type UsoMaestro } from '@/dominio/usoMaestro'
import { eliminarMaestro, usoMaestro } from '@/servicios/eliminarMaestro'
import { useAvisosStore } from '@/stores/avisos'

export interface OpcionesEliminarMaestro {
  tipo: TipoMaestro
  /** Id del registro (en servicios, su código). Sin clave no se consulta nada. */
  clave: MaybeRefOrGetter<string | number | null | undefined>
  /** Se llama tras eliminar: la vista recarga su listado y vuelve a él. */
  alEliminar: () => void | Promise<void>
  /** Si es false no consulta el uso (p. ej. el usuario no tiene permiso). Por defecto true. */
  activo?: MaybeRefOrGetter<boolean>
}

/** Eliminación de un maestro sin uso (HU-05.7): carga su uso, pide confirmación y elimina. */
export function useEliminarMaestro(opciones: OpcionesEliminarMaestro) {
  const avisos = useAvisosStore()
  const uso = ref<UsoMaestro | null>(null)
  const cargando = ref(false)
  const eliminando = ref(false)
  const confirmando = ref(false)
  const error = ref<string | null>(null)
  // Evita que una respuesta tardía de otra clave pise la actual.
  let consulta = 0

  const eliminable = computed(() => uso.value?.eliminable === true && !cargando.value && !eliminando.value)
  const explicacion = computed(() => (uso.value ? explicacionNoEliminable(opciones.tipo, uso.value) : null))

  async function cargarUso(): Promise<void> {
    const clave = toValue(opciones.clave)
    const numero = ++consulta
    confirmando.value = false
    error.value = null
    uso.value = null
    if (clave === null || clave === undefined || clave === '' || toValue(opciones.activo) === false) {
      cargando.value = false
      return
    }
    cargando.value = true
    try {
      const resultado = await usoMaestro(opciones.tipo, clave)
      if (numero === consulta) uso.value = resultado
    } catch (e) {
      if (numero === consulta) error.value = traducirError(e)
    } finally {
      if (numero === consulta) cargando.value = false
    }
  }

  watch(() => [toValue(opciones.clave), toValue(opciones.activo)], cargarUso, { immediate: true })

  /** Primer paso: pide confirmar. No hace nada si el registro no es eliminable. */
  function pedirConfirmacion(): void {
    if (eliminable.value) confirmando.value = true
  }

  function cancelar(): void {
    confirmando.value = false
  }

  /** Segundo paso: elimina. Si falla (p. ej. alguien lo usó mientras tanto) deja el error traducido y recarga el uso. */
  async function eliminar(): Promise<void> {
    const clave = toValue(opciones.clave)
    if (clave === null || clave === undefined || clave === '' || !eliminable.value) return
    eliminando.value = true
    error.value = null
    try {
      await eliminarMaestro(opciones.tipo, clave)
    } catch (e) {
      const mensaje = traducirError(e)
      confirmando.value = false
      await cargarUso()
      error.value = mensaje
      eliminando.value = false
      return
    }
    eliminando.value = false
    confirmando.value = false
    avisos.mostrar(ENTIDAD_MAESTRO[opciones.tipo].aviso)
    await opciones.alEliminar()
  }

  return { uso, cargando, eliminando, confirmando, error, eliminable, explicacion, pedirConfirmacion, cancelar, eliminar }
}
