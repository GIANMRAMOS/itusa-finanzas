import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { parsearCsv } from '@/dominio/carga/csv'
import { agruparDocumentos } from '@/dominio/carga/quickbooks/documentos'
import { armarPayload, type ArchivoCarga } from '@/dominio/carga/quickbooks/payload'
import { leerReporteQbo } from '@/dominio/carga/quickbooks/reporte'
import type {
  ContextoValidacion,
  DecisionesCarga,
  DocumentoQbo,
  ErrorArchivo,
  ReferenciaDocumento,
  ReporteQbo,
  ResultadoValidacion,
} from '@/dominio/carga/quickbooks/tipos'
import { textoBotonContabilizar, validarCarga } from '@/dominio/carga/quickbooks/validacion'
import { traducirError } from '@/dominio/errores'
import {
  contabilizarLoteFacturas,
  detalleLote,
  documentosExistentes,
  documentosImportadosEnRango,
  leerContextoCarga,
  listarLotes,
  lotesConHash,
  revertirLote,
  type ContextoBaseCarga,
  type DetalleLote,
  type FilaLote,
  type ResultadoContabilizar,
} from '@/servicios/carga'
import { useFacturacionStore } from './facturacion'

type EstadoCarga = 'inicial' | 'cargando' | 'lista' | 'error'

/** Pasos del asistente: 1 Archivo, 2 Correspondencias, 3 Revisión (validación), 4 Resultado. */
export type PasoCarga = 1 | 2 | 3 | 4

/** Lo mínimo que se necesita de un archivo del navegador (un `File` lo cumple). */
export interface ArchivoLeible {
  name: string
  arrayBuffer(): Promise<ArrayBuffer>
}

