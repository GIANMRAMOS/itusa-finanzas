/*
 * Valores de control de la fuente: se calculan desde las filas CRUDAS del Excel (no desde lo transformado),
 * para detectar pérdidas en la transformación. Los montos se suman en centavos enteros.
 * Son los `valor_fuente` de `migracion_controles` y de la comparación del cuadre.
 */
import { contarUnificados } from './clientes.ts'
import type { Fuente } from './fuente.ts'
import type { ResultadoD14 } from './decisiones.ts'
import { aCentavos, normalizarBD } from './normalizar.ts'
import type { ResultadoValidacion } from './validar.ts'

export type GrupoControl = 'facturas' | 'egresos' | 'maestros' | 'cierre' | 'fuente'

export interface Control {
  clave: string
  orden: number
  grupo: GrupoControl
  descripcion: string
  tipo: 'conteo' | 'monto'
  valorFuente: number
  bloqueante: boolean
  nota: string | null
}

export interface ParametrosControles {
  rangoDesde: string
  cerrarHasta: string
  decisionesD14: ResultadoD14 | null
  /** sha256 del Excel, para dejarlo en la nota del control de facturas. */
  sha256: string | null
}

/**
 * Sufijo de la clave `aprobacion_<valor>_n`: el valor original normalizado (sin mayúsculas ni tildes) con los espacios
 * cambiados por «_», o `vacio` si no hay texto. Es la misma regla con que la base cuenta `egresos.qbo_aprobacion`
 * (agrupa «José» y «josé», «Approved» y «approved»).
 */
export function sufijoAprobacion(valorOriginal: string): string {
  const texto = valorOriginal === '(vacío)' ? '' : normalizarBD(valorOriginal)
  return texto === '' ? 'vacio' : texto.replace(/ /g, '_')
}

/** Meses entre dos `AAAA-MM`, ambos incluidos. */
export function contarMeses(desde: string, hasta: string): number {
  const [ad, md] = desde.split('-').map(Number) as [number, number]
  const [ah, mh] = hasta.split('-').map(Number) as [number, number]
  return Math.max(0, (ah - ad) * 12 + (mh - md) + 1)
}

// Redondeo por fila a centavos, mitad hacia afuera del cero (igual que `round()` de Postgres).
const centavos = aCentavos
const dinero = (centavosEnteros: number): number => centavosEnteros / 100

