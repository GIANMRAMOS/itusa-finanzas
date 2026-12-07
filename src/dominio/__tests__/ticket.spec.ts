import { describe, expect, it } from 'vitest'
import { puedeGuardar } from '../validacion'
import type { FacturaBuscada } from '../egreso'
import {
  accionBolsa,
  calcularTicket,
  consumoBolsa,
  facturaDesdeExcedente,
  facturaDesdeTickets,
  filtrarTickets,
  formTicketVacio,
  formatoHoras,
  horasACobrar,
  horasDelDia,
  origenDeReferencia,
  subtituloHoras,
  tarifaTicket,
  textoCostoHoraTicket,
  textoFacturado,
  totalesADemanda,
  totalesTickets,
  validarTicket,
  type BolsaMes,
  type ContextoTicket,
  type FormTicket,
  type TicketPrellenable,
  type TicketResumen,
} from '../ticket'

const parametros = { fraccion: 0.25, minimo: 0.5, tarifa: 65 }

const tickets: TicketResumen[] = [
  { codigo: 'NJ-48188', fecha: '2026-12-01', tecnico_id: 1, contrato_id: null, horas: 2 },
  { codigo: 'NJ-48190', fecha: '2026-12-03', tecnico_id: 1, contrato_id: null, horas: 12 },
  { codigo: 'NJ-48100', fecha: '2026-10-10', tecnico_id: 5, contrato_id: 1, horas: 6 },
  { codigo: 'NJ-48150', fecha: '2026-11-10', tecnico_id: 5, contrato_id: 1, horas: 13.5 },
]

const facturaBuscada = (extra: Partial<FacturaBuscada> = {}): FacturaBuscada => ({
  buscada: '3886',
  fila: {
    id: 20,
    num: 3886,
    fecha: '2026-12-02',
    estado: 'emitida',
    segmento: 'a_demanda',
    referencia: null,
    total: 300,
    cliente_efectivo_nombre: 'Brickell Dental Group',
  },
  lineas: [{ id: 200, n: 1, servicio_codigo: 'BI:PC:LA', subtotal: 300, margen: 100 }],
  ...extra,
})

const contexto: ContextoTicket = {
  hoy: '2026-12-05',
  periodos: [
    { mes: '2026-09-01', estado: 'cerrado' },
    { mes: '2026-10-01', estado: 'abierto' },
    { mes: '2026-11-01', estado: 'abierto' },
    { mes: '2026-12-01', estado: 'abierto' },
  ],
  tickets,
  tecnicos: [
    { id: 1, nombre: 'Carlos Medina', tipo: 'planilla', costo_hora: 34.7 },
    { id: 5, nombre: 'Ana Ruiz', tipo: 'planilla', costo_hora: 40 },
    { id: 9, nombre: 'Equipo Externo', tipo: 'subcontratado', costo_hora: null },
    { id: 11, nombre: 'Luis Pardo', tipo: 'planilla', costo_hora: null },
  ],
  clientes: [
    { id: 1, nombre: 'Brickell Dental Group', unificado_en: null },
    { id: 4, nombre: 'Otro Cliente', unificado_en: null },
    { id: 5, nombre: 'Brickell Dental', unificado_en: 1 },
  ],
  contratos: [
    { id: 1, codigo: 'CTR-007', cliente_id: 1, inicio: '2026-01-01', fin: '2027-12-31', horas_incluidas: 10, tarifa_extra: 70 },
    { id: 2, codigo: 'CTR-012', cliente_id: 1, inicio: '2025-01-01', fin: '2026-11-30', horas_incluidas: null, tarifa_extra: null },
    { id: 3, codigo: 'CTR-010', cliente_id: 4, inicio: '2026-01-01', fin: null, horas_incluidas: null, tarifa_extra: null },
    { id: 4, codigo: 'CTR-020', cliente_id: 1, inicio: '2027-01-01', fin: null, horas_incluidas: null, tarifa_extra: null },
  ],
  proyectos: [
    { codigo: 'PRY-1287', cliente_id: 1, estado: 'en_curso' },
    { codigo: 'PRY-1100', cliente_id: 1, estado: 'cerrado' },
  ],
  servicios: [{ codigo: 'MI:HD:LA' }, { codigo: 'BI:PC:LA' }],
  parametros,
  factura: null,
}

