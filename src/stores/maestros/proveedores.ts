import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { filtrarProveedores } from '@/dominio/proveedor'
import { traducirError } from '@/dominio/errores'
import {
  actualizarProveedor,
  crearProveedor,
  listarProveedores,
  type DatosProveedor,
  type FilaProveedor,
} from '@/servicios/proveedores'

type EstadoCarga = 'inicial' | 'cargando' | 'lista' | 'error'

/** Maestro de proveedores: lo comparten el listado, su panel y el selector del egreso. */
export const useProveedoresStore = defineStore('proveedores', () => {
  const filas = ref<FilaProveedor[]>([])
  const estado = ref<EstadoCarga>('inicial')
  const error = ref<string | null>(null)
  const chip = ref('Todos')
  const busqueda = ref('')

  const visibles = computed(() => filtrarProveedores(filas.value, chip.value, busqueda.value))
  const activos = computed(() => filas.value.filter((p) => p.activo))

  /** Sin `forzar`, solo carga la primera vez. */
  async function cargar(forzar = false): Promise<void> {
    if (!forzar && (estado.value === 'lista' || estado.value === 'cargando')) return
    estado.value = 'cargando'
    error.value = null
    try {
      filas.value = await listarProveedores()
      estado.value = 'lista'
    } catch (e) {
      error.value = traducirError(e)
      estado.value = 'error'
    }
  }

  /** Crea (id null) o actualiza y recarga. Los errores del servidor los muestra quien llama. */
  async function guardar(id: number | null, datos: DatosProveedor): Promise<void> {
    if (id === null) await crearProveedor({ nombre: datos.nombre })
    else await actualizarProveedor(id, { nombre: datos.nombre, activo: datos.activo ?? true })
    await cargar(true)
  }

  return { filas, estado, error, chip, busqueda, visibles, activos, cargar, guardar }
})
