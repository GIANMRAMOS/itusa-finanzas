/*
 * Arma lo que muestra cada pestaña de Reportes (EP-08). Es la única fuente de lo que se ve y de lo que
 * se exporta a CSV. TypeScript puro.
 */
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
  egresosPorCategoria,
  identidadEgresos,
  notaSinCodigo,
  rentabilidadPorCodigo,
  type CategoriaMes,
  type ServicioMes,
} from './servicio'
import type { TablaCualquiera } from './tabla'

/** Datos leídos para el rango actual; lo que no se leyó para la pestaña va vacío. */
export interface DatosReporte {
  servicios: readonly ServicioMes[]
  categorias: readonly CategoriaMes[]
  contratosMes: readonly ContratoMes[]
  tecnicosMes: readonly TecnicoMes[]
  clientesMes: readonly ClienteMes[]
  contratos: readonly ContratoMaestro[]
  tecnicos: readonly TecnicoMaestro[]
}

export interface PestanaArmada {
  /** Tablas en el orden de la pantalla y del CSV. */
  tablas: TablaCualquiera[]
  /** Textos de apoyo de la pestaña (nota sin código, identidad de egresos, nota de horas), en orden. La nota de la fuente incompleta la muestra la vista con notaFuente. */
  notas: string[]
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

/** Tablas y notas de la pestaña para el rango dado. */
export function armarPestana(pestana: Pestana, datos: DatosReporte, r: RangoReporte): PestanaArmada {
  switch (pestana) {
    case 'servicio':
      return armarServicio(datos)
    case 'contratos':
      return armarContratos(datos, r)
    case 'productividad':
      return armarProductividad(datos, r)
  }
}
