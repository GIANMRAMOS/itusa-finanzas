/** Cubre CP-05.4.1 a CP-05.4.5 (dominio de contratos). "Hoy" es siempre el del servidor. */
import { describe, expect, it } from 'vitest'
import {
  estadoContrato,
  etiquetaEstadoContrato,
  filtrarContratos,
  formContratoVacio,
  opcionesCliente,
  seSuperpone,
  textoValorAnual,
  validarContrato,
  type ContextoContrato,
  type FormContrato,
} from '../contrato'

const HOY = '2026-12-06'

describe('estadoContrato (CP-05.4.4)', () => {
  it('sin fecha fin → sin_fecha_fin', () => {
    expect(estadoContrato(null, HOY, 30)).toBe('sin_fecha_fin')
    expect(estadoContrato('', HOY, 30)).toBe('sin_fecha_fin')
  })
  it('fin pasado → vencido', () => {
    expect(estadoContrato('2026-12-05', HOY, 30)).toBe('vencido')
  })
  it('vence en 20 días con alerta de 30 → por_vencer', () => {
    expect(estadoContrato('2026-12-26', HOY, 30)).toBe('por_vencer')
  })
  it('vence hoy no está vencido: es por_vencer', () => {
    expect(estadoContrato(HOY, HOY, 30)).toBe('por_vencer')
  })
  it('el límite de la alerta: 30 días es por_vencer, 31 es vigente', () => {
    expect(estadoContrato('2027-01-05', HOY, 30)).toBe('por_vencer')
    expect(estadoContrato('2027-01-06', HOY, 30)).toBe('vigente')
  })
  it('depende de alerta_dias: el mismo fin es vigente con alerta 10', () => {
    expect(estadoContrato('2026-12-26', HOY, 10)).toBe('vigente')
  })
  it('etiquetas legibles y "—" mientras no hay "hoy" del servidor', () => {
    expect(etiquetaEstadoContrato('2026-12-26', HOY, 30)).toBe('Por vencer')
    expect(etiquetaEstadoContrato('', HOY, 30)).toBe('Sin fecha fin')
    expect(etiquetaEstadoContrato('2027-11-30', null, 30)).toBe('—')
  })
})

describe('seSuperpone', () => {
  it('rangos que se tocan se superponen; separados no', () => {
    expect(seSuperpone({ inicio: '2026-01-01', fin: '2026-12-31' }, { inicio: '2026-12-31', fin: '' })).toBe(true)
    expect(seSuperpone({ inicio: '2026-01-01', fin: '2026-06-30' }, { inicio: '2026-07-01', fin: '2026-12-31' })).toBe(false)
    expect(seSuperpone({ inicio: '2027-01-01', fin: null }, { inicio: '2026-01-01', fin: '2026-12-31' })).toBe(false)
  })
  it('un existente sin fin se superpone con cualquier inicio posterior', () => {
    expect(seSuperpone({ inicio: '2020-01-01', fin: null }, { inicio: '2026-01-01', fin: '2026-12-31' })).toBe(true)
  })
})

const contexto = (c: Partial<ContextoContrato> = {}): ContextoContrato => ({
  clientesActivos: [7, 8],
  codigosServicio: ['MI:HD:LA', 'BI:PC:LA'],
  contratosDelCliente: [],
  migrado: false,
  ...c,
})
const valido: FormContrato = {
  ...formContratoVacio(),
  clienteId: '7',
  servicio: 'MI:HD:LA',
  inicio: '2026-12-01',
  fin: '2027-11-30',
  fee: '1200',
  horas: '10',
  extra: '70',
}
const f = (c: Partial<FormContrato>): FormContrato => ({ ...valido, ...c })
const textos = (form: FormContrato, ctx = contexto()) => validarContrato(form, ctx).map((h) => `${h.tipo}:${h.texto}`)

