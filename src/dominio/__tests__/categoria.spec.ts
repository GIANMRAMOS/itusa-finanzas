/** Cubre CP-06.2.1 a CP-06.2.4 y D6 (dominio de categorías de gasto). */
import { describe, expect, it } from 'vitest'
import {
  CATEGORIA_NUEVA,
  SUBCATEGORIA_NUEVA,
  agruparPorCategoria,
  categoriaCodigoElegido,
  formSubcategoriaVacio,
  grupoDeGuardado,
  siguienteCodigo,
  subcategoriaCodigoElegido,
  validarConcepto,
  validarSubcategoria,
  type FormSubcategoria,
  type ImpactoReclasificacion,
  type NivelesGasto,
  type SubcategoriaOriginal,
} from '../categoria'

// Dos combinaciones sintéticas: GPR/SUB001 y GAD/SUB002.
const existentes = [
  { id: 1, categoria_codigo: 'GPR', subcategoria_codigo: 'SUB001' },
  { id: 2, categoria_codigo: 'GAD', subcategoria_codigo: 'SUB002' },
]
const niveles: NivelesGasto = {
  categorias: [
    { codigo: 'GPR', nombre: 'Gastos de Proyectos', activo: true },
    { codigo: 'GAD', nombre: 'Gastos Administrativos', activo: true },
  ],
  subcategorias: [
    { codigo: 'SUB001', nombre: 'Hardware', activo: true },
    { codigo: 'SUB002', nombre: 'Licencias de software', activo: true },
  ],
}
const valido: FormSubcategoria = {
  ...formSubcategoriaVacio(),
  categoriaCodigo: 'GPR',
  subcategoriaCodigo: 'SUB002',
  naturaleza: 'directo',
  grupo: 'otros_directos',
}
const f = (c: Partial<FormSubcategoria>): FormSubcategoria => ({ ...valido, ...c })
const textos = (
  form: FormSubcategoria,
  original?: SubcategoriaOriginal | null,
  impacto?: ImpactoReclasificacion | null,
) => validarSubcategoria(form, existentes, original, impacto, niveles).map((h) => `${h.tipo}:${h.texto}`)

const original: SubcategoriaOriginal = { id: 1, naturaleza: 'directo', grupo: 'hardware_materiales' }
const impacto: ImpactoReclasificacion = { abiertos_n: 2, abiertos_monto: 1500, abiertos_vinculados: 1 }

describe('validarSubcategoria', () => {
  it('la misma subcategoría bajo otra categoría es válida (la unicidad es por pareja)', () => {
    expect(textos(valido)).toEqual([])
  })
  it('la pareja categoría-subcategoría repetida es error', () => {
    expect(textos(f({ categoriaCodigo: 'GPR', subcategoriaCodigo: 'SUB001' }))).toEqual(['err:Esa subcategoría ya existe en esa categoría.'])
  })
  it('al editar, su propia pareja no cuenta como repetida', () => {
    expect(textos(f({ categoriaCodigo: 'GPR', subcategoriaCodigo: 'SUB001', grupo: 'hardware_materiales' }), original)).toEqual([])
  })
  it('directa sin grupo es error (CP-06.2.2)', () => {
    expect(textos(f({ grupo: '' }))).toEqual(['err:Una subcategoría directa necesita grupo.'])
  })
  it('general o no operativa no necesitan grupo', () => {
    expect(textos(f({ naturaleza: 'general', grupo: '' }))).toEqual([])
    expect(textos(f({ naturaleza: 'no_operativo', grupo: '' }))).toEqual([])
  })
  it('categoría y subcategoría sin elegir', () => {
    expect(textos(f({ categoriaCodigo: '', subcategoriaCodigo: '' }))).toEqual(['err:Indica la categoría.', 'err:Indica la subcategoría.'])
  })
  it('«Nueva categoría…» exige código con formato, libre, y un nombre que no exista', () => {
    const base = { categoriaCodigo: CATEGORIA_NUEVA }
    expect(textos(f({ ...base, categoriaNuevaCodigo: 'GVI', categoriaNuevaNombre: 'Viajes' }))).toEqual([])
    expect(textos(f({ ...base, categoriaNuevaCodigo: 'gvi', categoriaNuevaNombre: 'Viajes' }))).toEqual([
      'err:El código de la categoría nueva debe tener el formato GAD (3 caracteres).',
    ])
    expect(textos(f({ ...base, categoriaNuevaCodigo: 'GAD', categoriaNuevaNombre: 'Viajes' }))).toEqual(['err:El código GAD ya existe.'])
    expect(textos(f({ ...base, categoriaNuevaCodigo: 'GVI', categoriaNuevaNombre: 'gastos administrativos' }))).toEqual([
      'err:La categoría «gastos administrativos» ya existe: elígela de la lista.',
    ])
    expect(textos(f({ ...base, categoriaNuevaCodigo: 'GVI', categoriaNuevaNombre: ' ' }))).toEqual(['err:Indica el nombre de la categoría nueva.'])
  })
  it('«Nueva subcategoría…» valida su código SUBnnn y su nombre', () => {
    const base = { subcategoriaCodigo: SUBCATEGORIA_NUEVA }
    expect(textos(f({ ...base, subcategoriaNuevaCodigo: 'SUB047', subcategoriaNuevaNombre: 'Viáticos' }))).toEqual([])
    expect(textos(f({ ...base, subcategoriaNuevaCodigo: 'SUB1', subcategoriaNuevaNombre: 'Viáticos' }))).toEqual([
      'err:El código de la subcategoría nueva debe tener el formato SUB047.',
    ])
    expect(textos(f({ ...base, subcategoriaNuevaCodigo: 'SUB047', subcategoriaNuevaNombre: 'HARDWARE' }))).toEqual([
      'err:La subcategoría «HARDWARE» ya existe: elígela de la lista.',
    ])
  })
  it('categoriaCodigoElegido y subcategoriaCodigoElegido usan el código nuevo si se pidió uno nuevo', () => {
    expect(categoriaCodigoElegido(f({ categoriaCodigo: CATEGORIA_NUEVA, categoriaNuevaCodigo: ' GVI ' }))).toBe('GVI')
    expect(categoriaCodigoElegido(valido)).toBe('GPR')
    expect(subcategoriaCodigoElegido(f({ subcategoriaCodigo: SUBCATEGORIA_NUEVA, subcategoriaNuevaCodigo: 'SUB047' }))).toBe('SUB047')
  })
})

