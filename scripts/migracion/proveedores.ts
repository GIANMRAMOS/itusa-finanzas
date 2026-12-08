/*
 * Proveedores del histórico (HU-06.4, D35 y D36): un proveedor por cada nombre normalizado distinto de los egresos migrables.
 * TypeScript puro: lo usan `validar` (advertencias) y `transformar` (registros de destino).
 */
import { normalizarBD, sonParecidos } from './normalizar.ts'

/** Proveedor que se crea en el maestro. El código `PRV-####` lo asigna la base. */
export interface ProveedorDestino {
  nombre: string
  /** «Sin proveedor» (D32) se crea desactivado: no aparece en la búsqueda y sus egresos lo siguen mostrando. */
  activo: boolean
}

/** Largo máximo del nombre en el maestro; los migrados lo pueden superar (la base lo admite solo con `migrado`). */
export const LARGO_MAXIMO_PROVEEDOR = 100

/**
 * Agrupa los nombres por nombre normalizado (igual que `interno.normalizar`).
 * Gana la grafía del primero en el orden recibido (el de carga), y el resultado sale ordenado por nombre normalizado,
 * para que los códigos `PRV-####` sean reproducibles.
 */
export function agruparProveedores(nombresEnOrdenDeCarga: readonly string[], nombreSinProveedor: string): ProveedorDestino[] {
  const grafiaPorNorma = new Map<string, string>()
  for (const nombre of nombresEnOrdenDeCarga) {
    const norma = normalizarBD(nombre)
    if (!grafiaPorNorma.has(norma)) grafiaPorNorma.set(norma, nombre.trim())
  }
  const normaSinProveedor = normalizarBD(nombreSinProveedor)
  return [...grafiaPorNorma.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([norma, nombre]) => ({ nombre, activo: norma !== normaSinProveedor }))
}

/** Nombres de más de 100 caracteres (se cargan tal cual, con `migrado`). */
export function proveedoresLargos(proveedores: readonly ProveedorDestino[]): ProveedorDestino[] {
  return proveedores.filter((p) => p.nombre.length > LARGO_MAXIMO_PROVEEDOR)
}

/** Pares de proveedores distintos que `sonParecidos` considera iguales (por ejemplo «CDW, Inc» y «CDW Inc»): no se fusionan. */
export function proveedoresParecidos(proveedores: readonly ProveedorDestino[]): [string, string][] {
  const pares: [string, string][] = []
  for (let i = 0; i < proveedores.length; i++) {
    for (let j = i + 1; j < proveedores.length; j++) {
      if (sonParecidos(proveedores[i]!.nombre, proveedores[j]!.nombre)) pares.push([proveedores[i]!.nombre, proveedores[j]!.nombre])
    }
  }
  return pares
}
