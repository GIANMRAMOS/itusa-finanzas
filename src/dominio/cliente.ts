/*
 * Reglas de clientes: validación en vivo del formulario, detección de parecidos,
 * alias y filtros del listado. Los parecidos son advertencias (viven solo aquí);
 * la unicidad exacta la garantiza además la BD.
 */
import { contarLetras, normalizar, sonParecidos } from './texto'
import type { Hallazgo } from './validacion'

export interface FormCliente {
  nombre: string
  tipo: string
  estado: string
  industria: string
  contacto: string
  correo: string
  /** Alias separados por coma. */
  alias: string
  notas: string
}

export interface ClienteExistente {
  id: number
  nombre: string
}

export const CHIPS_CLIENTE = ['Todos', 'Activos', 'Inactivos', 'Posibles duplicados', 'Sin tipo'] as const

const MAXIMO_PARECIDOS = 4
const REGEX_CORREO = /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i

export function formClienteVacio(): FormCliente {
  return { nombre: '', tipo: '', estado: 'activo', industria: '', contacto: '', correo: '', alias: '', notas: '' }
}

/** 'a, b ,, c' → ['a', 'b', 'c'] */
export function parsearAlias(texto: string): string[] {
  return texto
    .split(',')
    .map((alias) => alias.trim())
    .filter(Boolean)
}

/** Clientes distintos del actual con nombre parecido; máximo 4. */
export function parecidosDe<T extends ClienteExistente>(nombre: string, existentes: readonly T[], idActual?: number | null): T[] {
  const recortado = nombre.trim()
  if (recortado.length < 3) return []
  return existentes
    .filter((c) => c.id !== idActual && sonParecidos(c.nombre, recortado))
    .slice(0, MAXIMO_PARECIDOS)
}

/** Hallazgos del formulario de cliente, sin el resumen final. */
export function validarCliente(
  form: FormCliente,
  existentes: readonly ClienteExistente[],
  idActual?: number | null,
): Hallazgo[] {
  const hallazgos: Hallazgo[] = []
  const nombre = form.nombre.trim()

  if (contarLetras(nombre) < 3) {
    hallazgos.push({ tipo: 'err', texto: 'El nombre debe tener al menos 3 letras.' })
  }
  const igual = existentes.find((c) => c.id !== idActual && normalizar(c.nombre) === normalizar(nombre))
  if (igual) {
    hallazgos.push({ tipo: 'err', texto: `Ya existe «${igual.nombre}» (sin distinguir mayúsculas, espacios ni tildes).` })
  } else {
    for (const parecido of parecidosDe(nombre, existentes, idActual)) {
      hallazgos.push({ tipo: 'warn', texto: `Se parece a «${parecido.nombre}». ¿Es el mismo cliente?` })
    }
  }
  if (form.correo && !REGEX_CORREO.test(form.correo)) {
    hallazgos.push({ tipo: 'err', texto: `El correo «${form.correo}» no es válido.` })
  }
  return hallazgos
}

/** Pares de clientes con nombre parecido y, por cliente, sus parecidos. */
export function detectarDuplicados<T extends ClienteExistente>(
  clientes: readonly T[],
): { pares: Array<[T, T]>; porId: Map<number, T[]> } {
  const pares: Array<[T, T]> = []
  const porId = new Map<number, T[]>()
  const agregar = (id: number, otro: T): void => {
    porId.set(id, [...(porId.get(id) ?? []), otro])
  }
  for (let i = 0; i < clientes.length; i++) {
    for (let j = i + 1; j < clientes.length; j++) {
      const a = clientes[i]
      const b = clientes[j]
      if (a && b && sonParecidos(a.nombre, b.nombre)) {
        pares.push([a, b])
        agregar(a.id, b)
        agregar(b.id, a)
      }
    }
  }
  return { pares, porId }
}

interface ClienteFiltrable extends ClienteExistente {
  tipo: string | null
  estado: string
  alias: string[]
}

/** Filtra por chip y búsqueda (nombre o alias) y ordena por nombre. */
export function filtrarClientes<T extends ClienteFiltrable>(
  filas: readonly T[],
  chip: string,
  busqueda: string,
  porId: ReadonlyMap<number, unknown[]>,
): T[] {
  const q = normalizar(busqueda)
  return filas
    .filter((c) => {
      switch (chip) {
        case 'Activos':
          return c.estado === 'activo'
        case 'Inactivos':
          return c.estado === 'inactivo'
        case 'Posibles duplicados':
          return (porId.get(c.id)?.length ?? 0) > 0
        case 'Sin tipo':
          return !c.tipo
        default:
          return true
      }
    })
    .filter((c) => !q || normalizar(`${c.nombre} ${c.alias.join(' ')}`).includes(q))
    .sort((a, b) => a.nombre.localeCompare(b.nombre))
}
