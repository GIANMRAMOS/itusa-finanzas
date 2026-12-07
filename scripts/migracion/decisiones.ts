/*
 * Archivos de decisiones de negocio: la revisión D14 de los egresos «NOT approved»
 * y las correcciones puntuales sobre filas del Excel (`correcciones.csv`).
 * Lee y escribe CSV (UTF-8, con comillas). Comprueba que cada fila coincida con la fuente.
 */
import { DEFINICIONES, type Egreso, type Fuente, type TipoColumna } from './fuente.ts'
import { advertencia, error, type Hallazgo } from './hallazgos.ts'
import { fechaIsoValida, normalizarBD } from './normalizar.ts'

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

/** Escribe un campo CSV: entre comillas si lleva coma, comilla, salto de línea o punto y coma. */
function campoCsv(valor: string | number | null): string {
  const texto = valor === null ? '' : String(valor)
  return /[",;\r\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto
}

/** Arma un CSV con BOM UTF-8 (para que Excel respete los acentos) y fin de línea CRLF. */
export function escribirCsv(encabezados: string[], filas: (string | number | null)[][]): string {
  const lineas = [encabezados, ...filas].map((fila) => fila.map(campoCsv).join(','))
  return `﻿${lineas.join('\r\n')}\r\n`
}

/** Lee un CSV (comas o punto y coma, comillas dobles, BOM, CRLF). Devuelve las filas como arreglos de texto. */
export function leerCsv(contenido: string): string[][] {
  const texto = contenido.replace(/^﻿/, '')
  const primeraLinea = texto.split(/\r?\n/, 1)[0] ?? ''
  const separador = primeraLinea.includes(';') && !primeraLinea.includes(',') ? ';' : ','
  const filas: string[][] = []
  let fila: string[] = []
  let campo = ''
  let entreComillas = false
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]!
    if (entreComillas) {
      if (c === '"' && texto[i + 1] === '"') {
        campo += '"'
        i++
      } else if (c === '"') entreComillas = false
      else campo += c
    } else if (c === '"') entreComillas = true
    else if (c === separador) {
      fila.push(campo)
      campo = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i++
      fila.push(campo)
      filas.push(fila)
      fila = []
      campo = ''
    } else campo += c
  }
  if (entreComillas) throw new Error('El CSV tiene comillas sin cerrar.')
  if (campo !== '' || fila.length > 0) {
    fila.push(campo)
    filas.push(fila)
  }
  return filas.filter((f) => f.some((c) => c.trim() !== ''))
}

/** Pasa un CSV a registros por nombre de columna; falla si falta alguna columna requerida. */
function csvARegistros(contenido: string, requeridas: string[], nombreArchivo: string): Record<string, string>[] {
  const filas = leerCsv(contenido)
  const encabezados = (filas[0] ?? []).map((e) => normalizarBD(e))
  const faltan = requeridas.filter((r) => !encabezados.includes(r))
  if (faltan.length > 0) {
    throw new Error(`${nombreArchivo}: faltan las columnas ${faltan.map((f) => `«${f}»`).join(', ')}.`)
  }
  return filas.slice(1).map((celdas) => {
    const registro: Record<string, string> = {}
    encabezados.forEach((e, i) => {
      registro[e] = (celdas[i] ?? '').trim()
    })
    return registro
  })
}

function numeroDeTexto(texto: string): number | null {
  const limpio = texto.replace(/\s/g, '')
  if (limpio === '') return null
  const numero = /^-?\d+,\d+$/.test(limpio) ? Number(limpio.replace(',', '.')) : Number(limpio)
  return Number.isFinite(numero) ? numero : null
}

// ---------------------------------------------------------------------------
// D14: revisión de los egresos «NOT approved»
// ---------------------------------------------------------------------------

export const ARCHIVO_D14 = 'revision-d14.csv'
export const ENCABEZADOS_D14 = ['fila', 'fecha', 'proveedor', 'subcategoria', 'monto', 'descripcion', 'decision', 'motivo', 'decidido_por']
export const LARGO_MINIMO_MOTIVO = 5
export const MOTIVO_EN_BLOQUE = 'Decisión en bloque (D14)'

export type DecisionD14 = 'aprobado' | 'rechazado'

export interface FilaD14 {
  fila: number
  fecha: string
  proveedor: string
  monto: number
  decision: DecisionD14
  motivo: string | null
  decididoPor: string | null
}

/** CSV con solo los egresos «NOT approved» del rango, con las columnas de decisión vacías. */
export function generarPlantillaD14(egresos: Egreso[]): string {
  const filas = egresos.map((e) => [
    e.fila,
    e.fecha,
    e.proveedor,
    e.subcategoria,
    e.monto === null ? null : e.monto.toFixed(2),
    e.descripcion,
    '',
    '',
    '',
  ])
  return escribirCsv(ENCABEZADOS_D14, filas)
}

export interface ResultadoD14 {
  decisiones: Map<number, FilaD14>
  hallazgos: Hallazgo[]
}

