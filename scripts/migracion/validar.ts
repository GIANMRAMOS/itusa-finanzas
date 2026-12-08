/*
 * Validación del Excel v3 antes de migrar: reglas con código, hoja y fila.
 * Produce errores (bloquean), advertencias, conteos y los casos de negocio de las preguntas de GATE 1.
 * TypeScript puro: no toca la base ni el disco.
 */
import type { Contrato, Egreso, Fuente, LineaFactura, Proyecto } from './fuente.ts'
import { advertencia, error, type Hallazgo } from './hallazgos.ts'
import type { ResultadoD14 } from './decisiones.ts'
import { contarUnificados, resolverClientes, type ClienteResuelto } from './clientes.ts'
import {
  LINEAS_SERVICIO,
  PATRON_CODIGO_SERVICIO,
  interpretarReferencia,
  mapearAprobacion,
  mapearEstadoProyecto,
  mapearGrupo,
  mapearNaturaleza,
  mapearSegmento,
  mapearTipoCliente,
  remapearCodigoServicio,
  resolverLinea,
  type Grupo,
  type Naturaleza,
  type ReferenciaFuente,
  type Segmento,
} from './mapeos.ts'
import { aCentavos, decimales, normalizarBD, sonParecidos } from './normalizar.ts'
import { agruparProveedores, LARGO_MAXIMO_PROVEEDOR, proveedoresLargos, proveedoresParecidos, type ProveedorDestino } from './proveedores.ts'

export interface OpcionesValidacion {
  /** Primer día migrable (los egresos anteriores se excluyen por rango). */
  rangoDesde: string
  /** Último mes que se cierra, `AAAA-MM`. */
  cerrarHasta: string
  /** Decisiones D14 ya leídas; null si todavía no hay archivo. */
  decisionesD14: ResultadoD14 | null
}

/** Código del único error que no impide cargar solo los maestros: faltan las decisiones D14 de los «NOT approved». */
export const CODIGO_D14_PENDIENTE = 'E-D14-PENDIENTE'

export const OPCIONES_POR_DEFECTO = { rangoDesde: '2025-01-01', cerrarHasta: '2026-09' } as const

export type ClaseEgreso = 'excluido_rango' | 'no_movimiento' | 'migrable'

/** Una factura del Excel: sus líneas agrupadas por número, con la referencia elegida. */
export interface GrupoFactura {
  num: number
  lineas: LineaFactura[]
  /** Cliente normalizado (de la primera línea). */
  cliente: string | null
  fecha: string | null
  /** Referencia de la factura: la de mayor subtotal entre las líneas con referencia; si empatan, la de menor N° de línea (D33). */
  referencia: ReferenciaFuente | null
  /** Cantidad de referencias distintas entre sus líneas. */
  referenciasDistintas: number
  /** Líneas que quedan sin referencia mientras la factura sí tiene una (la heredan). */
  lineasSinReferencia: number
}

export interface CasosNegocio {
  /** Pregunta 1 */
  excluidosPorRango: { n: number; monto: number; notApproved: number; porMes: Record<string, number> }
  /** Pregunta 2 */
  aprobacion: { notApprovedEnRango: number; montoNotApproved: number; porValorOriginal: Record<string, { n: number; monto: number }> }
  /** Pregunta 3 */
  sinNaturaleza: {
    total: number
    enRango: number
    fueraDeRango: number
    sinFechaOMonto: number
    conFechaYMonto: number
    filas: { fila: number; fecha: string | null; monto: number | null; categoria: string | null; subcategoria: string | null; clase: ClaseEgreso }[]
  }
  /** Pregunta 5 */
  referenciasMixtas: {
    facturasConReferenciasDistintas: number
    facturasConLineasSinReferencia: number
    lineasAfectadas: number
    diferenciaFacturadoPorSegmento: Record<Segmento, number>
  }
  /** Pregunta 6 y D30 */
  lineasEsquema: {
    conDecimales: number
    subtotalNoCuadra: number
    /** Líneas con subtotal negativo (descuentos, D30): se cargan con cantidad > 0 y precio < 0. */
    subtotalNegativo: number
    cantidadNoPositiva: number
    /** Líneas con precio negativo una vez normalizado el signo (D30). */
    precioNegativo: number
    /** Líneas con cantidad negativa que se normalizaron a cantidad positiva y precio de signo contrario (D30). */
    signoNormalizado: number
    incompletas: number
  }
  /** D29 */
  serviciosRemapeados: { original: string; nuevo: string; lineas: number }[]
  /** D31 */
  clientesUnificados: { conservado: string; unificados: string[] }[]
  /** D32 */
  egresosSinProveedor: { n: number; monto: number }
  /** Pregunta 7 */
  subcategoriasRepetidas: { subcategoria: string; categorias: string[] }[]
  /** Egresos migrables cuyo monto trae más de 2 decimales (la base los redondea a centavos al guardarlos). */
  egresosConDecimales: { n: number; diferenciaRedondeo: number }
  /** Pregunta 8 y D34 */
  proyectos: { finAnteriorAInicio: number; sinInicio: number; sinInicioConRespaldo: number; sinInicioSinRespaldo: number }
}

export interface ResultadoValidacion {
  hallazgos: Hallazgo[]
  conteos: Record<string, number>
  casos: CasosNegocio
  facturas: GrupoFactura[]
  clasificacionEgresos: Map<number, ClaseEgreso>
  /** Egresos «NOT approved» dentro del rango, en orden de fila. */
  notApprovedEnRango: Egreso[]
  /** Pares de clientes con nombres parecidos (nombres originales). */
  clientesParecidos: [string, string][]
  muestreo: { facturas: number[]; egresos: number[] }
  /** Clientes que se cargan (uno por nombre normalizado) y los que se unifican en ellos (D31). */
  clientesResueltos: ClienteResuelto[]
  /** Proveedores que se crearán (HU-06.4, D36): uno por nombre normalizado distinto de los egresos migrables. */
  proveedores: ProveedorDestino[]
  /** Pares de proveedores con nombres parecidos que NO se fusionan (nombres originales). */
  proveedoresParecidos: [string, string][]
}

const HOJA_CATEGORIAS = 'Categorias_Gasto'

/** D32: proveedor con que se cargan los egresos que no lo traen (la base lo exige). */
export const PROVEEDOR_POR_DEFECTO = 'Sin proveedor'

