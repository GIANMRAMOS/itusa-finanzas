import { describe, expect, it } from 'vitest'
import {
  capacidadTecnico,
  horasDisponibles,
  NOTA_HORAS,
  productividadPorTecnico,
  rentabilidadPorCliente,
  type ClienteMes,
  type TecnicoMaestro,
  type TecnicoMes,
} from '../productividad'

function tecnico(parcial: Partial<TecnicoMaestro>): TecnicoMaestro {
  return { id: 1, codigo: 'T01', nombre: 'Ana', puesto: 'Soporte', tipo: 'planilla', horas_disponibles: 160, costo_hora: 30, activo: true, ...parcial }
}

function horas(parcial: Partial<TecnicoMes>): TecnicoMes {
  return { mes: '2026-12-01', tecnico_id: 1, horas_invertidas: 80, tickets: 4, mano_obra: 2400, ...parcial }
}

describe('horasDisponibles y capacidadTecnico', () => {
  it('planilla con horas disponibles × meses', () => {
    expect(horasDisponibles(tecnico({}), 3)).toBe(480)
  })
  it('subcontratado y planilla sin horas disponibles no tienen horas disponibles', () => {
    expect(horasDisponibles(tecnico({ tipo: 'subcontratado' }), 1)).toBeNull()
    expect(horasDisponibles(tecnico({ horas_disponibles: null }), 1)).toBeNull()
    expect(capacidadTecnico(tecnico({ horas_disponibles: null }), 10, 1)).toBeNull()
  })
  it('capacidad = (disponibles − invertidas) × costo hora, nunca negativa', () => {
    expect(capacidadTecnico(tecnico({}), 80, 1)).toBe(2400)
    expect(capacidadTecnico(tecnico({}), 200, 1)).toBe(0)
  })
})

describe('productividadPorTecnico (CP-08.4.1 y CP-08.4.2)', () => {
  const tecnicos = [
    tecnico({}),
    tecnico({ id: 2, codigo: 'T02', nombre: 'Luis', tipo: 'subcontratado', horas_disponibles: null, costo_hora: null }),
    tecnico({ id: 3, codigo: 'T03', nombre: 'Eva', horas_disponibles: null, costo_hora: null }),
    tecnico({ id: 4, codigo: 'T04', nombre: 'Inactivo sin horas', activo: false }),
    tecnico({ id: 5, codigo: 'T05', nombre: 'Inactivo con horas', activo: false }),
  ]
  const datos = [horas({}), horas({ tecnico_id: 2, horas_invertidas: 3, tickets: 1, mano_obra: 0 }), horas({ tecnico_id: 5, horas_invertidas: 10 })]
  const tabla = productividadPorTecnico(tecnicos, datos, 1)
  const col = (clave: string) => tabla.columnas.find((c) => c.clave === clave)!

  it('técnicos activos más los inactivos con horas', () => {
    expect(tabla.filas.map((f) => f.codigo)).toEqual(['T01', 'T02', 'T03', 'T05'])
  })

  it('hp 160, 1 mes y 80 h invertidas → disponibles 160.00 y utilización 50.0%', () => {
    const ana = tabla.filas[0]!
    expect(col('disponibles').valor(ana)).toBe('160.00')
    expect(col('utilizacion').valor(ana)).toBe('50.0%')
    expect(col('horas_ticket').valor(ana)).toBe('20.00')
    expect(col('capacidad').valor(ana)).toBe('$2,400.00')
    expect(tabla.columnas.map((c) => c.clave)).not.toContain('facturabilidad')
    expect(tabla.columnas.map((c) => c.clave)).not.toContain('valor')
    expect(tabla.columnas.map((c) => c.clave)).not.toContain('cobrar')
  })

  it('subcontratado: "vía egresos" y — en utilización y capacidad', () => {
    const luis = tabla.filas[1]!
    expect(col('disponibles').valor(luis)).toBe('vía egresos')
    expect(col('utilizacion').valor(luis)).toBe('—')
    expect(col('capacidad').valor(luis)).toBe('—')
    expect(col('mano_obra').valor(luis)).toBe('$0.00')
    expect(col('invertidas').valor(luis)).toBe('3.00')
  })

  it('planilla sin horas disponibles: "falta"', () => {
    const eva = tabla.filas[2]!
    expect(eva.estado).toBe('falta')
    expect(col('disponibles').valor(eva)).toBe('falta')
    expect(col('utilizacion').valor(eva)).toBe('—')
    expect(col('capacidad').csv?.(eva)).toBe('—')
  })

  it('CSV con números en horas disponibles y texto en los casos especiales', () => {
    expect(col('disponibles').csv?.(tabla.filas[0]!)).toBe(160)
    expect(col('disponibles').csv?.(tabla.filas[1]!)).toBe('vía egresos')
  })

  it('sin paginar, con pie', () => {
    expect(tabla.tamanoPagina).toBe(0)
    expect(tabla.pie?.pantalla).toHaveLength(tabla.columnas.length)
    expect(tabla.pie?.csv[0]).toBe('Total')
  })

  it('sin técnicos queda vacía sin NaN', () => {
    const vacia = productividadPorTecnico([], [], 1)
    expect(vacia.filas).toEqual([])
    expect(JSON.stringify(vacia.pie)).not.toMatch(/NaN|Infinity/)
  })

  it('nota de horas del prototipo', () => {
    expect(NOTA_HORAS).toBe('Solo hay horas registradas desde Nov 2026: la utilización de meses anteriores no es representativa.')
  })
})

