import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { traducirError } from '@/dominio/errores'
import { filtrarContratos } from '@/dominio/contrato'
import {
  actualizarContrato,
  crearContrato,
  listarContratos,
  type DatosContrato,
  type FilaContrato,
} from '@/servicios/contratos'
import { useClientesStore } from './clientes'
import { useParametrosStore } from './parametros'
import { useServiciosStore } from './servicios'

type EstadoCarga = 'inicial' | 'cargando' | 'lista' | 'error'

/** Contratos y filtros; también reúne los datos de apoyo del formulario (clientes, servicios, "hoy"). */
export const useContratosStore = defineStore('contratos', () => {
  const filas = ref<FilaContrato[]>([])
  const estado = ref<EstadoCarga>('inicial')
  const error = ref<string | null>(null)
  const chip = ref('Todos')
  const busqueda = ref('')

  const clientes = useClientesStore()
  const servicios = useServiciosStore()
  const parametros = useParametrosStore()

  const visibles = computed(() => filtrarContratos(filas.value, chip.value, busqueda.value))
  const incompletos = computed(() => filas.value.filter((k) => k.incompleto).length)

  /** Sin `forzar`, solo carga la primera vez. */
  async function cargar(forzar = false): Promise<void> {
    if (!forzar && (estado.value === 'lista' || estado.value === 'cargando')) return
    estado.value = 'cargando'
    error.value = null
    try {
      filas.value = await listarContratos()
      estado.value = 'lista'
    } catch (e) {
      error.value = traducirError(e)
      estado.value = 'error'
    }
  }

  /** Carga lo que el formulario necesita para sus listas y la vista previa del estado. */
  async function cargarApoyo(): Promise<void> {
    await Promise.all([clientes.cargar(), servicios.cargar(), parametros.cargar()])
  }

  /** Crea (id null) o actualiza y recarga. Los errores del servidor los muestra quien llama. */
  async function guardar(id: number | null, datos: DatosContrato): Promise<void> {
    if (id === null) await crearContrato(datos)
    else await actualizarContrato(id, datos)
    await cargar(true)
  }

  return { filas, estado, error, chip, busqueda, visibles, incompletos, cargar, cargarApoyo, guardar }
})
