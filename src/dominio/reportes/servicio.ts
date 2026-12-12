/*
 * Pestaña Por servicio de Reportes (EP-08): rentabilidad por código y egresos por categoría. TypeScript puro.
 */
import { NATURALEZA } from '../catalogos'
import { formatoMoneda, redondear2 } from '../dinero'
import { sumarCampos, sumarPor } from './sumas'
import {
  armarPie,
  celdaHoras,
  celdaMoneda,
  celdaPct,
  celdaRazon,
  celdaTexto,
  claseNegativa,
  colHoras,
  colMoneda,
  colPct,
  colPorHora,
  colTexto,
  type ColumnaReporte,
  type TablaReporte,
} from './tabla'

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

export interface FilaPorCodigo {
  codigo: string
  nombre: string
  ingresos: number
  mano_obra: number
  costo_directo: number
  utilidad: number
  horas: number
}

const CAMPOS_CODIGO = ['ingresos', 'mano_obra', 'costo_directo', 'horas_invertidas'] as const

/** Rentabilidad por código de servicio (HU-08.2 Esc. 1): solo códigos no nulos, ordenados por código. */
export function rentabilidadPorCodigo(servicios: readonly ServicioMes[]): TablaReporte<FilaPorCodigo> {
  const conCodigo = servicios.filter((s) => s.servicio_codigo !== null)
  const porCodigo = sumarPor(conCodigo, (s) => s.servicio_codigo as string, CAMPOS_CODIGO)
  const nombres = new Map<string, string>()
  for (const s of conCodigo) {
    const codigo = s.servicio_codigo as string
    if (!nombres.has(codigo) && s.servicio_nombre) nombres.set(codigo, s.servicio_nombre)
  }
  const filas: FilaPorCodigo[] = [...porCodigo]
    .map(([codigo, s]) => ({
      codigo,
      nombre: nombres.get(codigo) ?? '',
      ingresos: s.ingresos,
      mano_obra: s.mano_obra,
      costo_directo: s.costo_directo,
      utilidad: redondear2(s.ingresos - s.mano_obra - s.costo_directo),
      horas: s.horas_invertidas,
    }))
    .sort((a, b) => a.codigo.localeCompare(b.codigo))
  const t = sumarCampos(filas, ['ingresos', 'mano_obra', 'costo_directo', 'utilidad', 'horas'])
  const columnas: ColumnaReporte<FilaPorCodigo>[] = [
    colTexto('codigo', 'Código', (f) => f.codigo),
    colTexto('servicio', 'Servicio', (f) => f.nombre),
    colMoneda('ingresos', 'Ingresos', (f) => f.ingresos),
    colMoneda('mano_obra', 'Mano de obra', (f) => f.mano_obra),
    colMoneda('costo_directo', 'Directos', (f) => f.costo_directo),
    colMoneda('utilidad', 'Utilidad', (f) => f.utilidad, { clase: (f) => claseNegativa(f.utilidad) }),
    colPct('margen', 'Margen', (f) => f.utilidad, (f) => f.ingresos),
    colHoras('horas', 'Horas', (f) => f.horas),
    colPorHora('ingreso_hora', 'Ingreso por hora', (f) => f.ingresos, (f) => f.horas),
  ]
  return {
    id: 'por-codigo',
    titulo: 'Rentabilidad por código de servicio',
    columnas,
    filas,
    clave: (f) => f.codigo,
    pie: armarPie([
      celdaTexto('Total'),
      celdaTexto(''),
      celdaMoneda(t.ingresos),
      celdaMoneda(t.mano_obra),
      celdaMoneda(t.costo_directo),
      celdaMoneda(t.utilidad),
      celdaPct(t.utilidad, t.ingresos),
      celdaHoras(t.horas),
      celdaRazon(t.ingresos, t.horas, formatoMoneda),
    ]),
    tamanoPagina: 40,
    vacio: { titulo: 'Sin movimientos por código en el periodo' },
  }
}

