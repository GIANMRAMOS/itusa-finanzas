/*
 * Reglas de categorías de gasto. Reclasificar una subcategoría cambia los egresos de meses abiertos
 * (D6); los avisos de impacto salen de v_categorias y exigen confirmar.
 */
import { formatoMoneda } from './dinero'
import { normalizar } from './texto'
import type { Hallazgo } from './validacion'

/** Valor de los selects de categoría y subcategoría que significa 'Nueva…'. */
export const CATEGORIA_NUEVA = '__nueva__'
export const SUBCATEGORIA_NUEVA = '__nueva__'

/** Código de categoría (nivel 1): 3 caracteres, GAD; legado L01. */
export const REGEX_CODIGO_CATEGORIA = /^[A-Z][A-Z0-9]{2}$/
/** Código de subcategoría (nivel 2): SUB001; legado L001. */
export const REGEX_CODIGO_SUBCATEGORIA = /^(SUB\d{3,}|L\d{3,})$/
/** Código de concepto (nivel 3): C001. */
export const REGEX_CODIGO_CONCEPTO = /^C\d{3,}$/

export interface FormSubcategoria {
  /** Código de la categoría existente, o CATEGORIA_NUEVA. */
  categoriaCodigo: string
  categoriaNuevaCodigo: string
  categoriaNuevaNombre: string
  /** Código de la subcategoría existente, o SUBCATEGORIA_NUEVA. */
  subcategoriaCodigo: string
  subcategoriaNuevaCodigo: string
  subcategoriaNuevaNombre: string
  naturaleza: string
  /** Vacío si la naturaleza no es directo. */
  grupo: string
  /** 'activo' | 'inactivo' (solo se edita en la modificación). */
  estado: string
}

/** Nivel 1, 2 o 3 del maestro de gastos. */
export interface NivelGasto {
  codigo: string
  nombre: string
  activo: boolean
}

