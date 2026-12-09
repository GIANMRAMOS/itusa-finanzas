/*
 * Arma los parámetros de la RPC `contabilizar_lote_facturas(p_lote, p_documentos, p_alias)`.
 * Solo se envían los documentos nuevos y los con cambios confirmados. Las notas de crédito viajan en positivo.
 */
import { seContabiliza } from './validacion'
import type { DecisionesCarga, DocumentoValidado, ResultadoValidacion } from './tipos'

export interface ArchivoCarga {
  nombre: string
  /** SHA-256 hexadecimal (64 caracteres) del contenido del archivo. */
  hash: string
  /** Rango del reporte tal como lo trae QuickBooks (fila 3). */
  periodoReporte: string
}

export interface LineaPayload {
  servicio_codigo: string
  servicio_qbo: string
  descripcion: string
  cantidad: number
  precio: number
  monto: number
}

export interface DocumentoPayload {
  tipo: 'factura' | 'nota_credito'
  num: number
  accion: 'crear' | 'actualizar'
  fecha: string
  cliente_id: number
  cliente_qbo: string
  /** Solo facturas: referencia opcional elegida por el usuario. */
  contrato_id?: number | null
  proyecto_id?: number | null
  /** Solo notas de crédito: la factura de origen no viene en el archivo. */
  factura_origen_num?: number | null
  lineas: LineaPayload[]
}

export interface PayloadCarga {
  p_lote: {
    archivo: string
    hash: string
    periodo_reporte: string
    base: 'accrual'
    filas: number
    rechazadas: number
  }
  p_documentos: DocumentoPayload[]
  p_alias: {
    clientes: { alias: string; cliente_id: number }[]
    servicios: { alias: string; servicio_codigo: string }[]
  }
}

function armarDocumento(documento: DocumentoValidado, decisiones: DecisionesCarga): DocumentoPayload | null {
  if (documento.tipo === 'otro' || documento.num === null || documento.fecha === null || documento.clienteId === null) return null
  const lineas = documento.lineas.map((linea): LineaPayload | null =>
    linea.servicioCodigo === null
      ? null
      : {
          servicio_codigo: linea.servicioCodigo,
          servicio_qbo: linea.servicioQbo,
          descripcion: linea.descripcion,
          cantidad: linea.cantidad,
          precio: linea.precio,
          monto: linea.monto,
        },
  )
  if (lineas.some((linea) => linea === null)) return null
  const base = {
    tipo: documento.tipo,
    num: documento.num,
    accion: documento.estado === 'nuevo' ? ('crear' as const) : ('actualizar' as const),
    fecha: documento.fecha,
    cliente_id: documento.clienteId,
    cliente_qbo: documento.clienteQbo,
    lineas: lineas.filter((linea): linea is LineaPayload => linea !== null),
  }
  if (documento.tipo === 'nota_credito') return { ...base, factura_origen_num: null }
  const referencia = decisiones.referencias[documento.clave]
  return { ...base, contrato_id: referencia?.contratoId ?? null, proyecto_id: referencia?.proyectoId ?? null }
}

/** Parámetros de la RPC. Los alias son las correspondencias que el usuario eligió (las automáticas no se reenvían). */
export function armarPayload(resultado: ResultadoValidacion, decisiones: DecisionesCarga, archivo: ArchivoCarga): PayloadCarga {
  const documentos = resultado.documentos
    .filter(seContabiliza)
    .map((documento) => armarDocumento(documento, decisiones))
    .filter((documento): documento is DocumentoPayload => documento !== null)
  const { resumen } = resultado
  return {
    p_lote: {
      archivo: archivo.nombre,
      hash: archivo.hash,
      periodo_reporte: archivo.periodoReporte,
      base: 'accrual',
      filas: resumen.documentos,
      rechazadas: resumen.conError + resumen.rechazados,
    },
    p_documentos: documentos,
    p_alias: {
      clientes: resultado.clientes.flatMap((c) =>
        c.estado === 'elegida' && c.cliente ? [{ alias: c.nombreQbo, cliente_id: c.cliente.id }] : [],
      ),
      servicios: resultado.servicios.flatMap((s) =>
        s.estado === 'elegida' && s.servicio ? [{ alias: s.productoQbo, servicio_codigo: s.servicio.codigo }] : [],
      ),
    },
  }
}