const formValido = (extra: Partial<FormTicket> = {}): FormTicket => ({
  codigo: 'NJ-48213',
  fecha: '2026-12-05',
  tecnicoId: '1',
  clienteId: '1',
  referencia: 'CTR-007',
  servicio: 'MI:HD:LA',
  lineaFactura: '',
  horas: '5.25',
  ajuste: '',
  descripcion: '',
  ...extra,
})

const textos = (form: FormTicket, ctx: ContextoTicket = contexto): string[] =>
  validarTicket(form, ctx).hallazgos.map((h) => h.texto)

describe('formulario y origen', () => {
  it('formTicketVacio parte de hoy y deja lo demás vacío', () => {
    expect(formTicketVacio('2026-12-05')).toEqual({
      codigo: '',
      fecha: '2026-12-05',
      tecnicoId: '',
      clienteId: '',
      referencia: '',
      servicio: '',
      lineaFactura: '',
      horas: '',
      ajuste: '',
      descripcion: '',
    })
  })

  it('origenDeReferencia: PRY es proyecto; sin referencia o con contrato es NinjaOne', () => {
    expect(origenDeReferencia('PRY-1287')).toBe('proyecto')
    expect(origenDeReferencia('CTR-007')).toBe('ninjaone')
    expect(origenDeReferencia('')).toBe('ninjaone')
  })

  it('formatoHoras usa dos decimales', () => {
    expect(formatoHoras(5.25)).toBe('5.25')
    expect(formatoHoras(12)).toBe('12.00')
  })

  it('textoFacturado traduce el estado de facturación', () => {
    expect(textoFacturado('facturado')).toBe('sí')
    expect(textoFacturado('sin_facturar')).toBe('no')
    expect(textoFacturado('bolsa')).toBe('bolsa')
  })

  it('subtituloHoras explica el redondeo con los parámetros', () => {
    expect(subtituloHoras(parametros)).toBe(
      'Horas a cobrar = máx(0.50 h; horas redondeadas hacia arriba a 0.25 h). Tarifa estándar $65.00/h.',
    )
  })
})

describe('horas a cobrar, tarifa y costo (HU-03.2)', () => {
  it('CP-03.2.1: 0.10 h se cobra el mínimo de 0.50', () => {
    expect(horasACobrar(0.1, '', parametros)).toBe(0.5)
  })
  it('CP-03.2.2: 1.10 h sube a 1.25', () => {
    expect(horasACobrar(1.1, '', parametros)).toBe(1.25)
  })
  it('CP-03.2.3: 1.00 h se queda en 1.00, no en 1.25', () => {
    expect(horasACobrar(1, '', parametros)).toBe(1)
  })
  it('CP-03.2.4: el ajuste manual manda y no se redondea', () => {
    expect(horasACobrar(5, '2.00', parametros)).toBe(2)
    expect(horasACobrar(5, '2,3', parametros)).toBe(2.3)
  })
  it('un ajuste de 0 es válido: se cobra 0.00', () => {
    expect(horasACobrar(5, '0', parametros)).toBe(0)
  })
  it('un ajuste inválido se ignora y se calcula con fracción y mínimo', () => {
    expect(horasACobrar(1.1, 'abc', parametros)).toBe(1.25)
    expect(horasACobrar(1.1, '-1', parametros)).toBe(1.25)
  })
  it('bordes de redondeo: 0.25 → 0.50, 0.51 → 0.75, 12 → 12', () => {
    expect(horasACobrar(0.25, '', parametros)).toBe(0.5)
    expect(horasACobrar(0.51, '', parametros)).toBe(0.75)
    expect(horasACobrar(12, '', parametros)).toBe(12)
  })

  it('CP-03.2.5: la tarifa extra del contrato manda; si no, la estándar', () => {
    expect(tarifaTicket({ tarifa_extra: 70 }, 65)).toBe(70)
    expect(tarifaTicket({ tarifa_extra: null }, 65)).toBe(65)
    expect(tarifaTicket(null, 65)).toBe(65)
  })

  it('CP-03.2.6: el subcontratado muestra «vía egresos»', () => {
    expect(textoCostoHoraTicket({ subcontratado: true, costo_hora: null })).toBe('vía egresos')
    expect(textoCostoHoraTicket({ subcontratado: false, costo_hora: 34.7 })).toBe('$34.70')
  })

  it('calcularTicket de planilla: valor con la tarifa extra y costo sobre las horas invertidas', () => {
    expect(calcularTicket(formValido(), contexto)).toEqual({
      horasCobrar: 5.25,
      tarifa: 70,
      valor: 367.5,
      costoHora: 34.7,
      costo: 182.18,
      margen: 185.32,
      subcontratado: false,
    })
  })

  it('calcularTicket de subcontratado: sin costo hora y costo 0', () => {
    const c = calcularTicket(formValido({ tecnicoId: '9', referencia: '' }), contexto)
    expect(c).toMatchObject({ costoHora: null, costo: 0, subcontratado: true, tarifa: 65, valor: 341.25 })
  })

  it('calcularTicket con el formulario vacío no falla', () => {
    expect(calcularTicket(formTicketVacio('2026-12-05'), contexto)).toMatchObject({ horasCobrar: 0.5, costo: 0 })
  })

  it('el costo usa las horas invertidas, no las a cobrar', () => {
    const c = calcularTicket(formValido({ horas: '1.1', ajuste: '3' }), contexto)
    expect(c.horasCobrar).toBe(3)
    expect(c.costo).toBe(38.17)
  })
})

