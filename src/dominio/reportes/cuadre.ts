/*
 * Pestaña «Cuadre de migración» de Reportes (EP-10, HU-10.2). TypeScript puro.
 * Muestra cada control del Excel v3 junto a lo que hay en el sistema, los movimientos por origen y los
 * egresos «NOT approved» con la decisión de la revisión D14. No usa el filtro de periodo (D-5).
 */
import { textoOrigen } from '../factura'
import { formatoMoneda, redondear2 } from '../dinero'
import {
  armarPie,
  celdaEntero,
  celdaMoneda,
  celdaTexto,
  colEntero,
  colMoneda,
  colTexto,
  SIN_DATO,
  type ColumnaReporte,
  type TablaReporte,
} from './tabla'

export interface ControlCuadre {
  orden: number
  grupo: string
  clave: string
  descripcion: string
  tipo: 'conteo' | 'monto'
  valor_fuente: number
  valor_sistema: number | null
  diferencia: number | null
  estado: 'cuadra' | 'diferencia' | 'informativo'
}

export interface OrigenCuadre {
  origen: string
  lote_codigo: string | null
  facturas_n: number
  facturas_emitidas_n: number
  facturado_emitido: number
  egresos_n: number
  egresos_aprobado_monto: number
  egresos_rechazado_n: number
}

export interface NotApprovedCuadre {
  codigo: string
  fecha: string
  proveedor: string
  subcategoria: string
  monto: number
  estado: string
}

export const vacioCuadre = 'La migración del histórico aún no se ejecutó.'

/** Clave informativa con los «NOT approved» de oct–dic 2024 que quedaron fuera por rango. */
export const CLAVE_NOT_APPROVED_EXCLUIDOS = 'not_approved_excluidos_n'

const ORDEN_GRUPO = ['facturas', 'egresos', 'maestros', 'cierre', 'fuente']

const TEXTO_ESTADO_CONTROL: Readonly<Record<ControlCuadre['estado'], string>> = {
  cuadra: 'Cuadra',
  diferencia: 'Diferencia',
  informativo: 'Informativo',
}

const TEXTO_ESTADO_EGRESO: Readonly<Record<string, string>> = {
  aprobado: 'Aprobado',
  rechazado: 'Rechazado',
  pendiente: 'Pendiente',
}

function posicionGrupo(grupo: string): number {
  const i = ORDEN_GRUPO.indexOf(grupo)
  return i === -1 ? ORDEN_GRUPO.length : i
}

/** Un conteo se muestra sin decimales y un monto con centavos; sin valor, '—'. */
function textoValor(tipo: ControlCuadre['tipo'], valor: number | null): string {
  if (valor === null) return SIN_DATO
  return tipo === 'monto' ? formatoMoneda(valor) : valor.toLocaleString('en-US')
}

function colValor(
  clave: string,
  etiqueta: string,
  valor: (fila: ControlCuadre) => number | null,
  clase?: (fila: ControlCuadre) => string,
): ColumnaReporte<ControlCuadre> {
  return {
    clave,
    etiqueta,
    numerica: true,
    valor: (f) => textoValor(f.tipo, valor(f)),
    orden: (f) => valor(f) ?? -Number.MAX_VALUE,
    csv: (f) => {
      const v = valor(f)
      return v === null ? SIN_DATO : redondear2(v)
    },
    clase,
  }
}

/** Controles agrupados por grupo (facturas, egresos, maestros, cierre, fuente) y en su orden. */
export function tablaControles(filas: readonly ControlCuadre[]): TablaReporte<ControlCuadre> {
  const ordenadas = [...filas].sort((a, b) => posicionGrupo(a.grupo) - posicionGrupo(b.grupo) || a.orden - b.orden)
  const claseDiferencia = (f: ControlCuadre): string => (f.estado === 'diferencia' ? 'neg' : '')
  return {
    id: 'controles',
    titulo: 'Controles contra el Excel v3',
    columnas: [
      colTexto('control', 'Control', (f) => f.descripcion),
      colValor('fuente', 'Excel v3', (f) => f.valor_fuente),
      colValor('sistema', 'Sistema', (f) => f.valor_sistema),
      colValor('diferencia', 'Diferencia', (f) => f.diferencia, claseDiferencia),
      colTexto('estado', 'Estado', (f) => TEXTO_ESTADO_CONTROL[f.estado], { clase: claseDiferencia }),
    ],
    filas: ordenadas,
    clave: (f) => f.clave,
    sinOrden: true,
    tamanoPagina: 0,
    vacio: { titulo: vacioCuadre },
  }
}

/** Etiqueta del origen: 'Histórico', 'Sistema' o el código del lote (L-001). */
const etiquetaOrigen = (f: OrigenCuadre): string => textoOrigen(f.origen, f.lote_codigo)

const sumar = (filas: readonly OrigenCuadre[], campo: (f: OrigenCuadre) => number): number =>
  filas.reduce((suma, f) => suma + campo(f), 0)

