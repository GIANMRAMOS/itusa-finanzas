/*
 * SQL de muestra para el humo de la migración: se genera SOLO desde el libro sintético de `__tests__/fixtures/`
 * (datos inventados, sin datos reales) y se versiona en `supabase/tests/fixtures/migracion_muestra.sql`.
 */
import { createHash } from 'node:crypto'
import type { FilaD14, ResultadoD14 } from './decisiones.ts'
import { leerFuente } from './fuente.ts'
import { generarSql, generarSqlMaestros } from './sql.ts'
import { transformar, transformarMaestros } from './transformar.ts'
import { OPCIONES_POR_DEFECTO, validarFuente } from './validar.ts'
import { construirLibro, datosSinteticos } from './__tests__/fixtures/datos-sinteticos.ts'

export const NOMBRE_ARCHIVO_MUESTRA = 'muestra-sintetica.xlsx'
export const RUTA_MUESTRA_EN_REPO = 'supabase/tests/fixtures/migracion_muestra.sql'
export const RUTA_MUESTRA_MAESTROS_EN_REPO = 'supabase/tests/fixtures/migracion_maestros_muestra.sql'
export const DECISOR_MUESTRA = 'Revisor de prueba'
export const MOTIVO_RECHAZO_MUESTRA = 'Rechazo de prueba (dato sintético)'

/** SQL de carga de la muestra: el primer «NOT approved» queda aprobado y los demás rechazados (decisiones sintéticas). */
export function generarSqlMuestra(): string {
  // Sin comprimir: el zip, y con él el sha256 que queda en la bitácora, es idéntico en cualquier versión de Node.
  const contenido = construirLibro(datosSinteticos(), { metodo: 0 })
  const fuente = leerFuente(contenido)
  const opciones = { rangoDesde: OPCIONES_POR_DEFECTO.rangoDesde, cerrarHasta: OPCIONES_POR_DEFECTO.cerrarHasta }
  const previa = validarFuente(fuente, { ...opciones, decisionesD14: null })

  const decisiones: ResultadoD14 = { decisiones: new Map<number, FilaD14>(), hallazgos: [] }
  previa.notApprovedEnRango.forEach((e, indice) => {
    const aprobado = indice === 0
    decisiones.decisiones.set(e.fila, {
      fila: e.fila,
      fecha: e.fecha!,
      proveedor: e.proveedor ?? '',
      monto: e.monto!,
      decision: aprobado ? 'aprobado' : 'rechazado',
      motivo: aprobado ? null : MOTIVO_RECHAZO_MUESTRA,
      decididoPor: DECISOR_MUESTRA,
    })
  })

  const validacion = validarFuente(fuente, { ...opciones, decisionesD14: decisiones })
  const destino = transformar({
    fuente,
    validacion,
    decisiones,
    opciones,
    nombreArchivo: NOMBRE_ARCHIVO_MUESTRA,
    sha256: createHash('sha256').update(contenido).digest('hex'),
  })
  return generarSql(destino, 'carga')
}

/** SQL de «solo maestros» de la muestra: se valida sin decisiones D14 y aun así se genera (no las necesita). */
export function generarSqlMuestraMaestros(): string {
  const contenido = construirLibro(datosSinteticos(), { metodo: 0 })
  const fuente = leerFuente(contenido)
  const validacion = validarFuente(fuente, { rangoDesde: OPCIONES_POR_DEFECTO.rangoDesde, cerrarHasta: OPCIONES_POR_DEFECTO.cerrarHasta, decisionesD14: null })
  const maestros = transformarMaestros({
    fuente,
    validacion,
    nombreArchivo: NOMBRE_ARCHIVO_MUESTRA,
    sha256: createHash('sha256').update(contenido).digest('hex'),
  })
  return generarSqlMaestros(maestros, 'carga')
}
