/*
 * Reglas de proyectos. El costo real, el margen y el desvío los calcula la vista v_proyectos;
 * aquí solo se validan el formulario y se preparan los textos de la ficha y los totales del listado.
 */
import { ESTADO_PROYECTO } from './catalogos'
import { formatoMoneda, formatoPorcentaje, parsearNumero } from './dinero'
import { normalizar } from './texto'
import type { Hallazgo } from './validacion'

export interface FormProyecto {
  clienteId: string
  nombre: string
  inicio: string
  fin: string
  venta: string
  costo: string
  estado: string
}

export interface ContextoProyecto {
  /** Los proyectos migrados solo reciben advertencia por la venta presupuestada. */
  migrado: boolean
  /** Egresos pendientes de aprobación del proyecto que se edita (0 al crear). */
  pendientes: number
  /** Null al crear. */
  idActual: number | null
}

/** Campos de v_proyectos que usan el listado, la ficha y los filtros. */
export interface ProyectoCalculado {
  codigo: string
  nombre: string
  cliente_nombre: string
  estado: string
  venta_presup: number | null
  costo_presup: number | null
  facturado: number
  horas: number
  mano_obra: number
  licencias: number
  hardware_materiales: number
  tecnicos_subcontratistas: number
  otros_directos: number
  pendientes: number
  costo_total: number
  utilidad: number
  desvio_costo: number | null
}

export const CHIPS_PROYECTO = [
  'Todos',
  'En curso',
  'Cerrados',
  'Con pérdida',
  'Sin presupuesto',
  'Costo sobre presupuesto',
] as const

export const MARGEN_MINIMO_PRESUPUESTADO = 15

export function formProyectoVacio(): FormProyecto {
  return { clienteId: '', nombre: '', inicio: '', fin: '', venta: '', costo: '', estado: 'en_curso' }
}

/** Margen presupuestado en monto y en porcentaje; null si falta la venta o el costo. */
export function margenPresupuestado(venta: number, costo: number): { monto: number; porcentaje: number } | null {
  if (!(venta > 0) || !(costo > 0)) return null
  const monto = venta - costo
  return { monto, porcentaje: (monto / venta) * 100 }
}

/** Texto del campo de lectura: '$1,500.00 · 25.0%' o '—'. */
export function textoMargenPresupuestado(venta: string, costo: string): string {
  const margen = margenPresupuestado(parsearNumero(venta), parsearNumero(costo))
  if (!margen) return '—'
  return `${formatoMoneda(margen.monto)} · ${margen.porcentaje.toFixed(1)}%`
}

/** Hallazgos del formulario de proyecto, sin el resumen final. */
export function validarProyecto(form: FormProyecto, contexto: ContextoProyecto): Hallazgo[] {
  const hallazgos: Hallazgo[] = []

  if (!form.clienteId) hallazgos.push({ tipo: 'err', texto: 'Elige un cliente.' })
  if (form.nombre.trim().length < 3) hallazgos.push({ tipo: 'err', texto: 'Indica un nombre.' })
  if (!form.inicio) hallazgos.push({ tipo: 'err', texto: 'Indica el inicio.' })
  if (form.fin && form.inicio && form.fin < form.inicio) {
    hallazgos.push({ tipo: 'err', texto: 'El fin debe ser igual o posterior al inicio.' })
  }

  const venta = parsearNumero(form.venta)
  const costo = parsearNumero(form.costo)
  if (!(venta > 0)) {
    hallazgos.push({
      tipo: contexto.migrado ? 'warn' : 'err',
      texto:
        'La venta presupuestada debe ser mayor que $0.' + (contexto.migrado ? ' Proyecto migrado: solo advertencia.' : ''),
    })
  }

  const margen = margenPresupuestado(venta, costo)
  if (venta > 0 && costo > venta) {
    hallazgos.push({ tipo: 'warn', texto: 'El costo presupuestado supera la venta.' })
  } else if (margen && margen.porcentaje < MARGEN_MINIMO_PRESUPUESTADO) {
    hallazgos.push({
      tipo: 'warn',
      texto: `El margen presupuestado es ${margen.porcentaje.toFixed(1)}%, menor al ${MARGEN_MINIMO_PRESUPUESTADO}%.`,
    })
  }

  if (contexto.idActual !== null && form.estado === 'cerrado' && contexto.pendientes > 0) {
    hallazgos.push({
      tipo: 'err',
      texto: `No se puede cerrar: tiene ${formatoMoneda(contexto.pendientes)} en egresos pendientes de aprobación.`,
    })
  }
  return hallazgos
}

/** Filtra por chip y por búsqueda (código, nombre y cliente); orden por código descendente. */
export function filtrarProyectos<T extends ProyectoCalculado>(filas: readonly T[], chip: string, busqueda: string): T[] {
  const q = normalizar(busqueda)
  return filas
    .filter((p) => {
      switch (chip) {
        case 'En curso':
          return p.estado === 'en_curso'
        case 'Cerrados':
          return p.estado === 'cerrado'
        case 'Con pérdida':
          return p.utilidad < 0
        case 'Sin presupuesto':
          return p.estado === 'en_curso' && !p.venta_presup
        case 'Costo sobre presupuesto':
          return !!p.costo_presup && p.costo_total > p.costo_presup
        default:
          return true
      }
    })
    .filter((p) => !q || normalizar(`${p.codigo} ${p.nombre} ${p.cliente_nombre}`).includes(q))
    .sort((a, b) => b.codigo.localeCompare(a.codigo, 'es', { numeric: true }))
}

