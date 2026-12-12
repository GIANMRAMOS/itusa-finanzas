/*
 * Reglas del personal. El costo hora lo registra Finanzas por técnico; las horas disponibles al mes
 * alimentan la utilización en Reportes. Los subcontratados se costean por sus pagos en egresos.
 */
import { TIPO_TECNICO } from './catalogos'
import { formatoMoneda, parsearNumero } from './dinero'
import { normalizar } from './texto'
import type { Hallazgo } from './validacion'

export interface FormTecnico {
  nombre: string
  puesto: string
  tipo: string
  costoHora: string
  horasDisponibles: string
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
  return { nombre: '', puesto: '', tipo: 'planilla', costoHora: '', horasDisponibles: '', notas: '', estado: 'activo' }
}

export const esSubcontratado = (tipo: string): boolean => tipo === 'subcontratado'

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

  if (esSubcontratado(form.tipo)) {
    hallazgos.push({
      tipo: 'info',
      texto: 'Subcontratado: su costo hora no aplica; se costea por sus pagos en egresos.',
    })
    return hallazgos
  }

  if (form.costoHora.trim() === '') {
    hallazgos.push({ tipo: 'err', texto: 'Indica el costo hora.' })
  } else if (!(parsearNumero(form.costoHora) >= 0)) {
    hallazgos.push({ tipo: 'err', texto: 'El costo hora no puede ser negativo.' })
  }

  if (form.horasDisponibles.trim() === '') {
    hallazgos.push({ tipo: 'err', texto: 'Indica las horas disponibles al mes.' })
  } else {
    const horas = parsearNumero(form.horasDisponibles)
    if (!(horas >= 1 && horas <= 220)) {
      hallazgos.push({ tipo: 'err', texto: 'Las horas disponibles deben estar entre 1 y 220.' })
    }
  }
  return hallazgos
}

/** Texto del campo 'Costo hora' del formulario: 'vía egresos', '$30.63' o 'falta'. */
export function textoCostoHora(form: Pick<FormTecnico, 'tipo' | 'costoHora'>): string {
  if (esSubcontratado(form.tipo)) return 'vía egresos'
  const valor = parsearNumero(form.costoHora)
  return Number.isFinite(valor) && valor >= 0 ? formatoMoneda(valor) : 'falta'
}
