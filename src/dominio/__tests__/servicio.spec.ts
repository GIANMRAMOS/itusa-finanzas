/** Cubre CP-05.3.1 a CP-05.3.6 (dominio de servicios). */
import { describe, expect, it } from 'vitest'
import {
  chipsServicio,
  estadoDeChip,
  deducirLineaTipo,
  filtrarServicios,
  serviciosOfrecibles,
  formServicioVacio,
  lineaDeChip,
  normalizarCodigo,
  validarServicio,
  type FormServicio,
} from '../servicio'

const existentes = ['BI:PC:LA', 'NC:CB:LA', 'MI:HD:LA']
const form = (c: Partial<FormServicio>): FormServicio => ({
  ...formServicioVacio(),
  codigo: 'CI:BK:LA',
  nombre: 'Restauración de respaldo',
  precio: '350',
  ...c,
})
const textos = (f: FormServicio, actual?: string) => validarServicio(f, existentes, actual).map((h) => h.texto)

describe('validarServicio', () => {
  it('CI:BK:LA "Restauración de respaldo" a 350 es válido (CP-05.3.1)', () => {
    expect(validarServicio(form({}), existentes)).toEqual([])
  })

  it('el código se normaliza con trim y mayúsculas', () => {
    expect(normalizarCodigo('  ci:bk:la ')).toBe('CI:BK:LA')
    expect(textos(form({ codigo: ' ci:bk:la ' }))).toEqual([])
  })

  it('"CIBK" no tiene el formato LÍNEA:SUBSERVICIO:TIPO (CP-05.3.2)', () => {
    expect(textos(form({ codigo: 'CIBK' }))).toEqual([
      'El código debe tener el formato LÍNEA:SUBSERVICIO:TIPO, por ejemplo BI:PC:LA.',
    ])
  })

  it('subservicio de más de 2 letras o con números se rechaza (alineado con la BD)', () => {
    expect(textos(form({ codigo: 'CI:BKX:LA' }))[0]).toMatch(/^El código debe tener el formato/)
    expect(textos(form({ codigo: 'CI:B1:LA' }))[0]).toMatch(/^El código debe tener el formato/)
  })

  it('prefijo inexistente "ZZ" (CP-05.3.3)', () => {
    expect(textos(form({ codigo: 'ZZ:PC:LA' }))).toEqual(['El prefijo ZZ no es una línea de servicio.'])
  })

  it('tipo "XX" (CP-05.3.4)', () => {
    expect(textos(form({ codigo: 'BI:PC:XX' }))).toEqual(['El tipo debe ser LA, LI o HW.'])
  })

  it('código repetido "BI:PC:LA" (CP-05.3.5), pero editar el mismo no cuenta', () => {
    expect(textos(form({ codigo: 'bi:pc:la' }))).toEqual(['El código BI:PC:LA ya existe.'])
    expect(textos(form({ codigo: 'BI:PC:LA' }), 'BI:PC:LA')).toEqual([])
  })

  it('el nombre necesita al menos 3 caracteres', () => {
    expect(textos(form({ nombre: ' ab ' }))).toEqual(['Indica un nombre comercial.'])
  })

  it('el precio vacío, no numérico o negativo es error; 0 y coma decimal son válidos', () => {
    const msg = 'El precio referencial debe ser ≥ $0.'
    expect(textos(form({ precio: '' }))).toEqual([msg])
    expect(textos(form({ precio: 'abc' }))).toEqual([msg])
    expect(textos(form({ precio: '-1' }))).toEqual([msg])
    expect(textos(form({ precio: '0' }))).toEqual([])
    expect(textos(form({ precio: '12,5' }))).toEqual([])
  })
})

describe('deducirLineaTipo', () => {
  it('CI:BK:LA → línea y tipo', () => {
    expect(deducirLineaTipo('CI:BK:LA')).toBe('Cloud IT Services for Business · Mano de obra')
    expect(deducirLineaTipo('mi:hd:hw')).toBe('Managed IT Services for Business · Hardware')
  })
  it('devuelve "—" si no se puede deducir', () => {
    expect(deducirLineaTipo('CIBK')).toBe('—')
    expect(deducirLineaTipo('ZZ:PC:LA')).toBe('—')
    expect(deducirLineaTipo('')).toBe('—')
  })
  it('tipo desconocido → línea con "—"', () => {
    expect(deducirLineaTipo('BI:PC:XX')).toBe('Business IT Support Services · —')
  })
})

describe('chips y filtro (CP-05.3.6)', () => {
  const filas = [
    { codigo: 'NC:CB:LA', nombre: 'Cableado estructurado', linea: 'NC' },
    { codigo: 'NC:CB:HW', nombre: 'Material de cableado', linea: 'NC' },
    { codigo: 'BI:PC:LA', nombre: 'Soporte de PC', linea: 'BI' },
  ]
  it('los chips son Todas, las 6 líneas y los estados', () => {
    expect(chipsServicio()).toEqual([
      'Todas',
      'Managed IT (MI)',
      'Business IT Support (BI)',
      'Network Cabling (NC)',
      'IT Networking (IN)',
      'Cloud IT (CI)',
      'Apps Development (AD)',
      'Activos',
      'Inactivos',
    ])
  })
  it('lineaDeChip extrae el código de línea', () => {
    expect(lineaDeChip('Network Cabling (NC)')).toBe('NC')
    expect(lineaDeChip('Todas')).toBe('Todas')
    expect(lineaDeChip('Inactivos')).toBe('Todas')
  })
  it('filtrar por NC deja solo códigos NC', () => {
    expect(filtrarServicios(filas, 'NC', '').map((s) => s.codigo)).toEqual(['NC:CB:LA', 'NC:CB:HW'])
  })
  it('los chips Activos e Inactivos filtran por estado', () => {
    const conEstado = [
      { codigo: 'NC:CB:LA', nombre: 'Cableado', linea: 'NC', activo: true },
      { codigo: 'BI:PC:LA', nombre: 'Soporte', linea: 'BI', activo: false },
    ]
    expect(estadoDeChip('Activos')).toBe('activo')
    expect(estadoDeChip('Inactivos')).toBe('inactivo')
    expect(estadoDeChip('Todas')).toBeNull()
    expect(filtrarServicios(conEstado, 'Todas', '', 'activo').map((s) => s.codigo)).toEqual(['NC:CB:LA'])
    expect(filtrarServicios(conEstado, 'Todas', '', 'inactivo').map((s) => s.codigo)).toEqual(['BI:PC:LA'])
    expect(filtrarServicios(conEstado, 'Todas', '').map((s) => s.codigo)).toEqual(['NC:CB:LA', 'BI:PC:LA'])
  })
  it('los selectores ofrecen solo activos, más los que el registro ya usa', () => {
    const filas = [
      { codigo: 'A', activo: true },
      { codigo: 'B', activo: false },
      { codigo: 'C', activo: false },
    ]
    expect(serviciosOfrecibles(filas).map((s) => s.codigo)).toEqual(['A'])
    expect(serviciosOfrecibles(filas, ['C']).map((s) => s.codigo)).toEqual(['A', 'C'])
  })
  it('la búsqueda mira código y nombre, sin tildes', () => {
    expect(filtrarServicios(filas, 'Todas', 'pc').map((s) => s.codigo)).toEqual(['BI:PC:LA'])
    expect(filtrarServicios(filas, 'Todas', 'MATERIAL').map((s) => s.codigo)).toEqual(['NC:CB:HW'])
    expect(filtrarServicios(filas, 'BI', 'cableado')).toEqual([])
  })
})
