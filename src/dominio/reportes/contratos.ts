/*
 * Pestaña Contratos de Reportes (EP-08). TypeScript puro.
 * Decisión GATE 1 (opción B): las horas incluidas son las del contrato × los meses del rango dentro de su
 * vigencia, y el consumo de la bolsa es la suma mensual de mín(consumidas, incluidas) que entrega la vista.
 * Así consumo + excedentes = horas invertidas, y el excedente es el mismo de "Bolsas de horas".
 */
import { formatoHoras, formatoMoneda, formatoPorcentaje, redondear2 } from '../dinero'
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

export const NOTA_EXCEDENTES = 'Los excedentes se calculan mes a mes: un mes con horas de sobra no compensa otro con exceso.'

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
  horas_incluidas: number | null
  consumo_bolsa: number | null
  excedente_horas: number
  excedente_monto: number
  excedente_por_facturar: number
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
  horas_incluidas: number | null
}

export interface FilaRentabilidadContrato {
  id: number
  codigo: string
  cliente: string
  fee: number
  facturado: number
  /** Nulo si el contrato no tiene bolsa. */
  incluidas: number | null
  invertidas: number
  /** Nulo si el contrato no tiene bolsa. */
  consumo: number | null
  excedente_horas: number
  por_facturar: number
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
  'excedente_horas',
  'excedente_por_facturar',
] as const

const TEXTO_SIN_BOLSA = SIN_DATO

function textoOpcional(n: number | null, formato: (n: number) => string): string {
  return n === null ? TEXTO_SIN_BOLSA : formato(n)
}

/** Filas de contratos: los vigentes en algún mes del rango o con movimientos en el rango. */
export function filasPorContrato(
  contratos: readonly ContratoMaestro[],
  contratosMes: readonly ContratoMes[],
  r: RangoReporte,
): FilaRentabilidadContrato[] {
  const delRango = contratosMes.filter((f) => f.mes >= r.desde && f.mes <= r.hasta)
  const porContrato = sumarPor(delRango, (f) => f.contrato_id, CAMPOS_CONTRATO)
  const consumos = sumarPor(
    delRango.map((f) => ({ contrato_id: f.contrato_id, consumo: f.consumo_bolsa ?? 0 })),
    (f) => f.contrato_id,
    ['consumo'] as const,
  )
  const filas: FilaRentabilidadContrato[] = []
  for (const c of contratos) {
    const meses = mesesDeVigencia(c.inicio, c.fin, r)
    const s = porContrato.get(c.id)
    if (meses === 0 && !s) continue
    const conBolsa = c.horas_incluidas !== null && c.horas_incluidas > 0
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
      incluidas: conBolsa ? redondear2((c.horas_incluidas ?? 0) * meses) : null,
      invertidas: s?.horas_invertidas ?? 0,
      consumo: conBolsa ? (consumos.get(c.id)?.consumo ?? 0) : null,
      excedente_horas: s?.excedente_horas ?? 0,
      por_facturar: s?.excedente_por_facturar ?? 0,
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

/** Rentabilidad por contrato (HU-08.3). Los excedentes son los mismos de "Bolsas de horas" (CP-08.3.1). */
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
      clave: 'incluidas',
      etiqueta: 'Horas incluidas',
      numerica: true,
      valor: (f) => textoOpcional(f.incluidas, formatoHoras),
      orden: (f) => f.incluidas ?? -1,
      csv: (f) => f.incluidas ?? SIN_DATO,
    },
    colHoras('invertidas', 'Invertidas', (f) => f.invertidas),
    {
      clave: 'consumo',
      etiqueta: 'Consumo de bolsa',
      numerica: true,
      valor: (f) => textoOpcional(f.consumo, formatoHoras),
      orden: (f) => f.consumo ?? -1,
      csv: (f) => f.consumo ?? SIN_DATO,
    },
    colHoras('excedente', 'Excedentes', (f) => f.excedente_horas, {
      clase: (f) => (f.excedente_horas > 0 ? 'neg' : ''),
    }),
    {
      clave: 'por_facturar',
      etiqueta: 'Excedente por facturar',
      numerica: true,
      valor: (f) => (f.por_facturar > 0 ? formatoMoneda(f.por_facturar) : SIN_DATO),
      orden: (f) => f.por_facturar,
      csv: (f) => (f.por_facturar > 0 ? redondear2(f.por_facturar) : SIN_DATO),
    },
    {
      clave: 'uso',
      etiqueta: '% uso',
      numerica: true,
      valor: (f) => (f.incluidas === null ? SIN_DATO : formatoPorcentaje(f.invertidas, f.incluidas)),
      orden: (f) => (f.incluidas ? f.invertidas / f.incluidas : -1),
    },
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
    'excedente_horas',
    'por_facturar',
    'mano_obra',
    'licencias',
    'otros_directos',
    'costo_total',
    'utilidad',
    'tickets',
  ])
  const conBolsa = filas.filter((f) => f.incluidas !== null)
  const incluidas = sumarCampos(
    conBolsa.map((f) => ({ incluidas: f.incluidas ?? 0, consumo: f.consumo ?? 0, invertidas: f.invertidas })),
    ['incluidas', 'consumo', 'invertidas'],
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
      conBolsa.length > 0 ? celdaHoras(incluidas.incluidas) : celdaTexto(SIN_DATO),
      celdaHoras(t.invertidas),
      conBolsa.length > 0 ? celdaHoras(incluidas.consumo) : celdaTexto(SIN_DATO),
      celdaHoras(t.excedente_horas),
      t.por_facturar > 0 ? celdaMoneda(t.por_facturar) : celdaTexto(SIN_DATO),
      conBolsa.length > 0 ? celdaPct(incluidas.invertidas, incluidas.incluidas) : celdaTexto(SIN_DATO),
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
    nota: NOTA_EXCEDENTES,
  }
}
