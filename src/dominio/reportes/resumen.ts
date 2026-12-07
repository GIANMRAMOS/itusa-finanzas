/*
 * Pestaña Resumen de Reportes (EP-08): tarjetas KPI, estado de resultados, rentabilidad por línea y
 * por segmento, tendencia mensual y capacidad no asignada. TypeScript puro.
 * El navegador solo suma los meses de v_resultado_mes y divide para los porcentajes (A6).
 */
import { LINEAS_CORTAS, SEGMENTO_FACTURA } from '../catalogos'
import { etiquetaMes } from '../cierre'
import { formatoMoneda, formatoMonedaEntera, formatoPorcentaje, redondear2 } from '../dinero'
import { capacidadTecnico, type TecnicoMaestro, type TecnicoMes } from './productividad'
import { sumarCampos, sumarPor } from './sumas'
import {
  armarPie,
  celdaHoras,
  celdaMoneda,
  celdaMonedaEntera,
  celdaPct,
  celdaRazon,
  celdaTexto,
  claseNegativa,
  colHoras,
  colMoneda,
  colMonedaEntera,
  colPct,
  colPorHora,
  colTexto,
  type ColumnaReporte,
  type TablaReporte,
} from './tabla'

/** Subconjunto de v_resultado_mes. */
export interface ResultadoRango {
  mes: string
  ingresos: number
  costo_directo: number
  mano_obra: number
  generales: number
  no_operativo: number
  utilidad_bruta: number
  generales_netos: number
  utilidad_operativa: number
  resultado: number
}

/** Subconjunto de v_reporte_servicios_mes. */
export interface ServicioMes {
  mes: string
  servicio_codigo: string | null
  servicio_nombre: string | null
  linea: string | null
  ingresos: number
  mano_obra: number
  costo_directo: number
  horas_invertidas: number
  horas_cobrar: number
  tickets: number
  valor_tarifa: number
}

/** Subconjunto de v_reporte_segmentos_mes. */
export interface SegmentoMes {
  mes: string
  segmento: 'recurrente' | 'proyecto' | 'a_demanda' | null
  ingresos: number
  mano_obra: number
  costo_directo: number
  horas_invertidas: number
  horas_cobrar: number
  tickets: number
}

/** Subconjunto de v_reporte_categorias_mes. */
export interface CategoriaMes {
  mes: string
  categoria: string
  subcategoria: string
  naturaleza: 'directo' | 'general' | 'no_operativo'
  grupo: string | null
  monto: number
  registros: number
}

/** Tarjeta KPI (compatible con TarjetaKpi de components/datos/tipos.ts). */
export interface KpiReporte {
  etiqueta: string
  valor: string
  nota?: string
  clave?: boolean
}

export interface TotalesRango {
  ing: number
  dir: number
  mo: number
  gen: number
  noop: number
  ub: number
  gn: number
  uo: number
  res: number
}

export const NOMBRE_SIN_LINEA = 'Sin línea asignada'
export const NOMBRE_SIN_SEGMENTO = 'Sin segmento'
export const CONCEPTO_CONTROL = 'Control: egresos sin naturaleza (debe ser $0)'
export const TEXTO_CUADRA = 'Cuadra'
export const TEXTO_DIFERENCIA = 'Diferencia'

/** Orden de las líneas de servicio en la tabla. */
const ORDEN_LINEAS = ['MI', 'BI', 'NC', 'IN', 'CI', 'AD'] as const

/** Suma los meses de v_resultado_mes. */
export function totalesRango(resultados: readonly ResultadoRango[]): TotalesRango {
  const s = sumarCampos(resultados, [
    'ingresos',
    'costo_directo',
    'mano_obra',
    'generales',
    'no_operativo',
    'utilidad_bruta',
    'generales_netos',
    'utilidad_operativa',
    'resultado',
  ] as const)
  return {
    ing: s.ingresos,
    dir: s.costo_directo,
    mo: s.mano_obra,
    gen: s.generales,
    noop: s.no_operativo,
    ub: s.utilidad_bruta,
    gn: s.generales_netos,
    uo: s.utilidad_operativa,
    res: s.resultado,
  }
}

