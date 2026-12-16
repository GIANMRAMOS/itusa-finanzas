import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { redondear2 } from '@/dominio/dinero'
import { dividirLineas, esSeleccionable, estadoAsignacion, type DestinoLineas, type EstadoAsignacion } from '@/dominio/factura'
import { traducirError } from '@/dominio/errores'
import { asignarLineas, listarLineasCliente, quitarLineas, type FilaLinea } from '@/servicios/facturas'
import { useContratosStore } from './maestros/contratos'
import { useProyectosStore } from './maestros/proyectos'

type EstadoCarga = 'inicial' | 'cargando' | 'lista' | 'error'

/**
 * Líneas de factura de un cliente frente a un proyecto o contrato: cuáles están libres, cuáles ya son de este destino y
 * cuáles son de otro, con la selección para asignar o quitar. Tras cada cambio recarga las líneas y los maestros
 * (el facturado del proyecto o contrato cambia).
 */
export const useVinculoLineasStore = defineStore('vinculoLineas', () => {
  const lineas = ref<FilaLinea[]>([])
  const destino = ref<DestinoLineas | null>(null)
  const clienteId = ref<number | null>(null)
  const estado = ref<EstadoCarga>('inicial')
  const error = ref<string | null>(null)
  /** Ids de las líneas elegidas (libres para asignar o propias para quitar). */
  const seleccion = ref<Set<number>>(new Set())

  const proyectos = useProyectosStore()
  const contratos = useContratosStore()

  /** Estado de cada línea frente al destino abierto; sin destino, todas se ven como libres. */
  function estadoDe(linea: FilaLinea): EstadoAsignacion {
    return destino.value ? estadoAsignacion(linea, destino.value) : 'libre'
  }

  const division = computed(() =>
    destino.value ? dividirLineas(lineas.value, seleccion.value, destino.value) : { asignables: [], quitables: [] },
  )
  const totalAsignar = computed(() => redondear2(division.value.asignables.reduce((suma, l) => suma + (l.subtotal ?? 0), 0)))
  const totalQuitar = computed(() => redondear2(division.value.quitables.reduce((suma, l) => suma + (l.subtotal ?? 0), 0)))

  async function leer(): Promise<void> {
    if (clienteId.value === null) return
    lineas.value = await listarLineasCliente(clienteId.value)
  }

  /** Abre el panel de un proyecto o contrato: carga las líneas de su cliente en meses abiertos. */
  async function cargar(cliente: number, nuevoDestino: DestinoLineas): Promise<void> {
    clienteId.value = cliente
    destino.value = nuevoDestino
    seleccion.value = new Set()
    estado.value = 'cargando'
    error.value = null
    try {
      await leer()
      estado.value = 'lista'
    } catch (e) {
      error.value = traducirError(e)
      estado.value = 'error'
    }
  }

  function alternar(linea: FilaLinea): void {
    if (!esSeleccionable(estadoDe(linea))) return
    const nueva = new Set(seleccion.value)
    if (nueva.has(linea.id)) nueva.delete(linea.id)
    else nueva.add(linea.id)
    seleccion.value = nueva
  }

  function limpiarSeleccion(): void {
    seleccion.value = new Set()
  }

  /** Recarga las líneas y los maestros y limpia la selección. */
  async function recargarTodo(): Promise<void> {
    await Promise.all([leer(), proyectos.cargar(true), contratos.cargar(true)])
    limpiarSeleccion()
  }

  /** Asigna al destino las líneas libres de la selección. Relanza el error y deja la selección como estaba. */
  async function asignar(): Promise<number> {
    const d = destino.value
    const ids = division.value.asignables.map((l) => l.id)
    if (!d || ids.length === 0) return 0
    const n = await asignarLineas(ids, d)
    await recargarTodo()
    return n
  }

  /** Quita el destino a las líneas propias de la selección. Relanza el error y deja la selección como estaba. */
  async function quitar(motivo: string): Promise<number> {
    const ids = division.value.quitables.map((l) => l.id)
    if (ids.length === 0) return 0
    const n = await quitarLineas(ids, motivo)
    await recargarTodo()
    return n
  }

  return {
    lineas,
    destino,
    estado,
    error,
    seleccion,
    division,
    totalAsignar,
    totalQuitar,
    estadoDe,
    cargar,
    alternar,
    limpiarSeleccion,
    asignar,
    quitar,
  }
})