describe('siguienteCodigo y validarConcepto', () => {
  it('propone el siguiente código libre de cada prefijo', () => {
    expect(siguienteCodigo('SUB', ['SUB001', 'SUB046', 'L001'])).toBe('SUB047')
    expect(siguienteCodigo('C', ['C001', 'C221'])).toBe('C222')
    expect(siguienteCodigo('C', [])).toBe('C001')
  })
  it('concepto nuevo: código con formato, libre y nombre no repetido', () => {
    const conceptos = [{ codigo: 'C001', nombre: 'Amazon' }]
    expect(validarConcepto('C002', 'Dell', conceptos)).toEqual([])
    expect(validarConcepto('X2', 'Dell', conceptos).map((h) => h.texto)).toEqual(['El código del concepto debe tener el formato C248.'])
    expect(validarConcepto('C001', 'Dell', conceptos).map((h) => h.texto)).toEqual(['El código C001 ya existe.'])
    expect(validarConcepto('C002', 'AMAZON', conceptos).map((h) => h.texto)).toEqual(['El concepto «AMAZON» ya existe: agrégalo de la lista.'])
  })
})

describe('agruparPorCategoria', () => {
  it('una sección por categoría, ordenadas por nombre, con sus subcategorías por nombre', () => {
    const filas = [
      { categoria_codigo: 'GPR', categoria: 'Gastos de Proyectos', subcategoria: 'Viáticos' },
      { categoria_codigo: 'GAD', categoria: 'Gastos Administrativos', subcategoria: 'Compras hardware' },
      { categoria_codigo: 'GPR', categoria: 'Gastos de Proyectos', subcategoria: 'Compras hardware' },
    ]
    const grupos = agruparPorCategoria(filas)
    expect(grupos.map((g) => g.titulo)).toEqual(['Gastos Administrativos · GAD', 'Gastos de Proyectos · GPR'])
    expect(grupos[1]?.filas.map((x) => x.subcategoria)).toEqual(['Compras hardware', 'Viáticos'])
  })
})

describe('reclasificación D6 (CP-06.2.4)', () => {
  it('directo → general: advertencia con N egresos y monto, vínculos e info de utilidad', () => {
    expect(textos(f({ categoriaCodigo: 'GPR', subcategoriaCodigo: 'SUB001', naturaleza: 'general', grupo: '' }), original, impacto)).toEqual([
      'warn:2 egresos de meses abiertos, $1,500.00, cambian de naturaleza; los meses cerrados no se modifican.',
      'warn:Deja de ser directo y tiene 1 egresos vinculados: el vínculo dejará de contar en márgenes.',
      'info:Reclasificar entre directos y generales mueve $1,500.00 sin cambiar la utilidad operativa.',
    ])
  })
  it('es advertencia: exige confirmar antes de guardar', () => {
    const h = validarSubcategoria(f({ categoriaCodigo: 'GPR', subcategoriaCodigo: 'SUB001', naturaleza: 'general', grupo: '' }), existentes, original, impacto, niveles)
    expect(h.some((x) => x.tipo === 'warn')).toBe(true)
    expect(h.some((x) => x.tipo === 'err')).toBe(false)
  })
  it('cambiar solo el grupo avisa de los egresos pero no del vínculo ni de utilidad', () => {
    expect(textos(f({ categoriaCodigo: 'GPR', subcategoriaCodigo: 'SUB001', grupo: 'licencias' }), original, impacto)).toEqual([
      'warn:2 egresos de meses abiertos, $1,500.00, cambian de naturaleza; los meses cerrados no se modifican.',
    ])
  })
  it('sin cambio de naturaleza ni grupo no hay avisos', () => {
    expect(textos(f({ categoriaCodigo: 'GPR', subcategoriaCodigo: 'SUB001', grupo: 'hardware_materiales' }), original, impacto)).toEqual([])
  })
  it('sin egresos abiertos no hay aviso D6 (solo info de utilidad)', () => {
    const t = textos(f({ categoriaCodigo: 'GPR', subcategoriaCodigo: 'SUB001', naturaleza: 'general', grupo: '' }), original, { ...impacto, abiertos_n: 0, abiertos_vinculados: 0 })
    expect(t).toEqual(['info:Reclasificar entre directos y generales mueve $1,500.00 sin cambiar la utilidad operativa.'])
  })
  it('hacia o desde no operativo no muestra la nota de utilidad', () => {
    const t = textos(f({ categoriaCodigo: 'GPR', subcategoriaCodigo: 'SUB001', naturaleza: 'no_operativo', grupo: '' }), original, impacto)
    expect(t.some((x) => x.startsWith('info:'))).toBe(false)
  })
  it('al crear (sin original) no hay avisos de reclasificación', () => {
    expect(textos(valido, null, impacto)).toEqual([])
  })
  it('grupoDeGuardado: solo los directos llevan grupo', () => {
    expect(grupoDeGuardado(f({ naturaleza: 'general', grupo: 'licencias' }))).toBeNull()
    expect(grupoDeGuardado(valido)).toBe('otros_directos')
  })
})
