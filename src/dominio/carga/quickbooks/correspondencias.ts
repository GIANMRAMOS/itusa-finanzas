/*
 * Correspondencias de clientes y servicios de QuickBooks con los de SiFi: automáticas (por nombre, alias
 * o código), elegidas por el usuario o pendientes, con sugerencias.
 */
import { normalizar, normalizarComoBd, sonParecidos } from '../../texto'
import { REGEX_CODIGO } from '../../servicio'
import type {
  AliasServicioCarga,
  ClienteCarga,
  CorrespondenciaCliente,
  CorrespondenciaServicio,
  ServicioCarga,
} from './tipos'

const MARCA_CODIGO_QBO = /Código en QuickBooks:\s*([^\n;]+)/gi

/** Nombres y alias del cliente, normalizados como la base. */
function nombresNormalizados(cliente: ClienteCarga): string[] {
  return [cliente.nombre, ...cliente.alias].map((texto) => normalizarComoBd(texto))
}

/** El cliente al que se factura: el destino si está unificado en otro (con su advertencia), o él mismo. */
function clienteEfectivo(
  cliente: ClienteCarga,
  clientes: readonly ClienteCarga[],
): { cliente: ClienteCarga; advertencia: string | null } {
  if (cliente.unificadoEn === null) return { cliente, advertencia: null }
  const destino = clientes.find((c) => c.id === cliente.unificadoEn)
  if (!destino) return { cliente, advertencia: null }
  return {
    cliente: destino,
    advertencia: `«${cliente.nombre}» fue unificado en «${destino.nombre}»: se factura al cliente destino.`,
  }
}

function sugerirClientes(nombreQbo: string, clientes: readonly ClienteCarga[]): ClienteCarga[] {
  const sinSignos = normalizar(nombreQbo)
  const candidatos = clientes.filter((c) => c.unificadoEn === null)
  const exactos = candidatos.filter((c) => [c.nombre, ...c.alias].some((texto) => normalizar(texto) === sinSignos))
  const parecidos = candidatos.filter(
    (c) => !exactos.includes(c) && [c.nombre, ...c.alias].some((texto) => sonParecidos(nombreQbo, texto)),
  )
  return [...exactos, ...parecidos]
}

/**
 * Resuelve los clientes de QuickBooks. Automático: el nombre normalizado coincide con el nombre o un alias
 * de un cliente de SiFi. Si no, el usuario lo elige (`elegidos`: nombre en QuickBooks → id del cliente).
 */
export function resolverClientes(
  nombresQbo: readonly string[],
  clientes: readonly ClienteCarga[],
  elegidos: Readonly<Record<string, number>>,
): CorrespondenciaCliente[] {
  return nombresQbo.map((nombreQbo): CorrespondenciaCliente => {
    const normalizado = normalizarComoBd(nombreQbo)
    const porNombre = clientes.find((c) => normalizarComoBd(c.nombre) === normalizado)
    const porAlias = porNombre ? undefined : clientes.find((c) => nombresNormalizados(c).includes(normalizado))
    const automatico = porNombre ?? porAlias
    if (automatico) {
      const { cliente, advertencia } = clienteEfectivo(automatico, clientes)
      return { nombreQbo, estado: 'automatica', cliente, via: porNombre ? 'nombre' : 'alias', advertencia, sugerencias: [] }
    }
    const idElegido = elegidos[nombreQbo]
    const elegido = idElegido === undefined ? undefined : clientes.find((c) => c.id === idElegido)
    if (elegido) {
      const { cliente, advertencia } = clienteEfectivo(elegido, clientes)
      return { nombreQbo, estado: 'elegida', cliente, via: 'elegido', advertencia, sugerencias: [] }
    }
    return {
      nombreQbo,
      estado: 'pendiente',
      cliente: null,
      via: null,
      advertencia: null,
      sugerencias: sugerirClientes(nombreQbo, clientes),
    }
  })
}

/** Textos «Código en QuickBooks: <texto>» de las notas de un servicio, normalizados. */
function codigosQboDeNotas(notas: string | null): string[] {
  if (!notas) return []
  return Array.from(notas.matchAll(MARCA_CODIGO_QBO), (m) => normalizarComoBd(m[1] ?? ''))
}

/**
 * Resuelve los Product/Service de QuickBooks. Automático: el texto es un código de SiFi o un alias.
 * Un texto con formato de código de SiFi que no existe queda `inexistente` (error de la línea).
 * Si no, el usuario elige el servicio (`elegidos`: texto de QuickBooks → código), con sugerencias por
 * las notas «Código en QuickBooks: <texto>».
 */
export function resolverServicios(
  productosQbo: readonly string[],
  servicios: readonly ServicioCarga[],
  aliasServicios: readonly AliasServicioCarga[],
  elegidos: Readonly<Record<string, string>>,
): CorrespondenciaServicio[] {
  return productosQbo.map((productoQbo): CorrespondenciaServicio => {
    const texto = productoQbo.trim()
    const normalizado = normalizarComoBd(texto)
    const porCodigo = servicios.find((s) => s.codigo === texto.toUpperCase())
    if (porCodigo) return { productoQbo, estado: 'automatica', servicio: porCodigo, via: 'codigo', sugeridos: [] }
    const alias = aliasServicios.find((a) => normalizarComoBd(a.alias) === normalizado)
    const porAlias = alias ? servicios.find((s) => s.codigo === alias.servicioCodigo) : undefined
    if (porAlias) return { productoQbo, estado: 'automatica', servicio: porAlias, via: 'alias', sugeridos: [] }
    const codigoElegido = elegidos[productoQbo]
    const elegido = codigoElegido === undefined ? undefined : servicios.find((s) => s.codigo === codigoElegido)
    if (elegido) return { productoQbo, estado: 'elegida', servicio: elegido, via: 'elegido', sugeridos: [] }
    if (REGEX_CODIGO.test(texto.toUpperCase())) {
      return { productoQbo, estado: 'inexistente', servicio: null, via: null, sugeridos: [] }
    }
    return {
      productoQbo,
      estado: 'pendiente',
      servicio: null,
      via: null,
      sugeridos: servicios.filter((s) => codigosQboDeNotas(s.notas).includes(normalizado)),
    }
  })
}
