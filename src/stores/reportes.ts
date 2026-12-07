import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { traducirError } from '@/dominio/errores'
import type { ControlCuadre, NotApprovedCuadre, OrigenCuadre } from '@/dominio/reportes/cuadre'
import { armarPestana } from '@/dominio/reportes/pestanas'
import {
  ajustarRango,
  aniosDisponibles as aniosDeReportes,
  periodoInicial,
  rangoDe,
  type Pestana,
} from '@/dominio/reportes/periodo'
import {
  listarCategoriasMes,
  listarClientesMes,
  listarContratosMes,
  listarResultadoRango,
  listarSegmentosMes,
  listarServiciosMes,
  listarTecnicosMes,
  type FilaCategoriaMes,
  type FilaClienteMes,
  type FilaContratoMes,
  type FilaResultadoRango,
  type FilaSegmentoMes,
  type FilaServicioMes,
  type FilaTecnicoMes,
  type RangoMeses,
} from '@/servicios/reportes'
import { listarCuadre, listarMovimientosOrigen, listarNotApproved } from '@/servicios/migracion'
import { useContratosStore } from './maestros/contratos'
import { useParametrosStore } from './maestros/parametros'
import { useTecnicosStore } from './maestros/tecnicos'
import { usePeriodosStore } from './periodos'

type EstadoCarga = 'inicial' | 'cargando' | 'lista' | 'error'

/** Los conjuntos de datos mensuales que lee el store; cada uno se cachea por rango. */
export interface DatosMensuales {
  resultados: FilaResultadoRango[]
  servicios: FilaServicioMes[]
  segmentos: FilaSegmentoMes[]
  categorias: FilaCategoriaMes[]
  contratosMes: FilaContratoMes[]
  tecnicosMes: FilaTecnicoMes[]
  clientesMes: FilaClienteMes[]
}

type Conjunto = keyof DatosMensuales

const LECTORES: { [K in Conjunto]: (rango: RangoMeses) => Promise<DatosMensuales[K]> } = {
  resultados: listarResultadoRango,
  servicios: listarServiciosMes,
  segmentos: listarSegmentosMes,
  categorias: listarCategoriasMes,
  contratosMes: listarContratosMes,
  tecnicosMes: listarTecnicosMes,
  clientesMes: listarClientesMes,
}

/** Qué conjuntos mensuales necesita cada pestaña. */
const CONJUNTOS_POR_PESTANA: Record<Pestana, Conjunto[]> = {
  resumen: ['resultados', 'servicios', 'segmentos', 'categorias', 'tecnicosMes'],
  servicio: ['servicios', 'categorias'],
  contratos: ['contratosMes'],
  productividad: ['tecnicosMes', 'clientesMes'],
  cuadre: [],
}

/**
 * Reportes: el periodo elegido (año y meses), los datos mensuales de cada pestaña con caché por rango
 * y el armado de lo que se ve y se exporta. El periodo se conserva al cambiar de pestaña.
 */
