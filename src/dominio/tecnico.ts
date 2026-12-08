/*
 * Reglas del personal. El costo hora que se muestra en listados sale de v_costo_hora;
 * aquí se calcula igual (mismo redondeo) para la vista previa en vivo del formulario.
 */
import { TIPO_TECNICO } from './catalogos'
import { formatoMoneda, parsearNumero, redondear2 } from './dinero'
import { normalizar } from './texto'
import type { Hallazgo } from './validacion'

export interface FormTecnico {
  nombre: string
  puesto: string
  tipo: string
  pago: string
  cargas: string
  otros: string
  horas: string
  notas: string
  /** 'activo' | 'inactivo' (solo se edita en la modificación). */
  estado: string
}

export interface TecnicoExistente {
  id: number
  nombre: string
  puesto: string | null
  tipo: string
}

export interface ContextoTecnico {
  migrado: boolean
  /** Null al crear. */
  idActual: number | null
}

export function formTecnicoVacio(): FormTecnico {
  return { nombre: '', puesto: '', tipo: 'planilla', pago: '', cargas: '0', otros: '0', horas: '', notas: '', estado: 'activo' }
}

export const esSubcontratado = (tipo: string): boolean => tipo === 'subcontratado'

/** pago × (1 + cargas%) + otros, sin ruido de flotante (la BD también divide sin redondear antes). */
export function costoMensual(pago: number, cargasPct: number, otros: number): number {
  return Math.round((pago * (1 + cargasPct / 100) + otros) * 1e6) / 1e6
}

/** Costo mensual entre horas productivas, a 2 decimales. Null si no hay horas válidas. */
export function costoHora(costoMensualTotal: number, horas: number): number | null {
  if (!(horas > 0)) return null
  return redondear2(costoMensualTotal / horas)
}

/** Rol que se muestra en el listado: el puesto o, si no hay, el tipo. */
export const rolDeTecnico = (puesto: string | null, tipo: string): string => puesto?.trim() || TIPO_TECNICO[tipo] || tipo

/** Hallazgos del formulario de técnico, sin el resumen final. */
export function validarTecnico(
  form: FormTecnico,
  existentes: readonly TecnicoExistente[],
  contexto: ContextoTecnico,
): Hallazgo[] {
  const hallazgos: Hallazgo[] = []
  const nombre = form.nombre.trim()

  if (nombre.length < 3) {
    hallazgos.push({ tipo: 'err', texto: 'Indica el nombre.' })
  } else {
    const repetido = existentes.find((t) => t.id !== contexto.idActual && normalizar(t.nombre) === normalizar(nombre))
    if (repetido) {
      hallazgos.push({
        tipo: contexto.migrado ? 'warn' : 'err',
        texto:
          `«${nombre}» ya existe como ${rolDeTecnico(repetido.puesto, repetido.tipo)}.` +
          (contexto.migrado ? ' Registro migrado: confirma si son la misma persona en dos roles.' : ''),
      })
    }
  }

  if (!(parsearNumero(form.pago) > 0)) hallazgos.push({ tipo: 'err', texto: 'El pago mensual debe ser mayor que $0.' })

  const cargas = form.cargas.trim() === '' ? 0 : parsearNumero(form.cargas)
  if (!(cargas >= 0 && cargas <= 100)) hallazgos.push({ tipo: 'err', texto: 'Las cargas deben estar entre 0% y 100%.' })

  const otros = form.otros.trim() === '' ? 0 : parsearNumero(form.otros)
  if (!(otros >= 0)) hallazgos.push({ tipo: 'err', texto: 'Los otros costos no pueden ser negativos.' })

  if (esSubcontratado(form.tipo)) {
    hallazgos.push({
      tipo: 'info',
      texto: 'Subcontratado: su costo hora no aplica; se costea por sus pagos en egresos.',
    })
  } else if (form.horas.trim() === '') {
    hallazgos.push({ tipo: 'err', texto: 'Indica las horas productivas al mes: sin ellas no hay costo hora.' })
  } else {
    const horas = parsearNumero(form.horas)
    if (!(horas >= 1 && horas <= 220)) {
      hallazgos.push({ tipo: 'err', texto: 'Las horas productivas deben estar entre 1 y 220.' })
    }
  }
  return hallazgos
}

interface TecnicoCostable {
  tipo: string
  pago: number
  cargas_pct: number
  otros: number
}

/** Costo mensual total de un técnico de la vista. */
export const costoMensualDeFila = (t: TecnicoCostable): number => costoMensual(t.pago, t.cargas_pct, t.otros)

/** Pie 'Planilla': suma de pago y de costo mensual, sin los subcontratados (CP-06.1.5). */
export function totalPlanilla(filas: readonly TecnicoCostable[]): { pago: number; costoMensual: number } {
  return filas
    .filter((t) => !esSubcontratado(t.tipo))
    .reduce(
      (acc, t) => ({ pago: acc.pago + t.pago, costoMensual: acc.costoMensual + costoMensualDeFila(t) }),
      { pago: 0, costoMensual: 0 },
    )
}

/** Texto del campo 'Costo hora' del formulario: 'vía egresos', '$30.63' o 'falta'. */
export function textoCostoHora(form: FormTecnico): string {
  if (esSubcontratado(form.tipo)) return 'vía egresos'
  const total = costoMensual(
    parsearNumero(form.pago) || 0,
    form.cargas.trim() === '' ? 0 : parsearNumero(form.cargas) || 0,
    form.otros.trim() === '' ? 0 : parsearNumero(form.otros) || 0,
  )
  const valor = costoHora(total, parsearNumero(form.horas))
  return valor === null ? 'falta' : formatoMoneda(valor)
}
