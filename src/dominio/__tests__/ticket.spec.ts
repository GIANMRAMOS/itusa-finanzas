import { describe, expect, it } from 'vitest'
import { filtrarTickets, formatoHoras, subtituloHoras, textoCostoHoraTicket, totalesTickets } from '../ticket'

describe('formato y textos', () => {
  it('formatoHoras usa dos decimales', () => {
    expect(formatoHoras(5.25)).toBe('5.25')
    expect(formatoHoras(12)).toBe('12.00')
  })

  it('subtituloHoras avisa que las horas llegarán por NinjaOne', () => {
    expect(subtituloHoras()).toBe('Las horas llegarán por la carga de NinjaOne.')
  })

  it('CP-03.2.6: el subcontratado muestra «vía egresos» y el de planilla su costo hora', () => {
    expect(textoCostoHoraTicket({ subcontratado: true, costo_hora: null })).toBe('vía egresos')
    expect(textoCostoHoraTicket({ subcontratado: false, costo_hora: 34.7 })).toBe('$34.70')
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

  it('totalesTickets suma horas y costo', () => {
    expect(totalesTickets(filas)).toEqual({ horas: 6, costo: 208.2 })
    expect(totalesTickets([])).toEqual({ horas: 0, costo: 0 })
  })
})