/** Combinación categoría-subcategoría ya existente (lo que hay que comparar para no duplicar). */
export interface CombinacionExistente {
  id: number
  categoria_codigo: string
  subcategoria_codigo: string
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

/** Maestros de niveles 1 y 2, para comprobar códigos y nombres de los niveles nuevos. */
export interface NivelesGasto {
  categorias: readonly NivelGasto[]
  subcategorias: readonly NivelGasto[]
}

export function formSubcategoriaVacio(): FormSubcategoria {
  return {
    categoriaCodigo: '',
    categoriaNuevaCodigo: '',
    categoriaNuevaNombre: '',
    subcategoriaCodigo: '',
    subcategoriaNuevaCodigo: '',
    subcategoriaNuevaNombre: '',
    naturaleza: 'directo',
    grupo: '',
    estado: 'activo',
  }
}

/** Código de la categoría que se guardará: el elegido o el escrito como nuevo. */
export const categoriaCodigoElegido = (form: FormSubcategoria): string =>
  (form.categoriaCodigo === CATEGORIA_NUEVA ? form.categoriaNuevaCodigo : form.categoriaCodigo).trim()

/** Código de la subcategoría que se guardará: el elegido o el escrito como nuevo. */
export const subcategoriaCodigoElegido = (form: FormSubcategoria): string =>
  (form.subcategoriaCodigo === SUBCATEGORIA_NUEVA ? form.subcategoriaNuevaCodigo : form.subcategoriaCodigo).trim()

/**
 * Siguiente código libre de un prefijo: 'SUB' con SUB046 → 'SUB047'; 'C' con C221 → 'C222'.
 * Sirve para proponer el código de un nivel nuevo (el usuario puede cambiarlo).
 */
export function siguienteCodigo(prefijo: string, existentes: readonly string[]): string {
  const patron = new RegExp(`^${prefijo}(\\d+)$`)
  const mayor = existentes.reduce((max, codigo) => Math.max(max, Number(patron.exec(codigo)?.[1] ?? 0)), 0)
  return `${prefijo}${String(mayor + 1).padStart(3, '0')}`
}

/** Grupo que se guardará: solo los directos lo llevan. */
export const grupoDeGuardado = (form: FormSubcategoria): string | null =>
  form.naturaleza === 'directo' ? form.grupo || null : null

/** Hallazgos de un nivel nuevo (categoría o subcategoría): código con su formato y libre, nombre propio y no repetido. */
function hallazgosNivelNuevo(
  etiqueta: string,
  codigo: string,
  nombre: string,
  regex: RegExp,
  formatoTexto: string,
  existentes: readonly NivelGasto[],
): Hallazgo[] {
  const hallazgos: Hallazgo[] = []
  if (!regex.test(codigo)) hallazgos.push({ tipo: 'err', texto: `El código de la ${etiqueta} nueva debe tener el formato ${formatoTexto}.` })
  else if (existentes.some((n) => n.codigo === codigo)) hallazgos.push({ tipo: 'err', texto: `El código ${codigo} ya existe.` })
  if (nombre.trim().length < 2) hallazgos.push({ tipo: 'err', texto: `Indica el nombre de la ${etiqueta} nueva.` })
  else if (existentes.some((n) => normalizar(n.nombre) === normalizar(nombre))) {
    hallazgos.push({ tipo: 'err', texto: `La ${etiqueta} «${nombre.trim()}» ya existe: elígela de la lista.` })
  }
  return hallazgos
}

/**
 * Hallazgos del formulario de subcategoría, sin el resumen final. La regla de duplicado es la PAREJA
 * categoría-subcategoría: la misma subcategoría puede existir bajo otra categoría.
 */
export function validarSubcategoria(
  form: FormSubcategoria,
  existentes: readonly CombinacionExistente[],
  original?: SubcategoriaOriginal | null,
  impacto?: ImpactoReclasificacion | null,
  niveles?: NivelesGasto,
): Hallazgo[] {
  const hallazgos: Hallazgo[] = []

  if (!form.categoriaCodigo) hallazgos.push({ tipo: 'err', texto: 'Indica la categoría.' })
  else if (form.categoriaCodigo === CATEGORIA_NUEVA) {
    hallazgos.push(
      ...hallazgosNivelNuevo('categoría', form.categoriaNuevaCodigo.trim(), form.categoriaNuevaNombre, REGEX_CODIGO_CATEGORIA, 'GAD (3 caracteres)', niveles?.categorias ?? []),
    )
  }
  if (!form.subcategoriaCodigo) hallazgos.push({ tipo: 'err', texto: 'Indica la subcategoría.' })
  else if (form.subcategoriaCodigo === SUBCATEGORIA_NUEVA) {
    hallazgos.push(
      ...hallazgosNivelNuevo('subcategoría', form.subcategoriaNuevaCodigo.trim(), form.subcategoriaNuevaNombre, REGEX_CODIGO_SUBCATEGORIA, 'SUB047', niveles?.subcategorias ?? []),
    )
  }
  const categoria = categoriaCodigoElegido(form)
  const sub = subcategoriaCodigoElegido(form)
  if (
    form.categoriaCodigo !== CATEGORIA_NUEVA &&
    form.subcategoriaCodigo !== SUBCATEGORIA_NUEVA &&
    categoria &&
    sub &&
    existentes.some((s) => s.id !== original?.id && s.categoria_codigo === categoria && s.subcategoria_codigo === sub)
  ) {
    hallazgos.push({ tipo: 'err', texto: 'Esa subcategoría ya existe en esa categoría.' })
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

/** Hallazgos del alta de un concepto nuevo (nivel 3): código con formato y libre, nombre no vacío y no repetido. */
export function validarConcepto(
  codigo: string,
  nombre: string,
  existentes: readonly { codigo: string; nombre: string }[],
): Hallazgo[] {
  const hallazgos: Hallazgo[] = []
  const c = codigo.trim()
  if (!REGEX_CODIGO_CONCEPTO.test(c)) hallazgos.push({ tipo: 'err', texto: 'El código del concepto debe tener el formato C248.' })
  else if (existentes.some((e) => e.codigo === c)) hallazgos.push({ tipo: 'err', texto: `El código ${c} ya existe.` })
  if (nombre.trim().length < 2) hallazgos.push({ tipo: 'err', texto: 'Indica el nombre del concepto.' })
  else if (existentes.some((e) => normalizar(e.nombre) === normalizar(nombre))) {
    hallazgos.push({ tipo: 'err', texto: `El concepto «${nombre.trim()}» ya existe: agrégalo de la lista.` })
  }
  return hallazgos
}

export interface GrupoCategoria<T> {
  codigo: string
  nombre: string
  /** 'Gastos de Proyectos · GPR' */
  titulo: string
  filas: T[]
}

/** Agrupa las filas de v_categorias por categoría (nivel 1), con sus subcategorías ordenadas por nombre. */
export function agruparPorCategoria<T extends { categoria_codigo: string; categoria: string; subcategoria: string }>(
  filas: readonly T[],
): GrupoCategoria<T>[] {
  const grupos = new Map<string, GrupoCategoria<T>>()
  for (const fila of filas) {
    const grupo = grupos.get(fila.categoria_codigo) ?? {
      codigo: fila.categoria_codigo,
      nombre: fila.categoria,
      titulo: `${fila.categoria} · ${fila.categoria_codigo}`,
      filas: [],
    }
    grupo.filas.push(fila)
    grupos.set(fila.categoria_codigo, grupo)
  }
  return [...grupos.values()]
    .map((g) => ({ ...g, filas: g.filas.sort((a, b) => a.subcategoria.localeCompare(b.subcategoria, 'es')) }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
}