describe('jornada y bolsa', () => {
  it('horasDelDia suma los tickets del técnico en la fecha', () => {
    expect(horasDelDia(tickets, 1, '2026-12-03')).toBe(12)
    expect(horasDelDia(tickets, 1, '2026-12-04')).toBe(0)
    expect(horasDelDia(tickets, 5, '2026-12-03')).toBe(0)
  })

  it('CP-03.4.1: CTR-007 en noviembre consume 13.5 de 10 h: excedente 3.50 y $245.00', () => {
    const c = consumoBolsa(tickets, { id: 1, horas_incluidas: 10, tarifa_extra: 70 }, '2026-11', 0, 65)
    expect(c).toMatchObject({ previas: 13.5, total: 13.5, excedente: 3.5, monto: 245, anchoPrevio: 100, anchoNuevo: 0 })
    expect(c.texto).toBe(
      '13.50 de 10.00 h consumidas en Nov 2026; con este ticket 13.50 h; 3.50 h excedentes × $70.00 = $245.00 por facturar',
    )
  })

  it('CP-03.4.2: un mes no compensa a otro', () => {
    const oct = consumoBolsa(tickets, { id: 1, horas_incluidas: 10, tarifa_extra: 70 }, '2026-10', 0, 65)
    const nov = consumoBolsa(
      [...tickets.slice(0, 2), { ...tickets[3]!, horas: 13 }],
      { id: 1, horas_incluidas: 10, tarifa_extra: 70 },
      '2026-11',
      0,
      65,
    )
    expect(oct.excedente).toBe(0)
    expect(nov.excedente).toBe(3)
  })

  it('el ticket nuevo suma al consumo y reparte el ancho de la barra', () => {
    const c = consumoBolsa(tickets, { id: 1, horas_incluidas: 10, tarifa_extra: null }, '2026-10', 2.5, 65)
    expect(c).toMatchObject({ previas: 6, total: 8.5, excedente: 0, anchoPrevio: 60, anchoNuevo: 25 })
    expect(c.texto).toBe('6.00 de 10.00 h consumidas en Oct 2026; con este ticket 8.50 h')
  })

  it('sin tarifa extra, el excedente usa la tarifa estándar', () => {
    const c = consumoBolsa(tickets, { id: 1, horas_incluidas: 10, tarifa_extra: null }, '2026-11', 0, 65)
    expect(c.monto).toBe(227.5)
  })

  it('CP-03.4.4: accionBolsa solo permite facturar un excedente pendiente', () => {
    expect(accionBolsa({ excedente: 3.5, facturado: false })).toBe('facturar')
    expect(accionBolsa({ excedente: 0, facturado: false })).toBeNull()
    expect(accionBolsa({ excedente: 3.5, facturado: true })).toBeNull()
  })
})