/** Costos directos que no tienen código de servicio (sin vínculo o vinculados solo a contrato o proyecto). */
export function notaSinCodigo(servicios: readonly ServicioMes[]): string {
  const sinCodigo = sumarCampos(
    servicios.filter((s) => s.servicio_codigo === null),
    ['costo_directo'],
  )
  return `Costos directos sin código de servicio (sin vínculo o vinculados solo a contrato o proyecto): ${formatoMoneda(sinCodigo.costo_directo)}.`
}

export interface FilaEgresoCategoria {
  categoria: string
  subcategoria: string
  naturaleza: string
  /** Texto del catálogo ('Directo', 'General', 'No operativo'). */
  naturalezaTexto: string
  monto: number
  total: number
}

/** Egresos por categoría, subcategoría y naturaleza efectiva (HU-08.2 Esc. 2). */
export function egresosPorCategoria(categorias: readonly CategoriaMes[]): TablaReporte<FilaEgresoCategoria> {
  const porClave = sumarPor(categorias, (c) => `${c.categoria}\u0000${c.subcategoria}\u0000${c.naturaleza}`, ['monto'] as const)
  const total = redondear2(categorias.reduce((suma, c) => suma + c.monto, 0))
  const filas: FilaEgresoCategoria[] = [...porClave]
    .map(([clave, s]) => {
      const [categoria = '', subcategoria = '', naturaleza = ''] = clave.split('\u0000')
      return {
        categoria,
        subcategoria,
        naturaleza,
        naturalezaTexto: NATURALEZA[naturaleza] ?? naturaleza,
        monto: s.monto,
        total,
      }
    })
    .sort(
      (a, b) =>
        a.categoria.localeCompare(b.categoria) ||
        a.subcategoria.localeCompare(b.subcategoria) ||
        a.naturaleza.localeCompare(b.naturaleza),
    )
  return {
    id: 'egresos-categoria',
    titulo: 'Egresos por categoría y subcategoría',
    columnas: [
      colTexto('categoria', 'Categoría', (f) => f.categoria),
      colTexto('subcategoria', 'Subcategoría', (f) => f.subcategoria),
      colTexto('naturaleza', 'Naturaleza', (f) => f.naturalezaTexto),
      colMoneda('monto', 'Monto', (f) => f.monto),
      colPct('pct_egreso', '% del egreso total', (f) => f.monto, (f) => f.total),
    ],
    filas,
    clave: (f) => `${f.categoria}|${f.subcategoria}|${f.naturaleza}`,
    pie: armarPie([celdaTexto('Total'), celdaTexto(''), celdaTexto(''), celdaMoneda(total), celdaPct(total, total)]),
    tamanoPagina: 0,
    vacio: { titulo: 'Sin egresos aprobados en el periodo' },
  }
}

/** 'Identidad: egresos $T = directos $D + generales $G + no operativos $N ✓' */
export function identidadEgresos(categorias: readonly CategoriaMes[]): string {
  const total = redondear2(categorias.reduce((suma, c) => suma + c.monto, 0))
  const porNaturaleza = sumarPor(categorias, (c) => c.naturaleza, ['monto'] as const)
  const directos = porNaturaleza.get('directo')?.monto ?? 0
  const generales = porNaturaleza.get('general')?.monto ?? 0
  const noOperativos = porNaturaleza.get('no_operativo')?.monto ?? 0
  const diferencia = redondear2(total - directos - generales - noOperativos)
  const cierre = Math.abs(diferencia) < 0.01 ? '✓' : `✗ diferencia ${formatoMoneda(diferencia)}`
  return `Identidad: egresos ${formatoMoneda(total)} = directos ${formatoMoneda(directos)} + generales ${formatoMoneda(generales)} + no operativos ${formatoMoneda(noOperativos)} ${cierre}`
}
