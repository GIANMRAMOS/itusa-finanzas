import { describe, expect, it } from 'vitest'
import {
  ajustarRango,
  aniosDisponibles,
  aviso2025,
  avisoCsv,
  esPestana,
  mesesDeVigencia,
  nombreArchivoCsv,
  notaFuente,
  periodoInicial,
  PESTANAS,
  rangoDe,
  subtituloReportes,
  SUBTITULO_REPORTES,
  textoPeriodo,
  usaPeriodo,
} from '../periodo'

describe('pestañas', () => {
  it('son las 4 de EP-08 más el cuadre de migración (EP-10) y reconoce solo esas', () => {
    expect(PESTANAS.map(([clave]) => clave)).toEqual(['resumen', 'servicio', 'contratos', 'productividad', 'cuadre'])
    expect(PESTANAS.at(-1)).toEqual(['cuadre', 'Cuadre de migración'])
    expect(esPestana('contratos')).toBe(true)
    expect(esPestana('cuadre')).toBe(true)
    expect(esPestana('xyz')).toBe(false)
    expect(esPestana(undefined)).toBe(false)
  })

  it('solo el cuadre queda sin filtro de periodo (D-5) y su CSV no lleva rango', () => {
    expect(PESTANAS.filter(([clave]) => !usaPeriodo(clave)).map(([clave]) => clave)).toEqual(['cuadre'])
    expect(nombreArchivoCsv('cuadre', rangoDe('2026', '01', '10'))).toBe('reporte_cuadre.csv')
  })
})

describe('periodoInicial y aniosDisponibles', () => {
  it('el año de hoy, de enero al mes en curso', () => {
    expect(periodoInicial('2026-12-05')).toEqual({ anio: '2026', desde: '01', hasta: '12' })
    expect(periodoInicial('2026-03-01')).toEqual({ anio: '2026', desde: '01', hasta: '03' })
  })

  it('años de los periodos del más reciente al más antiguo, siempre con el de hoy', () => {
    expect(aniosDisponibles(['2025-11-01', '2025-12-01', '2026-01-01'], '2026-12-05')).toEqual(['2026', '2025'])
    expect(aniosDisponibles([], '2026-12-05')).toEqual(['2026'])
    expect(aniosDisponibles(['2024-01-01'], '2026-12-05')).toEqual(['2026', '2024'])
  })
})

describe('ajustarRango (rango invertido)', () => {
  it('no cambia un rango válido', () => {
    expect(ajustarRango('03', '09', 'desde')).toEqual({ desde: '03', hasta: '09' })
  })
  it('si cambia "desde" después de "hasta", mueve "hasta"', () => {
    expect(ajustarRango('11', '03', 'desde')).toEqual({ desde: '11', hasta: '11' })
  })
  it('si cambia "hasta" antes de "desde", mueve "desde"', () => {
    expect(ajustarRango('11', '03', 'hasta')).toEqual({ desde: '03', hasta: '03' })
  })
})

describe('rangoDe y textos del periodo (CP-08.5.1)', () => {
  it('rangoDe', () => {
    expect(rangoDe('2026', '07', '09')).toEqual({
      desde: '2026-07-01',
      hasta: '2026-09-01',
      ym1: '2026-07',
      ym2: '2026-09',
      meses: 3,
    })
    expect(rangoDe('2026', '01', '01').meses).toBe(1)
  })

  it('textoPeriodo y subtítulo', () => {
    const r = rangoDe('2026', '07', '09')
    expect(textoPeriodo(r)).toBe('Jul 2026 – Sep 2026')
    expect(subtituloReportes(r)).toBe(`${SUBTITULO_REPORTES} · Jul 2026 – Sep 2026`)
  })
})

describe('avisos y notas fijas', () => {
  it('aviso2025 solo en el Resumen de 2025 (CP-08.1.4)', () => {
    expect(aviso2025('2025', 'resumen')).toEqual({
      titulo: 'En 2025 casi todo figura como «IT Services» (A demanda).',
      detalle: 'La clasificación por segmento solo es comparable desde 2026.',
    })
    expect(aviso2025('2026', 'resumen')).toBeNull()
    expect(aviso2025('2025', 'servicio')).toBeNull()
  })

  it('notaFuente cuando el rango incluye octubre de 2026', () => {
    expect(notaFuente(rangoDe('2026', '01', '10'))).toBe('Octubre 2026 viene incompleto en la fuente de QuickBooks.')
    expect(notaFuente(rangoDe('2026', '01', '09'))).toBeNull()
    expect(notaFuente(rangoDe('2026', '11', '12'))).toBeNull()
    expect(notaFuente(rangoDe('2025', '01', '12'))).toBeNull()
  })
})

describe('archivo CSV (HU-08.5 Esc. 2)', () => {
  it('nombre y aviso', () => {
    const nombre = nombreArchivoCsv('resumen', rangoDe('2026', '01', '10'))
    expect(nombre).toBe('reporte_resumen_2026-01_2026-10.csv')
    expect(avisoCsv(nombre)).toBe('CSV generado: reporte_resumen_2026-01_2026-10.csv')
  })
})

describe('mesesDeVigencia (GATE 1, opción B)', () => {
  const r = rangoDe('2026', '01', '12')

  it('contrato vigente todo el rango', () => {
    expect(mesesDeVigencia('2025-03-15', null, r)).toBe(12)
  })
  it('contrato que empieza a mitad del rango cuenta desde su mes de inicio', () => {
    expect(mesesDeVigencia('2026-07-20', null, r)).toBe(6)
  })
  it('contrato que vence a mitad del rango cuenta hasta su mes de fin', () => {
    expect(mesesDeVigencia('2025-01-01', '2026-03-31', r)).toBe(3)
  })
  it('contrato fuera del rango da 0', () => {
    expect(mesesDeVigencia('2027-01-01', null, r)).toBe(0)
    expect(mesesDeVigencia('2024-01-01', '2025-12-31', r)).toBe(0)
  })
})
