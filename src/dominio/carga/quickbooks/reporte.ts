/*
 * Estructura del reporte «Sales by Customer Detail» de QuickBooks Online ya leído como CSV:
 * título, rango, encabezados (columnas por nombre), bloques de cliente con su «Total for …»,
 * fila TOTAL y pie de base (Accrual / Cash). Verifica que los totales del archivo cuadren.
 */
import { redondear2 } from '../../dinero'
import { normalizar } from '../../texto'
import { parsearMontoQbo, parsearRangoReporteQbo } from './numeros'
import { crearErrorArchivo, MAXIMO_FILAS_DETALLE, TITULO_REPORTE } from './textos'
import type { ErrorArchivo, FilaDetalleQbo, ReporteQbo } from './tipos'

type CampoColumna = 'fecha' | 'tipo' | 'num' | 'producto' | 'descripcion' | 'cantidad' | 'precio' | 'monto'

/** Nombre mostrado y encabezados aceptados (normalizados) de cada columna requerida. */
const COLUMNAS: Record<CampoColumna, { nombre: string; alias: string[] }> = {
  fecha: { nombre: 'Transaction date', alias: ['transaction date', 'date'] },
  tipo: { nombre: 'Transaction type', alias: ['transaction type', 'type'] },
  num: { nombre: 'Num', alias: ['num', 'number', 'no'] },
  producto: { nombre: 'Product/Service full name', alias: ['productservice full name', 'productservice'] },
  descripcion: { nombre: 'Description', alias: ['description', 'memodescription'] },
  cantidad: { nombre: 'Quantity', alias: ['quantity', 'qty'] },
  precio: { nombre: 'Sales price', alias: ['sales price', 'rate'] },
  monto: { nombre: 'Amount', alias: ['amount'] },
}

const CAMPOS = Object.keys(COLUMNAS) as CampoColumna[]

type IndiceColumnas = Record<CampoColumna, number>

const celda = (fila: readonly string[], indice: number): string => (fila[indice] ?? '').trim()

const estaVacia = (fila: readonly string[]): boolean => fila.every((texto) => texto.trim() === '')

/** Encabezados de columna → índice de cada campo; los que no se encuentran quedan en `faltantes`. */
function ubicarColumnas(encabezado: readonly string[]): { indices: IndiceColumnas; faltantes: string[] } {
  const normalizados = encabezado.map((texto) => normalizar(texto))
  const indices = {} as IndiceColumnas
  const faltantes: string[] = []
  for (const campo of CAMPOS) {
    const { nombre, alias } = COLUMNAS[campo]
    const indice = normalizados.findIndex((texto) => alias.includes(texto))
    if (indice < 0) faltantes.push(nombre)
    else indices[campo] = indice
  }
  return { indices, faltantes }
}

const esFilaDeEncabezado = (fila: readonly string[]): boolean =>
  fila.some((texto) => ['transaction date', 'date'].includes(normalizar(texto)))

const PIE_BASE = /^(accrual|cash)\s+basis\b/i

function leerBase(filas: readonly string[][]): 'accrual' | 'cash' | null {
  for (const fila of filas) {
    const coincidencia = PIE_BASE.exec(celda(fila, 0))
    if (coincidencia) return coincidencia[1]?.toLowerCase() === 'cash' ? 'cash' : 'accrual'
  }
  return null
}

const centavos = (n: number): number => Math.round(n * 100)

/**
 * Interpreta las filas del CSV como el reporte de QuickBooks. Devuelve el reporte (siempre en base Accrual)
 * o el primer error bloqueante del archivo.
 */