function identidadCoincide(e: Egreso, fecha: string, proveedor: string, monto: number | null): string | null {
  const difs: string[] = []
  if (e.fecha !== fecha) difs.push('fecha')
  if (normalizarBD(e.proveedor) !== normalizarBD(proveedor)) difs.push('proveedor')
  if (monto === null || e.monto === null || Math.abs(e.monto - monto) > 0.005) difs.push('monto')
  return difs.length > 0 ? difs.join(', ') : null
}

/**
 * Valida las decisiones D14 contra los «NOT approved» esperados.
 * Es bloqueante que falte cualquiera, que la identidad (fila + fecha + proveedor + monto) no coincida con el Excel,
 * que la decisión no sea aprobado/rechazado o que un rechazo no traiga motivo de 5 o más caracteres.
 */
export function validarD14(esperados: Egreso[], contenidoCsv: string): ResultadoD14 {
  const hallazgos: Hallazgo[] = []
  const decisiones = new Map<number, FilaD14>()
  const porFila = new Map(esperados.map((e) => [e.fila, e]))
  const vistas = new Set<number>()

  const registros = csvARegistros(contenidoCsv, ['fila', 'fecha', 'proveedor', 'monto', 'decision', 'motivo'], ARCHIVO_D14)
  registros.forEach((r, indice) => {
    const lineaCsv = indice + 2
    const fila = Number(r['fila'])
    if (!Number.isInteger(fila) || !porFila.has(fila)) {
      hallazgos.push(error('E-D14-FILA-DESCONOCIDA', ARCHIVO_D14, lineaCsv, `La fila «${r['fila']}» no es un «NOT approved» del rango.`))
      return
    }
    if (vistas.has(fila)) {
      hallazgos.push(error('E-D14-FILA-REPETIDA', ARCHIVO_D14, lineaCsv, `La fila ${fila} del Excel aparece más de una vez.`))
      return
    }
    vistas.add(fila)
    const esperado = porFila.get(fila)!
    const difs = identidadCoincide(esperado, r['fecha'] ?? '', r['proveedor'] ?? '', numeroDeTexto(r['monto'] ?? ''))
    if (difs) {
      hallazgos.push(error('E-D14-IDENTIDAD', ARCHIVO_D14, lineaCsv, `La fila ${fila} no coincide con el Excel en: ${difs}. ¿Se editó la fuente o el CSV?`))
      return
    }
    const decision = normalizarBD(r['decision'])
    if (decision !== 'aprobado' && decision !== 'rechazado') {
      hallazgos.push(error('E-D14-DECISION-FALTA', ARCHIVO_D14, lineaCsv, `La fila ${fila} del Excel no tiene decisión (aprobado o rechazado).`))
      return
    }
    const motivo = (r['motivo'] ?? '') === '' ? null : r['motivo']!
    if (decision === 'rechazado' && (motivo === null || motivo.length < LARGO_MINIMO_MOTIVO)) {
      hallazgos.push(error('E-D14-MOTIVO', ARCHIVO_D14, lineaCsv, `La fila ${fila} está rechazada: el motivo necesita al menos ${LARGO_MINIMO_MOTIVO} caracteres.`))
      return
    }
    decisiones.set(fila, {
      fila,
      fecha: esperado.fecha!,
      proveedor: esperado.proveedor ?? '',
      monto: esperado.monto!,
      decision,
      motivo,
      decididoPor: (r['decidido_por'] ?? '') === '' ? null : r['decidido_por']!,
    })
  })

  for (const e of esperados) {
    if (!vistas.has(e.fila)) {
      hallazgos.push(error('E-D14-DECISION-FALTA', ARCHIVO_D14, null, `Falta la decisión de la fila ${e.fila} del Excel.`))
    }
  }
  return { decisiones, hallazgos }
}

/** Decisión en bloque (opción C/D de la pregunta 2): todos aprobados o todos rechazados, con motivo fijo. */
export function decidirEnBloque(esperados: Egreso[], decision: DecisionD14): ResultadoD14 {
  const decisiones = new Map<number, FilaD14>()
  for (const e of esperados) {
    decisiones.set(e.fila, {
      fila: e.fila,
      fecha: e.fecha!,
      proveedor: e.proveedor ?? '',
      monto: e.monto!,
      decision,
      motivo: decision === 'rechazado' ? MOTIVO_EN_BLOQUE : null,
      decididoPor: null,
    })
  }
  return { decisiones, hallazgos: [] }
}

// ---------------------------------------------------------------------------
// Correcciones puntuales sobre el Excel
// ---------------------------------------------------------------------------

export const ARCHIVO_CORRECCIONES = 'correcciones.csv'
export const ENCABEZADOS_CORRECCIONES = ['hoja', 'fila', 'campo', 'valor_nuevo', 'motivo']

export interface Correccion {
  hoja: keyof typeof DEFINICIONES
  fila: number
  /** Encabezado del Excel de la columna corregida. */
  campo: string
  clave: string
  tipo: TipoColumna
  valorNuevo: string | number | null
  motivo: string
}

export interface ResultadoCorrecciones {
  fuente: Fuente
  aplicadas: Correccion[]
  hallazgos: Hallazgo[]
}