/** Las 5 tarjetas KPI del Resumen. */
export function kpisResumen(t: TotalesRango): KpiReporte[] {
  return [
    { etiqueta: 'ingresos', valor: formatoMonedaEntera(t.ing), nota: 'facturas emitidas' },
    { etiqueta: 'utilidad bruta', valor: formatoMonedaEntera(t.ub), nota: `margen ${formatoPorcentaje(t.ub, t.ing)}` },
    {
      etiqueta: 'gastos generales netos',
      valor: formatoMonedaEntera(t.gn),
      nota: `${formatoPorcentaje(t.gn, t.ing)} del ingreso`,
    },
    {
      etiqueta: 'utilidad operativa',
      valor: formatoMonedaEntera(t.uo),
      nota: `margen ${formatoPorcentaje(t.uo, t.ing)}`,
      clave: true,
    },
    {
      etiqueta: 'resultado final',
      valor: formatoMonedaEntera(t.res),
      nota: `después de ${formatoMonedaEntera(t.noop)} no operativos`,
    },
  ]
}

export interface FilaEstadoResultados {
  concepto: string
  monto: number
  /** Texto de la tercera columna: '% del ingreso' o, en la fila de control, 'Cuadra'/'Diferencia'. */
  porcentaje: string
  /** Clases de la fila: 'bold', 'key bold', 'ind' o 'ctl'. */
  clase: string
  esControl: boolean
}

/** Generales por categoría, de mayor a menor monto. */
function generalesPorCategoria(categorias: readonly CategoriaMes[]): { categoria: string; monto: number }[] {
  const generales = categorias.filter((c) => c.naturaleza === 'general')
  const porCategoria = sumarPor(generales, (c) => c.categoria, ['monto'] as const)
  return [...porCategoria]
    .map(([categoria, s]) => ({ categoria, monto: s.monto }))
    .sort((a, b) => b.monto - a.monto || a.categoria.localeCompare(b.categoria))
}

/** Estado de resultados en cascada (HU-08.1 Esc. 1). */
export function estadoResultados(t: TotalesRango, categorias: readonly CategoriaMes[]): TablaReporte<FilaEstadoResultados> {
  const fila = (concepto: string, monto: number, clase: string): FilaEstadoResultados => ({
    concepto,
    monto,
    porcentaje: formatoPorcentaje(monto, t.ing),
    clase,
    esControl: false,
  })
  const totalAprobado = redondear2(categorias.reduce((total, c) => total + c.monto, 0))
  const diferencia = redondear2(totalAprobado - t.dir - t.gen - t.noop)
  const filas: FilaEstadoResultados[] = [
    fila('Ingresos', t.ing, 'bold'),
    fila('− Costos directos', -t.dir, ''),
    fila('− Mano de obra', -t.mo, ''),
    fila('= Utilidad bruta', t.ub, 'bold'),
    ...generalesPorCategoria(categorias).map((g) => fila(`− ${g.categoria}`, -g.monto, 'ind')),
    fila('+ Planilla reclasificada a mano de obra', t.mo, 'ind'),
    fila('= Gastos generales netos', t.gn, 'bold'),
    fila('= UTILIDAD OPERATIVA', t.uo, 'key bold'),
    fila('− Partidas no operativas', -t.noop, ''),
    fila('= Resultado', t.res, 'bold'),
    {
      concepto: CONCEPTO_CONTROL,
      monto: diferencia,
      porcentaje: Math.abs(diferencia) < 0.01 ? TEXTO_CUADRA : TEXTO_DIFERENCIA,
      clase: 'ctl',
      esControl: true,
    },
  ]
  return {
    id: 'estado-resultados',
    titulo: 'Estado de resultados',
    columnas: [
      colTexto('concepto', 'Concepto', (f) => f.concepto, { sinOrden: true }),
      colMoneda('monto', 'Monto', (f) => f.monto, { sinOrden: true }),
      { clave: 'porcentaje', etiqueta: '% del ingreso', numerica: true, valor: (f) => f.porcentaje, sinOrden: true },
    ],
    filas,
    clave: (f) => f.concepto,
    claseFila: (f) => f.clase,
    clase: 'stmt',
    sinOrden: true,
    tamanoPagina: 0,
    vacio: { titulo: 'Sin movimientos en el periodo' },
  }
}