describe('validarTicket: camino feliz', () => {
  it('CP-03.1.1: sin errores, con el resumen primero y el cálculo del plan', () => {
    const r = validarTicket(formValido(), contexto)
    expect(r.errores).toBe(0)
    expect(r.advertencias).toBe(0)
    expect(r.hallazgos[0]).toEqual({ tipo: 'ok', texto: 'Listo para registrar.' })
    expect(r.calculo).toMatchObject({ horasCobrar: 5.25, tarifa: 70, valor: 367.5, costo: 182.18 })
  })

  it('con CTR-007 con bolsa devuelve el consumo; sin referencia, no', () => {
    expect(validarTicket(formValido(), contexto).bolsa).toMatchObject({ previas: 0, total: 5.25 })
    expect(validarTicket(formValido({ referencia: '' }), contexto).bolsa).toBeNull()
  })

  it('la bolsa de diciembre ya suma los tickets de ese mes del mismo contrato', () => {
    const ctx = { ...contexto, tickets: [...tickets, { codigo: 'NJ-1', fecha: '2026-12-02', tecnico_id: 5, contrato_id: 1, horas: 8 }] }
    const bolsa = validarTicket(formValido(), ctx).bolsa
    expect(bolsa).toMatchObject({ previas: 8, total: 13.25, excedente: 3.25 })
  })
})

describe('validarTicket: errores (CP-03.1.2 y relacionados)', () => {
  it('CP-03.1.2: ticket repetido, técnico sin costo, referencia ajena, servicio y horas inválidos', () => {
    const t = textos(
      formValido({ codigo: 'NJ-48188', tecnicoId: '11', clienteId: '1', referencia: 'CTR-010', servicio: 'BI:ZZ:LA', horas: '14' }),
    )
    expect(t).toContain('El ticket NJ-48188 ya está registrado.')
    expect(t).toContain('Falta el costo hora de Luis Pardo: completa sus horas productivas en Personal.')
    expect(t).toContain('La referencia CTR-010 no es de este cliente.')
    expect(t).toContain('El código de servicio BI:ZZ:LA no existe.')
    expect(t).toContain('Máximo 12 h por ticket.')
    expect(t).not.toContain('Listo para registrar.')
  })

  it('CP-03.1.3: el duplicado no distingue mayúsculas ni espacios', () => {
    expect(textos(formValido({ codigo: ' nj-48188 ' }))).toContain('El ticket nj-48188 ya está registrado.')
  })

  it('sin número de ticket', () => {
    expect(textos(formValido({ codigo: '  ' }))).toContain('Indica el número de ticket.')
  })

  it('fecha inválida, de un mes cerrado y futura', () => {
    expect(textos(formValido({ fecha: '' }))).toContain('Fecha inválida.')
    expect(textos(formValido({ fecha: '2026-09-10' }))).toContain('El mes de 2026-09-10 está cerrado.')
    expect(textos(formValido({ fecha: '2026-12-06' }))).toContain('La fecha no puede ser futura.')
  })

  it('horas en cero o no numéricas y ajuste inválido', () => {
    expect(textos(formValido({ horas: '0' }))).toContain('Las horas deben ser mayores que 0.')
    expect(textos(formValido({ horas: '' }))).toContain('Las horas deben ser mayores que 0.')
    expect(textos(formValido({ ajuste: 'abc' }))).toContain('El ajuste debe ser un número mayor o igual a 0.')
    expect(textos(formValido({ ajuste: '-1' }))).toContain('El ajuste debe ser un número mayor o igual a 0.')
    expect(textos(formValido({ ajuste: '0' }))).toContain('Listo para registrar.')
  })

  it('12 h exactas son válidas', () => {
    expect(textos(formValido({ horas: '12' }))).toContain('Listo para registrar.')
  })

  it('sin técnico, sin cliente y sin servicio', () => {
    const t = textos(formValido({ tecnicoId: '', clienteId: '', referencia: '', servicio: '' }))
    expect(t).toEqual(expect.arrayContaining(['Elige un técnico.', 'Elige un cliente.', 'Elige un código de servicio.']))
  })

  it('HU-03.1 Esc. 5: contrato vencido (por la fecha del ticket), no iniciado y proyecto no en curso', () => {
    expect(textos(formValido({ referencia: 'CTR-012', fecha: '2026-12-05' }))).toContain('El contrato CTR-012 está vencido.')
    expect(textos(formValido({ referencia: 'CTR-012', fecha: '2026-11-20' }))).toContain('Listo para registrar.')
    expect(textos(formValido({ referencia: 'CTR-020' }))).toContain('El contrato CTR-020 aún no inicia (2027-01-01).')
    expect(textos(formValido({ referencia: 'PRY-1100' }))).toContain('El proyecto PRY-1100 no está en curso.')
    expect(textos(formValido({ referencia: 'PRY-1287' }))).toContain('Listo para registrar.')
  })

  it('una referencia de otro cliente o inexistente', () => {
    expect(textos(formValido({ referencia: 'PRY-9999' }))).toContain('La referencia PRY-9999 no es de este cliente.')
    expect(textos(formValido({ clienteId: '4' }))).toContain('La referencia CTR-007 no es de este cliente.')
  })
})

