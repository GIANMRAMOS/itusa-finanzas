/*
 * Lectura tipada del Excel de rentabilidad v3: hojas → registros con su número de fila.
 * Valida que existan los encabezados esperados de cada hoja y descarta las filas vacías.
 */
import { leerXlsx, type HojaXlsx, type LibroXlsx, type ValorCelda } from './xlsx.ts'
import { fechaIsoValida, serialAFecha } from './normalizar.ts'

export type TipoColumna = 'texto' | 'numero' | 'fecha'

interface Columna<T> {
  clave: keyof T & string
  encabezado: string
  tipo: TipoColumna
}

interface Definicion<T> {
  hoja: string
  columnas: Columna<T>[]
  /** Columnas que el usuario digita: si todas están vacías, la fila es de relleno (fórmulas) y se ignora. */
  entrada: (keyof T & string)[]
}

interface Base {
  /** Número de fila en el Excel (desde 1). */
  fila: number
}

export interface Cliente extends Base {
  nombre: string | null
  tipo: string | null
  industria: string | null
  contacto: string | null
  notas: string | null
}

export interface Servicio extends Base {
  codigo: string | null
  nombre: string | null
  unidad: string | null
  precioRef: number | null
  notas: string | null
}

export interface CategoriaGasto extends Base {
  categoria: string | null
  subcategoria: string | null
  naturaleza: string | null
  grupo: string | null
}

export interface Tecnico extends Base {
  nombre: string | null
  rol: string | null
  pago: number | null
  cargasPct: number | null
  otros: number | null
  horasProductivas: number | null
  notas: string | null
}

export interface Contrato extends Base {
  id: string | null
  cliente: string | null
  servicio: string | null
  inicio: string | null
  fin: string | null
  fee: number | null
  horas: number | null
  tarifaExtra: number | null
  notas: string | null
}

export interface Proyecto extends Base {
  id: string | null
  cliente: string | null
  nombre: string | null
  inicio: string | null
  fin: string | null
  ventaPresup: number | null
  costoPresup: number | null
  estado: string | null
}

export interface LineaFactura extends Base {
  factura: number | null
  linea: number | null
  idLinea: string | null
  fecha: string | null
  cliente: string | null
  referencia: string | null
  servicio: string | null
  descripcion: string | null
  segmento: string | null
  cantidad: number | null
  precio: number | null
  subtotal: number | null
  inicioServicio: string | null
  finServicio: string | null
}

export interface Egreso extends Base {
  fecha: string | null
  cliente: string | null
  referencia: string | null
  idLineaFactura: string | null
  segmento: string | null
  categoria: string | null
  subcategoria: string | null
  proveedor: string | null
  descripcion: string | null
  monto: number | null
  validacion: string | null
  naturaleza: string | null
  grupo: string | null
  qboRef: string | null
  qboClase: string | null
  qboAprobacion: string | null
  metodoPago: string | null
  clienteOrigen: string | null
  observacion: string | null
}

/** Todo lo que se lee del Excel, más lo que se hizo con las filas de relleno. */
export interface Fuente {
  clientes: Cliente[]
  servicios: Servicio[]
  categorias: CategoriaGasto[]
  tecnicos: Tecnico[]
  contratos: Contrato[]
  proyectos: Proyecto[]
  lineas: LineaFactura[]
  egresos: Egreso[]
  /** Filas ignoradas por estar vacías (solo fórmulas), por hoja. */
  filasIgnoradas: Record<string, number>
  /** Fecha de corte del archivo (hoja Parámetros) en `AAAA-MM-DD`, si está. */
  fechaCorte: string | null
  /** Celda en caché del Resumen: ingresos totales (primer «TOTAL») del periodo guardado en el archivo, si se halla. */
  resumenIngresos: { anio: number | null; mesDesde: number | null; mesHasta: number | null; total: number | null }
  /** Fila donde se hallaron los encabezados de cada hoja. */
  filaEncabezados: Record<string, number>
}