export interface FilaRentabilidad {
  clave: string
  nombre: string
  ingresos: number
  mano_obra: number
  costo_directo: number
  costo_total: number
  utilidad: number
  horas_invertidas: number
  horas_cobrar: number
  /** Ingresos de toda la tabla, para el "% ingreso". */
  ingresos_totales: number
}

const CAMPOS_RENTABILIDAD = ['ingresos', 'mano_obra', 'costo_directo', 'horas_invertidas', 'horas_cobrar'] as const

function filaRentabilidad(clave: string, nombre: string, s: Record<(typeof CAMPOS_RENTABILIDAD)[number], number> | undefined, t: TotalesRango): FilaRentabilidad {
  const ingresos = s?.ingresos ?? 0
  const manoObra = s?.mano_obra ?? 0
  const directo = s?.costo_directo ?? 0
  return {
    clave,
    nombre,
    ingresos,
    mano_obra: manoObra,
    costo_directo: directo,
    costo_total: redondear2(manoObra + directo),
    utilidad: redondear2(ingresos - manoObra - directo),
    horas_invertidas: s?.horas_invertidas ?? 0,
    horas_cobrar: s?.horas_cobrar ?? 0,
    ingresos_totales: t.ing,
  }
}

/** Tabla de rentabilidad con las columnas del prototipo; el pie usa los totales del rango. */
function tablaRentabilidad(id: string, titulo: string, etiquetaPrimera: string, filas: FilaRentabilidad[], t: TotalesRango): TablaReporte<FilaRentabilidad> {
  const horas = sumarCampos(filas, ['horas_invertidas', 'horas_cobrar'])
  const costoTotal = redondear2(t.mo + t.dir)
  const columnas: ColumnaReporte<FilaRentabilidad>[] = [
    colTexto('nombre', etiquetaPrimera, (f) => f.nombre),
    colMoneda('ingresos', 'Ingresos', (f) => f.ingresos),
    colMoneda('mano_obra', 'Mano de obra', (f) => f.mano_obra),
    colMoneda('costo_directo', 'Costos directos', (f) => f.costo_directo),
    colMoneda('costo_total', 'Costo total', (f) => f.costo_total),
    colMoneda('utilidad', 'Utilidad bruta', (f) => f.utilidad, { clase: (f) => claseNegativa(f.utilidad) }),
    colPct('margen', 'Margen', (f) => f.utilidad, (f) => f.ingresos),
    colPct('pct_ingreso', '% ingreso', (f) => f.ingresos, (f) => f.ingresos_totales),
    colHoras('horas_invertidas', 'Horas invertidas', (f) => f.horas_invertidas),
    colHoras('horas_cobrar', 'Horas a cobrar', (f) => f.horas_cobrar),
    colPorHora('ingreso_hora', 'Ingreso por hora', (f) => f.ingresos, (f) => f.horas_invertidas),
    colPorHora('costo_hora', 'Costo por hora', (f) => f.costo_total, (f) => f.horas_invertidas),
  ]
  return {
    id,
    titulo,
    columnas,
    filas,
    clave: (f) => f.clave,
    pie: armarPie([
      celdaTexto('Total'),
      celdaMoneda(t.ing),
      celdaMoneda(t.mo),
      celdaMoneda(t.dir),
      celdaMoneda(costoTotal),
      celdaMoneda(t.ub),
      celdaPct(t.ub, t.ing),
      celdaPct(t.ing, t.ing),
      celdaHoras(horas.horas_invertidas),
      celdaHoras(horas.horas_cobrar),
      celdaRazon(t.ing, horas.horas_invertidas, formatoMoneda),
      celdaRazon(costoTotal, horas.horas_invertidas, formatoMoneda),
    ]),
    tamanoPagina: 0,
    vacio: { titulo: 'Sin movimientos en el periodo' },
  }
}

