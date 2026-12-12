/** Cubre el dominio de personal: costo hora registrado y horas disponibles (CP-06.1.1 a CP-06.1.4). */
import { describe, expect, it } from 'vitest'
import {
  formTecnicoVacio,
  rolDeTecnico,
  textoCostoHora,
  validarTecnico,
  type FormTecnico,
  type TecnicoExistente,
} from '../tecnico'

const existentes: TecnicoExistente[] = [
  { id: 1, nombre: 'Carlos Ruiz', puesto: 'Técnico N2', tipo: 'planilla' },
  { id: 2, nombre: 'Lucía Gómez', puesto: null, tipo: 'subcontratado' },
]
const valido: FormTecnico = { ...formTecnicoVacio(), nombre: 'Marta Díaz', costoHora: '30.63', horasDisponibles: '160' }
const f = (c: Partial<FormTecnico>): FormTecnico => ({ ...valido, ...c })
const textos = (form: FormTecnico, migrado = false, idActual: number | null = null) =>
  validarTecnico(form, existentes, { migrado, idActual }).map((h) => `${h.tipo}:${h.texto}`)

describe('textoCostoHora', () => {
  it('muestra el costo hora registrado en dólares (CP-06.1.1)', () => {
    expect(textoCostoHora(valido)).toBe('$30.63')
  })
  it('acepta coma decimal', () => {
    expect(textoCostoHora(f({ costoHora: '25,50' }))).toBe('$25.50')
  })
  it('vacío o inválido: "falta"', () => {
    expect(textoCostoHora(f({ costoHora: '' }))).toBe('falta')
    expect(textoCostoHora(f({ costoHora: 'abc' }))).toBe('falta')
    expect(textoCostoHora(f({ costoHora: '-1' }))).toBe('falta')
  })
  it('subcontratado: "vía egresos"', () => {
    expect(textoCostoHora(f({ tipo: 'subcontratado', costoHora: '' }))).toBe('vía egresos')
  })
})

describe('validarTecnico', () => {
  it('costo hora y horas disponibles válidos: sin hallazgos (CP-06.1.1)', () => {
    expect(textos(valido)).toEqual([])
  })
  it('nombre corto', () => {
    expect(textos(f({ nombre: 'Al' }))).toEqual(['err:Indica el nombre.'])
  })
  it('nombre repetido: error con el rol; migrado: advertencia con sufijo', () => {
    expect(textos(f({ nombre: 'carlos  ruiz' }))).toEqual(['err:«carlos  ruiz» ya existe como Técnico N2.'])
    expect(textos(f({ nombre: 'Lucía Gomez' }))).toEqual(['err:«Lucía Gomez» ya existe como Subcontratado.'])
    expect(textos(f({ nombre: 'Carlos Ruiz' }), true)).toEqual([
      'warn:«Carlos Ruiz» ya existe como Técnico N2. Registro migrado: confirma si son la misma persona en dos roles.',
    ])
  })
  it('editar al mismo técnico no cuenta como repetido', () => {
    expect(textos(f({ nombre: 'Carlos Ruiz' }), false, 1)).toEqual([])
  })
  it('planilla sin costo hora es error', () => {
    expect(textos(f({ costoHora: '' }))).toEqual(['err:Indica el costo hora.'])
    expect(textos(f({ costoHora: '   ' }))).toEqual(['err:Indica el costo hora.'])
  })
  it('costo hora negativo es error; cero es válido', () => {
    expect(textos(f({ costoHora: '-5' }))).toEqual(['err:El costo hora no puede ser negativo.'])
    expect(textos(f({ costoHora: '0' }))).toEqual([])
  })
  it('planilla sin horas disponibles es error (CP-06.1.3)', () => {
    expect(textos(f({ horasDisponibles: '' }))).toEqual(['err:Indica las horas disponibles al mes.'])
  })
  it('horas disponibles fuera de 1 a 220', () => {
    const msg = 'err:Las horas disponibles deben estar entre 1 y 220.'
    expect(textos(f({ horasDisponibles: '0' }))).toEqual([msg])
    expect(textos(f({ horasDisponibles: '221' }))).toEqual([msg])
    expect(textos(f({ horasDisponibles: '220' }))).toEqual([])
    expect(textos(f({ horasDisponibles: '1' }))).toEqual([])
  })
  it('subcontratado sin costo hora ni horas: solo info, sin error (CP-06.1.4)', () => {
    expect(textos(f({ tipo: 'subcontratado', costoHora: '', horasDisponibles: '' }))).toEqual([
      'info:Subcontratado: su costo hora no aplica; se costea por sus pagos en egresos.',
    ])
  })
})

describe('rolDeTecnico', () => {
  it('usa el puesto y, si falta, el tipo', () => {
    expect(rolDeTecnico('Técnico N2', 'planilla')).toBe('Técnico N2')
    expect(rolDeTecnico('  ', 'planilla')).toBe('Planilla')
    expect(rolDeTecnico(null, 'subcontratado')).toBe('Subcontratado')
  })
})
