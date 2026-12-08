/*
 * Ayudas comunes de las pruebas del lector y validador.
 */
import { decidirEnBloque } from '../../decisiones.ts'
import { leerFuente, type Fuente } from '../../fuente.ts'
import { transformar, transformarMaestros, type Destino, type DestinoMaestros } from '../../transformar.ts'
import { OPCIONES_POR_DEFECTO, validarFuente, type ResultadoValidacion } from '../../validar.ts'
import { construirLibro, type Celda, type DatosSinteticos } from '../fixtures/datos-sinteticos.ts'

export function fuenteDe(datos: DatosSinteticos): Fuente {
  return leerFuente(construirLibro(datos))
}

/** Valida decidiendo en bloque los «NOT approved» (como si el archivo D14 estuviera completo). */
export function validarDatos(datos: DatosSinteticos, decision: 'aprobado' | 'rechazado' | null = 'aprobado'): { fuente: Fuente; resultado: ResultadoValidacion } {
  const fuente = fuenteDe(datos)
  const previa = validarFuente(fuente, { ...OPCIONES_POR_DEFECTO, decisionesD14: null })
  const decisiones = decision ? decidirEnBloque(previa.notApprovedEnRango, decision) : null
  return { fuente, resultado: validarFuente(fuente, { ...OPCIONES_POR_DEFECTO, decisionesD14: decisiones }) }
}

/** Encuentra una fila de una hoja por el valor de sus primeras celdas (para modificarla en la prueba). */
export function filaDe(datos: DatosSinteticos, hoja: string, ...inicio: Celda[]): Celda[] {
  const fila = datos[hoja]!.find((celdas) => inicio.every((valor, i) => celdas[i] === valor))
  if (!fila) throw new Error(`No hay fila que empiece con ${inicio.join(', ')} en ${hoja}`)
  return fila
}

export function codigos(resultado: ResultadoValidacion, severidad: 'error' | 'advertencia'): string[] {
  return resultado.hallazgos.filter((h) => h.severidad === severidad).map((h) => h.codigo)
}

/** Destino de carga armado desde datos sintéticos, con los «NOT approved» aprobados en bloque. */
export function destinoDe(datos: DatosSinteticos, decision: 'aprobado' | 'rechazado' = 'aprobado'): Destino {
  const { fuente, resultado } = validarDatos(datos, decision)
  const decisiones = decidirEnBloque(resultado.notApprovedEnRango, decision)
  return transformar({
    fuente,
    validacion: resultado,
    decisiones,
    opciones: { rangoDesde: OPCIONES_POR_DEFECTO.rangoDesde, cerrarHasta: OPCIONES_POR_DEFECTO.cerrarHasta },
    nombreArchivo: 'prueba.xlsx',
    sha256: 'abc123',
  })
}

/** Maestros armados desde datos sintéticos sin decisiones D14 (la validación conserva el pendiente D14). */
export function destinoMaestrosDe(datos: DatosSinteticos): DestinoMaestros {
  const { fuente, resultado } = validarDatos(datos, null)
  return transformarMaestros({ fuente, validacion: resultado, nombreArchivo: 'prueba.xlsx', sha256: 'abc123' })
}