/** Rentabilidad por línea de servicio: las 6 líneas más "Sin línea asignada", siempre (HU-08.1 Esc. 2). */
export function rentabilidadPorLinea(servicios: readonly ServicioMes[], t: TotalesRango): TablaReporte<FilaRentabilidad> {
  const porLinea = sumarPor(servicios, (f) => f.linea, CAMPOS_RENTABILIDAD)
  const filas = [
    ...ORDEN_LINEAS.map((l) => filaRentabilidad(l, LINEAS_CORTAS[l] ?? l, porLinea.get(l), t)),
    filaRentabilidad('sin-linea', NOMBRE_SIN_LINEA, porLinea.get(null), t),
  ]
  return tablaRentabilidad('por-linea', 'Rentabilidad por línea de servicio', 'Línea de servicio', filas, t)
}

const ORDEN_SEGMENTOS = ['recurrente', 'proyecto', 'a_demanda'] as const

/** Rentabilidad por segmento: Recurrente, Proyecto, A demanda y "Sin segmento", siempre. */
export function rentabilidadPorSegmento(segmentos: readonly SegmentoMes[], t: TotalesRango): TablaReporte<FilaRentabilidad> {
  const porSegmento = sumarPor(segmentos, (f) => f.segmento, CAMPOS_RENTABILIDAD)
  const filas = [
    ...ORDEN_SEGMENTOS.map((s) => filaRentabilidad(s, SEGMENTO_FACTURA[s] ?? s, porSegmento.get(s), t)),
    filaRentabilidad('sin-segmento', NOMBRE_SIN_SEGMENTO, porSegmento.get(null), t),
  ]
  return tablaRentabilidad('por-segmento', 'Rentabilidad por segmento', 'Segmento', filas, t)
}

export interface FilaTendencia {
  mes: string
  recurrente: number
  proyecto: number
  a_demanda: number
  ingresos: number
  mano_obra: number
  costo_directo: number
  utilidad_bruta: number
  generales_netos: number
  utilidad_operativa: number
  horas: number
}

