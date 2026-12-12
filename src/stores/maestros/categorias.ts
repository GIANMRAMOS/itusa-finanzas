import { ref } from 'vue'
import { defineStore } from 'pinia'
import { traducirError } from '@/dominio/errores'
import {
  actualizarNivelGasto,
  actualizarSubcategoria,
  agregarConcepto,
  cambiarEstadoConcepto,
  crearNivelGasto,
  crearSubcategoria,
  listarCategorias,
  listarCategoriasGasto,
  listarConceptosCombinaciones,
  listarConceptosGasto,
  listarSubcategoriasGasto,
  quitarConcepto,
  type ConceptoCombinacion,
  type DatosSubcategoriaEditada,
  type DatosSubcategoriaNueva,
  type FilaCategoria,
  type FilaNivelGasto,
  type TablaNivelGasto,
} from '@/servicios/categorias'

type EstadoCarga = 'inicial' | 'cargando' | 'lista' | 'error'

/** Subcategorías de gasto con su uso y los tres niveles del maestro: lo comparten el listado, sus paneles y el egreso. */
export const useCategoriasStore = defineStore('categorias', () => {
  const filas = ref<FilaCategoria[]>([])
  const estado = ref<EstadoCarga>('inicial')
  const error = ref<string | null>(null)

  const categoriasGasto = ref<FilaNivelGasto[]>([])
  const subcategoriasGasto = ref<FilaNivelGasto[]>([])
  const conceptosGasto = ref<FilaNivelGasto[]>([])
  const conceptosCombinaciones = ref<ConceptoCombinacion[]>([])
  const nivelesCargados = ref(false)
  const conceptosCargados = ref(false)

  /** Sin `forzar`, solo carga la primera vez. */
  async function cargar(forzar = false): Promise<void> {
    if (!forzar && (estado.value === 'lista' || estado.value === 'cargando')) return
    estado.value = 'cargando'
    error.value = null
    try {
      filas.value = await listarCategorias()
      estado.value = 'lista'
    } catch (e) {
      error.value = traducirError(e)
      estado.value = 'error'
    }
  }

  /** Niveles 1, 2 y 3 del maestro (para los selectores del panel de subcategoría). Quien llama muestra el error. */
  async function cargarNiveles(forzar = false): Promise<void> {
    if (!forzar && nivelesCargados.value) return
    const [categorias, subcategorias, conceptos] = await Promise.all([
      listarCategoriasGasto(),
      listarSubcategoriasGasto(),
      listarConceptosGasto(),
    ])
    categoriasGasto.value = categorias
    subcategoriasGasto.value = subcategorias
    conceptosGasto.value = conceptos
    nivelesCargados.value = true
  }

  /** Conceptos de cada combinación (panel de subcategoría y formulario de egreso). Quien llama muestra el error. */
  async function cargarConceptos(forzar = false): Promise<void> {
    if (!forzar && conceptosCargados.value) return
    conceptosCombinaciones.value = await listarConceptosCombinaciones()
    conceptosCargados.value = true
  }

  /** Crea un nivel nuevo del maestro y recarga los niveles. */
  async function crearNivel(tabla: TablaNivelGasto, codigo: string, nombre: string): Promise<void> {
    await crearNivelGasto(tabla, codigo, nombre)
    await cargarNiveles(true)
  }

  /** Renombra o activa/desactiva un nivel; sus combinaciones cambian de texto, así que recarga todo. */
  async function guardarNivel(tabla: TablaNivelGasto, codigo: string, datos: { nombre: string; activo: boolean }): Promise<void> {
    await actualizarNivelGasto(tabla, codigo, datos)
    await Promise.all([cargarNiveles(true), cargar(true)])
  }

  /** Crea una combinación nueva y recarga el listado. Los errores del servidor los muestra quien llama. */
  async function crear(datos: DatosSubcategoriaNueva): Promise<void> {
    await crearSubcategoria(datos)
    await cargar(true)
  }

  /** Actualiza la clasificación de una combinación y recarga. */
  async function guardar(id: number, datos: DatosSubcategoriaEditada): Promise<void> {
    await actualizarSubcategoria(id, datos)
    await cargar(true)
  }

  async function agregarConceptoACombinacion(id: number, codigo: string): Promise<void> {
    await agregarConcepto(id, codigo)
    await Promise.all([cargarConceptos(true), cargar(true)])
  }

  async function cambiarEstadoDeConcepto(id: number, codigo: string, activo: boolean): Promise<void> {
    await cambiarEstadoConcepto(id, codigo, activo)
    await Promise.all([cargarConceptos(true), cargar(true)])
  }

  async function quitarConceptoDeCombinacion(id: number, codigo: string): Promise<void> {
    await quitarConcepto(id, codigo)
    await Promise.all([cargarConceptos(true), cargar(true)])
  }

  return {
    filas,
    estado,
    error,
    categoriasGasto,
    subcategoriasGasto,
    conceptosGasto,
    conceptosCombinaciones,
    cargar,
    cargarNiveles,
    cargarConceptos,
    crearNivel,
    guardarNivel,
    crear,
    guardar,
    agregarConceptoACombinacion,
    cambiarEstadoDeConcepto,
    quitarConceptoDeCombinacion,
  }
})
