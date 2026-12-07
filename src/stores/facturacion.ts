import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { traducirError } from '@/dominio/errores'
import {
  filtrarFacturas,
  numeroSugerido as calcularNumeroSugerido,
  opcionesAnio,
  totalesListado,
  type ContextoFactura,
} from '@/dominio/factura'
import {
  anularFactura,
  eliminarBorrador,
  emitirFactura,
  guardarBorrador,
  listarEgresosVinculados,
  listarFacturas,
  listarLineas,
  type DatosFacturaRpc,
  type FilaEgresoVinculado,
  type FilaFactura,
  type FilaLinea,
  type LineaFacturaRpc,
} from '@/servicios/facturas'
import { useHorasStore } from './horas'
import { useClientesStore } from './maestros/clientes'
import { useContratosStore } from './maestros/contratos'
import { useParametrosStore } from './maestros/parametros'
import { useProyectosStore } from './maestros/proyectos'
import { useServiciosStore } from './maestros/servicios'
import { usePeriodosStore } from './periodos'

type EstadoCarga = 'inicial' | 'cargando' | 'lista' | 'error'

const ANIO_RESPALDO = '2026'

export interface DetalleFactura {
  lineas: FilaLinea[]
  egresos: FilaEgresoVinculado[]
}

/** Listado de facturas con sus filtros; también reúne los datos de apoyo del formulario y las acciones. */
export const useFacturacionStore = defineStore('facturacion', () => {
  const filas = ref<FilaFactura[]>([])
  const estado = ref<EstadoCarga>('inicial')
  const error = ref<string | null>(null)
  const chip = ref('Todas')
  const busqueda = ref('')

  const clientes = useClientesStore()
  const servicios = useServiciosStore()
  const contratos = useContratosStore()
  const proyectos = useProyectosStore()
  const parametros = useParametrosStore()
  const periodos = usePeriodosStore()

  // Mientras nadie elige un año, se usa el del "hoy" del servidor.
  const anioElegido = ref<string | null>(null)
  const anio = computed<string>({
    get: () => anioElegido.value ?? parametros.hoy?.slice(0, 4) ?? ANIO_RESPALDO,
    set: (valor) => {
      anioElegido.value = valor
    },
  })

  const visibles = computed(() => filtrarFacturas(filas.value, anio.value, chip.value, busqueda.value))
  const totales = computed(() => totalesListado(visibles.value))
  const aniosDisponibles = computed(() => opcionesAnio(filas.value, parametros.hoy?.slice(0, 4) ?? ANIO_RESPALDO))
  const numeroSugerido = computed(() => calcularNumeroSugerido(filas.value))

  /** Sin `forzar`, solo carga la primera vez. */
  async function cargar(forzar = false): Promise<void> {
    if (!forzar && (estado.value === 'lista' || estado.value === 'cargando')) return
    estado.value = 'cargando'
    error.value = null
    try {
      filas.value = await listarFacturas()
      estado.value = 'lista'
    } catch (e) {
      error.value = traducirError(e)
      estado.value = 'error'
    }
  }

  /** Carga lo que el formulario necesita: clientes, servicios, contratos, proyectos, "hoy" y periodos. */
  async function cargarApoyo(): Promise<void> {
    await Promise.all([
      clientes.cargar(),
      servicios.cargar(),
      contratos.cargar(),
      proyectos.cargar(),
      parametros.cargar(),
      periodos.cargar(),
    ])
  }

  /**
   * Contexto de la validación en vivo; null mientras el "hoy" del servidor no se haya cargado
   * (sin él no se puede decidir si una fecha es futura).
   */
  function contextoValidacion(idEdicion: number | null): ContextoFactura | null {
    const hoy = parametros.hoy
    if (hoy === null) return null
    return {
      hoy,
      facturas: filas.value,
      idEdicion,
      clientes: clientes.filas,
      contratos: contratos.filas,
      proyectos: proyectos.filas,
      servicios: servicios.filas,
      periodos: periodos.filas,
    }
  }

  /** Guarda el borrador y recarga la lista. Los errores del servidor los muestra quien llama. */
  async function guardarComoBorrador(
    id: number | null,
    datos: DatosFacturaRpc,
    lineas: readonly LineaFacturaRpc[],
    advertencias: readonly string[],
  ): Promise<number> {
    const idGuardado = await guardarBorrador(id, datos, lineas, advertencias)
    await cargar(true)
    return idGuardado
  }

  /**
   * Recarga la lista, los proyectos y los clientes (cambia lo facturado) y, si Horas ya estaba
   * cargada, también Horas: los tickets pasan a facturados o vuelven a pendientes.
   */
  async function recargarTrasCambio(): Promise<void> {
    const pendientesDeRecargar: Promise<void>[] = [cargar(true), proyectos.cargar(true), clientes.cargar(true)]
    // Se pide al usarlo y no al crear el store: Horas y facturación se usan entre sí.
    const horas = useHorasStore()
    if (horas.estado === 'lista') pendientesDeRecargar.push(horas.cargar(true))
    await Promise.all(pendientesDeRecargar)
  }

  /** Emite y recarga la lista, los proyectos, los clientes y Horas (cambia lo facturado). */
  async function emitir(
    id: number | null,
    datos: DatosFacturaRpc,
    lineas: readonly LineaFacturaRpc[],
    advertencias: readonly string[],
  ): Promise<number> {
    const idEmitido = await emitirFactura(id, datos, lineas, advertencias)
    await recargarTrasCambio()
    return idEmitido
  }

  async function eliminar(id: number): Promise<void> {
    await eliminarBorrador(id)
    await cargar(true)
  }

  /** Anula y recarga la lista, los proyectos, los clientes y Horas (cambia lo facturado). */
  async function anular(id: number, motivo: string): Promise<void> {
    await anularFactura(id, motivo)
    await recargarTrasCambio()
  }

  /** Líneas de la factura y los egresos no rechazados vinculados a ellas. */
  async function cargarDetalle(id: number): Promise<DetalleFactura> {
    const lineas = await listarLineas(id)
    const egresos = await listarEgresosVinculados(lineas.map((l) => l.id))
    return { lineas, egresos }
  }

  return {
    filas,
    estado,
    error,
    anio,
    chip,
    busqueda,
    visibles,
    totales,
    aniosDisponibles,
    numeroSugerido,
    cargar,
    cargarApoyo,
    contextoValidacion,
    guardarBorrador: guardarComoBorrador,
    emitir,
    eliminarBorrador: eliminar,
    anular,
    cargarDetalle,
  }
})
