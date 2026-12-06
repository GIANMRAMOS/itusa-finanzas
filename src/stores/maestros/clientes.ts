import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { traducirError } from '@/dominio/errores'
import { detectarDuplicados, filtrarClientes } from '@/dominio/cliente'
import {
  guardarCliente,
  listarClientes,
  unificarClientes,
  type DatosCliente,
  type FilaCliente,
  type ResultadoUnificacion,
} from '@/servicios/clientes'

type EstadoCarga = 'inicial' | 'cargando' | 'lista' | 'error'

/** Lista de clientes y filtros: la comparten el listado y sus paneles. */
export const useClientesStore = defineStore('clientes', () => {
  const filas = ref<FilaCliente[]>([])
  const estado = ref<EstadoCarga>('inicial')
  const error = ref<string | null>(null)
  const chip = ref('Todos')
  const busqueda = ref('')

  const duplicados = computed(() => detectarDuplicados(filas.value))
  const porId = computed(() => duplicados.value.porId)
  const visibles = computed(() => filtrarClientes(filas.value, chip.value, busqueda.value, porId.value))

  /** Sin `forzar`, solo carga la primera vez. */
  async function cargar(forzar = false): Promise<void> {
    if (!forzar && (estado.value === 'lista' || estado.value === 'cargando')) return
    estado.value = 'cargando'
    error.value = null
    try {
      filas.value = await listarClientes()
      estado.value = 'lista'
    } catch (e) {
      error.value = traducirError(e)
      estado.value = 'error'
    }
  }

  /** Guarda y recarga la lista. Los errores del servidor los muestra quien llama. */
  async function guardar(
    id: number | null,
    datos: DatosCliente,
    alias: string[],
    parecidosRevisados: string[],
  ): Promise<number> {
    const idGuardado = await guardarCliente(id, datos, alias, parecidosRevisados)
    await cargar(true)
    return idGuardado
  }

  async function unificar(origenId: number, destinoId: number): Promise<ResultadoUnificacion> {
    const resultado = await unificarClientes(origenId, destinoId)
    await cargar(true)
    return resultado
  }

  return { filas, estado, error, chip, busqueda, duplicados, porId, visibles, cargar, guardar, unificar }
})
