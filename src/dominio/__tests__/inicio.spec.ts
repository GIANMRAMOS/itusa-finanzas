import { describe, expect, it } from 'vitest'
import {
  anioDe,
  contarDuplicados,
  insigniasMenu,
  kpisAnio,
  subtituloInicio,
  tarjetasPendientes,
  tituloKpi,
  type PendientesInicio,
  type ResultadoMes,
} from '../inicio'

function pendientes(parcial: Partial<PendientesInicio> = {}): PendientesInicio {
  return {
    hoy: '2026-12-05',
    umbral: 1000,
    egresos_por_aprobar_n: 3,
    borradores_n: 0,
    directos_sin_vinculo_n: 2,
    directos_sin_vinculo_monto: 500,
    horas_demanda_tickets: 3,
    horas_demanda_horas: 2.75,
    horas_demanda_monto: 178.75,
    contratos_atencion_n: 3,
    proyectos_sin_presupuesto_n: 2,
    tecnicos_sin_costo_n: 1,
    meses_abiertos: ['2026-10-01', '2026-11-01', '2026-12-01'],
    ...parcial,
  }
}

function todoEnCero(): PendientesInicio {
  return pendientes({
    egresos_por_aprobar_n: 0,
    directos_sin_vinculo_n: 0,
    directos_sin_vinculo_monto: 0,
    horas_demanda_tickets: 0,
    horas_demanda_horas: 0,
    horas_demanda_monto: 0,
    contratos_atencion_n: 0,
    proyectos_sin_presupuesto_n: 0,
    tecnicos_sin_costo_n: 0,
    meses_abiertos: [],
  })
}

function tarjeta(clave: string, p = pendientes(), duplicados = 1) {
  const t = tarjetasPendientes(p, duplicados).find((x) => x.clave === clave)
  if (!t) throw new Error(`Falta la tarjeta ${clave}`)
  return t
}

describe('tarjetasPendientes', () => {
  it('entrega las 8 tarjetas en el orden del prototipo', () => {
    expect(tarjetasPendientes(pendientes(), 1).map((t) => t.clave)).toEqual([
      'por_aprobar',
      'borradores',
      'sin_vinculo',
      'horas_demanda',
      'contratos',
      'proyectos',
      'tecnicos',
      'duplicados',
    ])
  })

  it('egresos por aprobar con 3 es crítica y pide resolver (CP-09.1.1)', () => {
    expect(tarjeta('por_aprobar')).toMatchObject({
      titulo: 'Egresos por aprobar',
      conteo: '3',
      clase: 'crit',
      etiqueta: 'Afecta el cierre',
      cta: 'Resolver',
      nota: 'Desde $1,000 requieren aprobación',
    })
  })

  it('con 0 borradores queda al día (CP-09.1.2)', () => {
    expect(tarjeta('borradores')).toMatchObject({
      conteo: '0',
      nota: 'Al día',
      clase: 'ok',
      etiqueta: 'Al día',
      cta: 'Ver',
    })
  })

  it('costos directos sin vínculo muestra el monto', () => {
    expect(tarjeta('sin_vinculo').nota).toBe('$500.00 sin factura asociada')
  })

  it('horas a demanda muestra horas, tickets y monto', () => {
    expect(tarjeta('horas_demanda')).toMatchObject({
      conteo: '2.75 h',
      nota: '3 tickets · $178.75 por facturar',
      clase: 'crit',
    })
  })

  it('horas a demanda sin tickets muestra 0, no 0.00 h', () => {
    const t = tarjeta('horas_demanda', pendientes({ horas_demanda_tickets: 0, horas_demanda_horas: 0 }))
    expect(t).toMatchObject({ conteo: '0', nota: 'Al día', cta: 'Ver' })
  })

  it('un solo ticket usa el singular', () => {
    expect(tarjeta('horas_demanda', pendientes({ horas_demanda_tickets: 1, horas_demanda_horas: 1 })).nota).toBe(
      '1 ticket · $178.75 por facturar',
    )
  })

  it('las tarjetas no críticas no llevan etiqueta ni clase', () => {
    for (const clave of ['contratos', 'proyectos', 'tecnicos', 'duplicados']) {
      expect(tarjeta(clave)).toMatchObject({ clase: '', etiqueta: null, cta: 'Resolver' })
    }
  })

  it('miles en el conteo', () => {
    expect(tarjeta('por_aprobar', pendientes({ egresos_por_aprobar_n: 1234 })).conteo).toBe('1,234')
  })

  it('todo en 0 deja las 8 tarjetas al día y sin "Afecta el cierre"', () => {
    const tarjetas = tarjetasPendientes(todoEnCero(), 0)
    expect(tarjetas).toHaveLength(8)
    for (const t of tarjetas) {
      expect(t).toMatchObject({ conteo: '0', nota: 'Al día', clase: 'ok', etiqueta: 'Al día', cta: 'Ver' })
    }
  })

  it('cada tarjeta lleva a su listado con el chip aplicado (CP-09.1.3)', () => {
    const destinos = Object.fromEntries(tarjetasPendientes(pendientes(), 1).map((t) => [t.clave, t.destino]))
    expect(destinos).toEqual({
      por_aprobar: { name: 'egresos', query: { chip: 'Por aprobar' } },
      borradores: { name: 'facturacion', query: { chip: 'Borrador', anio: 'Todos' } },
      sin_vinculo: { name: 'egresos', query: { chip: 'Directos sin vínculo en meses abiertos' } },
      horas_demanda: { name: 'horas' },
      contratos: { name: 'contratos', query: { chip: 'Requieren atención' } },
      proyectos: { name: 'proyectos', query: { chip: 'Sin presupuesto' } },
      tecnicos: { name: 'personal' },
      duplicados: { name: 'clientes', query: { chip: 'Posibles duplicados' } },
    })
  })

  it('usa el conteo de duplicados recibido', () => {
    expect(tarjeta('duplicados', pendientes(), 4)).toMatchObject({ conteo: '4', cta: 'Resolver' })
  })
})