const DEFINICION_CLIENTES: Definicion<Cliente> = {
  hoja: 'Clientes',
  columnas: [
    { clave: 'nombre', encabezado: 'Cliente', tipo: 'texto' },
    { clave: 'tipo', encabezado: 'Tipo de relación', tipo: 'texto' },
    { clave: 'industria', encabezado: 'Industria', tipo: 'texto' },
    { clave: 'contacto', encabezado: 'Contacto', tipo: 'texto' },
    { clave: 'notas', encabezado: 'Notas', tipo: 'texto' },
  ],
  entrada: ['nombre', 'tipo', 'industria', 'contacto', 'notas'],
}

const DEFINICION_SERVICIOS: Definicion<Servicio> = {
  hoja: 'Servicios',
  columnas: [
    { clave: 'codigo', encabezado: 'Código', tipo: 'texto' },
    { clave: 'nombre', encabezado: 'Servicio', tipo: 'texto' },
    { clave: 'unidad', encabezado: 'Unidad', tipo: 'texto' },
    { clave: 'precioRef', encabezado: 'Precio referencial (USD)', tipo: 'numero' },
    { clave: 'notas', encabezado: 'Notas', tipo: 'texto' },
  ],
  entrada: ['codigo', 'nombre', 'unidad', 'precioRef', 'notas'],
}

const DEFINICION_CATEGORIAS: Definicion<CategoriaGasto> = {
  hoja: 'Categorias_Gasto',
  columnas: [
    { clave: 'categoria', encabezado: 'Categoría', tipo: 'texto' },
    { clave: 'subcategoria', encabezado: 'Subcategoría', tipo: 'texto' },
    { clave: 'naturaleza', encabezado: 'Naturaleza', tipo: 'texto' },
    { clave: 'grupo', encabezado: 'Grupo de costo', tipo: 'texto' },
  ],
  entrada: ['categoria', 'subcategoria', 'naturaleza', 'grupo'],
}

const DEFINICION_TECNICOS: Definicion<Tecnico> = {
  hoja: 'Personal',
  columnas: [
    { clave: 'nombre', encabezado: 'Técnico', tipo: 'texto' },
    { clave: 'rol', encabezado: 'Rol', tipo: 'texto' },
    { clave: 'pago', encabezado: 'Pago mensual promedio (USD)', tipo: 'numero' },
    { clave: 'cargasPct', encabezado: '% cargas y beneficios', tipo: 'numero' },
    { clave: 'otros', encabezado: 'Otros costos mensuales (equipo, software) USD', tipo: 'numero' },
    { clave: 'horasProductivas', encabezado: 'Horas productivas / mes', tipo: 'numero' },
    { clave: 'notas', encabezado: 'Notas (origen del dato)', tipo: 'texto' },
  ],
  entrada: ['nombre', 'rol', 'pago', 'cargasPct', 'otros', 'horasProductivas', 'notas'],
}

const DEFINICION_CONTRATOS: Definicion<Contrato> = {
  hoja: 'Contratos',
  columnas: [
    { clave: 'id', encabezado: 'Contrato ID', tipo: 'texto' },
    { clave: 'cliente', encabezado: 'Cliente', tipo: 'texto' },
    { clave: 'servicio', encabezado: 'Código servicio', tipo: 'texto' },
    { clave: 'inicio', encabezado: 'Inicio', tipo: 'fecha' },
    { clave: 'fin', encabezado: 'Fin', tipo: 'fecha' },
    { clave: 'fee', encabezado: 'Fee mensual (USD)', tipo: 'numero' },
    { clave: 'horas', encabezado: 'Horas incluidas / mes', tipo: 'numero' },
    { clave: 'tarifaExtra', encabezado: 'Tarifa hora extra (USD)', tipo: 'numero' },
    { clave: 'notas', encabezado: 'Notas (origen del dato)', tipo: 'texto' },
  ],
  entrada: ['cliente', 'servicio', 'inicio', 'fin', 'fee', 'horas', 'tarifaExtra', 'notas'],
}

const DEFINICION_PROYECTOS: Definicion<Proyecto> = {
  hoja: 'Proyectos',
  columnas: [
    { clave: 'id', encabezado: 'Proyecto ID', tipo: 'texto' },
    { clave: 'cliente', encabezado: 'Cliente', tipo: 'texto' },
    { clave: 'nombre', encabezado: 'Nombre del proyecto', tipo: 'texto' },
    { clave: 'inicio', encabezado: 'Inicio', tipo: 'fecha' },
    { clave: 'fin', encabezado: 'Fin', tipo: 'fecha' },
    { clave: 'ventaPresup', encabezado: 'Venta presupuestada (USD)', tipo: 'numero' },
    { clave: 'costoPresup', encabezado: 'Costo presupuestado (USD)', tipo: 'numero' },
    { clave: 'estado', encabezado: 'Estado', tipo: 'texto' },
  ],
  entrada: ['cliente', 'nombre', 'inicio', 'fin', 'ventaPresup', 'costoPresup', 'estado'],
}

