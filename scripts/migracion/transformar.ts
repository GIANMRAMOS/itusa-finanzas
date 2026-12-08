/*
 * Transformación: del Excel ya validado a los registros que se cargan en la base.
 * Aplica los mapeos, las decisiones D14 y las reglas D29 a D34. TypeScript puro: no escribe SQL ni toca el disco.
 */
import { calcularControles, type Control } from './controles.ts'
import type { FilaD14, ResultadoD14 } from './decisiones.ts'
import type { Fuente, LineaFactura } from './fuente.ts'
import { CODIGO_D14_PENDIENTE, separarHallazgos, clavePar, inicioDeRespaldoPorProyecto, PROVEEDOR_POR_DEFECTO, type ResultadoValidacion } from './validar.ts'
import {
  interpretarReferencia,
  mapearAprobacion,
  mapearCargasPct,
  mapearEstadoProyecto,
  mapearGrupo,
  mapearNaturaleza,
  mapearTipoCliente,
  mapearTipoTecnico,
  notaServicioRemapeado,
  remapearCodigoServicio,
  resolverLinea,
  type EstadoProyecto,
  type Grupo,
  type Naturaleza,
  type TipoCliente,
  type TipoTecnico,
} from './mapeos.ts'
import { aCentavos, normalizarBD } from './normalizar.ts'
import { agruparProveedores, type ProveedorDestino } from './proveedores.ts'

export interface ServicioDestino {
  codigo: string
  nombre: string
  unidad: string
  precioRef: number | null
  notas: string | null
}

export interface CategoriaDestino {
  categoria: string
  /** Nombre con que se carga: la subcategoría, o «Subcategoría (Categoría)» si el nombre se repite en otra categoría. */
  subcategoria: string
  naturaleza: Naturaleza
  grupo: Grupo | null
}

export interface ClienteDestino {
  nombre: string
  tipo: TipoCliente | null
  industria: string | null
  contacto: string | null
  notas: string | null
  /** Nombre del cliente unificado en este (D31), que se carga como alias. */
  alias: string | null
}

export interface TecnicoDestino {
  nombre: string
  puesto: string | null
  tipo: TipoTecnico
  pago: number
  cargasPct: number
  otros: number
  horasProductivas: number | null
  notas: string | null
}

export interface ContratoDestino {
  id: number
  cliente: string
  servicio: string
  inicio: string
  fin: string | null
  fee: number
  horasIncluidas: number | null
  tarifaExtra: number | null
  notas: string | null
}

export interface ProyectoDestino {
  id: number
  cliente: string
  nombre: string
  inicio: string
  /** Se carga tal cual, aunque sea anterior al inicio (D34). */
  fin: string | null
  ventaPresup: number | null
  costoPresup: number | null
  estado: EstadoProyecto
}

export interface LineaDestino {
  n: number
  servicio: string
  descripcion: string
  cantidad: number
  precio: number
}

export interface FacturaDestino {
  num: number
  fecha: string
  cliente: string
  contratoId: number | null
  proyectoId: number | null
  desde: string | null
  hasta: string | null
  lineas: LineaDestino[]
}

export interface EgresoDestino {
  /** Posición (desde 1) en el orden de carga: fecha y fila del Excel. */
  pos: number
  fila: number
  fecha: string
  proveedor: string
  descripcion: string | null
  monto: number
  devolucion: boolean
  subcategoria: string
  /** Vínculo con una línea de factura (N° de factura y N° de línea). */
  facturaNum: number | null
  facturaLinea: number | null
  cliente: string | null
  contratoId: number | null
  proyectoId: number | null
  estado: 'aprobado' | 'rechazado'
  motivoRechazo: string | null
  metodoPago: string | null
  qboRef: string | null
  qboClase: string | null
  qboAprobacion: string | null
  clienteOrigen: string | null
  observacion: string | null
  /** Valores congelados al cerrar el mes; nulos si el mes queda abierto. */
  naturalezaCierre: Naturaleza | null
  grupoCierre: Grupo | null
}