export function leerReporteQbo(filas: readonly string[][]): { reporte: ReporteQbo } | { error: ErrorArchivo } {
  if (filas.every(estaVacia)) return { error: crearErrorArchivo('ARCHIVO_VACIO') }

  const indiceTitulo = filas.findIndex((fila) => normalizar(celda(fila, 0)) === normalizar(TITULO_REPORTE))
  const indiceEncabezado = filas.findIndex(esFilaDeEncabezado)
  if (indiceTitulo < 0) return { error: crearErrorArchivo('ARCHIVO_NO_ES_REPORTE') }
  if (indiceEncabezado < indiceTitulo) {
    return { error: crearErrorArchivo('FALTAN_COLUMNAS', { columnas: CAMPOS.map((campo) => COLUMNAS[campo].nombre) }) }
  }

  const base = leerBase(filas)
  if (base === 'cash') return { error: crearErrorArchivo('BASE_CASH') }
  if (base === null) return { error: crearErrorArchivo('BASE_DESCONOCIDA') }

  const encabezado = filas[indiceEncabezado] ?? []
  const { indices, faltantes } = ubicarColumnas(encabezado)
  if (faltantes.length > 0) return { error: crearErrorArchivo('FALTAN_COLUMNAS', { columnas: faltantes }) }

  const empresa = filas.slice(0, indiceTitulo).map((fila) => celda(fila, 0)).find((texto) => texto !== '') ?? ''
  const periodoTexto =
    filas
      .slice(indiceTitulo + 1, indiceEncabezado)
      .map((fila) => celda(fila, 0))
      .find((texto) => texto !== '') ?? ''
  const lecturaRango = parsearRangoReporteQbo(periodoTexto)

  const detalle: FilaDetalleQbo[] = []
  const clientes: string[] = []
  let clienteActual: string | null = null
  let sumaClienteCentavos = 0
  let sumaTotalCentavos = 0
  let totalGeneral: number | null = null

  const leerNumero = (fila: readonly string[], campo: CampoColumna, filaArchivo: number): number | null | ErrorArchivo => {
    const texto = celda(fila, indices[campo])
    if (texto === '') return null
    const valor = parsearMontoQbo(texto)
    if (valor !== null) return valor
    return crearErrorArchivo('VALOR_NO_NUMERICO', { fila: filaArchivo, columna: COLUMNAS[campo].nombre, valor: texto })
  }

  for (let i = indiceEncabezado + 1; i < filas.length; i++) {
    const fila = filas[i] ?? []
    const filaArchivo = i + 1
    if (estaVacia(fila)) continue
    const primera = celda(fila, 0)

    if (primera === '') {
      if (clienteActual === null) return { error: crearErrorArchivo('FILA_FUERA_DE_BLOQUE', { fila: filaArchivo }) }
      if (detalle.length >= MAXIMO_FILAS_DETALLE) return { error: crearErrorArchivo('DEMASIADAS_FILAS') }
      const cantidad = leerNumero(fila, 'cantidad', filaArchivo)
      if (cantidad !== null && typeof cantidad === 'object') return { error: cantidad }
      const precio = leerNumero(fila, 'precio', filaArchivo)
      if (precio !== null && typeof precio === 'object') return { error: precio }
      const monto = leerNumero(fila, 'monto', filaArchivo)
      if (monto !== null && typeof monto === 'object') return { error: monto }
      detalle.push({
        filaArchivo,
        clienteQbo: clienteActual,
        fechaTexto: celda(fila, indices.fecha),
        tipoQbo: celda(fila, indices.tipo),
        numTexto: celda(fila, indices.num),
        productoQbo: celda(fila, indices.producto),
        descripcion: (fila[indices.descripcion] ?? '').trim(),
        cantidad,
        precio,
        monto,
      })
      const montoCentavos = centavos(monto ?? 0)
      sumaClienteCentavos += montoCentavos
      sumaTotalCentavos += montoCentavos
      continue
    }

    if (PIE_BASE.test(primera)) continue

    if (/^total for /i.test(primera)) {
      const nombre = primera.slice('total for '.length).trim()
      if (clienteActual === null || nombre !== clienteActual) {
        return { error: crearErrorArchivo('FILA_FUERA_DE_BLOQUE', { fila: filaArchivo }) }
      }
      const declarado = parsearMontoQbo(celda(fila, indices.monto)) ?? 0
      if (centavos(declarado) !== sumaClienteCentavos) {
        return {
          error: crearErrorArchivo('TOTAL_CLIENTE_NO_CUADRA', {
            fila: filaArchivo,
            cliente: nombre,
            esperado: declarado,
            calculado: redondear2(sumaClienteCentavos / 100),
          }),
        }
      }
      clienteActual = null
      continue
    }

    if (/^total$/i.test(primera)) {
      if (clienteActual !== null) return { error: crearErrorArchivo('CLIENTE_SIN_TOTAL', { fila: filaArchivo, cliente: clienteActual }) }
      const declarado = parsearMontoQbo(celda(fila, indices.monto)) ?? 0
      if (centavos(declarado) !== sumaTotalCentavos) {
        return {
          error: crearErrorArchivo('TOTAL_GENERAL_NO_CUADRA', {
            fila: filaArchivo,
            esperado: declarado,
            calculado: redondear2(sumaTotalCentavos / 100),
          }),
        }
      }
      totalGeneral = declarado
      continue
    }

    // Cabecera de un bloque de cliente: solo trae el nombre.
    if (clienteActual !== null) return { error: crearErrorArchivo('CLIENTE_SIN_TOTAL', { fila: filaArchivo, cliente: clienteActual }) }
    if (!fila.slice(1).every((texto) => texto.trim() === '')) {
      return { error: crearErrorArchivo('FILA_FUERA_DE_BLOQUE', { fila: filaArchivo }) }
    }
    clienteActual = primera
    sumaClienteCentavos = 0
    if (!clientes.includes(primera)) clientes.push(primera)
  }

  if (clienteActual !== null) return { error: crearErrorArchivo('CLIENTE_SIN_TOTAL', { cliente: clienteActual }) }
  if (detalle.length === 0) return { error: crearErrorArchivo('ARCHIVO_VACIO') }
  if (totalGeneral === null) return { error: crearErrorArchivo('ARCHIVO_INCOMPLETO') }

  return {
    reporte: {
      empresa,
      periodoTexto,
      rango: lecturaRango.rango,
      motivoSinRango: lecturaRango.motivo,
      base: 'accrual',
      filas: detalle,
      clientes,
      totalGeneral,
    },
  }
}