const DEFINICION_LINEAS: Definicion<LineaFactura> = {
  hoja: 'Facturas',
  columnas: [
    { clave: 'factura', encabezado: 'N° factura', tipo: 'numero' },
    { clave: 'linea', encabezado: 'N° línea', tipo: 'numero' },
    { clave: 'idLinea', encabezado: 'ID línea', tipo: 'texto' },
    { clave: 'fecha', encabezado: 'Fecha', tipo: 'fecha' },
    { clave: 'cliente', encabezado: 'Cliente', tipo: 'texto' },
    { clave: 'referencia', encabezado: 'Referencia (Contrato / Proyecto)', tipo: 'texto' },
    { clave: 'servicio', encabezado: 'Código servicio', tipo: 'texto' },
    { clave: 'descripcion', encabezado: 'Descripción', tipo: 'texto' },
    { clave: 'segmento', encabezado: 'Segmento', tipo: 'texto' },
    { clave: 'cantidad', encabezado: 'Cantidad', tipo: 'numero' },
    { clave: 'precio', encabezado: 'Precio unitario (USD)', tipo: 'numero' },
    { clave: 'subtotal', encabezado: 'Subtotal (USD)', tipo: 'numero' },
    { clave: 'inicioServicio', encabezado: 'Inicio servicio', tipo: 'fecha' },
    { clave: 'finServicio', encabezado: 'Fin servicio', tipo: 'fecha' },
  ],
  entrada: ['factura', 'linea', 'fecha', 'cliente', 'referencia', 'servicio', 'descripcion', 'cantidad', 'precio', 'subtotal'],
}

const DEFINICION_EGRESOS: Definicion<Egreso> = {
  hoja: 'Costos',
  columnas: [
    { clave: 'fecha', encabezado: 'Fecha', tipo: 'fecha' },
    { clave: 'cliente', encabezado: 'Cliente', tipo: 'texto' },
    { clave: 'referencia', encabezado: 'Referencia (Contrato / Proyecto)', tipo: 'texto' },
    { clave: 'idLineaFactura', encabezado: 'ID línea factura', tipo: 'texto' },
    { clave: 'segmento', encabezado: 'Segmento', tipo: 'texto' },
    { clave: 'categoria', encabezado: 'Categoría', tipo: 'texto' },
    { clave: 'subcategoria', encabezado: 'Subcategoría', tipo: 'texto' },
    { clave: 'proveedor', encabezado: 'Proveedor / concepto', tipo: 'texto' },
    { clave: 'descripcion', encabezado: 'Descripción', tipo: 'texto' },
    { clave: 'monto', encabezado: 'Monto (USD)', tipo: 'numero' },
    { clave: 'validacion', encabezado: 'Validación', tipo: 'texto' },
    { clave: 'naturaleza', encabezado: 'Naturaleza', tipo: 'texto' },
    { clave: 'grupo', encabezado: 'Grupo de costo', tipo: 'texto' },
    { clave: 'qboRef', encabezado: 'Factura QBO (origen)', tipo: 'texto' },
    { clave: 'qboClase', encabezado: 'Clase (origen)', tipo: 'texto' },
    { clave: 'qboAprobacion', encabezado: 'Aprobación (origen)', tipo: 'texto' },
    { clave: 'metodoPago', encabezado: 'Método (origen)', tipo: 'texto' },
    { clave: 'clienteOrigen', encabezado: 'Cliente (origen)', tipo: 'texto' },
    { clave: 'observacion', encabezado: 'Observación (origen)', tipo: 'texto' },
  ],
  entrada: ['fecha', 'proveedor', 'descripcion', 'monto', 'categoria', 'subcategoria', 'cliente', 'referencia'],
}