describe('validarContrato', () => {
  it('Wynwood, MI:HD:LA, 2026-12-01 a 2027-11-30, fee 1200, 10 h, extra 70: sin hallazgos (CP-05.4.1)', () => {
    expect(validarContrato(valido, contexto())).toEqual([])
  })

  it('valor anual del fee: $14,400.00', () => {
    expect(textoValorAnual('1200')).toBe('Valor anual: $14,400.00')
    expect(textoValorAnual('')).toBe('Valor anual: $0.00')
  })

  it('sin cliente, servicio ni inicio son errores', () => {
    const t = textos(f({ clienteId: '', servicio: '', inicio: '', fin: '2027-01-01' }))
    expect(t).toContain('err:Elige un cliente.')
    expect(t).toContain('err:Elige el servicio base.')
    expect(t).toContain('err:Indica la fecha de inicio.')
  })

  it('un cliente fuera de los elegibles (inactivo o unificado) no vale (HU-05.2 esc. 3)', () => {
    expect(textos(f({ clienteId: '99' }))).toContain('err:Elige un cliente.')
  })

  it('sin fecha fin es advertencia', () => {
    expect(textos(f({ fin: '' }))).toEqual(['warn:Sin fecha fin: el contrato no podrá marcarse como vencido.'])
  })

  it('fin igual o anterior al inicio: error; en contrato migrado, advertencia con sufijo', () => {
    expect(textos(f({ fin: '2026-12-01' }))).toEqual(['err:El fin (2026-12-01) debe ser posterior al inicio (2026-12-01).'])
    expect(textos(f({ fin: '2026-11-01' }), contexto({ migrado: true }))).toEqual([
      'warn:El fin (2026-11-01) debe ser posterior al inicio (2026-12-01). Contrato migrado: solo advertencia.',
    ])
  })

  it('el fee debe ser mayor que 0', () => {
    expect(textos(f({ fee: '0' }))).toEqual(['err:El fee mensual debe ser mayor que $0.'])
    expect(textos(f({ fee: '' }))).toEqual(['err:El fee mensual debe ser mayor que $0.'])
  })

  it('horas incluidas sin tarifa extra es error (CP-05.4.2)', () => {
    expect(textos(f({ horas: '10', extra: '' }))).toEqual(['err:Con horas incluidas, indica la tarifa por hora extra.'])
  })

  it('horas incluidas en 0 o negativas es error', () => {
    expect(textos(f({ horas: '0' }))).toContain('err:Las horas incluidas deben ser mayores que 0.')
    expect(textos(f({ horas: '-3' }))).toContain('err:Las horas incluidas deben ser mayores que 0.')
  })

  it('sin horas no se pide tarifa extra', () => {
    expect(textos(f({ horas: '', extra: '' }))).toEqual([])
  })

  it('superposición con otro contrato del cliente: advertencia con el texto exacto (CP-05.4.3)', () => {
    const ctx = contexto({ contratosDelCliente: [{ codigo: 'CTR-001', inicio: '2026-01-01', fin: '2026-12-31' }] })
    expect(textos(valido, ctx)).toEqual(['warn:Se superpone con CTR-001 (2026-01-01 a 2026-12-31) del mismo cliente.'])
  })

  it('el contrato superpuesto sin fin dice "sin fin"', () => {
    const ctx = contexto({ contratosDelCliente: [{ codigo: 'CTR-002', inicio: '2025-01-01', fin: null }] })
    expect(textos(valido, ctx)).toEqual(['warn:Se superpone con CTR-002 (2025-01-01 a sin fin) del mismo cliente.'])
  })
})

describe('filtrarContratos (CP-05.4.5)', () => {
  const filas = [
    { codigo: 'CTR-001', cliente_nombre: 'Wynwood Design Co', estado: 'vigente', incompleto: false },
    { codigo: 'CTR-002', cliente_nombre: 'Reardon Yacht', estado: 'sin_fecha_fin', incompleto: true },
    { codigo: 'CTR-003', cliente_nombre: 'Álamo Tech', estado: 'por_vencer', incompleto: false },
    { codigo: 'CTR-004', cliente_nombre: 'SBK Legal', estado: 'vencido', incompleto: true },
  ]
  const codigos = (chip: string, q = '') => filtrarContratos(filas, chip, q).map((k) => k.codigo)

  it('Requieren atención = todo lo que no es vigente', () => {
    expect(codigos('Requieren atención')).toEqual(['CTR-002', 'CTR-003', 'CTR-004'])
  })
  it('Incompletos usa la marca de la vista', () => {
    expect(codigos('Incompletos')).toEqual(['CTR-002', 'CTR-004'])
  })
  it('chips por estado', () => {
    expect(codigos('Vigente')).toEqual(['CTR-001'])
    expect(codigos('Por vencer')).toEqual(['CTR-003'])
    expect(codigos('Vencido')).toEqual(['CTR-004'])
    expect(codigos('Sin fecha fin')).toEqual(['CTR-002'])
    expect(codigos('Todos')).toHaveLength(4)
  })
  it('búsqueda por código o cliente sin tildes', () => {
    expect(codigos('Todos', 'alamo')).toEqual(['CTR-003'])
    expect(codigos('Todos', 'ctr-004')).toEqual(['CTR-004'])
  })
})

describe('opcionesCliente (HU-05.2 esc. 3)', () => {
  const clientes = [
    { id: 1, nombre: 'Reardon Yacht', estado: 'activo', unificado_en: null },
    { id: 2, nombre: 'Reardon Yatch', estado: 'inactivo', unificado_en: 1 },
    { id: 3, nombre: 'Beta Corp', estado: 'inactivo', unificado_en: null },
    { id: 4, nombre: 'Alfa SA', estado: 'activo', unificado_en: null },
  ]
  it('solo ofrece activos no unificados, ordenados, tras "Elige un cliente"', () => {
    expect(opcionesCliente(clientes, '')).toEqual([
      { valor: '', texto: 'Elige un cliente' },
      { valor: '4', texto: 'Alfa SA' },
      { valor: '1', texto: 'Reardon Yacht' },
    ])
  })
  it('un cliente unificado no aparece como opción activa', () => {
    expect(opcionesCliente(clientes, '').map((o) => o.valor)).not.toContain('2')
  })
  it('si el contrato ya tiene un cliente unificado o inactivo, se antepone con su motivo', () => {
    expect(opcionesCliente(clientes, '2')[1]).toEqual({ valor: '2', texto: 'Reardon Yatch (unificado)' })
    expect(opcionesCliente(clientes, '3')[1]).toEqual({ valor: '3', texto: 'Beta Corp (inactivo)' })
    expect(opcionesCliente(clientes, '4').filter((o) => o.valor === '4')).toHaveLength(1)
  })
})
