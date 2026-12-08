/*
 * Uso de un maestro (HU-05.7): qué lo referencia y, por tanto, si se puede eliminar.
 * Dominio puro: sin Vue ni acceso a datos. El conteo lo calcula la base (`uso_maestro`).
 */
export type TipoMaestro = 'cliente' | 'contrato' | 'proyecto' | 'servicio' | 'subcategoria' | 'tecnico' | 'proveedor'

/** Textos de los códigos MAESTRO_MIGRADO y MAESTRO_EN_USO (los reusa `errores.ts`; así no hay import circular). */
export const TEXTO_MAESTRO_MIGRADO = 'Registro migrado de QuickBooks: no se elimina. Puedes desactivarlo.'
export const TEXTO_MAESTRO_EN_USO = 'No se puede eliminar: está en uso.'

/** Por qué no se puede eliminar; null si se puede. */
export type MotivoNoEliminable = 'MAESTRO_MIGRADO' | 'MAESTRO_EN_USO'

/** Conteo de referencias por clave (solo vienen las claves que aplican al tipo). */
export type ReferenciasUso = Readonly<Record<string, number>>

/** Respuesta de `public.uso_maestro`. */
export interface UsoMaestro {
  tipo: TipoMaestro
  clave: string
  codigo: string
  nombre: string
  migrado: boolean
  referencias: ReferenciasUso
  total: number
  eliminable: boolean
  motivo: MotivoNoEliminable | null
}

interface EtiquetaPlural {
  singular: string
  plural: string
}

/** Cómo se nombra cada tipo de referencia en el texto («2 facturas», «1 ticket»). */
export const ETIQUETA_REFERENCIA: Readonly<Record<string, EtiquetaPlural>> = {
  facturas: { singular: 'factura', plural: 'facturas' },
  lineas_factura: { singular: 'línea de factura', plural: 'líneas de factura' },
  egresos: { singular: 'egreso', plural: 'egresos' },
  tickets: { singular: 'ticket', plural: 'tickets' },
  contratos: { singular: 'contrato', plural: 'contratos' },
  proyectos: { singular: 'proyecto', plural: 'proyectos' },
  excedentes: { singular: 'excedente facturado', plural: 'excedentes facturados' },
  clientes_unificados: { singular: 'cliente unificado en él', plural: 'clientes unificados en él' },
}

/** Orden en que se listan las referencias en los mensajes. */
const ORDEN_REFERENCIAS = [
  'facturas',
  'lineas_factura',
  'egresos',
  'tickets',
  'contratos',
  'proyectos',
  'excedentes',
  'clientes_unificados',
] as const

const CLAVE_UNIFICADO_EN_OTRO = 'unificado_en_otro'
const TEXTO_UNIFICADO_EN_OTRO = 'está unificado en otro cliente'

/** Nombre del tipo y aviso que se muestra al eliminarlo. */
export const ENTIDAD_MAESTRO: Readonly<Record<TipoMaestro, { nombre: string; aviso: string }>> = {
  cliente: { nombre: 'cliente', aviso: 'Cliente eliminado.' },
  contrato: { nombre: 'contrato', aviso: 'Contrato eliminado.' },
  proyecto: { nombre: 'proyecto', aviso: 'Proyecto eliminado.' },
  servicio: { nombre: 'servicio', aviso: 'Servicio eliminado.' },
  subcategoria: { nombre: 'subcategoría', aviso: 'Subcategoría eliminada.' },
  tecnico: { nombre: 'técnico', aviso: 'Técnico eliminado.' },
  proveedor: { nombre: 'proveedor', aviso: 'Proveedor eliminado.' },
}

/** Acción equivalente cuando no se puede eliminar (D38 y D43). */
const ACCION_EQUIVALENTE: Readonly<Record<TipoMaestro, string>> = {
  cliente: 'Márcalo Inactivo para que no se use más.',
  contrato: 'Fija su fecha de fin para que no se use más.',
  proyecto: 'Ciérralo o suspéndelo para que no se use más.',
  servicio: 'Desactívalo para que no se use más.',
  subcategoria: 'Desactívala para que no se use más.',
  tecnico: 'Desactívalo para que no se use más.',
  proveedor: 'Desactívalo para que no se use más.',
}

/** 'facturas=2,tickets=1' → { facturas: 2, tickets: 1 }. Ignora pares mal formados o con cantidad 0. */
export function parsearDetalleUso(detalle: string | null | undefined): Record<string, number> {
  const referencias: Record<string, number> = {}
  for (const par of (detalle ?? '').split(',')) {
    const [clave, valor] = par.split('=').map((t) => t.trim())
    const cantidad = Number(valor)
    if (clave && /^\d+$/.test(valor ?? '') && cantidad > 0) referencias[clave] = cantidad
  }
  return referencias
}

/** ['a', 'b', 'c'] → 'a, b y c'. */
function unirConY(partes: string[]): string {
  if (partes.length <= 1) return partes.join('')
  return `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}`
}

/**
 * Frase de lo que usa al registro: «tiene 2 facturas y 1 ticket» o «está unificado en otro cliente».
 * Cadena vacía si no hay referencias.
 */
export function textoUso(referencias: ReferenciasUso): string {
  const items = ORDEN_REFERENCIAS.flatMap((clave) => {
    const cantidad = referencias[clave] ?? 0
    const etiqueta = ETIQUETA_REFERENCIA[clave]
    if (cantidad <= 0 || !etiqueta) return []
    return [`${cantidad} ${cantidad === 1 ? etiqueta.singular : etiqueta.plural}`]
  })
  const frases: string[] = []
  if (items.length > 0) frases.push(`tiene ${unirConY(items)}`)
  if ((referencias[CLAVE_UNIFICADO_EN_OTRO] ?? 0) > 0) frases.push(TEXTO_UNIFICADO_EN_OTRO)
  return frases.join(' y ')
}

/** Explicación de por qué no se puede eliminar, con la acción equivalente; null si se puede eliminar. */
export function explicacionNoEliminable(tipo: TipoMaestro, uso: UsoMaestro): string | null {
  if (uso.eliminable) return null
  if (uso.motivo === 'MAESTRO_MIGRADO') return TEXTO_MAESTRO_MIGRADO
  const frase = textoUso(uso.referencias)
  const causa = frase ? `No se puede eliminar: ${frase}.` : TEXTO_MAESTRO_EN_USO
  return `${causa} ${ACCION_EQUIVALENTE[tipo]}`
}
