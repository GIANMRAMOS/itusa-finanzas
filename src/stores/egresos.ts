import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { filtrarEgresos, pendientes, totalAprobado, type ContextoEgreso, type FacturaBuscada } from '@/dominio/egreso'
import { traducirError } from '@/dominio/errores'
import {
  anularEgreso,
  aprobarEgreso,
  buscarFacturaParaVinculo,
  eliminarEgreso,
  listarEgresos,
  quitarVinculoEgreso,
  rechazarEgreso,
  registrarEgreso,
  vincularEgreso,
  type DatosEgresoRpc,
  type FilaEgreso,
  type VinculoEgresoRpc,
} from '@/servicios/egresos'
import { listarLineas } from '@/servicios/facturas'
import { useCategoriasStore } from './maestros/categorias'
import { useClientesStore } from './maestros/clientes'
import { useContratosStore } from './maestros/contratos'
import { useParametrosStore } from './maestros/parametros'
import { useProveedoresStore } from './maestros/proveedores'
import { useProyectosStore } from './maestros/proyectos'
import { useFacturacionStore } from './facturacion'
import { usePeriodosStore } from './periodos'

type EstadoCarga = 'inicial' | 'cargando' | 'lista' | 'error'

/** Listado de egresos con sus filtros; también reúne los datos de apoyo del formulario y las acciones. */
export const useEgresosStore = defineStore('egresos', () => {
  const filas = ref<FilaEgreso[]>([])
  const estado = ref<EstadoCarga>('inicial')
  const error = ref<string | null>(null)
  const chip = ref('Todos')
  const naturaleza = ref('Todas')
  const busqueda = ref('')

  const categorias = useCategoriasStore()
  const clientes = useClientesStore()
  const contratos = useContratosStore()
  const proyectos = useProyectosStore()
  const parametros = useParametrosStore()
  const proveedores = useProveedoresStore()
  const periodos = usePeriodosStore()
  const facturacion = useFacturacionStore()

  const porAprobar = computed(() => pendientes(filas.value))
  const visibles = computed(() => filtrarEgresos(filas.value, chip.value, naturaleza.value, busqueda.value))
  const totalAprobadoVisibles = computed(() => totalAprobado(visibles.value))

  /** Sin `forzar`, solo carga la primera vez. */
  async function cargar(forzar = false): Promise<void> {
    if (!forzar && (estado.value === 'lista' || estado.value === 'cargando')) return
    estado.value = 'cargando'
    error.value = null
    try {
      filas.value = await listarEgresos()
      estado.value = 'lista'
    } catch (e) {
      error.value = traducirError(e)
      estado.value = 'error'
    }
  }

  /** Carga lo que el formulario necesita: categorías, proveedores, clientes, contratos, proyectos, "hoy", umbral y periodos. */
  async function cargarApoyo(): Promise<void> {
    await Promise.all([
      categorias.cargar(),
      proveedores.cargar(),
      clientes.cargar(),
      contratos.cargar(),
      proyectos.cargar(),
      parametros.cargar(),
      periodos.cargar(),
    ])
  }

  /**
   * Contexto de la validación en vivo; null mientras no se conozcan el "hoy" del servidor y el umbral
   * (sin ellos no se puede decidir si una fecha es futura ni si el egreso queda pendiente).
   */
  function contextoValidacion(factura: FacturaBuscada | null): ContextoEgreso | null {
    const hoy = parametros.hoy
    const umbral = parametros.valores?.umbral
    if (hoy === null || umbral === undefined) return null
    return {
      hoy,
      periodos: periodos.filas,
      categorias: categorias.filas,
      egresos: filas.value,
      umbral,
      proveedores: proveedores.filas,
      contratos: contratos.filas,
      proyectos: proyectos.filas,
      factura,
    }
  }

  /**
   * Recarga el listado y, si ya estaban cargados, facturación y proyectos: cambian el costo
   * vinculado de las facturas y los pendientes de los proyectos.
   */
  async function recargarTrasCambio(): Promise<void> {
    const pendientesDeRecargar: Promise<void>[] = [cargar(true)]
    if (facturacion.estado === 'lista') pendientesDeRecargar.push(facturacion.cargar(true))
    if (proyectos.estado === 'lista') pendientesDeRecargar.push(proyectos.cargar(true))
    await Promise.all(pendientesDeRecargar)
  }

  /** Registra el egreso y recarga. Los errores del servidor los muestra quien llama. */
  async function registrar(
    datos: DatosEgresoRpc,
    vinculo: VinculoEgresoRpc,
    advertencias: readonly string[],
  ): Promise<number> {
    const id = await registrarEgreso(datos, vinculo, advertencias)
    await recargarTrasCambio()
    return id
  }

  async function aprobar(id: number): Promise<void> {
    await aprobarEgreso(id)
    await recargarTrasCambio()
  }

  async function rechazar(id: number, motivo: string): Promise<void> {
    await rechazarEgreso(id, motivo)
    await recargarTrasCambio()
  }

  async function eliminar(id: number): Promise<void> {
    await eliminarEgreso(id)
    await recargarTrasCambio()
  }

  async function anular(id: number, motivo: string): Promise<void> {
    await anularEgreso(id, motivo)
    await recargarTrasCambio()
  }

  async function vincular(id: number, vinculo: VinculoEgresoRpc): Promise<void> {
    await vincularEgreso(id, vinculo)
    await recargarTrasCambio()
  }

  /** Quita el vínculo del egreso (también permitido en un mes cerrado, D11). */
  async function quitarVinculo(id: number): Promise<void> {
    await quitarVinculoEgreso(id)
    await recargarTrasCambio()
  }

  /** Busca la factura y, solo si existe y está emitida, sus líneas con el margen. */
  async function buscarFactura(num: string): Promise<FacturaBuscada> {
    const buscada = num.trim()
    const fila = await buscarFacturaParaVinculo(buscada)
    const lineas = fila && fila.estado === 'emitida' ? await listarLineas(fila.id) : []
    return { buscada, fila, lineas }
  }

  return {
    filas,
    estado,
    error,
    chip,
    naturaleza,
    busqueda,
    porAprobar,
    visibles,
    totalAprobado: totalAprobadoVisibles,
    cargar,
    cargarApoyo,
    contextoValidacion,
    registrar,
    aprobar,
    rechazar,
    eliminar,
    anular,
    vincular,
    quitarVinculo,
    buscarFactura,
  }
})
