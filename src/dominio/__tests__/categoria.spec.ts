/** Cubre CP-06.2.1 a CP-06.2.4 y D6 (dominio de categorías de gasto). */
import { describe, expect, it } from 'vitest'
import {
  CATEGORIA_NUEVA,
  categoriaElegida,
  formSubcategoriaVacio,
  grupoDeGuardado,
  validarSubcategoria,
  type FormSubcategoria,
  type ImpactoReclasificacion,
  type SubcategoriaOriginal,
} from '../categoria'

const existentes = [
  { id: 1, subcategoria: 'Hardware' },
  { id: 2, subcategoria: 'Licencias de software' },
]
const valido: FormSubcategoria = {
  ...formSubcategoriaVacio(),
  categoria: 'Proyectos',
  subcategoria: 'Viáticos de proyecto',
  naturaleza: 'directo',
  grupo: 'otros_directos',
}
const f = (c: Partial<FormSubcategoria>): FormSubcategoria => ({ ...valido, ...c })
const textos = (
  form: FormSubcategoria,
  original?: SubcategoriaOriginal | null,
  impacto?: ImpactoReclasificacion | null,
) => validarSubcategoria(form, existentes, original, impacto).map((h) => `${h.tipo}:${h.texto}`)

const original: SubcategoriaOriginal = { id: 1, naturaleza: 'directo', grupo: 'hardware_materiales' }
const impacto: ImpactoReclasificacion = { abiertos_n: 2, abiertos_monto: 1500, abiertos_vinculados: 1 }

describe('validarSubcategoria', () => {
  it('"Viáticos de proyecto" Directo / Otros directos es válida (CP-06.2.1)', () => {
    expect(textos(valido)).toEqual([])
  })
  it('directa sin grupo es error (CP-06.2.2)', () => {
    expect(textos(f({ grupo: '' }))).toEqual(['err:Una subcategoría directa necesita grupo.'])
  })
  it('general o no operativa no necesitan grupo', () => {
    expect(textos(f({ naturaleza: 'general', grupo: '' }))).toEqual([])
    expect(textos(f({ naturaleza: 'no_operativo', grupo: '' }))).toEqual([])
  })
  it('subcategoría repetida sin importar mayúsculas ni tildes (CP-06.2.3)', () => {
    expect(textos(f({ subcategoria: 'HARDWARE' }))).toEqual(['err:La subcategoría «HARDWARE» ya existe.'])
    expect(textos(f({ subcategoria: 'licencias de SOFTWARE' }))).toHaveLength(1)
  })
  it('al editar, su propio nombre no cuenta como repetido', () => {
    expect(textos(f({ subcategoria: 'Hardware', grupo: 'hardware_materiales' }), original)).toEqual([])
  })
  it('categoría y subcategoría vacías o muy cortas', () => {
    expect(textos(f({ categoria: '', subcategoria: 'a' }))).toEqual(['err:Indica la categoría.', 'err:Indica la subcategoría.'])
  })
  it('"Nueva categoría…" exige escribir el nombre', () => {
    expect(textos(f({ categoria: CATEGORIA_NUEVA, categoriaNueva: '  ' }))).toEqual(['err:Indica la categoría.'])
    expect(textos(f({ categoria: CATEGORIA_NUEVA, categoriaNueva: 'Viajes' }))).toEqual([])
    expect(categoriaElegida(f({ categoria: CATEGORIA_NUEVA, categoriaNueva: ' Viajes ' }))).toBe('Viajes')
  })
})

describe('reclasificación D6 (CP-06.2.4)', () => {
  it('directo → general: advertencia con N egresos y monto, vínculos e info de utilidad', () => {
    expect(textos(f({ subcategoria: 'Hardware', naturaleza: 'general', grupo: '' }), original, impacto)).toEqual([
      'warn:2 egresos de meses abiertos, $1,500.00, cambian de naturaleza; los meses cerrados no se modifican.',
      'warn:Deja de ser directo y tiene 1 egresos vinculados: el vínculo dejará de contar en márgenes.',
      'info:Reclasificar entre directos y generales mueve $1,500.00 sin cambiar la utilidad operativa.',
    ])
  })
  it('es advertencia: exige confirmar antes de guardar', () => {
    const h = validarSubcategoria(f({ subcategoria: 'Hardware', naturaleza: 'general', grupo: '' }), existentes, original, impacto)
    expect(h.some((x) => x.tipo === 'warn')).toBe(true)
    expect(h.some((x) => x.tipo === 'err')).toBe(false)
  })
  it('cambiar solo el grupo avisa de los egresos pero no del vínculo ni de utilidad', () => {
    expect(textos(f({ subcategoria: 'Hardware', grupo: 'licencias' }), original, impacto)).toEqual([
      'warn:2 egresos de meses abiertos, $1,500.00, cambian de naturaleza; los meses cerrados no se modifican.',
    ])
  })
  it('sin cambio de naturaleza ni grupo no hay avisos', () => {
    expect(textos(f({ subcategoria: 'Hardware', grupo: 'hardware_materiales' }), original, impacto)).toEqual([])
  })
  it('sin egresos abiertos no hay aviso D6 (solo info de utilidad)', () => {
    const t = textos(f({ subcategoria: 'Hardware', naturaleza: 'general', grupo: '' }), original, { ...impacto, abiertos_n: 0, abiertos_vinculados: 0 })
    expect(t).toEqual(['info:Reclasificar entre directos y generales mueve $1,500.00 sin cambiar la utilidad operativa.'])
  })
  it('hacia o desde no operativo no muestra la nota de utilidad', () => {
    const t = textos(f({ subcategoria: 'Hardware', naturaleza: 'no_operativo', grupo: '' }), original, impacto)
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
