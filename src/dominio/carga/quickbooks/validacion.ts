/*
 * Validación de la carga de QuickBooks: decide el estado de cada documento (nuevo, sin cambios, con
 * cambios, error o rechazado), arma el resumen (KPI) y avisa de lo que no bloquea: archivo ya cargado y
 * facturas importadas antes que caen en el rango del reporte y no vienen en el archivo.
 * La base de datos es la autoridad: aquí solo se adelanta el aviso al usuario.
 */
import { redondear2 } from '../../dinero'
import { mesDeFecha, nombreMes } from '../../fechas'
import { mesCerrado } from '../../periodos'
import type { Hallazgo } from '../../validacion'
import { resolverClientes, resolverServicios } from './correspondencias'
import { compararDocumento, soloCambiaDescripcion } from './diferencias'
import {
  TEXTO_NADA_QUE_CARGAR,
  textoArchivoYaCargado,
  textoFaltantes,
  textoFaltantesNoCalculados,
} from './textos'
import type {
  ContextoValidacion,
  CorrespondenciaCliente,
  CorrespondenciaServicio,
  DecisionesCarga,
  Diferencia,
  DocumentoExistente,
  DocumentoImportado,
  DocumentoQbo,
  DocumentoValidado,
  EstadoDocumento,
  FaltantesReporte,
  LineaValidada,
  ReporteQbo,
  ResultadoValidacion,
  ResumenValidacion,
  TipoDocumentoSifi,
} from './tipos'

const ETIQUETA_TIPO: Record<TipoDocumentoSifi, string> = { factura: 'una factura', nota_credito: 'una nota de crédito' }

const error = (texto: string): Hallazgo => ({ tipo: 'err', texto })
const advertencia = (texto: string): Hallazgo => ({ tipo: 'warn', texto })
const informacion = (texto: string): Hallazgo => ({ tipo: 'info', texto })

const hayError = (hallazgos: readonly Hallazgo[]): boolean => hallazgos.some((h) => h.tipo === 'err')

const textoMes = (fecha: string): string => nombreMes(mesDeFecha(fecha)) ?? mesDeFecha(fecha)

/** Índices del archivo para detectar números repetidos o usados con los dos tipos. */
interface IndiceArchivo {
  porTipoYNum: Map<string, number>
  tiposPorNum: Map<number, Set<TipoDocumentoSifi>>
}

function indexarArchivo(documentos: readonly DocumentoQbo[]): IndiceArchivo {
  const porTipoYNum = new Map<string, number>()
  const tiposPorNum = new Map<number, Set<TipoDocumentoSifi>>()
  for (const documento of documentos) {
    if (documento.tipo === 'otro' || documento.num === null) continue
    const clave = `${documento.tipo}:${documento.num}`
    porTipoYNum.set(clave, (porTipoYNum.get(clave) ?? 0) + 1)
    const tipos = tiposPorNum.get(documento.num) ?? new Set<TipoDocumentoSifi>()
    tipos.add(documento.tipo)
    tiposPorNum.set(documento.num, tipos)
  }
  return { porTipoYNum, tiposPorNum }
}

function indexarExistentes(existentes: readonly DocumentoExistente[]): Map<number, DocumentoExistente> {
  return new Map(existentes.map((e) => [e.num, e]))
}

interface Entorno {
  contexto: ContextoValidacion
  decisiones: DecisionesCarga
  archivo: IndiceArchivo
  clientes: Map<string, CorrespondenciaCliente>
  servicios: Map<string, CorrespondenciaServicio>
  facturas: Map<number, DocumentoExistente>
  notas: Map<number, DocumentoExistente>
}

/** Errores de número: repetido en el archivo, usado con los dos tipos o existente en SiFi con el otro tipo. */
function hallazgosDeNumero(documento: DocumentoQbo, tipo: TipoDocumentoSifi, entorno: Entorno): Hallazgo[] {
  const num = documento.num
  if (num === null) return []
  const hallazgos: Hallazgo[] = []
  if ((entorno.archivo.porTipoYNum.get(`${tipo}:${num}`) ?? 0) > 1) {
    hallazgos.push(error(`El número ${num} aparece con otro cliente u otra fecha en el archivo`))
  }
  if ((entorno.archivo.tiposPorNum.get(num)?.size ?? 0) > 1) {
    hallazgos.push(error(`El número ${num} aparece como factura y como nota de crédito en el archivo`))
  }
  const otroTipo = tipo === 'factura' ? entorno.notas : entorno.facturas
  if (otroTipo.has(num)) {
    const otro: TipoDocumentoSifi = tipo === 'factura' ? 'nota_credito' : 'factura'
    hallazgos.push(error(`El número ${num} ya existe en SiFi como ${ETIQUETA_TIPO[otro]}`))
  }
  return hallazgos
}

