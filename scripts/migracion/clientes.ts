/*
 * Unificación de clientes del Excel cuyos nombres chocan al normalizar (D31).
 * La base exige `nombre_norm` único: los nombres que solo difieren en mayúsculas, tildes o espacios se cargan como un solo cliente.
 * TypeScript puro.
 */
import type { Cliente, LineaFactura } from './fuente.ts'
import { normalizarBD } from './normalizar.ts'

export interface ClienteResuelto {
  /** Fila del Excel que se carga como cliente. */
  cliente: Cliente
  /** Otras filas con el mismo nombre normalizado: no se cargan como cliente; la primera pasa a alias (D31). */
  unificados: Cliente[]
}

/**
 * Agrupa los clientes por nombre normalizado. En cada grupo se conserva el de más facturas (se cuenta con el nombre exacto
 * que traen las líneas de factura); si empatan, o ninguno tiene, el de fila menor. El resultado sale en orden de fila.
 */
export function resolverClientes(clientes: Cliente[], lineas: LineaFactura[]): ClienteResuelto[] {
  const facturasPorNombre = new Map<string, Set<number>>()
  for (const linea of lineas) {
    if (linea.factura === null || linea.cliente === null) continue
    const facturas = facturasPorNombre.get(linea.cliente)
    if (facturas) facturas.add(linea.factura)
    else facturasPorNombre.set(linea.cliente, new Set([linea.factura]))
  }
  const facturasDe = (c: Cliente): number => (c.nombre === null ? 0 : (facturasPorNombre.get(c.nombre)?.size ?? 0))

  const grupos = new Map<string, Cliente[]>()
  for (const c of clientes) {
    if (c.nombre === null) continue
    const norma = normalizarBD(c.nombre)
    const grupo = grupos.get(norma)
    if (grupo) grupo.push(c)
    else grupos.set(norma, [c])
  }

  const resueltos: ClienteResuelto[] = []
  for (const grupo of grupos.values()) {
    const ordenados = [...grupo].sort((a, b) => facturasDe(b) - facturasDe(a) || a.fila - b.fila)
    const [conservado, ...otros] = ordenados as [Cliente, ...Cliente[]]
    resueltos.push({ cliente: conservado, unificados: otros.sort((a, b) => a.fila - b.fila) })
  }
  return resueltos.sort((a, b) => a.cliente.fila - b.cliente.fila)
}

/** Cuántas filas de Clientes dejan de cargarse como cliente por estar unificadas en otra. */
export function contarUnificados(resueltos: ClienteResuelto[]): number {
  return resueltos.reduce((suma, r) => suma + r.unificados.length, 0)
}
