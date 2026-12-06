/** Cubre CP-06.1.1 a CP-06.1.5 (dominio de personal). */
import { describe, expect, it } from 'vitest'
import {
  costoHora,
  costoMensual,
  formTecnicoVacio,
  rolDeTecnico,
  textoCostoHora,
  totalPlanilla,
  validarTecnico,
  type FormTecnico,
  type TecnicoExistente,
} from '../tecnico'

const existentes: TecnicoExistente[] = [
  { id: 1, nombre: 'Carlos Ruiz', puesto: 'Técnico N2', tipo: 'planilla' },
  { id: 2, nombre: 'Lucía Gómez', puesto: null, tipo: 'subcontratado' },
]
const valido: FormTecnico = { ...formTecnicoVacio(), nombre: 'Marta Díaz', pago: '4000', cargas: '20', otros: '100', horas: '160' }
const f = (c: Partial<FormTecnico>): FormTecnico => ({ ...valido, ...c })
const textos = (form: FormTecnico, migrado = false, idActual: number | null = null) =>
  validarTecnico(form, existentes, { migrado, idActual }).map((h) => `${h.tipo}:${h.texto}`)

describe('costo mensual y costo hora', () => {
  it('4000, 20%, 100 → $4,900.00 y $30.63/h (CP-06.1.1)', () => {
    expect(costoMensual(4000, 20, 100)).toBe(4900)
    expect(costoHora(4900, 160)).toBe(30.63)
    expect(textoCostoHora(valido)).toBe('$30.63')
  })
  it('cargas de 0% y otros 0: costo mensual = pago', () => {
    expect(costoMensual(3000, 0, 0)).toBe(3000)
  })
  it('sin ruido de flotante: 1000 con 7% de cargas', () => {
    expect(costoMensual(1000, 7, 0)).toBe(1070)
  })
  it('sin horas válidas no hay costo hora (CP-06.1.3)', () => {
    expect(costoHora(4900, 0)).toBeNull()
    expect(costoHora(4900, NaN)).toBeNull()
    expect(textoCostoHora(f({ horas: '' }))).toBe('falta')
  })
  it('subcontratado: "vía egresos"', () => {
    expect(textoCostoHora(f({ tipo: 'subcontratado', horas: '' }))).toBe('vía egresos')
  })
  it('acepta coma decimal y campos vacíos como 0', () => {
    expect(textoCostoHora(f({ pago: '4000,50', cargas: '', otros: '' }))).toBe('$25.00')
  })
})

describe('validarTecnico', () => {
  it('4000/20/100/160 es válido sin hallazgos (CP-06.1.1)', () => {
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
  it('pago en 0 o vacío', () => {
    expect(textos(f({ pago: '0' }))).toEqual(['err:El pago mensual debe ser mayor que $0.'])
    expect(textos(f({ pago: '' }))).toEqual(['err:El pago mensual debe ser mayor que $0.'])
  })
  it('cargas de 120 es error (CP-06.1.2); 100 y 0 son válidas', () => {
    expect(textos(f({ cargas: '120' }))).toEqual(['err:Las cargas deben estar entre 0% y 100%.'])
    expect(textos(f({ cargas: '-1' }))).toEqual(['err:Las cargas deben estar entre 0% y 100%.'])
    expect(textos(f({ cargas: '100' }))).toEqual([])
    expect(textos(f({ cargas: '0' }))).toEqual([])
  })
  it('planilla sin horas es error (CP-06.1.3)', () => {
    expect(textos(f({ horas: '' }))).toEqual(['err:Indica las horas productivas al mes: sin ellas no hay costo hora.'])
  })
  it('horas fuera de 1 a 220', () => {
    const msg = 'err:Las horas productivas deben estar entre 1 y 220.'
    expect(textos(f({ horas: '0' }))).toEqual([msg])
    expect(textos(f({ horas: '221' }))).toEqual([msg])
    expect(textos(f({ horas: '220' }))).toEqual([])
    expect(textos(f({ horas: '1' }))).toEqual([])
  })
  it('subcontratado sin horas: solo info, sin error (CP-06.1.4)', () => {
    expect(textos(f({ tipo: 'subcontratado', horas: '' }))).toEqual([
      'info:Subcontratado: su costo hora no aplica; se costea por sus pagos en egresos.',
    ])
  })
})

describe('totalPlanilla (CP-06.1.5)', () => {
  it('excluye subcontratados de pago y de costo mensual', () => {
    const filas = [
      { tipo: 'planilla', pago: 4000, cargas_pct: 20, otros: 100 },
      { tipo: 'planilla', pago: 3000, cargas_pct: 0, otros: 0 },
      { tipo: 'subcontratado', pago: 9999, cargas_pct: 0, otros: 0 },
    ]
    expect(totalPlanilla(filas)).toEqual({ pago: 7000, costoMensual: 7900 })
  })
  it('sin filas: ceros', () => {
    expect(totalPlanilla([])).toEqual({ pago: 0, costoMensual: 0 })
  })
})

describe('rolDeTecnico', () => {
  it('usa el puesto y, si falta, el tipo', () => {
    expect(rolDeTecnico('Técnico N2', 'planilla')).toBe('Técnico N2')
    expect(rolDeTecnico('  ', 'planilla')).toBe('Planilla')
    expect(rolDeTecnico(null, 'subcontratado')).toBe('Subcontratado')
  })
})