function hallazgosDeCliente(
  documento: DocumentoQbo,
  entorno: Entorno,
): { hallazgos: Hallazgo[]; clienteId: number | null; clienteNombre: string | null } {
  const correspondencia = entorno.clientes.get(documento.clienteQbo)
  const cliente = correspondencia?.cliente ?? null
  if (!correspondencia || !cliente) {
    return {
      hallazgos: [error(`El cliente «${documento.clienteQbo}» no tiene correspondencia en SiFi`)],
      clienteId: null,
      clienteNombre: null,
    }
  }
  const hallazgos: Hallazgo[] = []
  if (correspondencia.advertencia) hallazgos.push(advertencia(correspondencia.advertencia))
  if (cliente.estado !== 'activo') hallazgos.push(error(`El cliente «${cliente.nombre}» está inactivo: actívalo en Clientes`))
  return { hallazgos, clienteId: cliente.id, clienteNombre: cliente.nombre }
}

function validarLineas(documento: DocumentoQbo, entorno: Entorno): { lineas: LineaValidada[]; hallazgos: Hallazgo[] } {
  const hallazgos: Hallazgo[] = []
  const lineas = documento.lineas.map((linea): LineaValidada => {
    const texto = linea.servicioQbo.trim()
    const correspondencia = texto === '' ? undefined : entorno.servicios.get(linea.servicioQbo)
    const servicio = correspondencia?.servicio ?? null
    if (texto === '') {
      hallazgos.push(error(`Línea ${linea.n}: falta el servicio`))
    } else if (correspondencia?.estado === 'inexistente') {
      hallazgos.push(error(`Línea ${linea.n}: el servicio ${texto} no existe`))
    } else if (!servicio) {
      hallazgos.push(error(`Línea ${linea.n}: falta elegir el servicio de SiFi para «${texto}»`))
    } else if (!servicio.activo) {
      hallazgos.push(error(`Línea ${linea.n}: el servicio ${servicio.codigo} está inactivo`))
    }
    return {
      n: linea.n,
      servicioQbo: linea.servicioQbo,
      servicioCodigo: servicio?.codigo ?? null,
      descripcion: linea.descripcion,
      cantidad: linea.cantidad,
      precio: linea.precio,
      monto: linea.monto,
    }
  })
  return { lineas, hallazgos }
}

/** Motivos por los que un documento ya registrado, con cambios, no se puede actualizar. */
function motivosNoActualizable(
  existente: DocumentoExistente,
  fechaNueva: string,
  entorno: Entorno,
): Hallazgo[] {
  const motivos: Hallazgo[] = []
  if (existente.estado === 'anulada') motivos.push(error('Está anulada en SiFi: no se puede actualizar'))
  const { egresos, tickets, excedentes } = existente.vinculos
  if (egresos + tickets + excedentes > 0) {
    motivos.push(
      error(
        `Tiene ${egresos} egresos, ${tickets} tickets y ${excedentes} excedentes vinculados: desvincúlalos y vuelve a importar`,
      ),
    )
  }
  const periodos = entorno.contexto.periodos
  if (mesCerrado(existente.fecha, periodos)) {
    motivos.push(error(`${textoMes(existente.fecha)} (mes de la fecha registrada) está cerrado`))
  }
  if (mesDeFecha(fechaNueva) !== mesDeFecha(existente.fecha) && mesCerrado(fechaNueva, periodos)) {
    motivos.push(error(`${textoMes(fechaNueva)} (mes de la fecha nueva) está cerrado`))
  }
  return motivos
}