describe('validarTicket: técnico y jornada', () => {
  it('CP-03.1.4: el subcontratado solo informa y no pide costo hora', () => {
    const r = validarTicket(formValido({ tecnicoId: '9' }), contexto)
    expect(r.errores).toBe(0)
    expect(r.hallazgos).toContainEqual({
      tipo: 'info',
      texto: 'Equipo Externo es subcontratado: su costo se registra por sus pagos en egresos.',
    })
    expect(r.calculo.costoHora).toBeNull()
  })

  it('CP-03.1.5: 12 h + 5 h el mismo día pasa de 16 h y exige confirmar', () => {
    const r = validarTicket(formValido({ horas: '5', fecha: '2026-12-03' }), contexto)
    expect(r.hallazgos).toContainEqual({ tipo: 'warn', texto: 'Carlos Medina pasaría de 16 h el 2026-12-03 (17.00 h).' })
    expect(r.advertencias).toBe(1)
    expect(puedeGuardar(r.hallazgos, false)).toBe(false)
    expect(puedeGuardar(r.hallazgos, true)).toBe(true)
  })

  it('el borde: 12 + 4 = 16 h no avisa; 12 + 4.25 sí', () => {
    expect(validarTicket(formValido({ horas: '4', fecha: '2026-12-03' }), contexto).advertencias).toBe(0)
    expect(validarTicket(formValido({ horas: '4.25', fecha: '2026-12-03' }), contexto).advertencias).toBe(1)
  })
})

describe('validarTicket: línea de factura (CP-03.1.6)', () => {
  const conLinea = (lineaFactura: string, factura: FacturaBuscada | null): string[] =>
    textos(formValido({ lineaFactura }), { ...contexto, factura })

  it('formato inválido', () => {
    expect(conLinea('3886', null)).toContain('Escribe la línea como número de factura y línea (ej. 3883-1).')
    expect(conLinea('abc-1', null)).toContain('Escribe la línea como número de factura y línea (ej. 3883-1).')
  })

  it('mientras no hay búsqueda de esa factura no se dice nada', () => {
    expect(conLinea('3886-1', null)).toContain('Listo para registrar.')
    expect(conLinea('3886-1', facturaBuscada({ buscada: '3000' }))).toContain('Listo para registrar.')
  })

  it('la factura no existe, no está emitida o no tiene esa línea', () => {
    expect(conLinea('3886-1', facturaBuscada({ fila: null, lineas: [] }))).toContain('La línea de factura 3886-1 no existe.')
    expect(conLinea('3886-9', facturaBuscada())).toContain('La línea de factura 3886-9 no existe.')
    const borrador = facturaBuscada({ buscada: '3890', fila: { ...facturaBuscada().fila!, num: 3890, estado: 'borrador' }, lineas: [] })
    expect(conLinea('3890-1', borrador)).toContain('La factura de la línea 3890-1 no está emitida.')
  })

  it('la línea es de otro cliente', () => {
    const ajena = facturaBuscada({ fila: { ...facturaBuscada().fila!, cliente_efectivo_nombre: 'Otro Cliente' } })
    expect(conLinea('3886-1', ajena)).toContain('La línea 3886-1 es de otro cliente.')
  })

  it('un cliente unificado se compara por su cliente efectivo', () => {
    const t = textos(formValido({ lineaFactura: '3886-1', clienteId: '5', referencia: '' }), { ...contexto, factura: facturaBuscada() })
    expect(t).not.toContain('La línea 3886-1 es de otro cliente.')
  })

  it('una línea de otra referencia solo advierte', () => {
    const r = validarTicket(formValido({ lineaFactura: '3886-1' }), { ...contexto, factura: facturaBuscada() })
    expect(r.hallazgos).toContainEqual({ tipo: 'warn', texto: 'La línea 3886-1 es de otra referencia (a demanda).' })
    expect(r.errores).toBe(0)
  })

  it('una línea de la misma referencia no avisa', () => {
    const misma = facturaBuscada({ fila: { ...facturaBuscada().fila!, referencia: 'CTR-007' } })
    expect(validarTicket(formValido({ lineaFactura: '3886-1' }), { ...contexto, factura: misma }).advertencias).toBe(0)
  })
})

