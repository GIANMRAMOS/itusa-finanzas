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
  validarSubservicio,
  agruparPorLinea,
  componerCodigo,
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

  it('el código se normaliza con trim y mayúsculas; el segmento mixto (NSu) se conserva', () => {
    expect(normalizarCodigo('  ci:bk:la ')).toBe('CI:BK:LA')
    expect(normalizarCodigo('in:NSu:la')).toBe('IN:NSu:LA')
    expect(textos(form({ codigo: ' ci:bk:la ' }))).toEqual([])
  })

  it('"CIBK" no tiene el formato LÍNEA:SUBSERVICIO:TIPO (CP-05.3.2)', () => {
    expect(textos(form({ codigo: 'CIBK' }))).toEqual([
      'El código debe tener el formato LÍNEA:SUBSERVICIO:TIPO, por ejemplo BI:PC:LA.',
    ])
  })

  it('A1: el subservicio de 3 caracteres con minúscula (IN:NSu:LA) es válido; de 4, con números o 1 carácter se rechaza', () => {
    expect(textos(form({ codigo: 'IN:NSu:LA' }))).toEqual([])
    expect(textos(form({ codigo: 'in:NSu:la' }))).toEqual([])
    expect(textos(form({ codigo: 'IN:NSUX:LA' }))[0]).toMatch(/^El código debe tener el formato/)
    expect(textos(form({ codigo: 'IN:N:LA' }))[0]).toMatch(/^El código debe tener el formato/)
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
    // Sin distinguir mayúsculas: IN:NSU:LA choca con IN:NSu:LA (índice único de la base).
    expect(validarServicio(form({ codigo: 'IN:NSU:LA' }), ['IN:NSu:LA']).map((h) => h.texto)).toEqual(['El código IN:NSU:LA ya existe.'])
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

describe('subservicios (nivel 2)', () => {
  const subs = [
    { linea: 'IN', codigo: 'NSu', nombre: 'Network Support', activo: true },
    { linea: 'IN', codigo: 'FW', nombre: 'Firewall', activo: true },
    { linea: 'MI', codigo: 'HD', nombre: 'Help Desk', activo: true },
  ]
  it('componerCodigo une línea, subservicio y tipo', () => {
    expect(componerCodigo('IN', 'NSu', 'LA')).toBe('IN:NSu:LA')
  })
  it('validarSubservicio: formato, nombre y único por línea sin distinguir mayúsculas', () => {
    const textosSub = (codigo: string, nombre: string, linea = 'IN') => validarSubservicio({ codigo, nombre }, linea, subs).map((h) => h.texto)
    expect(textosSub('Nw', 'Networking')).toEqual([])
    expect(textosSub('nsu', 'x')[0]).toMatch(/^El código del subservicio tiene 2 o 3 letras/)
    expect(textosSub('NSU', 'Otro nombre')).toEqual(['El subservicio NSU ya existe en la línea IN.'])
    expect(textosSub('NSu', 'Otro nombre', 'MI')).toEqual([])
    expect(textosSub('Nw', ' ')).toEqual(['Indica el nombre del subservicio.'])
  })
  it('agruparPorLinea: línea → subservicio (por nombre) → tipo; omite líneas vacías', () => {
    const fila = (codigo: string) => {
      const [linea = '', subservicio = '', tipo = ''] = codigo.split(':')
      return { codigo, linea, subservicio, tipo }
    }
    const grupos = agruparPorLinea(
      [fila('MI:HD:LA'), fila('IN:NSu:HW'), fila('IN:FW:LI'), fila('IN:NSu:LA'), fila('IN:NSu:LI'), fila('IN:FW:LA')],
      subs,
    )
    expect(grupos.map((g) => g.titulo)).toEqual(['Managed IT Services for Business (MI)', 'IT Networking Services (IN)'])
    expect(grupos[1]?.filas.map((x) => x.codigo)).toEqual(['IN:FW:LA', 'IN:FW:LI', 'IN:NSu:LA', 'IN:NSu:LI', 'IN:NSu:HW'])
  })
})
