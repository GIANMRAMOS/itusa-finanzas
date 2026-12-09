/*
 * Números, fechas y rango del reporte de QuickBooks Online (formato en inglés de EE. UU.).
 */
import type { LecturaRango } from './tipos'

const FORMATO_NUMERO = /^-?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/

/**
 * Lee un monto de QBO: «"1,250.00"», «$2,599.00», «-280.17», «(280.17)», «-$5.00».
 * Devuelve null si la celda está vacía o no es un número.
 */
export function parsearMontoQbo(texto: string): number | null {
  let limpio = texto.trim().replace(/\s+/g, '')
  if (limpio === '') return null
  let negativo = false
  if (limpio.startsWith('(') && limpio.endsWith(')')) {
    negativo = true
    limpio = limpio.slice(1, -1)
  }
  limpio = limpio.replace('$', '')
  if (!FORMATO_NUMERO.test(limpio)) return null
  const valor = Number(limpio.replace(/,/g, ''))
  const firmado = negativo ? -valor : valor
  return firmado === 0 ? 0 : firmado
}

/** '2026-02-30' → null: arma la fecha ISO solo si el día existe en el calendario. */
function fechaIso(anio: number, mes: number, dia: number): string | null {
  const fecha = new Date(Date.UTC(anio, mes - 1, dia))
  if (fecha.getUTCFullYear() !== anio || fecha.getUTCMonth() !== mes - 1 || fecha.getUTCDate() !== dia) return null
  return fecha.toISOString().slice(0, 10)
}

/** '12/07/2026' (mes/día/año) → '2026-12-07'; null si el formato es otro o la fecha no existe. */
export function parsearFechaQbo(texto: string): string | null {
  const coincidencia = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(texto.trim())
  if (!coincidencia) return null
  return fechaIso(Number(coincidencia[3]), Number(coincidencia[1]), Number(coincidencia[2]))
}

const MESES_INGLES = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
]

/** 'December' / 'Dec' / 'Sept' → 12; null si no es un mes. */
function numeroDeMes(nombre: string): number | null {
  const minusculas = nombre.toLowerCase()
  if (minusculas.length < 3) return null
  const indice = MESES_INGLES.findIndex((mes) => mes.startsWith(minusculas))
  return indice >= 0 ? indice + 1 : null
}

const MES = '([A-Za-z]{3,9})\\.?'
const RAYA = '\\s*[-–—]\\s*'
const ANIO = '(\\d{4})'
const DIA = '(\\d{1,2})'

const RANGO_MISMO_MES = new RegExp(`^${MES}\\s+${DIA}${RAYA}${DIA},\\s*${ANIO}$`)
const RANGO_MESES_DISTINTOS = new RegExp(`^${MES}\\s+${DIA}${RAYA}${MES}\\s+${DIA},\\s*${ANIO}$`)
const RANGO_CON_ANIOS = new RegExp(`^${MES}\\s+${DIA},\\s*${ANIO}${RAYA}${MES}\\s+${DIA},\\s*${ANIO}$`)
const MES_COMPLETO = new RegExp(`^${MES}\\s+${ANIO}$`)
const UN_DIA = new RegExp(`^${MES}\\s+${DIA},\\s*${ANIO}$`)

function sinRango(motivo: string): LecturaRango {
  return { rango: null, motivo }
}

function armarRango(desde: string | null, hasta: string | null, texto: string): LecturaRango {
  if (desde === null || hasta === null || desde > hasta) {
    return sinRango(`El rango del reporte («${texto}») no tiene fechas válidas.`)
  }
  return { rango: { desde, hasta }, motivo: null }
}

/**
 * Interpreta el rango de la fila 3 del reporte: «December 1-8, 2026», «November 1 - December 8, 2026»,
 * «November 1, 2026 - January 8, 2027», «November 2026» (mes completo) o un solo día. «All Dates» o un
 * formato desconocido no dan rango y devuelven el motivo.
 */
export function parsearRangoReporteQbo(texto: string): LecturaRango {
  const limpio = texto.trim().replace(/\s+/g, ' ')
  if (limpio === '') return sinRango('El reporte no indica el rango de fechas.')
  if (/^all dates$/i.test(limpio)) {
    return sinRango('El reporte abarca todas las fechas («All Dates»): no hay un rango para comparar.')
  }
  const desconocido = sinRango(`No se pudo interpretar el rango del reporte («${limpio}»).`)

  const mismoMes = RANGO_MISMO_MES.exec(limpio)
  if (mismoMes) {
    const mes = numeroDeMes(mismoMes[1] ?? '')
    const anio = Number(mismoMes[4])
    if (mes === null) return desconocido
    return armarRango(fechaIso(anio, mes, Number(mismoMes[2])), fechaIso(anio, mes, Number(mismoMes[3])), limpio)
  }
  const mesesDistintos = RANGO_MESES_DISTINTOS.exec(limpio)
  if (mesesDistintos) {
    const mesDesde = numeroDeMes(mesesDistintos[1] ?? '')
    const mesHasta = numeroDeMes(mesesDistintos[3] ?? '')
    const anioHasta = Number(mesesDistintos[5])
    if (mesDesde === null || mesHasta === null) return desconocido
    // «November 1 - January 8, 2027»: el año de inicio es el anterior si el mes de inicio es posterior al final.
    const anioDesde = mesDesde > mesHasta ? anioHasta - 1 : anioHasta
    return armarRango(
      fechaIso(anioDesde, mesDesde, Number(mesesDistintos[2])),
      fechaIso(anioHasta, mesHasta, Number(mesesDistintos[4])),
      limpio,
    )
  }
  const conAnios = RANGO_CON_ANIOS.exec(limpio)
  if (conAnios) {
    const mesDesde = numeroDeMes(conAnios[1] ?? '')
    const mesHasta = numeroDeMes(conAnios[4] ?? '')
    if (mesDesde === null || mesHasta === null) return desconocido
    return armarRango(
      fechaIso(Number(conAnios[3]), mesDesde, Number(conAnios[2])),
      fechaIso(Number(conAnios[6]), mesHasta, Number(conAnios[5])),
      limpio,
    )
  }
  const unDia = UN_DIA.exec(limpio)
  if (unDia) {
    const mes = numeroDeMes(unDia[1] ?? '')
    if (mes === null) return desconocido
    const dia = fechaIso(Number(unDia[3]), mes, Number(unDia[2]))
    return armarRango(dia, dia, limpio)
  }
  const mesCompleto = MES_COMPLETO.exec(limpio)
  if (mesCompleto) {
    const mes = numeroDeMes(mesCompleto[1] ?? '')
    if (mes === null) return desconocido
    const anio = Number(mesCompleto[2])
    return armarRango(fechaIso(anio, mes, 1), fechaIso(anio, mes, new Date(Date.UTC(anio, mes, 0)).getUTCDate()), limpio)
  }
  return desconocido
}