export interface TotalesProyectos {
  facturado: number
  horas: number
  manoObra: number
  licencias: number
  hardwareMateriales: number
  tecnicosSubcontratistas: number
  otrosDirectos: number
  costoTotal: number
  utilidad: number
}

/** Suma simple de las columnas de la vista, para los KPI y el pie del listado. */
export function totales(filas: readonly ProyectoCalculado[]): TotalesProyectos {
  const suma = (valor: (p: ProyectoCalculado) => number): number => filas.reduce((acc, p) => acc + valor(p), 0)
  return {
    facturado: suma((p) => p.facturado),
    horas: suma((p) => p.horas),
    manoObra: suma((p) => p.mano_obra),
    licencias: suma((p) => p.licencias),
    hardwareMateriales: suma((p) => p.hardware_materiales),
    tecnicosSubcontratistas: suma((p) => p.tecnicos_subcontratistas),
    otrosDirectos: suma((p) => p.otros_directos),
    costoTotal: suma((p) => p.costo_total),
    utilidad: suma((p) => p.utilidad),
  }
}

export interface AlertaFicha {
  tipo: 'err' | 'warn'
  titulo: string
  sub?: string
}

/** Alerta de la ficha: sobrecosto (error) o proyecto sin presupuesto (advertencia). */
export function alertaFicha(fila: ProyectoCalculado): AlertaFicha | null {
  if (fila.costo_presup && fila.costo_total > fila.costo_presup) {
    const desvio = fila.costo_total - fila.costo_presup
    return {
      tipo: 'err',
      titulo: `Sobrecosto: el costo real supera el presupuesto en ${formatoMoneda(desvio)} (${formatoPorcentaje(desvio, fila.costo_presup)}).`,
      sub:
        fila.pendientes > 0
          ? `Además hay ${formatoMoneda(fila.pendientes)} pendientes de aprobación que lo aumentarían.`
          : undefined,
    }
  }
  if (!fila.venta_presup) {
    return {
      tipo: 'warn',
      titulo: 'Proyecto sin presupuesto.',
      sub: 'Registra venta y costo presupuestados para controlar el desvío.',
    }
  }
  return null
}

export interface FilaPresupuesto {
  concepto: string
  /** Null cuando falta el dato presupuestado. */
  presupuesto: number | null
  real: number
  diferencia: number | null
  avance: string
}

/** Filas Venta, Costo y Margen de 'Presupuesto contra real'. */
export function filasPresupuesto(fila: ProyectoCalculado): FilaPresupuesto[] {
  const venta = fila.venta_presup
  const costo = fila.costo_presup
  const margenPresup = venta !== null && costo !== null ? venta - costo : null
  return [
    {
      concepto: 'Venta',
      presupuesto: venta,
      real: fila.facturado,
      diferencia: venta !== null ? fila.facturado - venta : null,
      avance: venta ? formatoPorcentaje(fila.facturado, venta) : '—',
    },
    {
      concepto: 'Costo',
      presupuesto: costo,
      real: fila.costo_total,
      diferencia: costo !== null ? fila.costo_total - costo : null,
      avance: costo ? formatoPorcentaje(fila.costo_total, costo) : '—',
    },
    {
      concepto: 'Margen',
      presupuesto: margenPresup,
      real: fila.utilidad,
      diferencia: margenPresup !== null ? fila.utilidad - margenPresup : null,
      avance: formatoPorcentaje(fila.utilidad, fila.facturado),
    },
  ]
}

export interface ComponenteCosto {
  componente: string
  monto: number
  /** Participación en el costo total, de 0 a 100 (para la barra). */
  parte: number
  porCosto: string
  porFacturado: string
}

/** Composición del costo: mano de obra más los cuatro grupos de egresos directos. */
export function composicionCosto(fila: ProyectoCalculado): ComponenteCosto[] {
  const componentes: Array<[string, number]> = [
    ['Mano de obra', fila.mano_obra],
    ['Licencias', fila.licencias],
    ['Hardware y materiales', fila.hardware_materiales],
    ['Técnicos y subcontratistas', fila.tecnicos_subcontratistas],
    ['Otros directos', fila.otros_directos],
  ]
  return componentes.map(([componente, monto]) => ({
    componente,
    monto,
    parte: fila.costo_total > 0 ? (monto / fila.costo_total) * 100 : 0,
    porCosto: formatoPorcentaje(monto, fila.costo_total),
    porFacturado: formatoPorcentaje(monto, fila.facturado),
  }))
}

export const textoEstadoProyecto = (estado: string): string => ESTADO_PROYECTO[estado] ?? estado