/** Movimientos por origen (histórico, sistema y cada lote) con una fila de total. */
export function tablaOrigenes(filas: readonly OrigenCuadre[]): TablaReporte<OrigenCuadre> {
  return {
    id: 'origenes',
    titulo: 'Movimientos por origen',
    columnas: [
      colTexto('origen', 'Origen', etiquetaOrigen),
      colEntero('facturas', 'Facturas', (f) => f.facturas_n),
      colEntero('emitidas', 'Emitidas', (f) => f.facturas_emitidas_n),
      colMoneda('facturado', 'Facturado (emitidas)', (f) => f.facturado_emitido),
      colEntero('egresos', 'Egresos', (f) => f.egresos_n),
      colMoneda('aprobado', 'Egresos aprobados', (f) => f.egresos_aprobado_monto),
      colEntero('rechazados', 'Rechazados', (f) => f.egresos_rechazado_n),
    ],
    filas: [...filas],
    clave: (f) => `${f.origen}|${f.lote_codigo ?? ''}`,
    pie: armarPie([
      celdaTexto('Total'),
      celdaEntero(sumar(filas, (f) => f.facturas_n)),
      celdaEntero(sumar(filas, (f) => f.facturas_emitidas_n)),
      celdaMoneda(sumar(filas, (f) => f.facturado_emitido)),
      celdaEntero(sumar(filas, (f) => f.egresos_n)),
      celdaMoneda(sumar(filas, (f) => f.egresos_aprobado_monto)),
      celdaEntero(sumar(filas, (f) => f.egresos_rechazado_n)),
    ]),
    tamanoPagina: 0,
    vacio: { titulo: vacioCuadre },
  }
}

const centavos = (n: number): number => Math.round(n * 100)

/** Egresos «NOT approved» con su decisión; el pie suma todo, lo aprobado y lo rechazado. */
export function tablaNotApproved(filas: readonly NotApprovedCuadre[]): TablaReporte<NotApprovedCuadre> {
  const total = redondear2(filas.reduce((s, f) => s + centavos(f.monto), 0) / 100)
  const aprobado = redondear2(filas.filter((f) => f.estado === 'aprobado').reduce((s, f) => s + centavos(f.monto), 0) / 100)
  const rechazado = redondear2(filas.filter((f) => f.estado === 'rechazado').reduce((s, f) => s + centavos(f.monto), 0) / 100)
  return {
    id: 'not-approved',
    titulo: '«NOT approved» de QuickBooks y su decisión (D14)',
    columnas: [
      colTexto('codigo', 'ID', (f) => f.codigo),
      colTexto('fecha', 'Fecha', (f) => f.fecha),
      colTexto('proveedor', 'Proveedor', (f) => f.proveedor),
      colTexto('subcategoria', 'Subcategoría', (f) => f.subcategoria),
      colMoneda('monto', 'Monto', (f) => f.monto),
      colTexto('estado', 'Estado decidido', (f) => TEXTO_ESTADO_EGRESO[f.estado] ?? f.estado),
    ],
    filas: [...filas],
    clave: (f) => f.codigo,
    pie: armarPie([
      celdaTexto(`Total (${filas.length})`),
      celdaTexto(''),
      celdaTexto(''),
      celdaTexto(''),
      celdaMoneda(total),
      celdaTexto(`Aprobado ${formatoMoneda(aprobado)} · Rechazado ${formatoMoneda(rechazado)}`),
    ]),
    tamanoPagina: 50,
    vacio: { titulo: 'No hay egresos «NOT approved» migrados' },
  }
}

/** Nota bajo la tabla de «NOT approved»; `excluidos` son los de oct–dic 2024 que quedaron fuera por rango. */
export function notaNotApproved(excluidos: number): string {
  const base = 'Los rechazados no suman al resultado.'
  if (excluidos <= 0) return base
  const fuera =
    excluidos === 1
      ? '1 egreso «NOT approved» de oct–dic 2024 quedó fuera por rango.'
      : `${excluidos} egresos «NOT approved» de oct–dic 2024 quedaron fuera por rango.`
  return `${base} ${fuera}`
}

/** Cantidad de «NOT approved» excluidos por rango, tomada del control informativo; 0 si no viene. */
export function notApprovedExcluidos(controles: readonly Pick<ControlCuadre, 'clave' | 'valor_fuente'>[]): number {
  return controles.find((c) => c.clave === CLAVE_NOT_APPROVED_EXCLUIDOS)?.valor_fuente ?? 0
}

/** «Todos los controles cuadran» o «N controles con diferencia»; sin controles, el aviso de que no se ejecutó. */
export function resumenCuadre(filas: readonly Pick<ControlCuadre, 'estado'>[]): string {
  if (filas.length === 0) return vacioCuadre
  const conDiferencia = filas.filter((f) => f.estado === 'diferencia').length
  if (conDiferencia === 0) return 'Todos los controles cuadran'
  return conDiferencia === 1 ? '1 control con diferencia' : `${conDiferencia} controles con diferencia`
}
