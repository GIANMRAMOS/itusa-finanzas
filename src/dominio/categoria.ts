/*
 * Reglas de categorías de gasto. Reclasificar una subcategoría cambia los egresos de meses abiertos
 * (D6); los avisos de impacto salen de v_categorias y exigen confirmar.
 */
import { formatoMoneda } from './dinero'
import { normalizar } from './texto'
import type { Hallazgo } from './validacion'

/** Valor del select de categoría que significa 'Nueva categoría…'. */
export const CATEGORIA_NUEVA = '__nueva__'

export interface FormSubcategoria {
  /** Categoría existente o CATEGORIA_NUEVA. */
  categoria: string
  categoriaNueva: string
  subcategoria: string
  naturaleza: string
  /** Vacío si la naturaleza no es directo. */
  grupo: string
  /** 'activo' | 'inactivo' (solo se edita en la modificación). */
  estado: string
}

export interface SubcategoriaExistente {
  id: number
  subcategoria: string
}

export interface SubcategoriaOriginal {
  id: number
  naturaleza: string
  grupo: string | null
}

export interface ImpactoReclasificacion {
  abiertos_n: number
  abiertos_monto: number
  abiertos_vinculados: number
}

export function formSubcategoriaVacio(): FormSubcategoria {
  return { categoria: '', categoriaNueva: '', subcategoria: '', naturaleza: 'directo', grupo: '', estado: 'activo' }
}

/** Nombre de categoría que se guardará: el elegido o el escrito como nuevo. */
export const categoriaElegida = (form: FormSubcategoria): string =>
  (form.categoria === CATEGORIA_NUEVA ? form.categoriaNueva : form.categoria).trim()

/** Grupo que se guardará: solo los directos lo llevan. */
export const grupoDeGuardado = (form: FormSubcategoria): string | null =>
  form.naturaleza === 'directo' ? form.grupo || null : null

/** Hallazgos del formulario de subcategoría, sin el resumen final. */
export function validarSubcategoria(
  form: FormSubcategoria,
  existentes: readonly SubcategoriaExistente[],
  original?: SubcategoriaOriginal | null,
  impacto?: ImpactoReclasificacion | null,
): Hallazgo[] {
  const hallazgos: Hallazgo[] = []
  const sub = form.subcategoria.trim()

  if (!categoriaElegida(form)) hallazgos.push({ tipo: 'err', texto: 'Indica la categoría.' })
  if (sub.length < 2) {
    hallazgos.push({ tipo: 'err', texto: 'Indica la subcategoría.' })
  } else if (existentes.some((s) => s.id !== original?.id && normalizar(s.subcategoria) === normalizar(sub))) {
    hallazgos.push({ tipo: 'err', texto: `La subcategoría «${sub}» ya existe.` })
  }
  if (form.naturaleza === 'directo' && !form.grupo) {
    hallazgos.push({ tipo: 'err', texto: 'Una subcategoría directa necesita grupo.' })
  }

  const cambia = !!original && (form.naturaleza !== original.naturaleza || grupoDeGuardado(form) !== original.grupo)
  if (original && cambia && impacto) {
    if (impacto.abiertos_n > 0) {
      hallazgos.push({
        tipo: 'warn',
        texto: `${impacto.abiertos_n} egresos de meses abiertos, ${formatoMoneda(impacto.abiertos_monto)}, cambian de naturaleza; los meses cerrados no se modifican.`,
      })
    }
    if (original.naturaleza === 'directo' && form.naturaleza !== 'directo' && impacto.abiertos_vinculados > 0) {
      hallazgos.push({
        tipo: 'warn',
        texto: `Deja de ser directo y tiene ${impacto.abiertos_vinculados} egresos vinculados: el vínculo dejará de contar en márgenes.`,
      })
    }
    const eraDirecto = original.naturaleza === 'directo'
    const seraDirecto = form.naturaleza === 'directo'
    if (eraDirecto !== seraDirecto && original.naturaleza !== 'no_operativo' && form.naturaleza !== 'no_operativo') {
      hallazgos.push({
        tipo: 'info',
        texto: `Reclasificar entre directos y generales mueve ${formatoMoneda(impacto.abiertos_monto)} sin cambiar la utilidad operativa.`,
      })
    }
  }
  return hallazgos
}