export function calcularControles(fuente: Fuente, validacion: ResultadoValidacion, parametros: ParametrosControles): Control[] {
  const controles: Omit<Control, 'orden'>[] = []
  const agregar = (c: Omit<Control, 'orden'>): void => {
    controles.push(c)
  }

  // ----- Facturas (filas crudas con N° de factura) -----
  const lineasConNumero = fuente.lineas.filter((l) => l.factura !== null)
  const facturasDistintas = new Set(lineasConNumero.map((l) => l.factura))
  const subtotalTotal = lineasConNumero.reduce((s, l) => s + centavos(l.subtotal ?? 0), 0)
  const porAnio = new Map<string, number>()
  const porSegmento = new Map<string, number>()
  for (const l of lineasConNumero) {
    const anio = l.fecha?.slice(0, 4)
    if (anio) porAnio.set(anio, (porAnio.get(anio) ?? 0) + centavos(l.subtotal ?? 0))
    const segmento = (l.segmento ?? '').toLowerCase()
    const claveSegmento = segmento.startsWith('recurrente') ? 'recurrente' : segmento === 'proyecto' ? 'proyecto' : segmento === 'a demanda' ? 'a_demanda' : null
    if (claveSegmento) porSegmento.set(claveSegmento, (porSegmento.get(claveSegmento) ?? 0) + centavos(l.subtotal ?? 0))
  }
  agregar({ clave: 'facturas_n', grupo: 'facturas', descripcion: 'Facturas migradas', tipo: 'conteo', valorFuente: facturasDistintas.size, bloqueante: true, nota: parametros.sha256 ? `sha256 del archivo: ${parametros.sha256}` : null })
  agregar({ clave: 'lineas_n', grupo: 'facturas', descripcion: 'Líneas de factura migradas', tipo: 'conteo', valorFuente: lineasConNumero.length, bloqueante: true, nota: null })
  agregar({ clave: 'facturado_total', grupo: 'facturas', descripcion: 'Facturado total (Σ subtotal)', tipo: 'monto', valorFuente: dinero(subtotalTotal), bloqueante: true, nota: null })
  for (const anio of [...porAnio.keys()].sort()) {
    agregar({ clave: `facturado_${anio}`, grupo: 'facturas', descripcion: `Facturado ${anio}`, tipo: 'monto', valorFuente: dinero(porAnio.get(anio)!), bloqueante: true, nota: null })
  }
  for (const [clave, etiqueta] of [['recurrente', 'recurrente'], ['proyecto', 'de proyecto'], ['a_demanda', 'a demanda']] as const) {
    agregar({ clave: `facturado_${clave}`, grupo: 'facturas', descripcion: `Facturado ${etiqueta} (columna Segmento del Excel)`, tipo: 'monto', valorFuente: dinero(porSegmento.get(clave) ?? 0), bloqueante: false, nota: 'Informativo: con referencias distintas por línea el segmento de la factura puede diferir.' })
  }

  // ----- Egresos -----
  const clase = validacion.clasificacionEgresos
  let montoFuente = 0
  let montoExcluido = 0
  let montoNoMovimiento = 0
  let nExcluidos = 0
  let nNoMovimiento = 0
  for (const e of fuente.egresos) {
    const monto = centavos(e.monto ?? 0)
    montoFuente += monto
    if (clase.get(e.fila) === 'excluido_rango') {
      montoExcluido += monto
      nExcluidos++
    } else if (clase.get(e.fila) === 'no_movimiento') {
      montoNoMovimiento += monto
      nNoMovimiento++
    }
  }
  const nMigrables = fuente.egresos.length - nExcluidos - nNoMovimiento
  const montoMigrable = montoFuente - montoExcluido - montoNoMovimiento
  agregar({ clave: 'egresos_fuente_n', grupo: 'egresos', descripcion: 'Egresos en el Excel (todas las filas de Costos)', tipo: 'conteo', valorFuente: fuente.egresos.length, bloqueante: false, nota: 'Solo referencia: fuente = migrados + excluidos + filas no movimiento.' })
  agregar({ clave: 'egresos_fuente_monto', grupo: 'egresos', descripcion: 'Monto de los egresos en el Excel', tipo: 'monto', valorFuente: dinero(montoFuente), bloqueante: false, nota: null })
  agregar({ clave: 'egresos_excluidos_n', grupo: 'egresos', descripcion: `Egresos excluidos por rango (antes de ${parametros.rangoDesde})`, tipo: 'conteo', valorFuente: nExcluidos, bloqueante: false, nota: null })
  agregar({ clave: 'egresos_excluidos_monto', grupo: 'egresos', descripcion: 'Monto de los egresos excluidos por rango', tipo: 'monto', valorFuente: dinero(montoExcluido), bloqueante: false, nota: null })
  agregar({ clave: 'egresos_no_movimiento_n', grupo: 'egresos', descripcion: 'Filas no movimiento (vacías o totales) ignoradas', tipo: 'conteo', valorFuente: nNoMovimiento, bloqueante: false, nota: null })
  agregar({ clave: 'egresos_n', grupo: 'egresos', descripcion: 'Egresos migrados', tipo: 'conteo', valorFuente: nMigrables, bloqueante: true, nota: null })
  agregar({ clave: 'egresos_monto', grupo: 'egresos', descripcion: 'Monto de los egresos migrados (con signo)', tipo: 'monto', valorFuente: dinero(montoMigrable), bloqueante: true, nota: null })

  const notApproved = validacion.notApprovedEnRango
  agregar({ clave: 'not_approved_n', grupo: 'egresos', descripcion: 'Egresos «NOT approved» migrados', tipo: 'conteo', valorFuente: notApproved.length, bloqueante: true, nota: null })
  agregar({ clave: 'not_approved_excluidos_n', grupo: 'egresos', descripcion: 'Egresos «NOT approved» excluidos por rango', tipo: 'conteo', valorFuente: validacion.casos.excluidosPorRango.notApproved, bloqueante: false, nota: `Fuera del rango (antes de ${parametros.rangoDesde}): no se migran.` })
  if (parametros.decisionesD14) {
    const rechazados = notApproved.filter((e) => parametros.decisionesD14!.decisiones.get(e.fila)?.decision === 'rechazado')
    const montoRechazado = rechazados.reduce((s, e) => s + centavos(e.monto ?? 0), 0)
    agregar({ clave: 'egresos_aprobado_monto', grupo: 'egresos', descripcion: 'Monto de egresos aprobados', tipo: 'monto', valorFuente: dinero(montoMigrable - montoRechazado), bloqueante: true, nota: null })
    agregar({ clave: 'not_approved_rechazado_n', grupo: 'egresos', descripcion: '«NOT approved» rechazados (D14)', tipo: 'conteo', valorFuente: rechazados.length, bloqueante: true, nota: null })
    agregar({ clave: 'not_approved_rechazado_monto', grupo: 'egresos', descripcion: 'Monto de los «NOT approved» rechazados (D14)', tipo: 'monto', valorFuente: dinero(montoRechazado), bloqueante: true, nota: null })
  }
  agregar({ clave: 'egresos_pendientes_historicos', grupo: 'egresos', descripcion: 'Egresos históricos pendientes', tipo: 'conteo', valorFuente: 0, bloqueante: true, nota: 'D14: no debe quedar ninguno pendiente.' })
  agregar({ clave: 'egresos_cierre_nulo', grupo: 'cierre', descripcion: 'Egresos de meses cerrados con naturaleza de cierre nula', tipo: 'conteo', valorFuente: 0, bloqueante: true, nota: 'H-R1' })
  const porSufijo = new Map<string, { n: number; originales: string[] }>()
  for (const [valor, acumulado] of Object.entries(validacion.casos.aprobacion.porValorOriginal).sort(([a], [b]) => a.localeCompare(b))) {
    const sufijo = sufijoAprobacion(valor)
    const actual = porSufijo.get(sufijo) ?? { n: 0, originales: [] }
    actual.n += acumulado.n
    actual.originales.push(valor)
    porSufijo.set(sufijo, actual)
  }
  for (const [sufijo, { n, originales }] of [...porSufijo.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    agregar({ clave: `aprobacion_${sufijo}_n`, grupo: 'egresos', descripcion: `Egresos con «Aprobación (origen)» = ${originales.map((o) => `«${o}»`).join(' / ')}`, tipo: 'conteo', valorFuente: n, bloqueante: false, nota: null })
  }

  // ----- Cierre -----
  agregar({ clave: 'meses_cerrados', grupo: 'cierre', descripcion: `Meses cerrados (${parametros.rangoDesde.slice(0, 7)} a ${parametros.cerrarHasta})`, tipo: 'conteo', valorFuente: contarMeses(parametros.rangoDesde.slice(0, 7), parametros.cerrarHasta), bloqueante: true, nota: null })

  // ----- Maestros -----
  const unificados = contarUnificados(validacion.clientesResueltos)
  agregar({ clave: 'clientes_n', grupo: 'maestros', descripcion: 'Clientes migrados', tipo: 'conteo', valorFuente: fuente.clientes.length - unificados, bloqueante: true, nota: `Filas del Excel (${fuente.clientes.length}) menos ${unificados} unificada(s) por nombre repetido al normalizar (D31): se cuentan los clientes resultantes.` })
  for (const [clave, etiqueta, n] of [
    ['contratos_n', 'Contratos', fuente.contratos.length],
    ['proyectos_n', 'Proyectos', fuente.proyectos.length],
    ['servicios_n', 'Servicios', fuente.servicios.length],
    ['categorias_n', 'Subcategorías de gasto', fuente.categorias.length],
    ['tecnicos_n', 'Técnicos', fuente.tecnicos.length],
  ] as const) {
    agregar({ clave, grupo: 'maestros', descripcion: `${etiqueta} migrados`, tipo: 'conteo', valorFuente: n, bloqueante: true, nota: null })
  }

  // ----- Contraste con hojas calculadas del Excel -----
  const resumen = fuente.resumenIngresos
  if (resumen.anio !== null && resumen.mesDesde !== null && resumen.mesHasta !== null && resumen.total !== null) {
    const mm = (n: number): string => String(n).padStart(2, '0')
    agregar({ clave: `resumen_ingresos_${resumen.anio}_${mm(resumen.mesDesde)}_${mm(resumen.mesHasta)}`, grupo: 'fuente', descripcion: `Ingresos de la hoja Resumen (${resumen.anio}, meses ${resumen.mesDesde} a ${resumen.mesHasta})`, tipo: 'monto', valorFuente: resumen.total, bloqueante: false, nota: 'Informativo: la hoja Resumen aplica su propio criterio a los «NOT approved» y prorratea costos.' })
  }
  if (fuente.fechaCorte) {
    agregar({ clave: 'fecha_corte', grupo: 'fuente', descripcion: 'Fecha de corte de los datos (AAAAMMDD)', tipo: 'conteo', valorFuente: Number(fuente.fechaCorte.replaceAll('-', '')), bloqueante: false, nota: null })
  }

  return controles.map((c, i) => ({ ...c, orden: i + 1 }))
}
