import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { traducirError } from '@/dominio/errores'
import { filtrarProyectos } from '@/dominio/proyecto'
import {
  actualizarProyecto,
  crearProyecto,
  listarProyectos,
  type DatosProyecto,
  type FilaProyecto,
} from '@/servicios/proyectos'
import { useClientesStore } from './clientes'

type EstadoCarga = 'inicial' | 'cargando' | 'lista' | 'error'

/** Proyectos con su costo real y filtros; también reúne los clientes para el formulario. */
export const useProyectosStore = defineStore('proyectos', () => {
  const filas = ref<FilaProyecto[]>([])
  const estado = ref<EstadoCarga>('inicial')
  const error = ref<string | null>(null)
  const chip = ref('Todos')
  const busqueda = ref('')

  const clientes = useClientesStore()

  const visibles = computed(() => filtrarProyectos(filas.value, chip.value, busqueda.value))

  /** Sin `forzar`, solo carga la primera vez. */
  async function cargar(forzar = false): Promise<void> {
    if (!forzar && (estado.value === 'lista' || estado.value === 'cargando')) return
    estado.value = 'cargando'
    error.value = null
    try {
      filas.value = await listarProyectos()
      estado.value = 'lista'
    } catch (e) {
      error.value = traducirError(e)
      estado.value = 'error'
    }
  }

  /** Carga los clientes que el formulario ofrece en su lista. */
  async function cargarApoyo(): Promise<void> {
    await clientes.cargar()
  }

  /** Crea (id null) o actualiza y recarga. Los errores del servidor los muestra quien llama. */
  async function guardar(id: number | null, datos: DatosProyecto): Promise<void> {
    if (id === null) await crearProyecto(datos)
    else await actualizarProyecto(id, datos)
    await cargar(true)
  }

  return { filas, estado, error, chip, busqueda, visibles, cargar, cargarApoyo, guardar }
})
