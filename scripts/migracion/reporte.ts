/*
 * Informe de validación en markdown y JSON.
 * El informe es local y puede llevar nombres de clientes y proveedores: vive fuera del repositorio.
 */
import type { Control } from './controles.ts'
import type { Fuente } from './fuente.ts'
import type { Hallazgo } from './hallazgos.ts'
import { LARGO_MAXIMO_PROVEEDOR, proveedoresLargos } from './proveedores.ts'
import { separarHallazgos, type OpcionesValidacion, type ResultadoValidacion } from './validar.ts'

export interface EntradaInforme {
  nombreArchivo: string
  sha256: string
  fuente: Fuente
  validacion: ResultadoValidacion
  controles: Control[]
  opciones: Pick<OpcionesValidacion, 'rangoDesde' | 'cerrarHasta'>
  correccionesAplicadas: number
  d14Cargado: boolean
}

const EJEMPLOS_POR_CODIGO = 15

const formato = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const entero = new Intl.NumberFormat('en-US')

function agruparPorCodigo(hallazgos: Hallazgo[]): Map<string, Hallazgo[]> {
  const grupos = new Map<string, Hallazgo[]>()
  for (const h of hallazgos) {
    const lista = grupos.get(h.codigo)
    if (lista) lista.push(h)
    else grupos.set(h.codigo, [h])
  }
  return grupos
}

function seccionHallazgos(titulo: string, hallazgos: Hallazgo[]): string[] {
  const lineas = [`## ${titulo} (${hallazgos.length})`, '']
  if (hallazgos.length === 0) return [...lineas, 'Ninguno.', '']
  for (const [codigo, lista] of agruparPorCodigo(hallazgos)) {
    lineas.push(`### ${codigo} · ${lista.length}`, '')
    for (const h of lista.slice(0, EJEMPLOS_POR_CODIGO)) {
      lineas.push(`- ${h.hoja}${h.fila === null ? '' : `:${h.fila}`} · ${h.mensaje}`)
    }
    if (lista.length > EJEMPLOS_POR_CODIGO) lineas.push(`- … y ${lista.length - EJEMPLOS_POR_CODIGO} más (ver el JSON).`)
    lineas.push('')
  }
  return lineas
}

function valorControl(c: Control): string {
  return c.tipo === 'monto' ? formato.format(c.valorFuente) : entero.format(c.valorFuente)
}