/** Una fila por mes presente en v_resultado_mes, con el ingreso por segmento y las horas (HU-08.1 Esc. 4). */
export function tendenciaMensual(resultados: readonly ResultadoRango[], segmentos: readonly SegmentoMes[]): TablaReporte<FilaTendencia> {
  const porMes = sumarPor(
    segmentos.filter((s) => s.segmento !== null),
    (s) => `${s.mes}|${s.segmento}`,
    ['ingresos'] as const,
  )
  const horasPorMes = sumarPor(segmentos, (s) => s.mes, ['horas_invertidas'] as const)
  const filas: FilaTendencia[] = [...resultados]
    .sort((a, b) => a.mes.localeCompare(b.mes))
    .map((r) => ({
      mes: r.mes,
      recurrente: porMes.get(`${r.mes}|recurrente`)?.ingresos ?? 0,
      proyecto: porMes.get(`${r.mes}|proyecto`)?.ingresos ?? 0,
      a_demanda: porMes.get(`${r.mes}|a_demanda`)?.ingresos ?? 0,
      ingresos: r.ingresos,
      mano_obra: r.mano_obra,
      costo_directo: r.costo_directo,
      utilidad_bruta: r.utilidad_bruta,
      generales_netos: r.generales_netos,
      utilidad_operativa: r.utilidad_operativa,
      horas: horasPorMes.get(r.mes)?.horas_invertidas ?? 0,
    }))
  const s = sumarCampos(filas, [
    'recurrente',
    'proyecto',
    'a_demanda',
    'ingresos',
    'mano_obra',
    'costo_directo',
    'utilidad_bruta',
    'generales_netos',
    'utilidad_operativa',
    'horas',
  ] as const)
  return {
    id: 'tendencia-mensual',
    titulo: 'Tendencia mensual',
    columnas: [
      {
        clave: 'mes',
        etiqueta: 'Mes',
        valor: (f) => etiquetaMes(f.mes),
        orden: (f) => f.mes,
        sinOrden: true,
      },
      colMonedaEntera('recurrente', 'Recurrente', (f) => f.recurrente, { sinOrden: true }),
      colMonedaEntera('proyecto', 'Proyecto', (f) => f.proyecto, { sinOrden: true }),
      colMonedaEntera('a_demanda', 'A demanda', (f) => f.a_demanda, { sinOrden: true }),
      colMonedaEntera('ingresos', 'Ingresos', (f) => f.ingresos, { sinOrden: true }),
      colMonedaEntera('mano_obra', 'Mano de obra', (f) => f.mano_obra, { sinOrden: true }),
      colMonedaEntera('costo_directo', 'Directos', (f) => f.costo_directo, { sinOrden: true }),
      colMonedaEntera('utilidad_bruta', 'Utilidad bruta', (f) => f.utilidad_bruta, {
        sinOrden: true,
        clase: (f) => claseNegativa(f.utilidad_bruta),
      }),
      colPct('margen', 'Margen', (f) => f.utilidad_bruta, (f) => f.ingresos, { sinOrden: true }),
      colMonedaEntera('generales_netos', 'Generales netos', (f) => f.generales_netos, { sinOrden: true }),
      colMonedaEntera('utilidad_operativa', 'Utilidad operativa', (f) => f.utilidad_operativa, {
        sinOrden: true,
        clase: (f) => claseNegativa(f.utilidad_operativa),
      }),
      colPct('margen_operativo', 'Margen operativo', (f) => f.utilidad_operativa, (f) => f.ingresos, { sinOrden: true }),
      colHoras('horas', 'Horas', (f) => f.horas, { sinOrden: true }),
    ],
    filas,
    clave: (f) => f.mes,
    pie: armarPie([
      celdaTexto('Total'),
      celdaMonedaEntera(s.recurrente),
      celdaMonedaEntera(s.proyecto),
      celdaMonedaEntera(s.a_demanda),
      celdaMonedaEntera(s.ingresos),
      celdaMonedaEntera(s.mano_obra),
      celdaMonedaEntera(s.costo_directo),
      celdaMonedaEntera(s.utilidad_bruta),
      celdaPct(s.utilidad_bruta, s.ingresos),
      celdaMonedaEntera(s.generales_netos),
      celdaMonedaEntera(s.utilidad_operativa),
      celdaPct(s.utilidad_operativa, s.ingresos),
      celdaHoras(s.horas),
    ]),
    sinOrden: true,
    tamanoPagina: 0,
    vacio: { titulo: 'Sin meses en el periodo' },
  }
}

/** Costo de la capacidad de planilla no registrada en tickets (indicador, no se resta). */
export function capacidadNoAsignada(tecnicos: readonly TecnicoMaestro[], tecnicosMes: readonly TecnicoMes[], meses: number): KpiReporte {
  const invertidas = sumarPor(tecnicosMes, (f) => f.tecnico_id, ['horas_invertidas'] as const)
  const total = redondear2(
    tecnicos.reduce((suma, t) => suma + (capacidadTecnico(t, invertidas.get(t.id)?.horas_invertidas ?? 0, meses) ?? 0), 0),
  )
  return {
    etiqueta: 'indicador · no se resta',
    valor: formatoMonedaEntera(total),
    nota: `Horas productivas de planilla × ${meses} ${meses === 1 ? 'mes' : 'meses'} no registradas en tickets, valorizadas a costo hora. Antes de Nov 2026 no había registro de horas.`,
  }
}

