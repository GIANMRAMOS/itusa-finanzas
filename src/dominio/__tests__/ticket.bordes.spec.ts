/** Bordes de EP-03 que completan ticket.spec.ts: coma decimal, horas negativas o fuera de rango, bolsa en el límite. */
import { describe, expect, it } from 'vitest'
import { calcularTicket, consumoBolsa, horasACobrar, validarTicket, type ContextoTicket, type FormTicket } from '../ticket'

const parametros = { fraccion: 0.25, minimo: 0.5, tarifa: 65 }

const contexto: ContextoTicket = {
  hoy: '2026-12-05',
  periodos: [{ mes: '2026-12-01', estado: 'abierto' }],
  tickets: [],
  tecnicos: [{ id: 1, nombre: 'Carlos Medina', tipo: 'planilla', costo_hora: 34.7 }],
  clientes: [{ id: 1, nombre: 'Brickell Dental Group', unificado_en: null }],
  contratos: [
    { id: 1, codigo: 'CTR-007', cliente_id: 1, inicio: '2026-01-01', fin: '2027-12-31', horas_incluidas: 10, tarifa_extra: 70 },
  ],
  proyectos: [],
  servicios: [{ codigo: 'MI:HD:LA' }],
  parametros,
  factura: null,
}

const form = (extra: Partial<FormTicket> = {}): FormTicket => ({
  codigo: 'NJ-1', fecha: '2026-12-05', tecnicoId: '1', clienteId: '1', referencia: 'CTR-007', servicio: 'MI:HD:LA',
  lineaFactura: '', horas: '5.25', ajuste: '', descripcion: '', ...extra,
})
const textos = (f: FormTicket): string[] => validarTicket(f, contexto).hallazgos.map((h) => h.texto)

describe('horas con coma decimal', () => {
  it('"5,25" se lee como 5.25 y calcula igual que con punto', () => {
    const coma = validarTicket(form({ horas: '5,25' }), contexto)
    const punto = validarTicket(form({ horas: '5.25' }), contexto)
    expect(coma.errores).toBe(0)
    expect(coma.calculo).toEqual(punto.calculo)
    expect(coma.calculo.horasCobrar).toBe(5.25)
  })

  it('un ajuste con coma se respeta sin redondeo', () => {
    expect(horasACobrar(5, '1,3', parametros)).toBe(1.3)
    expect(validarTicket(form({ ajuste: '1,3' }), contexto).calculo.horasCobrar).toBe(1.3)
  })
})

describe('horas fuera de rango', () => {
  it.each(['-1', '-0.25', '0', '0.00', 'abc'])('"%s" horas se rechaza con "mayores que 0"', (h) => {
    expect(textos(form({ horas: h }))).toContain('Las horas deben ser mayores que 0.')
  })

  it('12.01 pasa del máximo y 12.00 no', () => {
    expect(textos(form({ horas: '12.01' }))).toContain('Máximo 12 h por ticket.')
    expect(textos(form({ horas: '12.00' }))).not.toContain('Máximo 12 h por ticket.')
  })

  it('el ajuste de 1000 o más es inválido y 999.99 es válido', () => {
    expect(textos(form({ ajuste: '1000' }))).toContain('El ajuste debe ser un número mayor o igual a 0.')
    expect(textos(form({ ajuste: '999.99' }))).toContain('Listo para registrar.')
  })

  it('con errores no hay "Listo para registrar."', () => {
    expect(textos(form({ horas: '0' }))).not.toContain('Listo para registrar.')
  })
})

describe('fracción y mínimo de cobro', () => {
  it('el mínimo manda bajo 0.50 h y la fracción sube hacia arriba', () => {
    expect(horasACobrar(0.01, '', parametros)).toBe(0.5)
    expect(horasACobrar(0.5, '', parametros)).toBe(0.5)
    expect(horasACobrar(0.76, '', parametros)).toBe(1)
    expect(horasACobrar(2.01, '', parametros)).toBe(2.25)
  })

  it('con otros parámetros (fracción 0.5, mínimo 1) se aplican esos', () => {
    const p = { fraccion: 0.5, minimo: 1 }
    expect(horasACobrar(0.2, '', p)).toBe(1)
    expect(horasACobrar(1.1, '', p)).toBe(1.5)
  })

  it('un ajuste de 0 cobra 0.00 aunque el mínimo sea 0.50, y el valor es 0', () => {
    const c = calcularTicket(form({ ajuste: '0' }), contexto)
    expect(c.horasCobrar).toBe(0)
    expect(c.valor).toBe(0)
  })
})

describe('excedente de la bolsa en el límite', () => {
  const contrato = { id: 1, horas_incluidas: 10, tarifa_extra: 70 }
  const mes = (horas: number) => [{ codigo: 'A', fecha: '2026-11-10', tecnico_id: 1, contrato_id: 1, horas }]

  it('exactamente 10 de 10 h: sin excedente', () => {
    const c = consumoBolsa(mes(10), contrato, '2026-11', 0, 65)
    expect(c).toMatchObject({ total: 10, excedente: 0, monto: 0, anchoPrevio: 100 })
    expect(c.texto).not.toContain('por facturar')
  })

  it('un ticket nuevo que completa justo la bolsa no genera excedente; 0.25 h más sí', () => {
    expect(consumoBolsa(mes(7.5), contrato, '2026-11', 2.5, 65).excedente).toBe(0)
    const c = consumoBolsa(mes(7.5), contrato, '2026-11', 2.75, 65)
    expect(c.excedente).toBe(0.25)
    expect(c.monto).toBe(17.5)
  })

  it('tickets de otro contrato o de otro mes no cuentan', () => {
    const otros = [
      { codigo: 'B', fecha: '2026-10-10', tecnico_id: 1, contrato_id: 1, horas: 9 },
      { codigo: 'C', fecha: '2026-11-10', tecnico_id: 1, contrato_id: 2, horas: 9 },
    ]
    expect(consumoBolsa(otros, contrato, '2026-11', 2, 65).previas).toBe(0)
  })
})