function validarDocumento(documento: DocumentoQbo, entorno: Entorno): DocumentoValidado {
  const base = {
    clave: documento.clave,
    tipo: documento.tipo,
    tipoQbo: documento.tipoQbo,
    num: documento.num,
    numTexto: documento.numTexto,
    fecha: documento.fecha,
    clienteQbo: documento.clienteQbo,
    diferencias: [] as Diferencia[],
    soloDescripcion: false,
    actualizable: false,
    confirmado: false,
    existente: null as DocumentoExistente | null,
  }
  const tipo = documento.tipo
  if (tipo === 'otro') {
    return {
      ...base,
      clienteId: null,
      clienteNombre: null,
      lineas: [],
      total: Math.abs(documento.totalQbo),
      estado: 'rechazado',
      hallazgos: [...documento.hallazgos],
    }
  }

  const hallazgos: Hallazgo[] = [...documento.hallazgos, ...hallazgosDeNumero(documento, tipo, entorno)]
  if (documento.fecha !== null && documento.fecha > entorno.contexto.hoy) {
    hallazgos.push(error('La fecha no puede ser futura'))
  }
  const cliente = hallazgosDeCliente(documento, entorno)
  const lineas = validarLineas(documento, entorno)
  hallazgos.push(...cliente.hallazgos, ...lineas.hallazgos)
  const total = redondear2(lineas.lineas.reduce((suma, linea) => suma + linea.monto, 0))
  if (documento.lineas.length > 0 && total <= 0) hallazgos.push(error('El total debe ser mayor que $0'))

  const resultado: DocumentoValidado = {
    ...base,
    clienteId: cliente.clienteId,
    clienteNombre: cliente.clienteNombre,
    lineas: lineas.lineas,
    total: documento.lineas.length > 0 ? total : Math.abs(documento.totalQbo),
    estado: 'error',
    hallazgos,
  }
  if (hayError(hallazgos) || documento.fecha === null || cliente.clienteId === null || cliente.clienteNombre === null) {
    return resultado
  }

  const existente = (tipo === 'factura' ? entorno.facturas : entorno.notas).get(documento.num ?? 0) ?? null
  if (!existente) {
    if (mesCerrado(documento.fecha, entorno.contexto.periodos)) {
      hallazgos.push(error(`${textoMes(documento.fecha)} está cerrado`))
      return resultado
    }
    return { ...resultado, estado: 'nuevo' }
  }

  const diferencias = compararDocumento(existente, {
    fecha: documento.fecha,
    clienteId: cliente.clienteId,
    clienteNombre: cliente.clienteNombre,
    lineas: lineas.lineas.map((linea) => ({
      servicio_codigo: linea.servicioCodigo ?? '',
      descripcion: linea.descripcion,
      cantidad: linea.cantidad,
      precio: linea.precio,
    })),
  })
  if (diferencias.length === 0) {
    return { ...resultado, estado: 'sin_cambios', existente, hallazgos: [...hallazgos, informacion('Sin cambios: se omite')] }
  }

  const motivos = motivosNoActualizable(existente, documento.fecha, entorno)
  const conDiferencias = { ...resultado, existente, diferencias, soloDescripcion: soloCambiaDescripcion(diferencias) }
  if (motivos.length > 0) return { ...conDiferencias, hallazgos: [...hallazgos, ...motivos] }
  const confirmado = entorno.decisiones.actualizar.has(documento.clave)
  return {
    ...conDiferencias,
    estado: 'con_cambios',
    actualizable: true,
    confirmado,
    hallazgos: [...hallazgos, informacion('Ya existe en SiFi con cambios: confírmalo para actualizarlo')],
  }
}

/** ¿Se envía este documento a contabilizar? Nuevo, o con cambios confirmados. */
export function seContabiliza(documento: DocumentoValidado): boolean {
  return documento.estado === 'nuevo' || (documento.estado === 'con_cambios' && documento.confirmado)
}

function resumir(documentos: readonly DocumentoValidado[]): ResumenValidacion {
  const contar = (estado: EstadoDocumento): number => documentos.filter((d) => d.estado === estado).length
  const aEnviar = documentos.filter(seContabiliza)
  const facturas = aEnviar.filter((d) => d.tipo === 'factura')
  const notas = aEnviar.filter((d) => d.tipo === 'nota_credito')
  const suma = (lista: readonly DocumentoValidado[]): number => redondear2(lista.reduce((s, d) => s + d.total, 0))
  const conCambios = contar('con_cambios')
  const conCambiosConfirmados = documentos.filter((d) => d.estado === 'con_cambios' && d.confirmado).length
  const montoFacturas = suma(facturas)
  const montoNotas = suma(notas)
  return {
    documentos: documentos.length,
    nuevos: contar('nuevo'),
    sinCambios: contar('sin_cambios'),
    conCambios,
    conCambiosConfirmados,
    conCambiosSinConfirmar: conCambios - conCambiosConfirmados,
    conError: contar('error'),
    rechazados: contar('rechazado'),
    contabilizables: aEnviar.length,
    facturasContabilizables: facturas.length,
    notasContabilizables: notas.length,
    montoFacturas,
    montoNotas,
    montoNeto: redondear2(montoFacturas - montoNotas),
    hayAlgoQueContabilizar: aEnviar.length > 0,
    mensajeSinNada: aEnviar.length > 0 ? null : TEXTO_NADA_QUE_CARGAR,
  }
}