/** Todas las definiciones por nombre de hoja: también las usan las correcciones para ubicar un campo por su encabezado. */
export const DEFINICIONES = {
  Clientes: DEFINICION_CLIENTES,
  Servicios: DEFINICION_SERVICIOS,
  Categorias_Gasto: DEFINICION_CATEGORIAS,
  Personal: DEFINICION_TECNICOS,
  Contratos: DEFINICION_CONTRATOS,
  Proyectos: DEFINICION_PROYECTOS,
  Facturas: DEFINICION_LINEAS,
  Costos: DEFINICION_EGRESOS,
} as const

/** Las filas de datos empiezan debajo de los encabezados; estos se buscan en las primeras filas. */
const FILAS_A_BUSCAR_ENCABEZADOS = 10

function textoLimpio(valor: ValorCelda | undefined): string | null {
  if (valor === null || valor === undefined) return null
  const texto = typeof valor === 'string' ? valor.trim() : String(valor)
  return texto === '' ? null : texto
}

function numeroDe(valor: ValorCelda | undefined): number | null {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null
  if (typeof valor === 'string' && valor.trim() !== '') {
    const numero = Number(valor.trim())
    return Number.isFinite(numero) ? numero : null
  }
  return null
}

function fechaDe(valor: ValorCelda | undefined): string | null {
  if (typeof valor === 'number') return serialAFecha(valor)
  if (typeof valor === 'string') return fechaIsoValida(valor.trim().slice(0, 10))
  return null
}

function valorSegunTipo(tipo: TipoColumna, valor: ValorCelda | undefined): string | number | null {
  if (tipo === 'numero') return numeroDe(valor)
  if (tipo === 'fecha') return fechaDe(valor)
  return textoLimpio(valor)
}

/** Busca la fila de encabezados: la que contiene todos los esperados. Si ninguna, falla nombrando lo que falta en la más cercana. */
function ubicarEncabezados<T>(hoja: HojaXlsx, definicion: Definicion<T>): { fila: number; indices: Map<string, number> } {
  let mejor: { fila: number; faltan: string[]; indices: Map<string, number> } | null = null
  for (let fila = 1; fila <= FILAS_A_BUSCAR_ENCABEZADOS; fila++) {
    const celdas = hoja.filas.get(fila)
    if (!celdas) continue
    const posiciones = new Map<string, number>()
    celdas.forEach((valor, indice) => {
      const texto = textoLimpio(valor)
      if (texto !== null && !posiciones.has(texto)) posiciones.set(texto, indice)
    })
    const indices = new Map<string, number>()
    const faltan: string[] = []
    for (const columna of definicion.columnas) {
      const indice = posiciones.get(columna.encabezado)
      if (indice === undefined) faltan.push(columna.encabezado)
      else indices.set(columna.clave, indice)
    }
    if (faltan.length === 0) return { fila, indices }
    if (!mejor || faltan.length < mejor.faltan.length) mejor = { fila, faltan, indices }
  }
  const detalle = mejor
    ? `en la fila ${mejor.fila} falta(n) el/los encabezado(s): ${mejor.faltan.map((e) => `«${e}»`).join(', ')}`
    : 'no hay encabezados en las primeras filas'
  throw new Error(`Hoja «${definicion.hoja}»: ${detalle}.`)
}

function leerRegistros<T extends Base>(
  libro: LibroXlsx,
  definicion: Definicion<T>,
  ignoradas: Record<string, number>,
  filaEncabezados: Record<string, number>,
): T[] {
  const hoja = libro.get(definicion.hoja)
  if (!hoja) throw new Error(`Falta la hoja «${definicion.hoja}» en el archivo.`)
  const { fila: filaEnc, indices } = ubicarEncabezados(hoja, definicion)
  filaEncabezados[definicion.hoja] = filaEnc

  const registros: T[] = []
  let ignoradasHoja = 0
  const numerosDeFila = [...hoja.filas.keys()].filter((n) => n > filaEnc).sort((a, b) => a - b)
  for (const numero of numerosDeFila) {
    const celdas = hoja.filas.get(numero)!
    const registro: Record<string, string | number | null> = { fila: numero }
    for (const columna of definicion.columnas) {
      registro[columna.clave] = valorSegunTipo(columna.tipo, celdas[indices.get(columna.clave)!])
    }
    if (definicion.entrada.every((clave) => registro[clave] === null)) {
      ignoradasHoja++
      continue
    }
    registros.push(registro as unknown as T)
  }
  ignoradas[definicion.hoja] = ignoradasHoja
  return registros
}