export interface DecisionDestino {
  /** Posición del egreso en el orden de carga. */
  pos: number
  fila: number
  decision: FilaD14['decision']
  motivo: string | null
  decididoPor: string | null
}

export interface Destino {
  servicios: ServicioDestino[]
  categorias: CategoriaDestino[]
  clientes: ClienteDestino[]
  tecnicos: TecnicoDestino[]
  contratos: ContratoDestino[]
  proyectos: ProyectoDestino[]
  facturas: FacturaDestino[]
  egresos: EgresoDestino[]
  /** Proveedores que se crean (HU-06.4): uno por nombre normalizado, ordenados por él; `EgresoDestino` se enlaza por el nombre en SQL. */
  proveedores: ProveedorDestino[]
  decisionesD14: DecisionDestino[]
  /** Meses que se cierran, `AAAA-MM-01`, en orden ascendente. */
  mesesACerrar: string[]
  controles: Control[]
  meta: { nombreArchivo: string; sha256: string; rangoDesde: string; cerrarHasta: string }
}

export interface EntradaTransformar {
  fuente: Fuente
  validacion: ResultadoValidacion
  decisiones: ResultadoD14
  opciones: { rangoDesde: string; cerrarHasta: string }
  nombreArchivo: string
  sha256: string
}

/** Meses `AAAA-MM-01` entre dos `AAAA-MM`, ambos incluidos. */
export function mesesEntre(desde: string, hasta: string): string[] {
  const meses: string[] = []
  let [anio, mes] = desde.split('-').map(Number) as [number, number]
  const [anioFin, mesFin] = hasta.split('-').map(Number) as [number, number]
  while (anio < anioFin || (anio === anioFin && mes <= mesFin)) {
    meses.push(`${anio}-${String(mes).padStart(2, '0')}-01`)
    mes++
    if (mes > 12) {
      mes = 1
      anio++
    }
  }
  return meses
}

function dinero(valor: number | null): number | null {
  return valor === null ? null : aCentavos(valor) / 100
}

/** Clientes de destino (D31): un registro por nombre normalizado; `nombrePorNorma` resuelve toda referencia al que queda. */
function construirClientes(validacion: ResultadoValidacion): { clientes: ClienteDestino[]; nombrePorNorma: Map<string, string> } {
  const nombrePorNorma = new Map<string, string>()
  const clientes: ClienteDestino[] = validacion.clientesResueltos.map(({ cliente, unificados }) => {
    nombrePorNorma.set(normalizarBD(cliente.nombre), cliente.nombre!)
    return {
      nombre: cliente.nombre!,
      tipo: mapearTipoCliente(cliente.tipo),
      industria: cliente.industria,
      contacto: cliente.contacto,
      notas: cliente.notas,
      alias: unificados[0]?.nombre ?? null,
    }
  })
  return { clientes, nombrePorNorma }
}

/** Categorías de destino: se renombran solo las subcategorías repetidas en otra categoría («Subcategoría (Categoría)»). */
function construirCategorias(fuente: Fuente): { categorias: CategoriaDestino[]; categoriaPorPar: Map<string, CategoriaDestino> } {
  const categoriasPorSubcategoria = new Map<string, Set<string>>()
  for (const c of fuente.categorias) {
    const clave = normalizarBD(c.subcategoria)
    const categorias = categoriasPorSubcategoria.get(clave) ?? new Set<string>()
    categorias.add(normalizarBD(c.categoria))
    categoriasPorSubcategoria.set(clave, categorias)
  }
  const categoriaPorPar = new Map<string, CategoriaDestino>()
  const categorias: CategoriaDestino[] = []
  for (const c of fuente.categorias) {
    const repetida = (categoriasPorSubcategoria.get(normalizarBD(c.subcategoria))?.size ?? 0) > 1
    const destino: CategoriaDestino = {
      categoria: c.categoria!,
      subcategoria: repetida ? `${c.subcategoria} (${c.categoria})` : c.subcategoria!,
      naturaleza: mapearNaturaleza(c.naturaleza)!,
      grupo: mapearGrupo(c.grupo),
    }
    categoriaPorPar.set(clavePar(c.categoria, c.subcategoria), destino)
    categorias.push(destino)
  }
  return { categorias, categoriaPorPar }
}