describe('registro: filtros y totales', () => {
  const fila = (extra: Record<string, unknown>) => ({
    codigo: 'NJ-1',
    fecha: '2026-12-01',
    descripcion: 'Impresora sin conexión',
    cliente_efectivo_nombre: 'Brickell Dental Group',
    tecnico_nombre: 'Carlos Medina',
    horas: 2,
    horas_cobrar: 2,
    valor: 130,
    costo: 69.4,
    ...extra,
  })
  const filas = [
    fila({ codigo: 'NJ-1' }),
    fila({ codigo: 'NJ-2', fecha: '2026-12-04', descripcion: 'Configuración de correo', tecnico_nombre: 'Ana Ruiz' }),
    fila({ codigo: 'NJ-3', fecha: '2026-11-04', cliente_efectivo_nombre: 'Wynwood Design', descripcion: null }),
  ]

  it('sin búsqueda ordena por fecha descendente', () => {
    expect(filtrarTickets(filas, '').map((f) => f.codigo)).toEqual(['NJ-2', 'NJ-1', 'NJ-3'])
  })

  it('busca por ticket, descripción, cliente o técnico, sin tildes ni mayúsculas', () => {
    expect(filtrarTickets(filas, 'configuracion').map((f) => f.codigo)).toEqual(['NJ-2'])
    expect(filtrarTickets(filas, 'WYNWOOD').map((f) => f.codigo)).toEqual(['NJ-3'])
    expect(filtrarTickets(filas, 'ana ruiz').map((f) => f.codigo)).toEqual(['NJ-2'])
    expect(filtrarTickets(filas, 'nj-1').map((f) => f.codigo)).toEqual(['NJ-1'])
    expect(filtrarTickets(filas, 'inexistente')).toEqual([])
  })

  it('totalesTickets suma horas, a cobrar, valor, costo y margen', () => {
    expect(totalesTickets(filas)).toEqual({ horas: 6, horasCobrar: 6, valor: 390, costo: 208.2, margen: 181.8 })
    expect(totalesTickets([])).toEqual({ horas: 0, horasCobrar: 0, valor: 0, costo: 0, margen: 0 })
  })

  it('CP-03.3.1: totalesADemanda cuadra con la suma de las filas', () => {
    expect(
      totalesADemanda([
        { tickets: 3, horas_cobrar: 4.5, monto: 292.5 },
        { tickets: 2, horas_cobrar: 1.5, monto: 97.5 },
      ]),
    ).toEqual({ tickets: 5, horasCobrar: 6, monto: 390 })
  })
})

