import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { FacturaBuscada } from '@/dominio/egreso'
import { traducirError } from '@/dominio/errores'
import { mesDeFecha } from '@/dominio/fechas'
import { filtrarTickets, totalesADemanda, totalesTickets, type ContextoTicket } from '@/dominio/ticket'
import { buscarFacturaParaVinculo } from '@/servicios/egresos'
import { listarLineas } from '@/servicios/facturas'
import {
  listarADemanda,
  listarBolsas,
  listarTickets,
  registrarHoras,
  ticketsPorId as leerTicketsPorId,
  type DatosTicketRpc,
  type FilaADemanda,
  type FilaBolsa,
  type FilaTicket,
} from '@/servicios/tickets'
import { useFacturacionStore } from './facturacion'
import { useClientesStore } from './maestros/clientes'
import { useContratosStore } from './maestros/contratos'
import { useParametrosStore } from './maestros/parametros'
import { useProyectosStore } from './maestros/proyectos'
import { useServiciosStore } from './maestros/servicios'
import { useTecnicosStore } from './maestros/tecnicos'
import { usePeriodosStore } from './periodos'

type EstadoCarga = 'inicial' | 'cargando' | 'lista' | 'error'

/** Registro de horas, horas a demanda sin facturar y bolsas del mes; también reúne los datos de apoyo del formulario. */
export const useHorasStore = defineStore('horas', () => {
  const filas = ref<FilaTicket[]>([])
  const aDemanda = ref<FilaADemanda[]>([])
  const bolsas = ref<FilaBolsa[]>([])
  const estado = ref<EstadoCarga>('inicial')
  const error = ref<string | null>(null)
  const busqueda = ref('')

  const tecnicos = useTecnicosStore()
  const clientes = useClientesStore()
  const contratos = useContratosStore()
  const proyectos = useProyectosStore()
  const servicios = useServiciosStore()
  const parametros = useParametrosStore()
  const periodos = usePeriodosStore()

  const visibles = computed(() => filtrarTickets(filas.value, busqueda.value))
  const totales = computed(() => totalesTickets(visibles.value))
  const totalADemanda = computed(() => totalesADemanda(aDemanda.value))

  /** Sin `forzar`, solo carga la primera vez. Pide tickets, horas a demanda y bolsas en paralelo. */
  async function cargar(forzar = false): Promise<void> {
    if (!forzar && (estado.value === 'lista' || estado.value === 'cargando')) return
    estado.value = 'cargando'
    error.value = null
    try {
      const [tickets, demanda, bolsasDelMes] = await Promise.all([listarTickets(), listarADemanda(), listarBolsas()])
      filas.value = tickets
      aDemanda.value = demanda
      bolsas.value = bolsasDelMes
      estado.value = 'lista'
    } catch (e) {
      error.value = traducirError(e)
      estado.value = 'error'
    }
  }

  /** Carga lo que el formulario necesita: técnicos, clientes, contratos, proyectos, servicios, parámetros y periodos. */
  async function cargarApoyo(): Promise<void> {
    await Promise.all([
      tecnicos.cargar(),
      clientes.cargar(),
      contratos.cargar(),
      proyectos.cargar(),
      servicios.cargar(),
      parametros.cargar(),
      periodos.cargar(),
    ])
  }

  /**
   * Contexto de la validación en vivo; null mientras no se conozcan el "hoy" del servidor y los
   * parámetros (sin ellos no se puede decidir si la fecha es futura ni cuántas horas se cobran).
   */
  function contextoValidacion(factura: FacturaBuscada | null): ContextoTicket | null {
    const hoy = parametros.hoy
    const valores = parametros.valores
    if (hoy === null || valores === null) return null
    return {
      hoy,
      periodos: periodos.filas,
      tickets: filas.value,
      tecnicos: tecnicos.filas,
      clientes: clientes.filas,
      contratos: contratos.filas,
      proyectos: proyectos.filas,
      servicios: servicios.filas,
      parametros: { fraccion: valores.fraccion, minimo: valores.minimo, tarifa: valores.tarifa },
      factura,
    }
  }

  /**
   * Registra el ticket y recarga el registro. Si ya estaban cargados, recarga también facturación
   * (cambia la mano de obra de la línea vinculada) y proyectos (horas y mano de obra del proyecto).
   * Los errores del servidor los muestra quien llama.
   */
  async function registrar(datos: DatosTicketRpc, advertencias: readonly string[]): Promise<number> {
    const id = await registrarHoras(datos, advertencias)
    const facturacion = useFacturacionStore()
    const pendientesDeRecargar: Promise<void>[] = [cargar(true)]
    if (facturacion.estado === 'lista') pendientesDeRecargar.push(facturacion.cargar(true))
    if (proyectos.estado === 'lista') pendientesDeRecargar.push(proyectos.cargar(true))
    await Promise.all(pendientesDeRecargar)
    return id
  }

  /** Los tickets con esos ids, leídos al momento (para prellenar una factura). */
  function ticketsPorId(ids: readonly number[]): Promise<FilaTicket[]> {
    return leerTicketsPorId(ids)
  }

  /** La bolsa del contrato en el mes (YYYY-MM); carga las bolsas si aún no están. */
  async function bolsa(contratoId: number, mes: string): Promise<FilaBolsa | null> {
    if (estado.value !== 'lista') await cargar()
    return bolsas.value.find((b) => b.contrato_id === contratoId && mesDeFecha(b.mes) === mes) ?? null
  }

  /** Busca la factura y, solo si existe y está emitida, sus líneas. */
  async function buscarFactura(num: string): Promise<FacturaBuscada> {
    const buscada = num.trim()
    const fila = await buscarFacturaParaVinculo(buscada)
    const lineas = fila && fila.estado === 'emitida' ? await listarLineas(fila.id) : []
    return { buscada, fila, lineas }
  }

  return {
    filas,
    aDemanda,
    bolsas,
    estado,
    error,
    busqueda,
    visibles,
    totales,
    totalADemanda,
    cargar,
    cargarApoyo,
    contextoValidacion,
    registrar,
    ticketsPorId,
    bolsa,
    buscarFactura,
  }
})