/** Importadas de QuickBooks dentro del rango del reporte que no vienen en el archivo. */
function buscarFaltantes(
  documentos: readonly DocumentoQbo[],
  contexto: ContextoValidacion,
  reporte: Pick<ReporteQbo, 'rango' | 'motivoSinRango'>,
): FaltantesReporte {
  const { rango } = reporte
  if (rango === null) {
    return {
      calculado: false,
      motivo: reporte.motivoSinRango ?? 'No se pudo interpretar el rango del reporte.',
      rango: null,
      documentos: [],
    }
  }
  const enArchivo = new Set(
    documentos.filter((d) => d.tipo !== 'otro' && d.num !== null).map((d) => `${d.tipo}:${d.num}`),
  )
  const faltantes: DocumentoImportado[] = contexto.importados
    .filter((d) => d.fecha >= rango.desde && d.fecha <= rango.hasta && !enArchivo.has(`${d.tipo}:${d.num}`))
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.tipo.localeCompare(b.tipo) || a.num - b.num)
  return { calculado: true, motivo: null, rango, documentos: faltantes }
}

function avisosDelArchivo(contexto: ContextoValidacion, faltantes: FaltantesReporte): Hallazgo[] {
  const avisos: Hallazgo[] = []
  if (contexto.lotesConHash.length > 0) {
    avisos.push(advertencia(textoArchivoYaCargado(contexto.lotesConHash.map((lote) => lote.codigo))))
  }
  if (!faltantes.calculado) {
    avisos.push(informacion(textoFaltantesNoCalculados(faltantes.motivo ?? '')))
  } else if (faltantes.documentos.length > 0) {
    avisos.push(advertencia(textoFaltantes(faltantes.documentos)))
  }
  return avisos
}

/**
 * Valida los documentos del archivo contra el contexto de SiFi y las decisiones del usuario
 * (correspondencias elegidas, actualizaciones confirmadas y referencias). Pura: se recalcula al cambiar las decisiones.
 */
export function validarCarga(
  documentos: readonly DocumentoQbo[],
  contexto: ContextoValidacion,
  decisiones: DecisionesCarga,
  reporte: Pick<ReporteQbo, 'rango' | 'motivoSinRango'>,
): ResultadoValidacion {
  const soportados = documentos.filter((d) => d.tipo !== 'otro')
  const nombresClientes = [...new Set(soportados.map((d) => d.clienteQbo))]
  const productos = [
    ...new Set(soportados.flatMap((d) => d.lineas.map((l) => l.servicioQbo)).filter((p) => p.trim() !== '')),
  ]
  const clientes = resolverClientes(nombresClientes, contexto.clientes, decisiones.clientes)
  const servicios = resolverServicios(productos, contexto.servicios, contexto.aliasServicios, decisiones.servicios)

  const entorno: Entorno = {
    contexto,
    decisiones,
    archivo: indexarArchivo(documentos),
    clientes: new Map(clientes.map((c) => [c.nombreQbo, c])),
    servicios: new Map(servicios.map((s) => [s.productoQbo, s])),
    facturas: indexarExistentes(contexto.facturasExistentes),
    notas: indexarExistentes(contexto.notasExistentes),
  }
  const validados = documentos.map((documento) => validarDocumento(documento, entorno))
  const faltantes = buscarFaltantes(documentos, contexto, reporte)
  return {
    documentos: validados,
    resumen: resumir(validados),
    clientes,
    servicios,
    faltantes,
    avisosArchivo: avisosDelArchivo(contexto, faltantes),
  }
}

/** Texto del botón «Contabilizar N documentos (X sin cambios, Y rechazados)». */
export function textoBotonContabilizar(resumen: ResumenValidacion): string {
  const rechazados = resumen.conError + resumen.rechazados
  const partes = [
    resumen.sinCambios > 0 ? `${resumen.sinCambios} sin cambios` : null,
    resumen.conCambiosSinConfirmar > 0 ? `${resumen.conCambiosSinConfirmar} sin confirmar` : null,
    rechazados > 0 ? `${rechazados} rechazados` : null,
  ].filter((parte): parte is string => parte !== null)
  const detalle = partes.length > 0 ? ` (${partes.join(', ')})` : ''
  return `Contabilizar ${resumen.contabilizables} documentos${detalle}`
}