/** Lee «Fecha de corte de los datos» de Parámetros (buscando la etiqueta, no una celda fija). */
function leerFechaCorte(libro: LibroXlsx): string | null {
  const hoja = libro.get('Parametros')
  if (!hoja) return null
  for (const celdas of hoja.filas.values()) {
    const indice = celdas.findIndex((v) => typeof v === 'string' && v.trim().toLowerCase().startsWith('fecha de corte'))
    if (indice >= 0) return fechaDe(celdas[indice + 1])
  }
  return null
}

/** Periodo guardado en Resumen (año, mes desde, mes hasta) y el total de ingresos en caché. */
function leerResumen(libro: LibroXlsx): Fuente['resumenIngresos'] {
  const vacio = { anio: null, mesDesde: null, mesHasta: null, total: null }
  const hoja = libro.get('Resumen')
  if (!hoja) return vacio
  const valorTrasEtiqueta = (prefijo: string): number | null => {
    for (const celdas of hoja.filas.values()) {
      const indice = celdas.findIndex((v) => typeof v === 'string' && v.trim().toLowerCase().startsWith(prefijo))
      if (indice >= 0) return numeroDe(celdas[indice + 1])
    }
    return null
  }
  // El primer «TOTAL» del Resumen cierra la tabla «Rentabilidad por línea de servicio»: su primera cifra son los ingresos.
  let total: number | null = null
  for (const celdas of hoja.filas.values()) {
    const indice = celdas.findIndex((v) => typeof v === 'string' && v.trim().toUpperCase() === 'TOTAL')
    if (indice >= 0) {
      total = numeroDe(celdas[indice + 1])
      break
    }
  }
  return { anio: valorTrasEtiqueta('año'), mesDesde: valorTrasEtiqueta('mes desde'), mesHasta: valorTrasEtiqueta('mes hasta'), total }
}

/** Separa la fila «TOTAL» del final de Categorias_Gasto (no es una categoría) y la cuenta como ignorada. */
function quitarFilaTotal(categorias: CategoriaGasto[], ignoradas: Record<string, number>): CategoriaGasto[] {
  const utiles = categorias.filter((c) => !(c.subcategoria === null && c.naturaleza === null && c.categoria?.trim().toUpperCase() === 'TOTAL'))
  ignoradas['Categorias_Gasto'] = (ignoradas['Categorias_Gasto'] ?? 0) + (categorias.length - utiles.length)
  return utiles
}

/** Lee el libro completo ya cargado en memoria. */
export function leerFuenteDeLibro(libro: LibroXlsx): Fuente {
  const filasIgnoradas: Record<string, number> = {}
  const filaEncabezados: Record<string, number> = {}
  return {
    clientes: leerRegistros(libro, DEFINICION_CLIENTES, filasIgnoradas, filaEncabezados),
    servicios: leerRegistros(libro, DEFINICION_SERVICIOS, filasIgnoradas, filaEncabezados),
    categorias: quitarFilaTotal(leerRegistros(libro, DEFINICION_CATEGORIAS, filasIgnoradas, filaEncabezados), filasIgnoradas),
    tecnicos: leerRegistros(libro, DEFINICION_TECNICOS, filasIgnoradas, filaEncabezados),
    contratos: leerRegistros(libro, DEFINICION_CONTRATOS, filasIgnoradas, filaEncabezados),
    proyectos: leerRegistros(libro, DEFINICION_PROYECTOS, filasIgnoradas, filaEncabezados),
    lineas: leerRegistros(libro, DEFINICION_LINEAS, filasIgnoradas, filaEncabezados),
    egresos: leerRegistros(libro, DEFINICION_EGRESOS, filasIgnoradas, filaEncabezados),
    filasIgnoradas,
    fechaCorte: leerFechaCorte(libro),
    resumenIngresos: leerResumen(libro),
    filaEncabezados,
  }
}

/** Lee el Excel desde su contenido en memoria. */
export function leerFuente(contenido: Buffer): Fuente {
  return leerFuenteDeLibro(leerXlsx(contenido))
}
