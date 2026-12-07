/*
 * Arma lo que muestra cada pestaña de Reportes (EP-08). Es la única fuente de lo que se ve y de lo que
 * se exporta a CSV. TypeScript puro.
 */
import {
  notaNotApproved,
  notApprovedExcluidos,
  resumenCuadre,
  tablaControles,
  tablaNotApproved,
  tablaOrigenes,
  type ControlCuadre,
  type NotApprovedCuadre,
  type OrigenCuadre,
} from './cuadre'
import { rentabilidadPorContrato, type ContratoMaestro, type ContratoMes } from './contratos'
import type { Pestana, RangoReporte } from './periodo'
import {
  NOTA_HORAS,
  productividadPorTecnico,
  rentabilidadPorCliente,
  type ClienteMes,
  type TecnicoMaestro,
  type TecnicoMes,
} from './productividad'
import {
  capacidadNoAsignada,
  estadoResultados,
  kpisResumen,
  rentabilidadPorLinea,
  rentabilidadPorSegmento,
  tendenciaMensual,
  totalesRango,
  type CategoriaMes,
  type KpiReporte,
  type ResultadoRango,
  type SegmentoMes,
  type ServicioMes,
} from './resumen'
import { egresosPorCategoria, identidadEgresos, notaSinCodigo, rentabilidadPorCodigo } from './servicio'
import type { TablaCualquiera } from './tabla'

/** Datos leídos para el rango actual; lo que no se leyó para la pestaña va vacío. */
export interface DatosReporte {
  resultados: readonly ResultadoRango[]
  servicios: readonly ServicioMes[]
  segmentos: readonly SegmentoMes[]
  categorias: readonly CategoriaMes[]
  contratosMes: readonly ContratoMes[]
  tecnicosMes: readonly TecnicoMes[]
  clientesMes: readonly ClienteMes[]
  contratos: readonly ContratoMaestro[]
  tecnicos: readonly TecnicoMaestro[]
  /** Cuadre de migración: se lee una sola vez, sin depender del rango. */
  cuadre: {
    controles: readonly ControlCuadre[]
    origenes: readonly OrigenCuadre[]
    notApproved: readonly NotApprovedCuadre[]
  }
}

export interface PestanaArmada {
  /** Tarjetas KPI (solo el Resumen). */
  kpis?: KpiReporte[]
  /** Tablas en el orden de la pantalla y del CSV. */
  tablas: TablaCualquiera[]
  /** Textos de apoyo de la pestaña (nota sin código, identidad de egresos, nota de horas), en orden. La nota de la fuente incompleta la muestra la vista con notaFuente. */
  notas: string[]
  /** Tarjeta "Capacidad no asignada" (Resumen). */
  capacidad?: KpiReporte
}

function armarResumen(d: DatosReporte, r: RangoReporte): PestanaArmada {
  const t = totalesRango(d.resultados)
  return {
    kpis: kpisResumen(t),
    tablas: [
      rentabilidadPorLinea(d.servicios, t),
      rentabilidadPorSegmento(d.segmentos, t),
      estadoResultados(t, d.categorias),
      tendenciaMensual(d.resultados, d.segmentos),
    ],
    notas: [],
    capacidad: capacidadNoAsignada(d.tecnicos, d.tecnicosMes, r.meses),
  }
}

function armarServicio(d: DatosReporte): PestanaArmada {
  return {
    tablas: [rentabilidadPorCodigo(d.servicios), egresosPorCategoria(d.categorias)],
    notas: [notaSinCodigo(d.servicios), identidadEgresos(d.categorias)],
  }
}

function armarContratos(d: DatosReporte, r: RangoReporte): PestanaArmada {
  return {
    tablas: [rentabilidadPorContrato(d.contratos, d.contratosMes, r)],
    notas: [],
  }
}

function armarProductividad(d: DatosReporte, r: RangoReporte): PestanaArmada {
  return {
    tablas: [productividadPorTecnico(d.tecnicos, d.tecnicosMes, r.meses), rentabilidadPorCliente(d.clientesMes)],
    notas: [NOTA_HORAS],
  }
}

function armarCuadre(d: DatosReporte): PestanaArmada {
  const { controles, origenes, notApproved } = d.cuadre
  const notas = [resumenCuadre(controles)]
  if (controles.length > 0) notas.push(notaNotApproved(notApprovedExcluidos(controles)))
  return {
    tablas: [tablaControles(controles), tablaOrigenes(origenes), tablaNotApproved(notApproved)],
    notas,
  }
}

/** Tablas, tarjetas y notas de la pestaña para el rango dado. */
export function armarPestana(pestana: Pestana, datos: DatosReporte, r: RangoReporte): PestanaArmada {
  switch (pestana) {
    case 'resumen':
      return armarResumen(datos, r)
    case 'servicio':
      return armarServicio(datos)
    case 'contratos':
      return armarContratos(datos, r)
    case 'productividad':
      return armarProductividad(datos, r)
    case 'cuadre':
      return armarCuadre(datos)
  }
}