export const useReportesStore = defineStore('reportes', () => {
  const periodos = usePeriodosStore()
  const parametros = useParametrosStore()
  const tecnicos = useTecnicosStore()
  const contratos = useContratosStore()

  const anio = ref('')
  const desde = ref('01')
  const hasta = ref('12')
  const inicializado = ref(false)
  const pestanaActual = ref<Pestana>('resumen')

  const datos = ref<DatosMensuales>({
    resultados: [],
    servicios: [],
    segmentos: [],
    categorias: [],
    contratosMes: [],
    tecnicosMes: [],
    clientesMes: [],
  })
  const estados = ref<Record<Pestana, EstadoCarga>>({
    resumen: 'inicial',
    servicio: 'inicial',
    contratos: 'inicial',
    productividad: 'inicial',
    cuadre: 'inicial',
  })
  const errores = ref<Record<Pestana, string | null>>({
    resumen: null,
    servicio: null,
    contratos: null,
    productividad: null,
    cuadre: null,
  })
  /** Cuadre de migración: no depende del rango; se lee una vez y se conserva hasta forzar. */
  const cuadre = ref<{ controles: ControlCuadre[]; origenes: OrigenCuadre[]; notApproved: NotApprovedCuadre[] }>({
    controles: [],
    origenes: [],
    notApproved: [],
  })

  /** Rango del que se leyó cada conjunto ('desde|hasta'); null si no está cargado. */
  const rangoCargado: Record<Conjunto, string | null> = {
    resultados: null,
    servicios: null,
    segmentos: null,
    categorias: null,
    contratosMes: null,
    tecnicosMes: null,
    clientesMes: null,
  }
  /** Número de la última lectura iniciada de cada conjunto: una respuesta con otro número es vieja. */
  const versionLectura: Record<Conjunto, number> = {
    resultados: 0,
    servicios: 0,
    segmentos: 0,
    categorias: 0,
    contratosMes: 0,
    tecnicosMes: 0,
    clientesMes: 0,
  }
  /** Lecturas en curso por conjunto y rango, para no pedir dos veces lo mismo. */
  const enCurso = new Map<string, Promise<string | null>>()

  const rango = computed(() => rangoDe(anio.value, desde.value, hasta.value))
  const claveRango = computed(() => `${rango.value.desde}|${rango.value.hasta}`)
  const aniosDisponibles = computed<string[]>(() =>
    parametros.hoy ? aniosDeReportes(periodos.filas.map((p) => p.mes), parametros.hoy) : [],
  )

  const estado = computed(() => estados.value[pestanaActual.value])
  const error = computed(() => errores.value[pestanaActual.value])

  /** Todo lo que se ve y se exporta de la pestaña activa, para el rango actual. */
  const armado = computed(() =>
    armarPestana(
      pestanaActual.value,
      { ...datos.value, contratos: contratos.filas, tecnicos: tecnicos.filas, cuadre: cuadre.value },
      rango.value,
    ),
  )

  /** Carga parámetros (para "hoy") y periodos, y fija el periodo por defecto solo la primera vez. */
  async function inicializar(): Promise<void> {
    await Promise.all([parametros.cargar(), periodos.cargar()])
    if (inicializado.value || !parametros.hoy) return
    const inicial = periodoInicial(parametros.hoy)
    anio.value = inicial.anio
    desde.value = inicial.desde
    hasta.value = inicial.hasta
    inicializado.value = true
  }

  function cambiarAnio(nuevo: string): void {
    anio.value = nuevo
  }

  function cambiarDesde(mes: string): void {
    const ajustado = ajustarRango(mes, hasta.value, 'desde')
    desde.value = ajustado.desde
    hasta.value = ajustado.hasta
  }

  function cambiarHasta(mes: string): void {
    const ajustado = ajustarRango(desde.value, mes, 'hasta')
    desde.value = ajustado.desde
    hasta.value = ajustado.hasta
  }

  /** Lee un conjunto para el rango dado; devuelve el mensaje de error o null. Descarta respuestas viejas. */
  function leerConjunto<K extends Conjunto>(conjunto: K, rangoPedido: RangoMeses): Promise<string | null> {
    const clave = `${rangoPedido.desde}|${rangoPedido.hasta}`
    const llave = `${conjunto}|${clave}`
    const previa = enCurso.get(llave)
    if (previa) return previa
    const version = ++versionLectura[conjunto]
    const lectura = (async (): Promise<string | null> => {
      try {
        const filas = await LECTORES[conjunto](rangoPedido)
        if (version !== versionLectura[conjunto]) return null
        datos.value[conjunto] = filas as DatosMensuales[K]
        rangoCargado[conjunto] = clave
        return null
      } catch (e) {
        return version === versionLectura[conjunto] ? traducirError(e) : null
      } finally {
        enCurso.delete(llave)
      }
    })()
    enCurso.set(llave, lectura)
    return lectura
  }

  /** Carga un maestro de otro store y devuelve su error, si lo hubo (esos stores no lanzan). */
  async function cargarMaestro(almacen: { cargar: (f?: boolean) => Promise<void>; error: string | null }, forzar: boolean) {
    await almacen.cargar(forzar)
    return almacen.error
  }

  /** Lee las tres listas del cuadre una sola vez; el error queda traducido en `errores.cuadre`. */
  async function cargarCuadre(forzar: boolean): Promise<void> {
    if (estados.value.cuadre === 'lista' && !forzar) return
    if (estados.value.cuadre === 'cargando') return
    estados.value.cuadre = 'cargando'
    errores.value.cuadre = null
    try {
      const [controles, origenes, notApproved] = await Promise.all([
        listarCuadre(),
        listarMovimientosOrigen(),
        listarNotApproved(),
      ])
      cuadre.value = { controles, origenes, notApproved }
      estados.value.cuadre = 'lista'
    } catch (e) {
      errores.value.cuadre = traducirError(e)
      estados.value.cuadre = 'error'
    }
  }

  /**
   * Carga lo que pide la pestaña para el rango actual. Lo ya leído de ese rango no se vuelve a pedir
   * (salvo con `forzar`). El error queda traducido en `error`; no se propaga.
   */
  async function cargar(pestana: Pestana, forzar = false): Promise<void> {
    pestanaActual.value = pestana
    if (pestana === 'cuadre') return cargarCuadre(forzar)
    const rangoPedido: RangoMeses = { desde: rango.value.desde, hasta: rango.value.hasta }
    const clave = claveRango.value
    const pendientes = CONJUNTOS_POR_PESTANA[pestana].filter((c) => forzar || rangoCargado[c] !== clave)
    const maestros: Array<Promise<string | null>> = []
    if (pestana === 'contratos' && (forzar || contratos.estado !== 'lista')) maestros.push(cargarMaestro(contratos, forzar))
    if ((pestana === 'resumen' || pestana === 'productividad') && (forzar || tecnicos.estado !== 'lista')) {
      maestros.push(cargarMaestro(tecnicos, forzar))
    }
    if (pendientes.length === 0 && maestros.length === 0) {
      // Todo lo que pide la pestaña ya lo trajo otra para este rango: no hay nada que leer, pero la pestaña queda lista.
      estados.value[pestana] = 'lista'
      errores.value[pestana] = null
      return
    }

    if (forzar) for (const c of pendientes) rangoCargado[c] = null
    estados.value[pestana] = 'cargando'
    errores.value[pestana] = null
    const resultados = await Promise.all([...pendientes.map((c) => leerConjunto(c, rangoPedido)), ...maestros])

    // Si el rango cambió mientras se leía, otra carga más nueva se ocupa del estado de la pestaña.
    if (claveRango.value !== clave) return
    const mensaje = resultados.find((m) => m !== null) ?? null
    errores.value[pestana] = mensaje
    estados.value[pestana] = mensaje ? 'error' : 'lista'
  }

  return {
    anio,
    desde,
    hasta,
    rango,
    aniosDisponibles,
    pestanaActual,
    datos,
    cuadre,
    estados,
    errores,
    estado,
    error,
    armado,
    inicializar,
    cambiarAnio,
    cambiarDesde,
    cambiarHasta,
    cargar,
  }
})