describe('prellenado de la factura', () => {
  const ticket = (extra: Partial<TicketPrellenable>): TicketPrellenable => ({
    id: 12,
    codigo: 'NJ-48201',
    descripcion: 'Impresora sin conexión',
    servicio_codigo: 'BI:PC:LA',
    horas_cobrar: 1.25,
    tarifa: 65,
    cliente_efectivo_id: 3,
    contrato_id: null,
    proyecto_id: null,
    estado_facturacion: 'sin_facturar',
    ...extra,
  })

  it('CP-03.3.2: una línea por ticket, sin referencia, con la nota', () => {
    const r = facturaDesdeTickets(
      [ticket({ id: 12 }), ticket({ id: 13, codigo: 'NJ-48202', horas_cobrar: 2, descripcion: null }), ticket({ id: 14, codigo: 'NJ-48203' })],
      '2026-12-05',
      '3891',
    )
    expect(r.nota).toBe('Prellenada con 3 tickets a demanda: al emitirla quedarán facturados.')
    expect(r.form).toMatchObject({ num: '3891', fecha: '2026-12-05', clienteId: '3', referencia: '', desde: '', hasta: '' })
    expect(r.form?.lineas).toEqual([
      { servicio: 'BI:PC:LA', descripcion: 'Ticket NJ-48201 — Impresora sin conexión', cantidad: '1.25', precio: '65', tickets: [12] },
      { servicio: 'BI:PC:LA', descripcion: 'Ticket NJ-48202', cantidad: '2', precio: '65', tickets: [13] },
      { servicio: 'BI:PC:LA', descripcion: 'Ticket NJ-48203 — Impresora sin conexión', cantidad: '1.25', precio: '65', tickets: [14] },
    ])
  })

  it('omite los tickets con referencia, ya facturados o de otro cliente', () => {
    const r = facturaDesdeTickets(
      [
        ticket({ id: 12 }),
        ticket({ id: 13, contrato_id: 1 }),
        ticket({ id: 14, proyecto_id: 2 }),
        ticket({ id: 15, estado_facturacion: 'facturado' }),
        ticket({ id: 16, cliente_efectivo_id: 9 }),
      ],
      '2026-12-05',
    )
    expect(r.form?.lineas.map((l) => l.tickets)).toEqual([[12]])
    expect(r.nota).toBe('Prellenada con 1 tickets a demanda: al emitirla quedarán facturados.')
  })

  it('si ninguno sigue pendiente no hay formulario', () => {
    const r = facturaDesdeTickets([ticket({ estado_facturacion: 'facturado' })], '2026-12-05')
    expect(r).toEqual({ form: null, nota: 'Esos tickets ya no están pendientes de facturar.' })
    expect(facturaDesdeTickets([], '2026-12-05').form).toBeNull()
  })

  const bolsa = (extra: Partial<BolsaMes> = {}): BolsaMes => ({
    contrato_id: 1,
    contrato_codigo: 'CTR-007',
    cliente_id: 1,
    servicio_codigo: 'MI:HD:LA',
    mes: '2026-11',
    excedente: 3.5,
    tarifa: 70,
    facturado: false,
    ...extra,
  })

  it('CP-03.4.3: factura del excedente con contrato, periodo del mes y línea', () => {
    const r = facturaDesdeExcedente(bolsa(), '2026-12-05', '3891')
    expect(r.nota).toBe('Factura de horas excedentes de CTR-007.')
    expect(r.form).toMatchObject({ num: '3891', clienteId: '1', referencia: 'CTR-007', desde: '2026-11-01', hasta: '2026-11-30' })
    expect(r.form?.lineas).toEqual([
      { servicio: 'MI:HD:LA', descripcion: 'Horas excedentes — Nov 2026 (3.50 h × $70.00)', cantidad: '3.5', precio: '70' },
    ])
    expect(r.form?.excedente).toEqual({ contratoId: 1, contratoCodigo: 'CTR-007', mes: '2026-11', horas: 3.5 })
  })

  it('acepta el mes como fecha del día 1', () => {
    const r = facturaDesdeExcedente(bolsa({ mes: '2026-11-01' }), '2026-12-05')
    expect(r.form?.hasta).toBe('2026-11-30')
    expect(r.form?.excedente?.mes).toBe('2026-11')
  })

  it('CP-03.4.4: sin excedente o ya facturado no hay formulario', () => {
    expect(facturaDesdeExcedente(bolsa({ excedente: 0 }), '2026-12-05').form).toBeNull()
    expect(facturaDesdeExcedente(bolsa({ facturado: true }), '2026-12-05').form).toBeNull()
  })
})