/** Sin monto: vacío, 0 o menor que medio centavo (la base lo redondearía a 0 y exige monto distinto de 0). */
function esVacioONulo(valor: number | null): boolean {
  return valor === null || aCentavos(valor) === 0
}

/** Generador pseudoaleatorio con semilla fija (mulberry32): el muestreo es reproducible. */
function generadorConSemilla(semilla: number): () => number {
  let estado = semilla >>> 0
  return () => {
    estado = (estado + 0x6d2b79f5) >>> 0
    let t = estado
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Toma `cantidad` elementos distintos de la lista, de forma reproducible. */
function muestrear<T>(lista: T[], cantidad: number, semilla: number): T[] {
  const azar = generadorConSemilla(semilla)
  const copia = [...lista]
  const elegidos: T[] = []
  while (elegidos.length < cantidad && copia.length > 0) {
    elegidos.push(copia.splice(Math.floor(azar() * copia.length), 1)[0]!)
  }
  return elegidos
}

/** Agrupa las líneas por número de factura (solo las de número entero positivo). */
export function agruparFacturas(lineas: LineaFactura[]): GrupoFactura[] {
  const porNumero = new Map<number, LineaFactura[]>()
  for (const linea of lineas) {
    if (linea.factura === null || !Number.isInteger(linea.factura) || linea.factura <= 0) continue
    const grupo = porNumero.get(linea.factura)
    if (grupo) grupo.push(linea)
    else porNumero.set(linea.factura, [linea])
  }
  return [...porNumero.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([num, lineasFactura]) => {
      // D33: gana la referencia de mayor subtotal; si empatan, la de la línea de menor N°.
      const porReferencia = new Map<string, { subtotal: number; primeraLinea: number }>()
      for (const l of lineasFactura) {
        if (l.referencia === null) continue
        const clave = l.referencia.trim().toUpperCase()
        const actual = porReferencia.get(clave) ?? { subtotal: 0, primeraLinea: Number.POSITIVE_INFINITY }
        actual.subtotal += aCentavos(l.subtotal ?? 0)
        actual.primeraLinea = Math.min(actual.primeraLinea, l.linea ?? Number.POSITIVE_INFINITY)
        porReferencia.set(clave, actual)
      }
      let ganadora: string | null = null
      for (const [clave, datos] of porReferencia) {
        const mejor = ganadora === null ? null : porReferencia.get(ganadora)!
        if (mejor === null || datos.subtotal > mejor.subtotal || (datos.subtotal === mejor.subtotal && datos.primeraLinea < mejor.primeraLinea)) ganadora = clave
      }
      return {
        num,
        lineas: lineasFactura,
        cliente: lineasFactura[0]!.cliente === null ? null : normalizarBD(lineasFactura[0]!.cliente),
        fecha: lineasFactura[0]!.fecha,
        referencia: ganadora === null ? null : interpretarReferencia(ganadora),
        referenciasDistintas: porReferencia.size,
        lineasSinReferencia: ganadora === null ? 0 : lineasFactura.filter((l) => l.referencia === null).length,
      }
    })
}

/**
 * Fecha de respaldo del inicio de cada proyecto (código `PRY-n`): la de su primera factura o, si no tiene facturas,
 * la de su primer egreso migrable. Los proyectos sin ninguna de las dos no aparecen.
 */
export function inicioDeRespaldoPorProyecto(grupos: GrupoFactura[], egresos: Egreso[], clasificacion: Map<number, ClaseEgreso>): Map<string, string> {
  const primeraFactura = new Map<string, string>()
  for (const g of grupos) {
    if (g.referencia?.tipo !== 'proyecto' || g.fecha === null) continue
    const actual = primeraFactura.get(g.referencia.codigo)
    if (actual === undefined || g.fecha < actual) primeraFactura.set(g.referencia.codigo, g.fecha)
  }
  const primerEgreso = new Map<string, string>()
  for (const e of egresos) {
    if (clasificacion.get(e.fila) !== 'migrable' || e.referencia === null || e.fecha === null) continue
    const clave = e.referencia.trim().toUpperCase()
    const actual = primerEgreso.get(clave)
    if (actual === undefined || e.fecha < actual) primerEgreso.set(clave, e.fecha)
  }
  const respaldo = new Map<string, string>()
  for (const [codigo, fecha] of primerEgreso) respaldo.set(codigo, fecha)
  for (const [codigo, fecha] of primeraFactura) respaldo.set(codigo, fecha)
  return respaldo
}

/** Clave de una subcategoría dentro de su categoría. */
export function clavePar(categoria: string | null, subcategoria: string | null): string {
  return `${normalizarBD(categoria)}|${normalizarBD(subcategoria)}`
}

/** Valida el Excel completo y calcula los casos de negocio. */
export function validarFuente(fuente: Fuente, opciones: OpcionesValidacion): ResultadoValidacion {
  const hallazgos: Hallazgo[] = []
  const agregar = (h: Hallazgo): void => {
    hallazgos.push(h)
  }

  // ----- Clientes -----
  for (const c of fuente.clientes) {
    if (c.nombre === null) agregar(error('E-CLI-SIN-NOMBRE', 'Clientes', c.fila, 'El cliente no tiene nombre.'))
    else if (c.tipo !== null && mapearTipoCliente(c.tipo) === null) {
      agregar(error('E-CLI-TIPO', 'Clientes', c.fila, `Tipo de relación desconocido: «${c.tipo}».`))
    }
  }
  // D31: los nombres que chocan al normalizar se unifican en el cliente con facturas; el otro nombre queda como alias.
  const clientesResueltos = resolverClientes(fuente.clientes, fuente.lineas)
  const clientePorNombre = new Map<string, string>()
  for (const r of clientesResueltos) {
    clientePorNombre.set(normalizarBD(r.cliente.nombre), r.cliente.nombre!)
    if (r.unificados.length === 0) continue
    agregar(advertencia('W-CLI-UNIFICADO', 'Clientes', r.cliente.fila, `El cliente «${r.cliente.nombre}» se unifica con ${r.unificados.map((u) => `«${u.nombre}» (fila ${u.fila})`).join(', ')}: mismo nombre al normalizar. ${r.unificados.length > 1 ? 'Solo el primer nombre se carga como alias (la clave de alias es única).' : 'Ese nombre se carga como alias.'} Las referencias apuntan al cliente que queda.`))
  }
  const clientesParecidos: [string, string][] = []
  const nombresClientes = [...clientePorNombre.values()]
  for (let i = 0; i < nombresClientes.length; i++) {
    for (let j = i + 1; j < nombresClientes.length; j++) {
      if (sonParecidos(nombresClientes[i]!, nombresClientes[j]!)) clientesParecidos.push([nombresClientes[i]!, nombresClientes[j]!])
    }
  }
  if (clientesParecidos.length > 0) {
    agregar(advertencia('W-CLI-PARECIDOS', 'Clientes', null, `${clientesParecidos.length} par(es) de clientes con nombres parecidos (se cargan separados; se unifican después en Clientes).`))
  }

  // ----- Servicios -----
  const servicios = new Map<string, number>()
  const remapeados = new Map<string, { nuevo: string; lineas: number }>()
  for (const s of fuente.servicios) {
    const original = s.codigo
    const codigo = original === null ? null : remapearCodigoServicio(original)
    if (codigo === null || !PATRON_CODIGO_SERVICIO.test(codigo)) {
      agregar(error('E-SRV-CODIGO', 'Servicios', s.fila, `Código de servicio fuera del formato LL:SS:(LA|LI|HW): «${original ?? ''}».`))
      continue
    }
    if (original !== codigo) {
      remapeados.set(original!, { nuevo: codigo, lineas: 0 })
      agregar(advertencia('W-SRV-REMAPEADO', 'Servicios', s.fila, `El código «${original}» se carga como servicio propio ${codigo} (D29), con el nombre del Excel y la nota «Código en QuickBooks».`))
    }
    if (!(LINEAS_SERVICIO as readonly string[]).includes(codigo.slice(0, 2))) {
      agregar(error('E-SRV-LINEA', 'Servicios', s.fila, `La línea «${codigo.slice(0, 2)}» del servicio ${codigo} no está en el catálogo (${LINEAS_SERVICIO.join(', ')}).`))
    }
    if (servicios.has(codigo)) agregar(error('E-SRV-DUPLICADO', 'Servicios', s.fila, `El servicio ${codigo} está repetido${original !== codigo ? ` (el código nuevo de «${original}» choca con uno existente en el Excel)` : ''}.`))
    servicios.set(codigo, s.fila)
    if (s.nombre === null) agregar(error('E-SRV-SIN-NOMBRE', 'Servicios', s.fila, `El servicio ${codigo} no tiene nombre.`))
    if (s.unidad === null) agregar(error('E-SRV-SIN-UNIDAD', 'Servicios', s.fila, `El servicio ${codigo} no tiene unidad.`))
    if (s.precioRef !== null && s.precioRef < 0) agregar(error('E-SRV-PRECIO', 'Servicios', s.fila, `El servicio ${codigo} tiene precio negativo.`))
  }

  // ----- Categorías de gasto -----
  const naturalezaPorPar = new Map<string, { naturaleza: Naturaleza; grupo: Grupo | null }>()
  const categoriasPorSub = new Map<string, { subcategoria: string; categorias: string[] }>()
  for (const c of fuente.categorias) {
    if (c.categoria === null || c.subcategoria === null) {
      agregar(error('E-CAT-INCOMPLETA', HOJA_CATEGORIAS, c.fila, 'Falta la categoría o la subcategoría.'))
      continue
    }
    const naturaleza = mapearNaturaleza(c.naturaleza)
    if (naturaleza === null) {
      agregar(error('E-CAT-NATURALEZA', HOJA_CATEGORIAS, c.fila, `Naturaleza desconocida o vacía en «${c.categoria}|${c.subcategoria}»: «${c.naturaleza ?? ''}».`))
      continue
    }
    const grupo = mapearGrupo(c.grupo)
    if (c.grupo !== null && grupo === null) {
      agregar(error('E-CAT-GRUPO', HOJA_CATEGORIAS, c.fila, `Grupo de costo desconocido: «${c.grupo}».`))
      continue
    }
    if (naturaleza === 'directo' && grupo === null) {
      agregar(error('E-CAT-DIRECTO-SIN-GRUPO', HOJA_CATEGORIAS, c.fila, `«${c.categoria}|${c.subcategoria}» es directo y no tiene grupo de costo.`))
    }
    if (naturaleza !== 'directo' && grupo !== null) {
      agregar(error('E-CAT-GRUPO-SIN-DIRECTO', HOJA_CATEGORIAS, c.fila, `«${c.categoria}|${c.subcategoria}» no es directo pero trae grupo de costo.`))
    }
    const par = clavePar(c.categoria, c.subcategoria)
    if (naturalezaPorPar.has(par)) {
      agregar(error('E-CAT-DUPLICADA', HOJA_CATEGORIAS, c.fila, `El par «${c.categoria}|${c.subcategoria}» está repetido.`))
      continue
    }
    naturalezaPorPar.set(par, { naturaleza, grupo })
    const claveSub = normalizarBD(c.subcategoria)
    const existente = categoriasPorSub.get(claveSub)
    if (existente) existente.categorias.push(c.categoria)
    else categoriasPorSub.set(claveSub, { subcategoria: c.subcategoria, categorias: [c.categoria] })
  }
  const subcategoriasRepetidas = [...categoriasPorSub.values()].filter((s) => s.categorias.length > 1)
  for (const s of subcategoriasRepetidas) {
    agregar(advertencia('W-CAT-SUBCATEGORIA-REPETIDA', HOJA_CATEGORIAS, null, `La subcategoría «${s.subcategoria}» está en ${s.categorias.length} categorías (${s.categorias.join(', ')}): se renombrará «Subcategoría (Categoría)».`))
  }

  // ----- Técnicos -----
  const nombresTecnicos = new Set<string>()
  for (const t of fuente.tecnicos) {
    if (t.nombre === null) {
      agregar(error('E-TEC-SIN-NOMBRE', 'Personal', t.fila, 'El técnico no tiene nombre.'))
      continue
    }
    if (nombresTecnicos.has(normalizarBD(t.nombre))) agregar(advertencia('W-TEC-REPETIDO', 'Personal', t.fila, `El técnico «${t.nombre}» aparece más de una vez.`))
    nombresTecnicos.add(normalizarBD(t.nombre))
    for (const [valor, nombre] of [[t.pago, 'pago'], [t.otros, 'otros costos'], [t.horasProductivas, 'horas productivas']] as const) {
      if (valor !== null && valor < 0) agregar(error('E-TEC-NEGATIVO', 'Personal', t.fila, `El técnico «${t.nombre}» tiene ${nombre} negativo.`))
    }
    if (t.horasProductivas === 0) agregar(error('E-TEC-HORAS', 'Personal', t.fila, `El técnico «${t.nombre}» tiene 0 horas productivas (debe ser mayor que 0 o estar vacío).`))
    if (t.cargasPct !== null && (t.cargasPct < 0 || t.cargasPct > 100)) agregar(error('E-TEC-CARGAS', 'Personal', t.fila, `El técnico «${t.nombre}» tiene % de cargas fuera de rango.`))
  }

  // ----- Facturas (agrupación y líneas) -----
  const grupos = agruparFacturas(fuente.lineas)
  const lineasPorId = new Map<string, LineaFactura>()
  const clienteExiste = (nombre: string | null): boolean => nombre !== null && clientePorNombre.has(normalizarBD(nombre))
  const casosLineas = { conDecimales: 0, subtotalNoCuadra: 0, subtotalNegativo: 0, cantidadNoPositiva: 0, precioNegativo: 0, signoNormalizado: 0, incompletas: 0 }
  const lineasVistas = new Set<string>()
  const segmentosFuente: Record<Segmento, number> = { recurrente: 0, proyecto: 0, a_demanda: 0 }
  const segmentosElegidos: Record<Segmento, number> = { recurrente: 0, proyecto: 0, a_demanda: 0 }

  for (const l of fuente.lineas) {
    if (l.factura === null || !Number.isInteger(l.factura) || l.factura <= 0) {
      agregar(error('E-FAC-NUM-INVALIDO', 'Facturas', l.fila, `El N° de factura «${l.factura ?? ''}» no es un entero positivo.`))
      continue
    }
    if (l.linea === null || !Number.isInteger(l.linea) || l.linea <= 0) {
      agregar(error('E-FAC-LINEA-INVALIDA', 'Facturas', l.fila, `El N° de línea de la factura ${l.factura} no es un entero positivo.`))
      continue
    }
    const huella = `${l.factura}-${l.linea}`
    if (lineasVistas.has(huella)) agregar(error('E-FAC-LINEA-REPETIDA', 'Facturas', l.fila, `La línea ${huella} está repetida.`))
    lineasVistas.add(huella)
    lineasPorId.set(l.idLinea ?? huella, l)
    if (l.idLinea !== null && l.idLinea !== huella) lineasPorId.set(huella, l)

    if (l.fecha === null) agregar(error('E-FAC-FECHA-INVALIDA', 'Facturas', l.fila, `La factura ${l.factura} tiene fecha vacía o inválida.`))
    else if (l.fecha < opciones.rangoDesde) {
      agregar(error('E-FAC-ANTES-DE-RANGO', 'Facturas', l.fila, `La factura ${l.factura} es anterior a ${opciones.rangoDesde} (v_periodos exigiría cerrar esos meses).`))
    }
    if (!clienteExiste(l.cliente)) agregar(error('E-FAC-CLIENTE-INEXISTENTE', 'Facturas', l.fila, `El cliente «${l.cliente ?? ''}» de la factura ${l.factura} no está en Clientes.`))

    const servicioCarga = l.servicio === null ? null : remapearCodigoServicio(l.servicio)
    if (servicioCarga === null || !servicios.has(servicioCarga)) {
      const formato = servicioCarga !== null && !PATRON_CODIGO_SERVICIO.test(servicioCarga)
      agregar(error(formato ? 'E-FAC-SERVICIO-FORMATO' : 'E-FAC-SERVICIO-INEXISTENTE', 'Facturas', l.fila, `El código de servicio «${l.servicio ?? ''}» de la factura ${l.factura} ${formato ? 'no tiene el formato válido' : 'no está en Servicios'}.`))
    } else if (servicioCarga !== l.servicio) {
      const remapeado = remapeados.get(l.servicio!)
      if (remapeado) remapeado.lineas++
      agregar(advertencia('W-FAC-SERVICIO-REMAPEADO', 'Facturas', l.fila, `La línea ${huella} usa «${l.servicio}»: se carga con el servicio ${servicioCarga} (D29).`))
    }
    if (l.segmento !== null && mapearSegmento(l.segmento) === null) {
      agregar(error('E-FAC-SEGMENTO', 'Facturas', l.fila, `Segmento desconocido: «${l.segmento}».`))
    }
    if (l.referencia !== null && interpretarReferencia(l.referencia).tipo === 'invalida') {
      agregar(error('E-FAC-REFERENCIA-INVALIDA', 'Facturas', l.fila, `La referencia «${l.referencia}» no es CTR-nnn ni PRY-n (n > 1000).`))
    }

    // Pregunta 6 y D30: lo que el esquema (cantidad > 0, numeric(10,2) y (12,2)) no acepta tal cual.
    if (l.cantidad === null || l.precio === null || l.subtotal === null) {
      casosLineas.incompletas++
      agregar(error('E-FAC-LINEA-INCOMPLETA', 'Facturas', l.fila, `La línea ${huella} no tiene cantidad, precio o subtotal.`))
      continue
    }
    const segmentoLinea = mapearSegmento(l.segmento)
    if (segmentoLinea) segmentosFuente[segmentoLinea] += aCentavos(l.subtotal)
    const resuelta = resolverLinea(l.cantidad, l.precio, l.subtotal)
    if (resuelta === null) {
      casosLineas.cantidadNoPositiva++
      agregar(error('E-FAC-CANTIDAD-NO-POSITIVA', 'Facturas', l.fila, `La línea ${huella} tiene cantidad 0.`))
      continue
    }
    if (l.cantidad < 0) {
      casosLineas.signoNormalizado++
      agregar(advertencia('W-FAC-SIGNO-NORMALIZADO', 'Facturas', l.fila, `La línea ${huella} trae cantidad negativa (${l.cantidad}): se carga con cantidad positiva y precio de signo contrario (D30).`))
    }
    if (resuelta.subtotal < 0) {
      casosLineas.subtotalNegativo++
      agregar(advertencia('W-FAC-PRECIO-NEGATIVO', 'Facturas', l.fila, `La línea ${huella} es un descuento (subtotal ${resuelta.subtotal}): se carga con precio negativo (D30; la base lo admite solo en facturas históricas).`))
    }
    if (resuelta.precio < 0) casosLineas.precioNegativo++
    if (decimales(l.subtotal) > 2) {
      agregar(advertencia('W-FAC-SUBTOTAL-DECIMALES', 'Facturas', l.fila, `La línea ${huella} tiene subtotal con más de 2 decimales (${l.subtotal}): se redondea a centavos por fila (${resuelta.subtotal}).`))
    }
    if (resuelta.descripcionExtra !== null) {
      casosLineas.conDecimales++
      if (aCentavos(l.cantidad * l.precio) !== aCentavos(l.subtotal)) casosLineas.subtotalNoCuadra++
      agregar(advertencia('W-FAC-DECIMALES', 'Facturas', l.fila, `La línea ${huella} (${l.cantidad} × ${l.precio} = ${l.subtotal}) no cabe tal cual: se cargará con cantidad 1 y precio = subtotal, y [QB: …] en la descripción.`))
    }
  }

  const contratosPorId = new Map<number, Contrato>()
  const proyectosPorId = new Map<number, Proyecto>()
  const contratosPorCodigo = new Map<string, Contrato>()
  const proyectosPorCodigo = new Map<string, Proyecto>()

  // ----- Contratos -----
  for (const c of fuente.contratos) {
    const ref = c.id === null ? null : interpretarReferencia(c.id)
    if (ref === null || ref.tipo !== 'contrato') {
      agregar(error('E-CTR-ID', 'Contratos', c.fila, `El ID de contrato «${c.id ?? ''}» no tiene el formato CTR-nnn.`))
      continue
    }
    if (contratosPorId.has(ref.id)) agregar(error('E-CTR-ID-REPETIDO', 'Contratos', c.fila, `El contrato ${ref.codigo} está repetido.`))
    contratosPorId.set(ref.id, c)
    contratosPorCodigo.set(ref.codigo, c)
    if (!clienteExiste(c.cliente)) agregar(error('E-CTR-CLIENTE-INEXISTENTE', 'Contratos', c.fila, `El cliente «${c.cliente ?? ''}» del contrato ${ref.codigo} no está en Clientes.`))
    if (c.servicio === null || !servicios.has(remapearCodigoServicio(c.servicio))) agregar(error('E-CTR-SERVICIO-INEXISTENTE', 'Contratos', c.fila, `El servicio «${c.servicio ?? ''}» del contrato ${ref.codigo} no está en Servicios.`))
    if (c.inicio === null) agregar(error('E-CTR-SIN-INICIO', 'Contratos', c.fila, `El contrato ${ref.codigo} no tiene fecha de inicio válida.`))
    if (c.fee === null || c.fee < 0) agregar(error('E-CTR-FEE', 'Contratos', c.fila, `El contrato ${ref.codigo} no tiene un fee válido (≥ 0).`))
    if (c.inicio !== null && c.fin !== null && c.fin < c.inicio) agregar(error('E-CTR-FIN-ANTES-INICIO', 'Contratos', c.fila, `El contrato ${ref.codigo} termina antes de empezar.`))
  }

  // ----- Proyectos -----
  const casosProyectos = { finAnteriorAInicio: 0, sinInicio: 0, sinInicioConRespaldo: 0, sinInicioSinRespaldo: 0 }
  for (const p of fuente.proyectos) {
    const ref = p.id === null ? null : interpretarReferencia(p.id)
    if (ref === null || ref.tipo !== 'proyecto') {
      agregar(error('E-PRY-ID', 'Proyectos', p.fila, `El ID de proyecto «${p.id ?? ''}» no tiene el formato PRY-n con n mayor que 1000.`))
      continue
    }
    if (proyectosPorId.has(ref.id)) agregar(error('E-PRY-ID-REPETIDO', 'Proyectos', p.fila, `El proyecto ${ref.codigo} está repetido.`))
    proyectosPorId.set(ref.id, p)
    proyectosPorCodigo.set(ref.codigo, p)
    if (!clienteExiste(p.cliente)) agregar(error('E-PRY-CLIENTE-INEXISTENTE', 'Proyectos', p.fila, `El cliente «${p.cliente ?? ''}» del proyecto ${ref.codigo} no está en Clientes.`))
    if (p.nombre === null) agregar(error('E-PRY-SIN-NOMBRE', 'Proyectos', p.fila, `El proyecto ${ref.codigo} no tiene nombre.`))
    if (p.estado !== null && mapearEstadoProyecto(p.estado) === null) agregar(error('E-PRY-ESTADO', 'Proyectos', p.fila, `Estado de proyecto desconocido: «${p.estado}».`))
    if (p.ventaPresup !== null && p.ventaPresup < 0) agregar(error('E-PRY-VENTA', 'Proyectos', p.fila, `El proyecto ${ref.codigo} tiene venta presupuestada negativa.`))
    if (p.costoPresup !== null && p.costoPresup < 0) agregar(error('E-PRY-COSTO', 'Proyectos', p.fila, `El proyecto ${ref.codigo} tiene costo presupuestado negativo.`))
    if (p.inicio !== null && p.fin !== null && p.fin < p.inicio) {
      casosProyectos.finAnteriorAInicio++
      agregar(advertencia('W-PRY-FIN-ANTES-INICIO', 'Proyectos', p.fila, `El proyecto ${ref.codigo} termina antes de empezar: se carga con las fechas tal cual (D34; la base lo admite solo en proyectos migrados).`))
    }
  }

  // ----- Facturas: reglas por grupo -----
  for (const g of grupos) {
    const primera = g.lineas[0]!
    const clientes = new Set(g.lineas.map((l) => normalizarBD(l.cliente)))
    if (clientes.size > 1) agregar(error('E-FAC-CLIENTE-DISTINTO', 'Facturas', primera.fila, `La factura ${g.num} tiene líneas de ${clientes.size} clientes distintos.`))
    const fechas = new Set(g.lineas.map((l) => l.fecha))
    if (fechas.size > 1) agregar(error('E-FAC-FECHA-DISTINTA', 'Facturas', primera.fila, `La factura ${g.num} tiene líneas con ${fechas.size} fechas distintas.`))

    const subtotal = g.lineas.reduce((suma, l) => suma + aCentavos(l.subtotal ?? 0), 0)
    if (subtotal < 0) agregar(error('E-FAC-TOTAL-NEGATIVO', 'Facturas', primera.fila, `El total de la factura ${g.num} es negativo (${(subtotal / 100).toFixed(2)}).`))
    const segmentoElegido: Segmento = g.referencia?.tipo === 'contrato' ? 'recurrente' : g.referencia?.tipo === 'proyecto' ? 'proyecto' : 'a_demanda'
    segmentosElegidos[segmentoElegido] += subtotal

    if (g.referencia?.tipo === 'invalida') continue
    if (g.referencia) {
      const destino = g.referencia.tipo === 'contrato' ? contratosPorId.get(g.referencia.id) : proyectosPorId.get(g.referencia.id)
      if (!destino) {
        agregar(error('E-FAC-REFERENCIA-INEXISTENTE', 'Facturas', primera.fila, `La factura ${g.num} referencia ${g.referencia.codigo}, que no existe en ${g.referencia.tipo === 'contrato' ? 'Contratos' : 'Proyectos'}.`))
      } else if (g.cliente !== null && normalizarBD(destino.cliente) !== g.cliente) {
        agregar(error('E-FAC-REFERENCIA-OTRO-CLIENTE', 'Facturas', primera.fila, `La factura ${g.num} referencia ${g.referencia.codigo}, que es de otro cliente.`))
      } else if (g.referencia.tipo === 'contrato' && g.fecha !== null && (destino as Contrato).inicio !== null && g.fecha < (destino as Contrato).inicio!) {
        agregar(advertencia('W-CTR-FACTURA-ANTES-INICIO', 'Facturas', primera.fila, `La factura ${g.num} es anterior al inicio de ${g.referencia.codigo}; se mantiene el inicio del Excel.`))
      }
    }
    if (g.referenciasDistintas > 1) {
      agregar(advertencia('W-FAC-REFERENCIAS-DISTINTAS', 'Facturas', primera.fila, `La factura ${g.num} tiene ${g.referenciasDistintas} referencias distintas entre sus líneas: se usará la de mayor subtotal.`))
    } else if (g.lineasSinReferencia > 0) {
      agregar(advertencia('W-FAC-LINEAS-SIN-REFERENCIA', 'Facturas', primera.fila, `La factura ${g.num} tiene ${g.lineasSinReferencia} línea(s) sin referencia: heredan la de la factura.`))
    }
  }

  // ----- Egresos -----
  const clasificacion = new Map<number, ClaseEgreso>()
  const excluidos = { n: 0, monto: 0, notApproved: 0, porMes: {} as Record<string, number> }
  const aprobacion: CasosNegocio['aprobacion'] = { notApprovedEnRango: 0, montoNotApproved: 0, porValorOriginal: {} }
  const sinNaturaleza: CasosNegocio['sinNaturaleza'] = { total: 0, enRango: 0, fueraDeRango: 0, sinFechaOMonto: 0, conFechaYMonto: 0, filas: [] }
  const notApprovedEnRango: Egreso[] = []
  let egresosMigrables = 0
  const sinProveedor = { n: 0, monto: 0 }
  const montosConDecimales = { n: 0, centavosRedondeados: 0, centavosExactos: 0 }

  for (const e of fuente.egresos) {
    const enRango = e.fecha !== null && e.fecha >= opciones.rangoDesde
    const aprob = mapearAprobacion(e.qboAprobacion)
    const par = naturalezaPorPar.get(clavePar(e.categoria, e.subcategoria))
    const sinMonto = esVacioONulo(e.monto)

    if (e.naturaleza === null) {
      sinNaturaleza.total++
      if (enRango) sinNaturaleza.enRango++
      else sinNaturaleza.fueraDeRango++
      if (e.fecha === null || sinMonto) sinNaturaleza.sinFechaOMonto++
      else sinNaturaleza.conFechaYMonto++
    }

    if (e.fecha !== null && !enRango) {
      clasificacion.set(e.fila, 'excluido_rango')
      excluidos.n++
      excluidos.monto += aCentavos(e.monto ?? 0)
      if (aprob.clase === 'd14') excluidos.notApproved++
      const mes = e.fecha.slice(0, 7)
      excluidos.porMes[mes] = (excluidos.porMes[mes] ?? 0) + 1
      if (e.naturaleza === null) {
        sinNaturaleza.filas.push({ fila: e.fila, fecha: e.fecha, monto: e.monto, categoria: e.categoria, subcategoria: e.subcategoria, clase: 'excluido_rango' })
      }
      continue
    }

    if (!par && (e.fecha === null || sinMonto)) {
      clasificacion.set(e.fila, 'no_movimiento')
      if (e.naturaleza === null) sinNaturaleza.filas.push({ fila: e.fila, fecha: e.fecha, monto: e.monto, categoria: e.categoria, subcategoria: e.subcategoria, clase: 'no_movimiento' })
      continue
    }

    clasificacion.set(e.fila, 'migrable')
    egresosMigrables++
    if (!par) {
      const sinCategoria = e.categoria === null && e.subcategoria === null
      agregar(error(sinCategoria ? 'E-EGR-SIN-NATURALEZA' : 'E-EGR-SUBCATEGORIA-INEXISTENTE', 'Costos', e.fila, sinCategoria ? 'El egreso no tiene categoría ni subcategoría: asígnele una en correcciones.csv.' : `La subcategoría «${e.subcategoria ?? ''}» no existe en la categoría «${e.categoria ?? ''}».`))
    }
    if (e.naturaleza === null) sinNaturaleza.filas.push({ fila: e.fila, fecha: e.fecha, monto: e.monto, categoria: e.categoria, subcategoria: e.subcategoria, clase: 'migrable' })
    if (e.monto !== null && decimales(e.monto) > 2) {
      montosConDecimales.n++
      montosConDecimales.centavosRedondeados += aCentavos(e.monto)
      montosConDecimales.centavosExactos += e.monto * 100
    }
    if (e.fecha === null) agregar(error('E-EGR-FECHA', 'Costos', e.fila, 'El egreso tiene fecha vacía o inválida.'))
    if (sinMonto) agregar(error('E-EGR-MONTO', 'Costos', e.fila, 'El egreso tiene monto vacío o 0.'))
    if (e.proveedor === null) {
      sinProveedor.n++
      sinProveedor.monto += aCentavos(e.monto ?? 0)
      agregar(advertencia('W-EGR-SIN-PROVEEDOR', 'Costos', e.fila, `El egreso no tiene proveedor / concepto: se carga con proveedor «${PROVEEDOR_POR_DEFECTO}» (D32).`))
    }
    const claveAprob = aprob.clave
    const acumulado = aprobacion.porValorOriginal[claveAprob] ?? { n: 0, monto: 0 }
    acumulado.n++
    acumulado.monto += aCentavos(e.monto ?? 0)
    aprobacion.porValorOriginal[claveAprob] = acumulado
    if (aprob.clase === 'd14') {
      aprobacion.notApprovedEnRango++
      aprobacion.montoNotApproved += aCentavos(e.monto ?? 0)
      notApprovedEnRango.push(e)
    }

    // Vínculo con factura, contrato o proyecto
    if (e.idLineaFactura !== null) {
      const linea = lineasPorId.get(e.idLineaFactura)
      if (!linea) {
        agregar(error('E-EGR-LINEA-INEXISTENTE', 'Costos', e.fila, `El ID de línea de factura «${e.idLineaFactura}» no existe en Facturas.`))
      } else {
        const clienteOtro = e.cliente !== null && linea.cliente !== null && normalizarBD(e.cliente) !== normalizarBD(linea.cliente)
        const referenciaOtra = e.referencia !== null && linea.referencia !== null && e.referencia.trim().toUpperCase() !== linea.referencia.trim().toUpperCase()
        if (referenciaOtra) {
          agregar(error('E-EGR-VINCULO-CONTRADICTORIO', 'Costos', e.fila, `El egreso apunta a la línea ${e.idLineaFactura}, pero su referencia no coincide con la de esa línea.`))
        }
        if (clienteOtro) {
          // El vínculo con la línea manda: en la base el egreso vinculado a una línea no guarda cliente propio.
          agregar(advertencia('W-EGR-CLIENTE-DISTINTO-DE-LINEA', 'Costos', e.fila, `El cliente del egreso difiere del de la línea ${e.idLineaFactura}: se conserva el vínculo con la línea y el nombre queda en cliente_origen.`))
        }
      }
    } else {
      if (e.cliente !== null && !clienteExiste(e.cliente)) agregar(error('E-EGR-CLIENTE-INEXISTENTE', 'Costos', e.fila, `El cliente «${e.cliente}» del egreso no está en Clientes.`))
      if (e.referencia !== null) {
        const ref = interpretarReferencia(e.referencia)
        if (ref.tipo === 'invalida') agregar(error('E-EGR-REFERENCIA-INVALIDA', 'Costos', e.fila, `La referencia «${e.referencia}» no es CTR-nnn ni PRY-n.`))
        else {
          const destino = ref.tipo === 'contrato' ? contratosPorId.get(ref.id) : proyectosPorId.get(ref.id)
          if (!destino) agregar(error('E-EGR-REFERENCIA-INEXISTENTE', 'Costos', e.fila, `La referencia ${ref.codigo} del egreso no existe.`))
          else if (e.cliente !== null && normalizarBD(destino.cliente) !== normalizarBD(e.cliente)) {
            agregar(error('E-EGR-REFERENCIA-OTRO-CLIENTE', 'Costos', e.fila, `La referencia ${ref.codigo} del egreso es de otro cliente.`))
          }
        }
      }
    }
    if (par && par.naturaleza !== 'directo' && (e.idLineaFactura !== null || e.referencia !== null)) {
      agregar(advertencia('W-EGR-GENERAL-CON-VINCULO', 'Costos', e.fila, 'Egreso general o no operativo con vínculo: se carga tal cual.'))
    }
  }

  if (montosConDecimales.n > 0) {
    agregar(advertencia('W-EGR-MONTO-DECIMALES', 'Costos', null, `${montosConDecimales.n} egreso(s) migrables con monto de más de 2 decimales: la base los redondea a centavos y el total migrado difiere ${((montosConDecimales.centavosRedondeados - montosConDecimales.centavosExactos) / 100).toFixed(4)} del total exacto del Excel.`))
  }

  // Pregunta 3: las filas sin naturaleza pendientes de decisión se informan aunque no bloqueen.
  if (sinNaturaleza.total > 0) {
    agregar(advertencia('W-EGR-SIN-NATURALEZA-RESUMEN', 'Costos', null, `${sinNaturaleza.total} fila(s) sin naturaleza: ${sinNaturaleza.fueraDeRango} fuera del rango, ${sinNaturaleza.enRango} dentro (${sinNaturaleza.sinFechaOMonto} sin fecha o monto, ${sinNaturaleza.conFechaYMonto} con ambos).`))
  }

  // HU-06.4 (D35 y D36): la carga crea un proveedor por cada nombre normalizado distinto; se informa antes de generar.
  const nombresProveedor = fuente.egresos
    .filter((e) => clasificacion.get(e.fila) === 'migrable' && e.fecha !== null)
    .sort((a, b) => (a.fecha! < b.fecha! ? -1 : a.fecha! > b.fecha! ? 1 : a.fila - b.fila))
    .map((e) => e.proveedor ?? PROVEEDOR_POR_DEFECTO)
  const proveedores = agruparProveedores(nombresProveedor, PROVEEDOR_POR_DEFECTO)
  const parecidosProveedores = proveedoresParecidos(proveedores)
  if (proveedores.length > 0) {
    agregar(advertencia('W-PRV-RESUMEN', 'Costos', null, `Se crearán ${proveedores.length} proveedor(es) en el maestro, uno por cada nombre distinto al normalizar (con «${PROVEEDOR_POR_DEFECTO}» desactivado). Revise y desactive o renombre los que sean conceptos y no proveedores.`))
  }
  for (const p of proveedoresLargos(proveedores)) {
    agregar(advertencia('W-PRV-LARGO', 'Costos', null, `El proveedor / concepto «${p.nombre.slice(0, 60)}…» tiene ${p.nombre.length} caracteres (el máximo en la app es ${LARGO_MAXIMO_PROVEEDOR}): se carga tal cual, marcado como migrado.`))
  }
  if (parecidosProveedores.length > 0) {
    agregar(advertencia('W-PRV-PARECIDOS', 'Costos', null, `${parecidosProveedores.length} par(es) de proveedores con nombres parecidos (se crean separados; revíselos y desactive los repetidos en Proveedores): ${parecidosProveedores.slice(0, 10).map(([a, b]) => `«${a}» ~ «${b}»`).join('; ')}${parecidosProveedores.length > 10 ? '; …' : ''}`))
  }

  // Pregunta 8: proyectos sin inicio → fecha de su primera factura y, si no hay, de su primer egreso.
  const respaldoInicio = inicioDeRespaldoPorProyecto(grupos, fuente.egresos, clasificacion)
  for (const [codigo, p] of proyectosPorCodigo) {
    if (p.inicio !== null) continue
    casosProyectos.sinInicio++
    if (respaldoInicio.has(codigo)) {
      casosProyectos.sinInicioConRespaldo++
      agregar(advertencia('W-PRY-SIN-INICIO', 'Proyectos', p.fila, `El proyecto ${codigo} no tiene inicio: se usará la fecha de su primera factura o, si no hay, de su primer egreso.`))
    } else {
      casosProyectos.sinInicioSinRespaldo++
      agregar(error('E-PRY-SIN-INICIO', 'Proyectos', p.fila, `El proyecto ${codigo} no tiene inicio ni facturas ni egresos de los que tomarlo.`))
    }
  }

  // D14: decisiones sobre los «NOT approved» del rango.
  if (notApprovedEnRango.length > 0) {
    if (opciones.decisionesD14 === null) {
      agregar(error(CODIGO_D14_PENDIENTE, 'Costos', null, `${notApprovedEnRango.length} egreso(s) «NOT approved» del rango esperan decisión D14: genere la plantilla con plantilla-d14 y complete decision/motivo.`))
    } else {
      for (const h of opciones.decisionesD14.hallazgos) agregar(h)
    }
  }

  // Pregunta 5: diferencia de «Facturado por segmento» (referencia de la factura vs columna Segmento de la línea).
  const diferenciaSegmento: Record<Segmento, number> = {
    recurrente: (segmentosElegidos.recurrente - segmentosFuente.recurrente) / 100,
    proyecto: (segmentosElegidos.proyecto - segmentosFuente.proyecto) / 100,
    a_demanda: (segmentosElegidos.a_demanda - segmentosFuente.a_demanda) / 100,
  }
  const facturasMixtas = grupos.filter((g) => g.referenciasDistintas > 1)
  const casos: CasosNegocio = {
    excluidosPorRango: { ...excluidos, monto: excluidos.monto / 100 },
    aprobacion: {
      ...aprobacion,
      montoNotApproved: aprobacion.montoNotApproved / 100,
      porValorOriginal: Object.fromEntries(Object.entries(aprobacion.porValorOriginal).map(([k, v]) => [k, { n: v.n, monto: v.monto / 100 }])),
    },
    sinNaturaleza,
    referenciasMixtas: {
      facturasConReferenciasDistintas: facturasMixtas.length,
      facturasConLineasSinReferencia: grupos.filter((g) => g.lineasSinReferencia > 0).length,
      lineasAfectadas: facturasMixtas.reduce((s, g) => s + g.lineas.length, 0),
      diferenciaFacturadoPorSegmento: diferenciaSegmento,
    },
    lineasEsquema: casosLineas,
    serviciosRemapeados: [...remapeados.entries()].map(([original, r]) => ({ original, nuevo: r.nuevo, lineas: r.lineas })),
    clientesUnificados: clientesResueltos.filter((r) => r.unificados.length > 0).map((r) => ({ conservado: r.cliente.nombre!, unificados: r.unificados.map((u) => u.nombre!) })),
    egresosSinProveedor: { n: sinProveedor.n, monto: sinProveedor.monto / 100 },
    egresosConDecimales: { n: montosConDecimales.n, diferenciaRedondeo: Math.round((montosConDecimales.centavosRedondeados - montosConDecimales.centavosExactos) * 100) / 10000 },
    subcategoriasRepetidas: subcategoriasRepetidas.map((s) => ({ subcategoria: s.subcategoria, categorias: s.categorias })),
    proyectos: casosProyectos,
  }

  const conteos: Record<string, number> = {
    clientes: fuente.clientes.length,
    servicios: fuente.servicios.length,
    categorias: fuente.categorias.length,
    tecnicos: fuente.tecnicos.length,
    contratos: fuente.contratos.length,
    proyectos: fuente.proyectos.length,
    lineas: fuente.lineas.length,
    facturas: grupos.length,
    egresosFuente: fuente.egresos.length,
    egresosExcluidosPorRango: excluidos.n,
    egresosNoMovimiento: [...clasificacion.values()].filter((c) => c === 'no_movimiento').length,
    egresosMigrables,
    clientesUnificados: contarUnificados(clientesResueltos),
    egresosSinProveedor: sinProveedor.n,
    proveedores: proveedores.length,
    notApprovedEnRango: notApprovedEnRango.length,
  }

  const numerosFactura = grupos.map((g) => g.num)
  const filasMigrables = fuente.egresos.filter((e) => clasificacion.get(e.fila) === 'migrable').map((e) => e.fila)
  return {
    hallazgos,
    conteos,
    casos,
    facturas: grupos,
    clasificacionEgresos: clasificacion,
    notApprovedEnRango,
    clientesParecidos,
    clientesResueltos,
    proveedores,
    proveedoresParecidos: parecidosProveedores,
    muestreo: {
      facturas: muestrear(numerosFactura, 10, 2026).sort((a, b) => a - b),
      egresos: muestrear(filasMigrables, 10, 2026).sort((a, b) => a - b),
    },
  }
}

/** Separa errores y advertencias. */
export function separarHallazgos(hallazgos: Hallazgo[]): { errores: Hallazgo[]; advertencias: Hallazgo[] } {
  return {
    errores: hallazgos.filter((h) => h.severidad === 'error'),
    advertencias: hallazgos.filter((h) => h.severidad === 'advertencia'),
  }
}
