/*
 * Mensajes específicos de los errores de la carga de QuickBooks (CARGA_* y LOTE_*), a partir del
 * `detail` que devuelve la base. Los documentos llegan como `F:<num>` (factura) o `NC:<num>` (nota de
 * crédito), seguidos de datos separados por `|`. Si el detalle no tiene el formato esperado devuelve
 * null y se usa el mensaje general del código.
 */
import { nombreMes } from '../fechas'

/** 'F:9002' → 'Factura 9002'; 'NC:9003' → 'Nota de crédito 9003'; null si no es un documento. */
function nombreDocumento(texto: string | undefined): string | null {
  const coincidencia = /^(F|NC):(\d+)$/.exec(texto ?? '')
  if (!coincidencia) return null
  return `${coincidencia[1] === 'F' ? 'Factura' : 'Nota de crédito'} ${coincidencia[2]}`
}

/** '2026-10,2026-11' → 'Oct 2026, Nov 2026'; null si algún mes no es válido. */
function mesesDeDetalle(detalle: string): string | null {
  const nombres = detalle.split(',').map((mes) => nombreMes(mes.trim()))
  return nombres.length > 0 && nombres.every((nombre) => nombre !== null) ? nombres.join(', ') : null
}

const MOTIVO_CLIENTE: Record<string, string> = {
  no_existe: 'el cliente no existe.',
  inactivo: 'el cliente está inactivo: actívalo en Clientes.',
}

const MOTIVO_FACTURA_ORIGEN: Record<string, string> = {
  no_existe: 'la factura de origen no existe.',
  otro_cliente: 'la factura de origen es de otro cliente.',
  no_emitida: 'la factura de origen no está emitida.',
}

function motivoCliente(resto: string): string | null {
  if (resto.startsWith('unificado:')) {
    return `el cliente fue unificado en ${resto.slice('unificado:'.length)}: usa el cliente destino.`
  }
  return MOTIVO_CLIENTE[resto] ?? null
}

function motivoReferencia(resto: string): string | null {
  const [motivo, codigo] = resto.split(':')
  switch (motivo) {
    case 'doble':
      return 'elige un contrato o un proyecto, no ambos.'
    case 'otro_cliente':
      return codigo ? `${codigo} no es de este cliente.` : null
    case 'contrato_no_vigente':
      return codigo ? `el contrato ${codigo} no está vigente en la fecha del documento.` : null
    case 'proyecto_cerrado':
      return codigo ? `el proyecto ${codigo} está cerrado.` : null
    default:
      return null
  }
}

function motivoVinculos(resto: string): string | null {
  const conteos = Object.fromEntries(resto.split(',').map((par) => par.split('=')))
  const { egresos, tickets, excedentes } = conteos
  if (egresos === undefined || tickets === undefined || excedentes === undefined) return null
  return `tiene ${egresos} egresos, ${tickets} tickets y ${excedentes} excedentes vinculados. Desvincúlalos y vuelve a importar.`
}

/** Mensaje de un error de carga o de lote a partir de su detalle; null si no aplica o el detalle no sirve. */
export function enriquecerMensajeCarga(codigo: string, detalle: string | null): string | null {
  if (!detalle) return null
  if (codigo === 'CARGA_ALIAS_OTRO_CLIENTE') return `El alias «${detalle}» ya pertenece a otro cliente.`
  if (codigo === 'CARGA_ALIAS_SERVICIO_INVALIDO') {
    return `El alias de servicio «${detalle}» no es válido: el servicio no existe, el alias ya apunta a otro servicio o es un código de SiFi.`
  }
  if (codigo === 'LOTE_SUPERADO') {
    return `No se puede revertir: otra carga posterior actualizó ${detalle}. Revierte primero esa carga.`
  }
  if (codigo === 'LOTE_MES_CERRADO') {
    const meses = mesesDeDetalle(detalle)
    return meses ? `No se puede revertir: hay documentos en meses cerrados (${meses}).` : null
  }
  if (codigo === 'LOTE_CON_EGRESOS') return `No se puede revertir: hay egresos vinculados (${detalle}).`
  if (codigo === 'LOTE_CON_TICKETS') return `No se puede revertir: hay tickets vinculados (${detalle}).`
  if (codigo === 'LOTE_CON_NOTAS') {
    return `No se puede revertir: las notas de crédito ${detalle.replace(/NC:/g, '').split(',').join(', ')} de otro lote apuntan a facturas de este lote. Revierte primero el lote de esas notas.`
  }

  const [primero, ...resto] = detalle.split('|').map((parte) => parte.trim())
  const documento = nombreDocumento(primero)
  if (!documento) return null
  const extra = resto.join('|')
  switch (codigo) {
    case 'CARGA_DOC_INVALIDO':
      return `${documento}: tipo, número o líneas inválidos.`
    case 'CARGA_DOC_REPETIDO':
      return `${documento}: aparece más de una vez en la carga.`
    case 'CARGA_NUM_EN_OTRO_TIPO':
      return `${documento}: ese número ya existe como otro tipo de documento (factura o nota de crédito).`
    case 'CARGA_FECHA_INVALIDA':
      return `${documento}: la fecha no es válida.`
    case 'CARGA_FECHA_FUTURA':
      return `${documento}: la fecha no puede ser futura.`
    case 'CARGA_MES_CERRADO': {
      const mes = extra ? nombreMes(extra) : null
      return mes ? `${documento}: ${mes} está cerrado.` : null
    }
    case 'CARGA_CLIENTE_INVALIDO': {
      const motivo = motivoCliente(extra)
      return motivo ? `${documento}: ${motivo}` : null
    }
    case 'CARGA_REFERENCIA_INVALIDA': {
      const motivo = motivoReferencia(extra)
      return motivo ? `${documento}: ${motivo}` : null
    }
    case 'CARGA_FACTURA_ORIGEN_INVALIDA': {
      const motivo = MOTIVO_FACTURA_ORIGEN[extra]
      return motivo ? `${documento}: ${motivo}` : null
    }
    case 'CARGA_SERVICIO_INVALIDO': {
      const [linea, servicio, motivo] = extra.split('|')
      if (!linea || !servicio) return null
      const texto = motivo === 'inactivo' ? 'está inactivo' : 'no existe'
      return `${documento}, línea ${linea}: el servicio ${servicio} ${texto}.`
    }
    case 'CARGA_LINEA_INVALIDA':
      return /^\d+$/.test(extra) ? `${documento}, línea ${extra}: revisa descripción, cantidad, precio y monto.` : null
    case 'CARGA_TOTAL_CERO':
      return `${documento}: el total debe ser mayor que $0.`
    case 'CARGA_DOC_YA_EXISTE':
      return `${documento}: ya existe en SiFi. Vuelve a validar el archivo.`
    case 'CARGA_DOC_NO_EXISTE':
      return `${documento}: ya no existe en SiFi. Vuelve a validar el archivo.`
    case 'CARGA_DOC_ANULADO':
      return `${documento}: está anulada en SiFi y no se actualiza.`
    case 'CARGA_DOC_CON_VINCULOS': {
      const motivo = motivoVinculos(extra)
      return motivo ? `${documento}: ${motivo}` : null
    }
    default:
      return null
  }
}
