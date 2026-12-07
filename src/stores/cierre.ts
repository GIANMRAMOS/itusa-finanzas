import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { traducirError } from '@/dominio/errores'
import { mesDeFecha } from '@/dominio/fechas'
import { cerrarMes, listarMesesCierre, reabrirMes, type FilaMesCierre } from '@/servicios/cierre'
import { useEgresosStore } from './egresos'
import { useFacturacionStore } from './facturacion'
import { useHorasStore } from './horas'
import { usePeriodosStore } from './periodos'

type EstadoCarga = 'inicial' | 'cargando' | 'lista' | 'error'

/** Cierre de periodo: la lista de meses con su lista de cierre, y las acciones de cerrar y reabrir. */
export const useCierreStore = defineStore('cierre', () => {
  const filas = ref<FilaMesCierre[]>([])
  const estado = ref<EstadoCarga>('inicial')
  const error = ref<string | null>(null)

  /** Los meses abiertos, del más reciente al más antiguo (el orden de `filas`). */
  const abiertos = computed(() => filas.value.filter((f) => f.estado === 'abierto'))
  /** Mapa 'YYYY-MM' → fila del mes. */
  const porYm = computed(() => new Map(filas.value.map((f) => [mesDeFecha(f.mes), f])))

  /** Sin `forzar`, solo carga la primera vez. */
  async function cargar(forzar = false): Promise<void> {
    if (!forzar && (estado.value === 'lista' || estado.value === 'cargando')) return
    estado.value = 'cargando'
    error.value = null
    try {
      filas.value = await listarMesesCierre()
      estado.value = 'lista'
    } catch (e) {
      error.value = traducirError(e)
      estado.value = 'error'
    }
  }

  /**
   * Recarga el cierre y los periodos y, solo si ya estaban cargados, facturación, egresos y horas:
   * cambian `mes_cerrado` y los valores congelados. Se piden dentro de la función porque los stores
   * se usan entre sí.
   */
  async function recargarTrasCambio(): Promise<void> {
    const pendientesDeRecargar: Promise<void>[] = [cargar(true), usePeriodosStore().cargar(true)]
    const facturacion = useFacturacionStore()
    const egresos = useEgresosStore()
    const horas = useHorasStore()
    if (facturacion.estado === 'lista') pendientesDeRecargar.push(facturacion.cargar(true))
    if (egresos.estado === 'lista') pendientesDeRecargar.push(egresos.cargar(true))
    if (horas.estado === 'lista') pendientesDeRecargar.push(horas.cargar(true))
    await Promise.all(pendientesDeRecargar)
  }

  /** Cierra el mes `ym` ('YYYY-MM') y recarga. Los errores del servidor los muestra quien llama. */
  async function cerrar(ym: string, justificacion: string): Promise<void> {
    await cerrarMes(ym, justificacion)
    await recargarTrasCambio()
  }

  /** Reabre el mes `ym` ('YYYY-MM') y recarga. Los errores del servidor los muestra quien llama. */
  async function reabrir(ym: string, motivo: string): Promise<void> {
    await reabrirMes(ym, motivo)
    await recargarTrasCambio()
  }

  return { filas, estado, error, abiertos, porYm, cargar, cerrar, reabrir }
})
