/*
 * Reglas de la pantalla de parámetros: validación en vivo, detección de cambios reales
 * y las tablas de referencia estáticas.
 */
import {
  ESTADO_PROYECTO,
  GRUPO,
  LINEAS,
  NATURALEZA,
  TIPO_CLIENTE,
  TIPOS_SERVICIO,
  UNIDADES,
} from './catalogos'
import { parsearNumero } from './dinero'
import type { Hallazgo } from './validacion'

/** Valores del formulario tal como los escribe la persona. */
export interface FormParametros {
  umbral: string
  alertaDias: string
}

/** Valores numéricos que se guardan. */
export interface ValoresParametros {
  umbral: number
  alerta_dias: number
}

export function formDesdeValores(valores: ValoresParametros): FormParametros {
  return {
    umbral: String(valores.umbral),
    alertaDias: String(valores.alerta_dias),
  }
}

/** Hallazgos de la pantalla; si no hay ninguno devuelve 'Parámetros válidos.' */
export function validarParametros(form: FormParametros): Hallazgo[] {
  const hallazgos: Hallazgo[] = []
  const umbral = parsearNumero(form.umbral)
  const alerta = parsearNumero(form.alertaDias)

  if (!(Number.isFinite(umbral) && umbral >= 0)) {
    hallazgos.push({ tipo: 'err', texto: 'El umbral de aprobación debe ser un monto válido.' })
  }
  if (!(alerta >= 1 && alerta <= 180)) {
    hallazgos.push({ tipo: 'err', texto: 'La alerta de vencimiento debe estar entre 1 y 180 días.' })
  }
  if (hallazgos.length === 0) hallazgos.push({ tipo: 'ok', texto: 'Parámetros válidos.' })
  return hallazgos
}

/** Valores listos para guardar (la alerta en días se redondea al entero). */
export function aPayload(form: FormParametros): ValoresParametros {
  return {
    umbral: parsearNumero(form.umbral),
    alerta_dias: Math.round(parsearNumero(form.alertaDias)),
  }
}

/** Hay cambios solo si algún valor difiere de lo guardado (volver al original no cuenta). */
export function hayCambios(form: FormParametros, guardados: ValoresParametros): boolean {
  const nuevos = aPayload(form)
  return (Object.keys(nuevos) as Array<keyof ValoresParametros>).some((clave) => nuevos[clave] !== guardados[clave])
}

export interface TablaReferencia {
  titulo: string
  encabezados: [string, string]
  filas: Array<[string, string]>
}

const unir = (valores: readonly string[]): string => valores.join(' · ')

/** Las cuatro tablas estáticas de 'Listas y equivalencias'. */
export function tablasDeReferencia(): TablaReferencia[] {
  return [
    {
      titulo: 'Líneas de servicio',
      encabezados: ['Línea de servicio', 'Prefijo'],
      filas: Object.entries(LINEAS).map(([prefijo, nombre]) => [nombre, prefijo]),
    },
    {
      titulo: 'Segmentos de QuickBooks',
      encabezados: ['R/P en QuickBooks', 'Segmento'],
      filas: [
        ['Recurring', 'Recurrente (anual)'],
        ['Project', 'Proyecto'],
        ['IT Services', 'A demanda'],
      ],
    },
    {
      titulo: 'Tipos de servicio',
      encabezados: ['Tipo', 'Significado'],
      filas: Object.entries(TIPOS_SERVICIO).map(([tipo, significado]) => [tipo, significado]),
    },
    {
      titulo: 'Listas',
      encabezados: ['Lista', 'Valores'],
      filas: [
        ['Tipos de cliente', unir(Object.values(TIPO_CLIENTE))],
        ['Naturalezas', unir(Object.values(NATURALEZA))],
        ['Grupos de directos', unir(Object.values(GRUPO))],
        ['Estados de proyecto', unir(Object.values(ESTADO_PROYECTO))],
        ['Origen de horas', 'NinjaOne · Proyecto · Otro'],
        ['Unidades', unir(UNIDADES)],
      ],
    },
  ]
}