describe('contarDuplicados', () => {
  it('cuenta clientes con parecidos, no pares', () => {
    const porId = new Map<number, unknown[]>([
      [1, [{}]],
      [2, [{}]],
    ])
    expect(contarDuplicados({ pares: [[{}, {}]], porId })).toBe(2)
  })

  it('sin parecidos es 0', () => {
    expect(contarDuplicados({ pares: [], porId: new Map() })).toBe(0)
  })
})

describe('subtituloInicio', () => {
  it('lista los meses abiertos', () => {
    expect(subtituloInicio('2026-12-05', ['2026-10-01', '2026-11-01', '2026-12-01'])).toBe(
      'Hoy es 2026-12-05 · Meses abiertos: Oct 2026, Nov 2026, Dic 2026',
    )
  })

  it('sin meses abiertos lo dice', () => {
    expect(subtituloInicio('2026-12-05', [])).toBe('Hoy es 2026-12-05 · Todos los meses están cerrados')
  })
})

describe('insigniasMenu', () => {
  it('calcula cada insignia desde la fila (CP-09.1.4)', () => {
    expect(insigniasMenu(pendientes({ borradores_n: 2 }))).toEqual({
      inicio: 5,
      facturacion: 2,
      egresos: 3,
      horas: 3,
      cierre: 3,
    })
  })

  it('sin fila no hay insignias', () => {
    expect(insigniasMenu(null)).toEqual({})
  })
})

describe('anioDe y tituloKpi', () => {
  it('toma el año de la fecha de hoy', () => {
    expect(anioDe('2026-12-05')).toBe('2026')
    expect(tituloKpi('2026')).toBe('Año 2026 a la fecha')
  })
})

describe('kpisAnio', () => {
  const filas: ResultadoMes[] = [
    { mes: '2025-12-01', ingresos: 99_999, costo_directo: 1, mano_obra: 1, utilidad_bruta: 1, utilidad_operativa: 1 },
    { mes: '2026-01-01', ingresos: 10_000, costo_directo: 2_000, mano_obra: 3_000, utilidad_bruta: 8_000, utilidad_operativa: 5_000 },
    { mes: '2026-02-01', ingresos: 5_000, costo_directo: 500.25, mano_obra: 1_000, utilidad_bruta: 4_499.75, utilidad_operativa: 3_499.75 },
  ]

  it('suma solo los meses del año y arma los 4 KPI', () => {
    expect(kpisAnio(filas, '2026')).toEqual([
      { etiqueta: 'ingresos', valor: '$15,000', nota: 'facturas emitidas', clave: true },
      {
        etiqueta: 'costos directos + mano de obra',
        valor: '$6,500',
        nota: '$2,500 directos · $4,000 mano de obra',
      },
      { etiqueta: 'utilidad bruta', valor: '$12,500', nota: 'margen 83.3%' },
      { etiqueta: 'utilidad operativa', valor: '$8,500', nota: 'margen 56.7%' },
    ])
  })

  it('sin ingresos el margen no es NaN', () => {
    const kpis = kpisAnio([], '2026')
    expect(kpis[0]?.valor).toBe('$0')
    expect(kpis[2]?.nota).toBe('margen —')
    expect(kpis[3]?.nota).toBe('margen —')
  })
})