describe('rentabilidadPorCliente (CP-08.4.3)', () => {
  function cliente(parcial: Partial<ClienteMes>): ClienteMes {
    return {
      mes: '2026-09-01',
      cliente_efectivo_id: 1,
      cliente_efectivo_nombre: 'Smith, Jones & "Co"',
      cliente_tipo: 'recurrente',
      ingresos: 0,
      costo_directo: 0,
      mano_obra: 0,
      horas: 0,
      tickets: 0,
      ...parcial,
    }
  }
  const filasMes = [
    cliente({ ingresos: 1000, mano_obra: 200, horas: 10, tickets: 2 }),
    cliente({ mes: '2026-10-01', ingresos: 850, costo_directo: 300, horas: 2, tickets: 1 }),
    cliente({ cliente_efectivo_id: 2, cliente_efectivo_nombre: 'Pérdida SA', cliente_tipo: null, ingresos: 100, mano_obra: 400, horas: 8, tickets: 2 }),
    cliente({ cliente_efectivo_id: 3, cliente_efectivo_nombre: 'Mayor', cliente_tipo: 'nuevo', ingresos: 5000 }),
  ]
  const tabla = rentabilidadPorCliente(filasMes)
  const col = (clave: string) => tabla.columnas.find((c) => c.clave === clave)!

  it('una fila por cliente efectivo, de mayor a menor ingreso', () => {
    expect(tabla.filas.map((f) => f.nombre)).toEqual(['Mayor', 'Smith, Jones & "Co"', 'Pérdida SA'])
    expect(tabla.filas[1]!.ingresos).toBe(1850)
    expect(tabla.tamanoPagina).toBe(30)
  })

  it('tipo del catálogo o "sin tipo"', () => {
    expect(tabla.filas.map((f) => f.tipo)).toEqual(['Nuevo', 'Recurrente', 'sin tipo'])
  })

  it('utilidad, margen e ingreso por hora', () => {
    const smith = tabla.filas[1]!
    expect(smith.utilidad).toBe(1350)
    expect(col('margen').valor(smith)).toBe('73.0%')
    expect(col('ingreso_hora').valor(smith)).toBe('$154.17')
    expect(col('horas_ticket').valor(smith)).toBe('4.00')
    expect(col('ingreso_hora').valor(tabla.filas[0]!)).toBe('—')
  })

  it('la utilidad negativa lleva neg y su orden es numérico (pérdidas primero al subir)', () => {
    const perdida = tabla.filas[2]!
    expect(col('utilidad').clase?.(perdida)).toBe('neg')
    expect(col('utilidad').clase?.(tabla.filas[0]!)).toBe('')
    const ascendente = [...tabla.filas].sort((a, b) => Number(col('utilidad').orden!(a)) - Number(col('utilidad').orden!(b)))
    expect(ascendente[0]!.nombre).toBe('Pérdida SA')
  })

  it('pie con totales', () => {
    expect(tabla.pie?.csv[2]).toBe(6950)
    expect(tabla.pie?.pantalla).toHaveLength(tabla.columnas.length)
  })
})