/** SHA-256 hexadecimal de los bytes del archivo, calculado en el navegador. */
async function calcularSha256(bytes: ArrayBuffer): Promise<string> {
  const resumen = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(resumen)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * Asistente de carga de QuickBooks (HU-04.6) y lotes recientes. El archivo se lee en el navegador; la validación
 * es pura (`validarCarga`) y se recalcula sola cuando cambian las decisiones o el contexto de SiFi.
 */
export const useCargaStore = defineStore('carga', () => {
  // --- Asistente ---
  const paso = ref<PasoCarga>(1)
  const archivo = ref<ArchivoCarga | null>(null)
  const leyendoArchivo = ref(false)
  /** Error bloqueante del archivo (base Cash, columnas, totales…): no deja pasar al paso 2. */
  const errorArchivo = ref<ErrorArchivo | null>(null)
  const reporte = ref<ReporteQbo | null>(null)
  const documentosQbo = ref<DocumentoQbo[]>([])

  const contexto = ref<ContextoValidacion | null>(null)
  const contextoBase = ref<ContextoBaseCarga | null>(null)
  const estadoContexto = ref<EstadoCarga>('inicial')
  /** Falla al leer el archivo o al cargar el contexto de SiFi (mensaje ya traducido). */
  const error = ref<string | null>(null)

  const clientesElegidos = ref<Record<string, number>>({})
  const serviciosElegidos = ref<Record<string, string>>({})
  const actualizar = ref<ReadonlySet<string>>(new Set())
  const referencias = ref<Record<string, ReferenciaDocumento>>({})

  const contabilizando = ref(false)
  /** Mensaje del último intento de contabilizar que falló (ya traducido). */
  const errorContabilizar = ref<string | null>(null)
  const resultado = ref<ResultadoContabilizar | null>(null)

  /** Descarta la respuesta de una lectura vieja si el usuario subió otro archivo o reinició. */
  let lecturaVigente = 0

  const decisiones = computed<DecisionesCarga>(() => ({
    clientes: clientesElegidos.value,
    servicios: serviciosElegidos.value,
    actualizar: actualizar.value,
    referencias: referencias.value,
  }))

  const validacion = computed<ResultadoValidacion | null>(() =>
    reporte.value === null || contexto.value === null
      ? null
      : validarCarga(documentosQbo.value, contexto.value, decisiones.value, reporte.value),
  )

  /** Clientes y servicios de QuickBooks que aún esperan una correspondencia del usuario. */
  const pendientesCorrespondencia = computed(() => {
    const v = validacion.value
    if (v === null) return 0
    return v.clientes.filter((c) => c.estado === 'pendiente').length + v.servicios.filter((s) => s.estado === 'pendiente').length
  })

  const contabilizables = computed(() => validacion.value?.resumen.contabilizables ?? 0)

  /** «Contabilizar N documentos (X sin cambios, Y rechazados)». */
  const textoBotonContabilizarActual = computed(() =>
    validacion.value === null ? 'Contabilizar' : textoBotonContabilizar(validacion.value.resumen),
  )

  /** ¿Se puede pasar al paso siguiente? En el paso 3 equivale a poder contabilizar. */
  const puedeAvanzar = computed(() => {
    switch (paso.value) {
      case 1:
        return reporte.value !== null && errorArchivo.value === null && estadoContexto.value === 'lista' && !leyendoArchivo.value
      case 2:
        return validacion.value !== null && pendientesCorrespondencia.value === 0
      case 3:
        return validacion.value !== null && validacion.value.resumen.hayAlgoQueContabilizar && !contabilizando.value
      default:
        return false
    }
  })

  /** «Contabilizar» está deshabilitado si no hay nada que contabilizar. */
  const puedeContabilizar = computed(() => paso.value === 3 && puedeAvanzar.value)

  /**
   * Carga lo que depende de SiFi: clientes, servicios, alias, periodos, «hoy», los documentos ya registrados con los
   * números del archivo, los lotes con el mismo hash y lo importado dentro del rango. Consultas por bloques, sin N+1.
   * Con `recargarBase` en falso reutiliza lo ya leído de clientes, servicios, alias y periodos.
   */
  async function cargarContexto(recargarBase = true): Promise<void> {
    if (reporte.value === null || archivo.value === null) return
    const lectura = lecturaVigente
    estadoContexto.value = 'cargando'
    error.value = null
    try {
      const base = recargarBase || contextoBase.value === null ? await leerContextoCarga() : contextoBase.value
      const nums = documentosQbo.value.flatMap((d) => (d.tipo !== 'otro' && d.num !== null ? [d.num] : []))
      const [existentes, lotes, importados] = await Promise.all([
        documentosExistentes(nums),
        lotesConHash(archivo.value.hash),
        documentosImportadosEnRango(reporte.value.rango),
      ])
      if (lectura !== lecturaVigente) return
      contextoBase.value = base
      contexto.value = {
        hoy: base.hoy,
        clientes: base.clientes,
        servicios: base.servicios,
        aliasServicios: base.aliasServicios,
        periodos: base.periodos,
        facturasExistentes: existentes.facturas,
        notasExistentes: existentes.notas,
        lotesConHash: lotes,
        importados,
      }
      estadoContexto.value = 'lista'
    } catch (e) {
      if (lectura !== lecturaVigente) return
      error.value = traducirError(e)
      estadoContexto.value = 'error'
    }
  }

  /** Limpia el asistente (no toca los lotes recientes). */
  function reiniciar(): void {
    lecturaVigente += 1
    paso.value = 1
    archivo.value = null
    leyendoArchivo.value = false
    errorArchivo.value = null
    reporte.value = null
    documentosQbo.value = []
    contexto.value = null
    contextoBase.value = null
    estadoContexto.value = 'inicial'
    error.value = null
    clientesElegidos.value = {}
    serviciosElegidos.value = {}
    actualizar.value = new Set()
    referencias.value = {}
    contabilizando.value = false
    errorContabilizar.value = null
    resultado.value = null
  }

  /**
   * Paso 1: lee el archivo en el navegador (texto y SHA-256), lo interpreta como el reporte de QuickBooks y,
   * si es válido, carga el contexto de SiFi. Un error bloqueante queda en `errorArchivo`.
   */
  async function leerArchivo(file: ArchivoLeible): Promise<void> {
    reiniciar()
    const lectura = lecturaVigente
    leyendoArchivo.value = true
    try {
      const bytes = await file.arrayBuffer()
      const [hash, texto] = [await calcularSha256(bytes), new TextDecoder('utf-8').decode(bytes)]
      if (lectura !== lecturaVigente) return
      const interpretado = leerReporteQbo(parsearCsv(texto))
      archivo.value = { nombre: file.name, hash, periodoReporte: 'reporte' in interpretado ? interpretado.reporte.periodoTexto : '' }
      if ('error' in interpretado) {
        errorArchivo.value = interpretado.error
        return
      }
      reporte.value = interpretado.reporte
      documentosQbo.value = agruparDocumentos(interpretado.reporte)
    } catch (e) {
      if (lectura !== lecturaVigente) return
      error.value = traducirError(e)
      return
    } finally {
      if (lectura === lecturaVigente) leyendoArchivo.value = false
    }
    await cargarContexto()
  }

  function avanzar(): void {
    if (!puedeAvanzar.value || paso.value >= 3) return
    paso.value = (paso.value + 1) as PasoCarga
  }

  function retroceder(): void {
    if (paso.value <= 1 || paso.value === 4) return
    paso.value = (paso.value - 1) as PasoCarga
  }

  /** Elige (o con null quita) el cliente de SiFi que corresponde a un cliente de QuickBooks. */
  function elegirCliente(nombreQbo: string, clienteId: number | null): void {
    const { [nombreQbo]: _quitado, ...resto } = clientesElegidos.value
    clientesElegidos.value = clienteId === null ? resto : { ...resto, [nombreQbo]: clienteId }
  }

  /** Elige (o con null quita) el servicio de SiFi que corresponde a un Product/Service de QuickBooks. */
  function elegirServicio(productoQbo: string, codigo: string | null): void {
    const { [productoQbo]: _quitado, ...resto } = serviciosElegidos.value
    serviciosElegidos.value = codigo === null ? resto : { ...resto, [productoQbo]: codigo }
  }

  /** Marca o desmarca «Actualizar con los datos de QuickBooks» en un documento con cambios (por su clave). */
  function alternarActualizar(clave: string): void {
    const siguiente = new Set(actualizar.value)
    if (!siguiente.delete(clave)) siguiente.add(clave)
    actualizar.value = siguiente
  }

  /** Referencia opcional (contrato o proyecto) de una factura; con null se quita. La valida la base. */
  function asignarReferencia(clave: string, referencia: ReferenciaDocumento | null): void {
    const { [clave]: _quitada, ...resto } = referencias.value
    referencias.value = referencia === null ? resto : { ...resto, [clave]: referencia }
  }

  /**
   * Paso 3: envía los documentos nuevos y los actualizados confirmados. Éxito → paso 4. Si el servidor rechaza,
   * deja el mensaje en `errorContabilizar` y recarga el contexto y revalida, porque lo más común (CARGA_DOC_YA_EXISTE,
   * CARGA_SIN_CAMBIOS) es que los datos de SiFi cambiaron desde que se validó.
   */
  async function contabilizar(): Promise<boolean> {
    const validado = validacion.value
    const archivoActual = archivo.value
    if (!puedeContabilizar.value || validado === null || archivoActual === null) return false
    contabilizando.value = true
    errorContabilizar.value = null
    try {
      resultado.value = await contabilizarLoteFacturas(armarPayload(validado, decisiones.value, archivoActual))
      paso.value = 4
    } catch (e) {
      errorContabilizar.value = traducirError(e)
      contabilizando.value = false
      await cargarContexto()
      return false
    }
    contabilizando.value = false
    await recargarTrasCambio()
    return true
  }

  // --- Lotes ---
  const lotes = ref<FilaLote[]>([])
  const estadoLotes = ref<EstadoCarga>('inicial')
  const errorLotes = ref<string | null>(null)
  const detalle = ref<DetalleLote | null>(null)
  const estadoDetalle = ref<EstadoCarga>('inicial')
  const errorDetalle = ref<string | null>(null)

  /** Sin `forzar`, solo carga la primera vez. */
  async function cargarLotes(forzar = false): Promise<void> {
    if (!forzar && (estadoLotes.value === 'lista' || estadoLotes.value === 'cargando')) return
    estadoLotes.value = 'cargando'
    errorLotes.value = null
    try {
      lotes.value = await listarLotes()
      estadoLotes.value = 'lista'
    } catch (e) {
      errorLotes.value = traducirError(e)
      estadoLotes.value = 'error'
    }
  }

  /** Carga un lote con sus documentos. Si no existe, `detalle` queda en null con el estado `lista`. */
  async function cargarDetalle(id: number): Promise<void> {
    estadoDetalle.value = 'cargando'
    errorDetalle.value = null
    try {
      detalle.value = await detalleLote(id)
      estadoDetalle.value = 'lista'
    } catch (e) {
      detalle.value = null
      errorDetalle.value = traducirError(e)
      estadoDetalle.value = 'error'
    }
  }

  /** Recarga lo que cambia al contabilizar o revertir: lotes y, si ya estaba cargada, la lista de facturas. */
  async function recargarTrasCambio(): Promise<void> {
    const pendientes: Promise<void>[] = [cargarLotes(true)]
    const facturacion = useFacturacionStore()
    if (facturacion.estado === 'lista') pendientes.push(facturacion.cargar(true))
    await Promise.all(pendientes)
  }

  /** Revierte un lote y recarga lotes y detalle. Los errores del servidor los muestra quien llama (traducirError). */
  async function revertir(id: number, motivo: string): Promise<void> {
    await revertirLote(id, motivo)
    const pendientes: Promise<void>[] = [recargarTrasCambio()]
    if (detalle.value?.lote.id === id) pendientes.push(cargarDetalle(id))
    await Promise.all(pendientes)
  }

  return {
    paso,
    archivo,
    leyendoArchivo,
    errorArchivo,
    reporte,
    documentosQbo,
    contexto,
    estadoContexto,
    error,
    decisiones,
    validacion,
    pendientesCorrespondencia,
    contabilizables,
    textoBotonContabilizar: textoBotonContabilizarActual,
    puedeAvanzar,
    puedeContabilizar,
    contabilizando,
    errorContabilizar,
    resultado,
    leerArchivo,
    cargarContexto,
    avanzar,
    retroceder,
    elegirCliente,
    elegirServicio,
    alternarActualizar,
    asignarReferencia,
    contabilizar,
    reiniciar,
    lotes,
    estadoLotes,
    errorLotes,
    detalle,
    estadoDetalle,
    errorDetalle,
    cargarLotes,
    cargarDetalle,
    revertir,
  }
})