/** Maestros que carga el modo «solo maestros»: no depende de las decisiones D14. */
export interface DestinoMaestros {
  clientes: ClienteDestino[]
  categorias: CategoriaDestino[]
  proveedores: ProveedorDestino[]
  meta: { nombreArchivo: string; sha256: string }
}

/** Arma solo los maestros. Falla si la validación tiene errores distintos del pendiente D14 (no se carga a medias). */
export function transformarMaestros(entrada: { fuente: Fuente; validacion: ResultadoValidacion; nombreArchivo: string; sha256: string }): DestinoMaestros {
  const { fuente, validacion } = entrada
  const { errores } = separarHallazgos(validacion.hallazgos)
  const bloqueantes = errores.filter((h) => h.codigo !== CODIGO_D14_PENDIENTE)
  if (bloqueantes.length > 0) throw new Error(`No se puede transformar: la validación tiene ${bloqueantes.length} error(es).`)
  return {
    clientes: construirClientes(validacion).clientes,
    categorias: construirCategorias(fuente).categorias,
    proveedores: validacion.proveedores,
    meta: { nombreArchivo: entrada.nombreArchivo, sha256: entrada.sha256 },
  }
}

/** Arma los registros de destino. Falla si la validación tiene errores: el generador no carga a medias. */
export function transformar(entrada: EntradaTransformar): Destino {
  const { fuente, validacion, decisiones, opciones } = entrada
  const { errores } = separarHallazgos([...validacion.hallazgos, ...decisiones.hallazgos])
  if (errores.length > 0) throw new Error(`No se puede transformar: la validación tiene ${errores.length} error(es).`)

  // ----- Clientes (D31): un registro por nombre normalizado; toda referencia apunta al que queda -----
  const { clientes, nombrePorNorma } = construirClientes(validacion)
  const nombreCliente = (texto: string | null): string | null => (texto === null ? null : (nombrePorNorma.get(normalizarBD(texto)) ?? null))

  // ----- Servicios (D29) -----
  const servicios: ServicioDestino[] = fuente.servicios.map((s) => {
    const codigo = remapearCodigoServicio(s.codigo!)
    return {
      codigo,
      nombre: s.nombre!,
      unidad: s.unidad!,
      precioRef: dinero(s.precioRef),
      notas: codigo === s.codigo ? s.notas : notaServicioRemapeado(s.codigo!),
    }
  })

  // ----- Categorías de gasto: se renombran solo las subcategorías repetidas en otra categoría -----
  const { categorias, categoriaPorPar } = construirCategorias(fuente)

  // ----- Técnicos -----
  const tecnicos: TecnicoDestino[] = fuente.tecnicos.map((t) => ({
    nombre: t.nombre!,
    puesto: t.rol,
    tipo: mapearTipoTecnico(t.rol),
    pago: dinero(t.pago) ?? 0,
    cargasPct: mapearCargasPct(t.cargasPct),
    otros: dinero(t.otros) ?? 0,
    horasProductivas: t.horasProductivas !== null && t.horasProductivas > 0 ? t.horasProductivas : null,
    notas: t.notas,
  }))

  // ----- Contratos y proyectos -----
  const clientePorContrato = new Map<number, string>()
  const contratos: ContratoDestino[] = fuente.contratos.map((c) => {
    const ref = interpretarReferencia(c.id!)
    const cliente = nombreCliente(c.cliente)!
    clientePorContrato.set(ref.tipo === 'invalida' ? 0 : ref.id, cliente)
    return {
      id: ref.tipo === 'invalida' ? 0 : ref.id,
      cliente,
      servicio: remapearCodigoServicio(c.servicio!),
      inicio: c.inicio!,
      fin: c.fin,
      fee: dinero(c.fee)!,
      horasIncluidas: c.horas !== null && c.horas > 0 ? c.horas : null,
      tarifaExtra: c.tarifaExtra !== null && c.tarifaExtra > 0 ? c.tarifaExtra : null,
      notas: c.notas,
    }
  })
  const respaldoInicio = inicioDeRespaldoPorProyecto(validacion.facturas, fuente.egresos, validacion.clasificacionEgresos)
  const clientePorProyecto = new Map<number, string>()
  const proyectos: ProyectoDestino[] = fuente.proyectos.map((p) => {
    const ref = interpretarReferencia(p.id!)
    const id = ref.tipo === 'invalida' ? 0 : ref.id
    const cliente = nombreCliente(p.cliente)!
    clientePorProyecto.set(id, cliente)
    return {
      id,
      cliente,
      nombre: p.nombre!,
      inicio: p.inicio ?? respaldoInicio.get(`PRY-${id + 1000}`)!,
      fin: p.fin,
      ventaPresup: dinero(p.ventaPresup),
      costoPresup: dinero(p.costoPresup),
      estado: mapearEstadoProyecto(p.estado) ?? 'en_curso',
    }
  })

  // ----- Facturas (la referencia de la factura la eligió la validación: D33) -----
  const facturas: FacturaDestino[] = validacion.facturas.map((g) => {
    const lineas = [...g.lineas].sort((a, b) => a.linea! - b.linea!)
    const fechasInicio = lineas.map((l) => l.inicioServicio).filter((f): f is string => f !== null)
    const fechasFin = lineas.map((l) => l.finServicio).filter((f): f is string => f !== null)
    const todas = [...fechasInicio, ...fechasFin].sort()
    let desde = (fechasInicio.length > 0 ? fechasInicio : todas).reduce<string | null>((m, f) => (m === null || f < m ? f : m), null)
    let hasta = (fechasFin.length > 0 ? fechasFin : todas).reduce<string | null>((m, f) => (m === null || f > m ? f : m), null)
    if (desde !== null && hasta !== null && hasta < desde) {
      desde = todas[0]!
      hasta = todas[todas.length - 1]!
    }
    return {
      num: g.num,
      fecha: g.fecha!,
      cliente: nombreCliente(g.lineas[0]!.cliente)!,
      contratoId: g.referencia?.tipo === 'contrato' ? g.referencia.id : null,
      proyectoId: g.referencia?.tipo === 'proyecto' ? g.referencia.id : null,
      desde,
      hasta,
      lineas: lineas.map((l) => {
        const resuelta = resolverLinea(l.cantidad!, l.precio!, l.subtotal!)!
        return {
          n: l.linea!,
          servicio: remapearCodigoServicio(l.servicio!),
          descripcion: [l.descripcion ?? '', resuelta.descripcionExtra].filter((t) => t !== null && t !== '').join(' '),
          cantidad: resuelta.cantidad,
          precio: resuelta.precio,
        }
      }),
    }
  })

  // ----- Egresos: orden estable por fecha y fila, para que los códigos E-00001… sean reproducibles -----
  const lineaPorId = new Map<string, LineaFactura>()
  for (const l of fuente.lineas) {
    if (l.factura === null || l.linea === null) continue
    const huella = `${l.factura}-${l.linea}`
    lineaPorId.set(l.idLinea ?? huella, l)
    lineaPorId.set(huella, l)
  }
  const migrables = fuente.egresos
    .filter((e) => validacion.clasificacionEgresos.get(e.fila) === 'migrable')
    .sort((a, b) => (a.fecha! < b.fecha! ? -1 : a.fecha! > b.fecha! ? 1 : a.fila - b.fila))

  const posPorFila = new Map<number, number>()
  const egresos: EgresoDestino[] = migrables.map((e, indice) => {
    const pos = indice + 1
    posPorFila.set(e.fila, pos)
    const categoria = categoriaPorPar.get(clavePar(e.categoria, e.subcategoria))!
    const aprobacion = mapearAprobacion(e.qboAprobacion)
    const decision = aprobacion.clase === 'd14' ? decisiones.decisiones.get(e.fila) : undefined
    const rechazado = decision?.decision === 'rechazado'
    const monto = aCentavos(e.monto!) / 100
    const cerrado = e.fecha!.slice(0, 7) <= opciones.cerrarHasta

    let facturaNum: number | null = null
    let facturaLinea: number | null = null
    let cliente: string | null = null
    let contratoId: number | null = null
    let proyectoId: number | null = null
    let clienteOrigen = e.clienteOrigen
    if (e.idLineaFactura !== null) {
      // El vínculo con la línea manda: el egreso no guarda cliente propio (el nombre distinto queda en cliente_origen).
      const linea = lineaPorId.get(e.idLineaFactura)!
      facturaNum = linea.factura
      facturaLinea = linea.linea
      if (clienteOrigen === null && e.cliente !== null && normalizarBD(e.cliente) !== normalizarBD(linea.cliente)) clienteOrigen = e.cliente
    } else {
      cliente = nombreCliente(e.cliente)
      if (e.referencia !== null) {
        const ref = interpretarReferencia(e.referencia)
        if (ref.tipo === 'contrato') {
          contratoId = ref.id
          cliente ??= clientePorContrato.get(ref.id) ?? null
        } else if (ref.tipo === 'proyecto') {
          proyectoId = ref.id
          cliente ??= clientePorProyecto.get(ref.id) ?? null
        }
      }
    }
    return {
      pos,
      fila: e.fila,
      fecha: e.fecha!,
      proveedor: e.proveedor ?? PROVEEDOR_POR_DEFECTO,
      descripcion: e.descripcion,
      monto,
      devolucion: monto < 0,
      subcategoria: categoria.subcategoria,
      facturaNum,
      facturaLinea,
      cliente,
      contratoId,
      proyectoId,
      estado: rechazado ? 'rechazado' : 'aprobado',
      motivoRechazo: rechazado ? decision!.motivo : null,
      metodoPago: e.metodoPago,
      qboRef: e.qboRef,
      qboClase: e.qboClase,
      qboAprobacion: aprobacion.original === '' ? null : aprobacion.original,
      clienteOrigen,
      observacion: e.observacion,
      naturalezaCierre: cerrado ? categoria.naturaleza : null,
      grupoCierre: cerrado ? categoria.grupo : null,
    }
  })

  const decisionesD14: DecisionDestino[] = validacion.notApprovedEnRango
    .map((e) => {
      const d = decisiones.decisiones.get(e.fila)!
      return { pos: posPorFila.get(e.fila)!, fila: e.fila, decision: d.decision, motivo: d.motivo, decididoPor: d.decididoPor }
    })
    .sort((a, b) => a.pos - b.pos)

  const controles = calcularControles(fuente, validacion, { ...opciones, decisionesD14: decisiones, sha256: entrada.sha256 })

  return {
    servicios,
    categorias,
    clientes,
    tecnicos,
    contratos,
    proyectos,
    facturas,
    egresos,
    proveedores: agruparProveedores(egresos.map((e) => e.proveedor), PROVEEDOR_POR_DEFECTO),
    decisionesD14,
    mesesACerrar: mesesEntre(opciones.rangoDesde.slice(0, 7), opciones.cerrarHasta),
    controles,
    meta: { nombreArchivo: entrada.nombreArchivo, sha256: entrada.sha256, ...opciones },
  }
}
