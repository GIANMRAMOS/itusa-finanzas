/*
 * Textos de pantalla de la carga de QuickBooks: errores bloqueantes del archivo y avisos de la validación.
 */
import { formatoMoneda } from '../../dinero'
import type { CodigoErrorArchivo, DocumentoImportado, ErrorArchivo } from './tipos'

export const TEXTO_NADA_QUE_CARGAR = 'No hay nada nuevo que cargar'

export const TITULO_REPORTE = 'Sales by Customer Detail'

export const MAXIMO_FILAS_DETALLE = 10_000

const INSTRUCCION_ACCRUAL =
  'Vuelve a generarlo en QuickBooks con Report period del rango deseado y Accounting method = Accrual (Customize → General), y expórtalo a CSV.'

const DETALLE_BASE_CASH = `El reporte está en base de efectivo (Cash). ${INSTRUCCION_ACCRUAL}`

const DETALLE_BASE_DESCONOCIDA =
  'No se encontró la base del reporte. Activa "Show basis" en el pie del reporte (Customize → Header/footer), genéralo con Accounting method = Accrual y expórtalo a CSV.'

interface DatosError {
  fila?: number
  columnas?: string[]
  cliente?: string
  esperado?: number
  calculado?: number
  columna?: string
  valor?: string
}

function mensajeError(codigo: CodigoErrorArchivo, datos: DatosError): string {
  switch (codigo) {
    case 'ARCHIVO_VACIO':
      return 'El archivo está vacío o no tiene filas de detalle.'
    case 'ARCHIVO_NO_ES_REPORTE':
      return `El archivo no es el reporte «${TITULO_REPORTE}» de QuickBooks Online. Expórtalo desde Reports → ${TITULO_REPORTE}, en formato CSV.`
    case 'ARCHIVO_INCOMPLETO':
      return 'El archivo está incompleto: falta la fila TOTAL del reporte. Vuelve a exportarlo.'
    case 'FALTAN_COLUMNAS':
      return `Al reporte le faltan columnas: ${(datos.columnas ?? []).join(', ')}. Agrégalas en Customize → Rows/Columns y vuelve a exportarlo.`
    case 'BASE_CASH':
      return DETALLE_BASE_CASH
    case 'BASE_DESCONOCIDA':
      return DETALLE_BASE_DESCONOCIDA
    case 'VALOR_NO_NUMERICO':
      return `La fila ${datos.fila}: «${datos.valor}» no es un número válido en ${datos.columna}.`
    case 'FILA_FUERA_DE_BLOQUE':
      return `La fila ${datos.fila} tiene detalle fuera del bloque de un cliente (archivo editado o incompleto).`
    case 'CLIENTE_SIN_TOTAL':
      return `Falta la fila «Total for ${datos.cliente}» (archivo editado o incompleto).`
    case 'TOTAL_CLIENTE_NO_CUADRA':
      return `El total de ${datos.cliente} no cuadra (archivo editado o incompleto): el archivo dice ${formatoMoneda(datos.esperado)} y las filas suman ${formatoMoneda(datos.calculado)}.`
    case 'TOTAL_GENERAL_NO_CUADRA':
      return `El total del reporte no cuadra (archivo editado o incompleto): el archivo dice ${formatoMoneda(datos.esperado)} y los clientes suman ${formatoMoneda(datos.calculado)}.`
    case 'DEMASIADAS_FILAS':
      return `El archivo tiene más de ${MAXIMO_FILAS_DETALLE.toLocaleString('en-US')} filas de detalle. Genera el reporte por un rango menor.`
  }
}

/** Arma el error bloqueante del archivo con su mensaje en español. */
export function crearErrorArchivo(codigo: CodigoErrorArchivo, datos: DatosError = {}): ErrorArchivo {
  return { codigo, mensaje: mensajeError(codigo, datos), fila: datos.fila ?? null }
}

export function textoTipoNoSoportado(tipoQbo: string): string {
  return `Tipo ${tipoQbo || '(vacío)'} no soportado: solo Invoice y Credit Memo`
}

export function textoArchivoYaCargado(codigos: readonly string[]): string {
  return `Este archivo ya se cargó en ${codigos.join(', ')}. Puedes continuar: lo idéntico se omitirá.`
}

const MAXIMO_FALTANTES_EN_TEXTO = 10

function etiquetaDocumento(documento: DocumentoImportado): string {
  const [anio, mes, dia] = documento.fecha.split('-')
  const prefijo = documento.tipo === 'factura' ? 'Factura' : 'Nota de crédito'
  return `${prefijo} ${documento.num} (${mes}/${dia}/${anio}, ${documento.clienteNombre}, ${formatoMoneda(documento.total)}, ${documento.loteCodigo})`
}

export function textoFaltantes(documentos: readonly DocumentoImportado[]): string {
  const lista = documentos.slice(0, MAXIMO_FALTANTES_EN_TEXTO).map(etiquetaDocumento).join('; ')
  const resto = documentos.length - MAXIMO_FALTANTES_EN_TEXTO
  const cola = resto > 0 ? `; y ${resto} más` : ''
  return `Hay ${documentos.length} documentos importados de QuickBooks dentro del rango del reporte que no vienen en el archivo (¿se borraron o cambiaron de fecha en QuickBooks?): ${lista}${cola}.`
}

export function textoFaltantesNoCalculados(motivo: string): string {
  return `No se revisaron las facturas faltantes: ${motivo}`
}
