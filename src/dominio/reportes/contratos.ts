/*
 * Pestaña Contratos de Reportes (EP-08). TypeScript puro.
 * Las horas referenciales son las del contrato × los meses del rango dentro de su vigencia. Son
 * informativas: no hay bolsa, consumo ni excedentes.
 */
import { formatoHoras, formatoMoneda, redondear2 } from '../dinero'
import { mesesDeVigencia, type RangoReporte } from './periodo'
import { sumarCampos, sumarPor } from './sumas'
import {
  armarPie,
  celdaEntero,
  celdaHoras,
  celdaMoneda,
  celdaPct,
  celdaRazon,
  celdaTexto,
  claseNegativa,
  colEntero,
  colHoras,
  colMoneda,
  colPct,
  colRazon,
  colTexto,
  SIN_DATO,
  type ColumnaReporte,
  type TablaReporte,
} from './tabla'

/** Subconjunto de v_reporte_contratos_mes. */
export interface ContratoMes {
  mes: string
  contrato_id: number
  contrato_codigo: string
  facturado: number
  horas_invertidas: number
  tickets: number
  mano_obra: number
  licencias: number
  otros_directos: number
  horas_referenciales: number | null
}

/** Subconjunto de v_contratos (maestro de contratos). */
export interface ContratoMaestro {
  id: number
  codigo: string
  cliente_nombre: string
  /** 'YYYY-MM-DD' */
  inicio: string
  fin: string | null
  fee: number
  horas_referenciales: number | null
}

export interface FilaRentabilidadContrato {
  id: number
  codigo: string
  cliente: string
  fee: number
  facturado: number
  /** Horas referenciales × meses en vigencia; nulo si el contrato no tiene horas referenciales. */
  referenciales: number | null
  invertidas: number
  mano_obra: number
  licencias: number
  otros_directos: number
  costo_total: number
  utilidad: number
  tickets: number
}

const CAMPOS_CONTRATO = [
  'facturado',
  'horas_invertidas',
  'tickets',
  'mano_obra',
  'licencias',
  'otros_directos',
] as const

function textoOpcional(n: number | null, formato: (n: number) => string): string {
  return n === null ? SIN_DATO : formato(n)
}

/** Filas de contratos: los vigentes en algún mes del rango o con movimientos en el rango. */
export function filasPorContrato(
  contratos: readonly ContratoMaestro[],
  contratosMes: readonly ContratoMes[],
  r: RangoReporte,
): FilaRentabilidadContrato[] {
  const delRango = contratosMes.filter((f) => f.mes >= r.desde && f.mes <= r.hasta)
  const porContrato = sumarPor(delRango, (f) => f.contrato_id, CAMPOS_CONTRATO)
  const filas: FilaRentabilidadContrato[] = []
  for (const c of contratos) {
    const meses = mesesDeVigencia(c.inicio, c.fin, r)
    const s = porContrato.get(c.id)
    if (meses === 0 && !s) continue
    const conHoras = c.horas_referenciales !== null && c.horas_referenciales > 0
    const manoObra = s?.mano_obra ?? 0
    const licencias = s?.licencias ?? 0
    const otros = s?.otros_directos ?? 0
    const facturado = s?.facturado ?? 0
    const costoTotal = redondear2(manoObra + licencias + otros)
    filas.push({
      id: c.id,
      codigo: c.codigo,
      cliente: c.cliente_nombre,
      fee: c.fee,
      facturado,
      referenciales: conHoras ? redondear2((c.horas_referenciales ?? 0) * meses) : null,
      invertidas: s?.horas_invertidas ?? 0,
      mano_obra: manoObra,
      licencias,
      otros_directos: otros,
      costo_total: costoTotal,
      utilidad: redondear2(facturado - costoTotal),
      tickets: s?.tickets ?? 0,
    })
  }
  return filas.sort((a, b) => a.codigo.localeCompare(b.codigo))
}

/** Rentabilidad por contrato (HU-08.3). */
export function rentabilidadPorContrato(
  contratos: readonly ContratoMaestro[],
  contratosMes: readonly ContratoMes[],
  r: RangoReporte,
): TablaReporte<FilaRentabilidadContrato> {
  const filas = filasPorContrato(contratos, contratosMes, r)
  const columnas: ColumnaReporte<FilaRentabilidadContrato>[] = [
    colTexto('contrato', 'Contrato', (f) => f.codigo),
    colTexto('cliente', 'Cliente', (f) => f.cliente),
    colMoneda('fee', 'Fee', (f) => f.fee),
    colMoneda('facturado', 'Facturado', (f) => f.facturado),
    {
      clave: 'referenciales',
      etiqueta: 'Horas referenciales',
      numerica: true,
      valor: (f) => textoOpcional(f.referenciales, formatoHoras),
      orden: (f) => f.referenciales ?? -1,
      csv: (f) => f.referenciales ?? SIN_DATO,
    },
    colHoras('invertidas', 'Invertidas', (f) => f.invertidas),
    colMoneda('mano_obra', 'Mano de obra', (f) => f.mano_obra),
    colMoneda('licencias', 'Licencias', (f) => f.licencias),
    colMoneda('otros_directos', 'Otros directos', (f) => f.otros_directos),
    colMoneda('costo_total', 'Costo total', (f) => f.costo_total),
    colMoneda('utilidad', 'Utilidad', (f) => f.utilidad, { clase: (f) => claseNegativa(f.utilidad) }),
    colPct('margen', 'Margen', (f) => f.utilidad, (f) => f.facturado),
    colEntero('tickets', 'Tickets', (f) => f.tickets),
    colRazon('horas_ticket', 'Horas/ticket', (f) => f.invertidas, (f) => f.tickets, formatoHoras),
    colRazon('costo_ticket', 'Costo/ticket', (f) => f.mano_obra, (f) => f.tickets, formatoMoneda),
  ]
  const t = sumarCampos(filas, [
    'fee',
    'facturado',
    'invertidas',
    'mano_obra',
    'licencias',
    'otros_directos',
    'costo_total',
    'utilidad',
    'tickets',
  ])
  const conHoras = filas.filter((f) => f.referenciales !== null)
  const referenciales = sumarCampos(
    conHoras.map((f) => ({ referenciales: f.referenciales ?? 0 })),
    ['referenciales'],
  )
  return {
    id: 'por-contrato',
    titulo: 'Rentabilidad por contrato',
    columnas,
    filas,
    clave: (f) => f.id,
    pie: armarPie([
      celdaTexto('Total'),
      celdaTexto(''),
      celdaMoneda(t.fee),
      celdaMoneda(t.facturado),
      conHoras.length > 0 ? celdaHoras(referenciales.referenciales) : celdaTexto(SIN_DATO),
      celdaHoras(t.invertidas),
      celdaMoneda(t.mano_obra),
      celdaMoneda(t.licencias),
      celdaMoneda(t.otros_directos),
      celdaMoneda(t.costo_total),
      celdaMoneda(t.utilidad),
      celdaPct(t.utilidad, t.facturado),
      celdaEntero(t.tickets),
      celdaRazon(t.invertidas, t.tickets, formatoHoras),
      celdaRazon(t.mano_obra, t.tickets, formatoMoneda),
    ]),
    tamanoPagina: 25,
    vacio: { titulo: 'Sin contratos en el periodo' },
  }
}