const PROPIEDAD_POR_HOJA = {
  Clientes: 'clientes',
  Servicios: 'servicios',
  Categorias_Gasto: 'categorias',
  Personal: 'tecnicos',
  Contratos: 'contratos',
  Proyectos: 'proyectos',
  Facturas: 'lineas',
  Costos: 'egresos',
} as const satisfies Record<keyof typeof DEFINICIONES, keyof Fuente>

function convertirValor(tipo: TipoColumna, texto: string): string | number | null | undefined {
  if (texto.trim() === '') return null
  if (tipo === 'numero') return numeroDeTexto(texto) ?? undefined
  if (tipo === 'fecha') return fechaIsoValida(texto.trim()) ?? undefined
  return texto.trim()
}

/**
 * Aplica las correcciones sobre una copia de la fuente. Cada una exige hoja, fila y campo existentes,
 * valor convertible a su tipo y motivo de 5 o más caracteres. Para «Subcategoría» se acepta «Categoría|Subcategoría».
 */
export function aplicarCorrecciones(fuente: Fuente, contenidoCsv: string): ResultadoCorrecciones {
  const hallazgos: Hallazgo[] = []
  const aplicadas: Correccion[] = []
  const copia: Fuente = { ...fuente }
  const copiadas = new Set<string>()
  const vistas = new Set<string>()

  const registros = csvARegistros(contenidoCsv, ENCABEZADOS_CORRECCIONES, ARCHIVO_CORRECCIONES)
  registros.forEach((r, indice) => {
    const lineaCsv = indice + 2
    const hoja = (Object.keys(DEFINICIONES) as (keyof typeof DEFINICIONES)[]).find((h) => normalizarBD(h) === normalizarBD(r['hoja']))
    if (!hoja) {
      hallazgos.push(error('E-COR-HOJA', ARCHIVO_CORRECCIONES, lineaCsv, `La hoja «${r['hoja']}» no existe.`))
      return
    }
    const columna = DEFINICIONES[hoja].columnas.find((c) => normalizarBD(c.encabezado) === normalizarBD(r['campo']))
    if (!columna) {
      hallazgos.push(error('E-COR-CAMPO', ARCHIVO_CORRECCIONES, lineaCsv, `La hoja «${hoja}» no tiene la columna «${r['campo']}».`))
      return
    }
    const propiedad = PROPIEDAD_POR_HOJA[hoja]
    const fila = Number(r['fila'])
    const lista = copia[propiedad] as unknown as { fila: number }[]
    if (!copiadas.has(propiedad)) {
      ;(copia as unknown as Record<string, unknown>)[propiedad] = lista.map((x) => ({ ...x }))
      copiadas.add(propiedad)
    }
    const registro = ((copia[propiedad] as unknown as Record<string, unknown>[]).find((x) => x['fila'] === fila))
    if (!registro) {
      hallazgos.push(error('E-COR-FILA', ARCHIVO_CORRECCIONES, lineaCsv, `La fila ${r['fila']} no existe en la hoja «${hoja}».`))
      return
    }
    const motivo = r['motivo'] ?? ''
    if (motivo.length < LARGO_MINIMO_MOTIVO) {
      hallazgos.push(error('E-COR-MOTIVO', ARCHIVO_CORRECCIONES, lineaCsv, `La corrección necesita un motivo de al menos ${LARGO_MINIMO_MOTIVO} caracteres.`))
      return
    }
    const huella = `${hoja}|${fila}|${columna.clave}`
    if (vistas.has(huella)) {
      hallazgos.push(error('E-COR-REPETIDA', ARCHIVO_CORRECCIONES, lineaCsv, `La corrección de ${hoja}:${fila} «${columna.encabezado}» está repetida.`))
      return
    }

    const textoNuevo = r['valor_nuevo'] ?? ''
    if (hoja === 'Costos' && columna.clave === 'subcategoria' && textoNuevo.includes('|')) {
      const [cat, sub] = textoNuevo.split('|').map((t) => t.trim())
      registro['categoria'] = cat || null
      registro['subcategoria'] = sub || null
    } else {
      const valor = convertirValor(columna.tipo, textoNuevo)
      if (valor === undefined) {
        hallazgos.push(error('E-COR-VALOR', ARCHIVO_CORRECCIONES, lineaCsv, `El valor «${textoNuevo}» no es válido para «${columna.encabezado}» (${columna.tipo}).`))
        return
      }
      registro[columna.clave] = valor
    }
    vistas.add(huella)
    aplicadas.push({ hoja, fila, campo: columna.encabezado, clave: columna.clave, tipo: columna.tipo, valorNuevo: textoNuevo === '' ? null : textoNuevo, motivo })
  })

  if (aplicadas.length > 0) {
    hallazgos.push(advertencia('A-COR-APLICADAS', ARCHIVO_CORRECCIONES, null, `Se aplicaron ${aplicadas.length} correcciones sobre el Excel.`))
  }
  return { fuente: copia, aplicadas, hallazgos }
}
