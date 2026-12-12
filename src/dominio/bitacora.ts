/*
 * Reglas de la bitácora (EP-09). TypeScript puro: arma el detalle legible de cada entrada,
 * el usuario que se muestra, el orden y los filtros. La bitácora es de solo lectura.
 */
import { normalizar } from './texto'

export const SUBTITULO_BITACORA = 'Todo queda registrado: nada se borra, se anula o se revierte con motivo.'
export const CHIPS_BITACORA = ['Todos', 'Tú', 'Otro usuario'] as const
export const PLACEHOLDER_BITACORA = 'Acción, registro o detalle'
export const VACIO_BITACORA = {
  titulo: 'Sin movimientos',
  sub: 'No hay registros que coincidan con la búsqueda.',
} as const
export const TAMANO_PAGINA_BITACORA = 40
export const MOVIMIENTOS_INICIO = 8

export type ChipBitacora = (typeof CHIPS_BITACORA)[number]

/** Subconjunto de la fila de v_bitacora que usa el dominio. */
export interface EntradaBitacora {
  id: number
  /** Marca de tiempo ISO con zona. */
  ts: string
  usuario_id: string | null
  usuario_nombre: string | null
  origen: 'app' | 'migracion'
  accion: string
  registro_texto: string
  detalle: string | null
  datos: Record<string, unknown> | null
}

export interface UsuarioBitacora {
  texto: string
  tono: 'ink' | 'mut'
}

/** Campos que el trigger de maestros guarda pero que no aportan al lector. */
export const CAMPOS_TECNICOS: readonly string[] = [
  'id',
  'codigo',
  'nombre_norm',
  'alias_norm',
  'creado_en',
  'actualizado_en',
  'asignado_en',
  'asignado_por',
]

export const ETIQUETA_CAMPO: Readonly<Record<string, string>> = {
  horas_productivas: 'horas productivas',
  venta_presup: 'venta presupuestada',
  horas_incluidas: 'horas incluidas',
  horas_referenciales: 'horas referenciales',
  horas_disponibles: 'horas disponibles',
  costo_hora: 'costo hora',
  alerta_dias: 'días de alerta',
  cliente_id: 'cliente',
  servicio_id: 'servicio',
  contrato_id: 'contrato',
  proyecto_id: 'proyecto',
  tecnico_id: 'técnico',
  subcategoria_id: 'subcategoría',
  fecha_inicio: 'fecha de inicio',
  fecha_fin: 'fecha de fin',
  inicio: 'inicio',
  fin: 'fin',
}

/** 'horas_productivas' → 'horas productivas'; sin etiqueta propia, cambia '_' por espacio. */
export function etiquetaCampo(clave: string): string {
  return ETIQUETA_CAMPO[clave] ?? clave.replace(/_/g, ' ')
}

/** null → '—' · true/false → 'sí'/'no' · el resto, su texto. */
export function valorCampo(valor: unknown): string {
  if (valor === null || valor === undefined) return '—'
  if (typeof valor === 'boolean') return valor ? 'sí' : 'no'
  if (typeof valor === 'object') return JSON.stringify(valor)
  return String(valor)
}

function esCambio(valor: unknown): valor is { antes: unknown; despues: unknown } {
  return typeof valor === 'object' && valor !== null && 'antes' in valor && 'despues' in valor
}

/** Detalle de una entrada sin texto propio, armado desde `datos`. */
function detalleDesdeDatos(accion: string, datos: Record<string, unknown>): string {
  const esModificacion = accion.startsWith('Modificar') || accion.startsWith('Cambiar')
  const partes: string[] = []
  for (const [clave, valor] of Object.entries(datos)) {
    if (CAMPOS_TECNICOS.includes(clave)) continue
    if (esModificacion && esCambio(valor)) {
      partes.push(`${etiquetaCampo(clave)}: ${valorCampo(valor.antes)} → ${valorCampo(valor.despues)}`)
    } else if (!esModificacion && valor !== null && valor !== undefined) {
      partes.push(`${etiquetaCampo(clave)}: ${valorCampo(valor)}`)
    }
  }
  return partes.join(' · ')
}

/** Texto de la columna Detalle: el de la entrada si existe; si no, el derivado de `datos`; si no hay, '—'. */
export function detalleBitacora(e: Pick<EntradaBitacora, 'accion' | 'detalle' | 'datos'>): string {
  if (e.detalle !== null) return e.detalle
  if (!e.datos) return '—'
  const derivado = detalleDesdeDatos(e.accion, e.datos)
  return derivado === '' ? '—' : derivado
}

/** 'Tú' si la hizo la sesión; 'Migración' si viene de la carga inicial; si no, el nombre del perfil. */
export function usuarioBitacora(
  e: Pick<EntradaBitacora, 'usuario_id' | 'usuario_nombre' | 'origen'>,
  usuarioSesion: string | null,
): UsuarioBitacora {
  if (e.origen === 'migracion') return { texto: 'Migración', tono: 'mut' }
  if (e.usuario_id !== null && e.usuario_id === usuarioSesion) return { texto: 'Tú', tono: 'ink' }
  return { texto: e.usuario_nombre ?? '—', tono: 'mut' }
}

/** Copia ordenada por `ts` descendente y, con el mismo `ts`, por `id` descendente. */
export function ordenarBitacora<T extends Pick<EntradaBitacora, 'id' | 'ts'>>(filas: readonly T[]): T[] {
  return [...filas].sort((a, b) => {
    const porTiempo = new Date(b.ts).getTime() - new Date(a.ts).getTime()
    return porTiempo !== 0 ? porTiempo : b.id - a.id
  })
}

/** Filtra por chip ('Tú' / 'Otro usuario', este último incluye la migración) y por búsqueda sin tildes; conserva el orden. */
export function filtrarBitacora<T extends EntradaBitacora>(
  filas: readonly T[],
  chip: string,
  busqueda: string,
  usuarioSesion: string | null,
): T[] {
  const consulta = normalizar(busqueda)
  return filas.filter((e) => {
    const esDeLaSesion = e.origen !== 'migracion' && e.usuario_id !== null && e.usuario_id === usuarioSesion
    if (chip === 'Tú' && !esDeLaSesion) return false
    if (chip === 'Otro usuario' && esDeLaSesion) return false
    if (consulta === '') return true
    return normalizar(`${e.accion} ${e.registro_texto} ${detalleBitacora(e)}`).includes(consulta)
  })
}