/** Informe en markdown legible para quien revisa la migración. */
export function informeMarkdown(entrada: EntradaInforme): string {
  const { fuente, validacion, controles, opciones } = entrada
  const { errores, advertencias } = separarHallazgos(validacion.hallazgos)
  const { casos, conteos } = validacion
  const l: string[] = []

  l.push('# Informe de validación · Migración del histórico (EP-10)', '')
  l.push(`- Archivo: ${entrada.nombreArchivo}`, `- sha256: ${entrada.sha256}`)
  l.push(`- Rango de migración: desde ${opciones.rangoDesde}; cierre hasta ${opciones.cerrarHasta}`)
  l.push(`- Fecha de corte del archivo: ${fuente.fechaCorte ?? '(no encontrada)'}`)
  l.push(`- Correcciones aplicadas: ${entrada.correccionesAplicadas}; decisiones D14 ${entrada.d14Cargado ? 'cargadas' : 'sin cargar'}`)
  l.push(`- **Resultado: ${errores.length === 0 ? 'SIN ERRORES' : `${errores.length} ERROR(ES) BLOQUEANTE(S)`}** · ${advertencias.length} advertencia(s)`, '')

  l.push('## Conteos', '', '| Concepto | N |', '|---|---:|')
  for (const [clave, n] of Object.entries(conteos)) l.push(`| ${clave} | ${entero.format(n)} |`)
  l.push('', 'Filas de relleno ignoradas por hoja (solo fórmulas): ' + Object.entries(fuente.filasIgnoradas).map(([h, n]) => `${h} ${n}`).join(', '), '')
  l.push('Fila de encabezados por hoja: ' + Object.entries(fuente.filaEncabezados).map(([h, n]) => `${h} ${n}`).join(', '), '')

  l.push('## Controles de la fuente', '', '| Clave | Descripción | Valor Excel | Bloqueante |', '|---|---|---:|---|')
  for (const c of controles) l.push(`| ${c.clave} | ${c.descripcion} | ${valorControl(c)} | ${c.bloqueante ? 'sí' : 'no'} |`)
  l.push('')

  l.push('## Casos de negocio (preguntas de GATE 1)', '')
  l.push(
    '### 1. Egresos excluidos por rango',
    `- ${casos.excluidosPorRango.n} egresos por ${formato.format(casos.excluidosPorRango.monto)} (de ellos ${casos.excluidosPorRango.notApproved} «NOT approved»).`,
    `- Por mes: ${Object.entries(casos.excluidosPorRango.porMes).sort().map(([m, n]) => `${m}: ${n}`).join(', ') || '(ninguno)'}`,
    '',
  )
  l.push('### 2. «NOT approved» y valores de «Aprobación (origen)» (solo egresos migrables)')
  l.push(`- «NOT approved» en rango: ${casos.aprobacion.notApprovedEnRango} por ${formato.format(casos.aprobacion.montoNotApproved)} (esperan decisión D14).`)
  for (const [valor, a] of Object.entries(casos.aprobacion.porValorOriginal).sort(([x], [y]) => x.localeCompare(y))) {
    l.push(`- «${valor}»: ${a.n} egresos por ${formato.format(a.monto)}`)
  }
  l.push('')
  l.push('### 3. Filas sin naturaleza')
  const sn = casos.sinNaturaleza
  l.push(`- Total: ${sn.total} (fuera de rango: ${sn.fueraDeRango}; en rango: ${sn.enRango}). Sin fecha o monto: ${sn.sinFechaOMonto}; con fecha y monto: ${sn.conFechaYMonto}.`)
  for (const f of sn.filas) {
    l.push(`- Costos:${f.fila} · ${f.fecha ?? 's/fecha'} · monto ${f.monto === null ? 'vacío' : formato.format(f.monto)} · ${f.categoria ?? '—'} | ${f.subcategoria ?? '—'} · ${f.clase}`)
  }
  l.push('')
  const rm = casos.referenciasMixtas
  l.push('### 5. Facturas con referencias distintas por línea (D33: gana la de mayor subtotal; si empatan, la de menor N° de línea)')
  l.push(`- Facturas con 2 o más referencias distintas: ${rm.facturasConReferenciasDistintas} (${rm.lineasAfectadas} líneas).`)
  l.push(`- Facturas con líneas sin referencia (la heredan): ${rm.facturasConLineasSinReferencia}.`)
  l.push(`- Diferencia de «Facturado por segmento» (referencia elegida − columna Segmento): recurrente ${formato.format(rm.diferenciaFacturadoPorSegmento.recurrente)}, proyecto ${formato.format(rm.diferenciaFacturadoPorSegmento.proyecto)}, a demanda ${formato.format(rm.diferenciaFacturadoPorSegmento.a_demanda)}.`, '')
  const le = casos.lineasEsquema
  l.push('### 6. Líneas que el esquema no acepta tal cual')
  l.push(`- Con decimales o subtotal que no cuadra (se cargan como 1 × subtotal con [QB: …]): ${le.conDecimales} (subtotal ≠ round(cant × precio): ${le.subtotalNoCuadra}).`)
  l.push(`- Descuentos (D30, se cargan con precio negativo): ${le.subtotalNegativo}; con cantidad negativa normalizada a cantidad positiva y precio de signo contrario: ${le.signoNormalizado}; cantidad 0: ${le.cantidadNoPositiva}; incompletas: ${le.incompletas}.`, '')
  l.push(`- Egresos con monto de más de 2 decimales (la base redondea a centavos): ${casos.egresosConDecimales.n}; diferencia de redondeo en el total: ${casos.egresosConDecimales.diferenciaRedondeo}.`, '')
  l.push('### 7. Subcategorías con el mismo nombre en dos o más categorías')
  if (casos.subcategoriasRepetidas.length === 0) l.push('- Ninguna.')
  for (const s of casos.subcategoriasRepetidas) l.push(`- «${s.subcategoria}»: ${s.categorias.join(', ')}`)
  l.push('')
  const cp = casos.proyectos
  l.push('### 8. Proyectos')
  l.push(`- Con fin anterior al inicio (D34, se cargan con las fechas tal cual): ${cp.finAnteriorAInicio}; sin inicio: ${cp.sinInicio} (con respaldo ${cp.sinInicioConRespaldo}, sin respaldo ${cp.sinInicioSinRespaldo}).`, '')
  l.push('### Reglas D29, D31 y D32')
  if (casos.serviciosRemapeados.length === 0) l.push('- D29: ningún servicio remapeado.')
  for (const r of casos.serviciosRemapeados) l.push(`- D29: «${r.original}» se carga como ${r.nuevo} (${r.lineas} línea(s) de factura).`)
  l.push(`- D31: clientes unificados por nombre repetido al normalizar: ${casos.clientesUnificados.length}.`)
  for (const c of casos.clientesUnificados) l.push(`  - «${c.conservado}» absorbe ${c.unificados.map((u) => `«${u}»`).join(', ')}`)
  l.push(`- D32: egresos sin proveedor, cargados como «Sin proveedor»: ${casos.egresosSinProveedor.n} por ${formato.format(casos.egresosSinProveedor.monto)}.`, '')

  l.push(...seccionHallazgos('Errores', errores))
  l.push(...seccionHallazgos('Advertencias', advertencias))

  l.push('## Proveedores que se crearán (HU-06.4)', '')
  const largos = proveedoresLargos(validacion.proveedores)
  l.push(`- Proveedores distintos al normalizar: ${validacion.proveedores.length} (los desactivados al crear: ${validacion.proveedores.filter((p) => !p.activo).length}).`)
  l.push(`- Pares con nombres parecidos que no se fusionan: ${validacion.proveedoresParecidos.length}.`)
  l.push(`- Nombres de más de ${LARGO_MAXIMO_PROVEEDOR} caracteres: ${largos.length}.`)
  for (const [a, b] of validacion.proveedoresParecidos) l.push(`  - «${a}» ~ «${b}»`)
  l.push('')

  l.push('## Clientes con nombres parecidos', '')
  if (validacion.clientesParecidos.length === 0) l.push('Ninguno.')
  for (const [a, b] of validacion.clientesParecidos) l.push(`- «${a}» ~ «${b}»`)
  l.push('')

  l.push('## Muestreo para comparar en pantalla después de cargar (semilla fija)', '')
  const porNumero = new Map(validacion.facturas.map((g) => [g.num, g]))
  l.push('### Facturas')
  for (const num of validacion.muestreo.facturas) {
    const g = porNumero.get(num)!
    const total = g.lineas.reduce((s, x) => s + Math.round((x.subtotal ?? 0) * 100), 0) / 100
    l.push(`- N° ${num} · ${g.fecha ?? 's/fecha'} · ${g.lineas.length} línea(s) · total ${formato.format(total)} · ${g.referencia && g.referencia.tipo !== 'invalida' ? g.referencia.codigo : 'sin referencia'}`)
  }
  l.push('', '### Egresos')
  const porFila = new Map(fuente.egresos.map((e) => [e.fila, e]))
  for (const fila of validacion.muestreo.egresos) {
    const e = porFila.get(fila)!
    l.push(`- Costos:${fila} · ${e.fecha} · ${e.proveedor ?? '(sin proveedor)'} · ${formato.format(e.monto ?? 0)} · ${e.subcategoria ?? '—'}`)
  }
  l.push('')
  return l.join('\n')
}

/** Informe en JSON (completo, sin recorte de hallazgos). */
export function informeJson(entrada: EntradaInforme): string {
  const { errores, advertencias } = separarHallazgos(entrada.validacion.hallazgos)
  return JSON.stringify(
    {
      archivo: entrada.nombreArchivo,
      sha256: entrada.sha256,
      opciones: entrada.opciones,
      conteos: entrada.validacion.conteos,
      filasIgnoradas: entrada.fuente.filasIgnoradas,
      filaEncabezados: entrada.fuente.filaEncabezados,
      fechaCorte: entrada.fuente.fechaCorte,
      resultado: errores.length === 0 ? 'sin_errores' : 'con_errores',
      errores,
      advertencias,
      casos: entrada.validacion.casos,
      controles: entrada.controles,
      muestreo: entrada.validacion.muestreo,
      clientesParecidos: entrada.validacion.clientesParecidos,
      proveedores: { total: entrada.validacion.proveedores.length, largos: proveedoresLargos(entrada.validacion.proveedores).length, parecidos: entrada.validacion.proveedoresParecidos },
    },
    null,
    2,
  )
}
