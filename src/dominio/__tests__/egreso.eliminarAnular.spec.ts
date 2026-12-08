/**
 * Reglas del dominio para eliminar un pendiente y anular un aprobado (HU-02.6, D40 y D41):
 * qué acciones ofrece `situacionEgreso` en cada combinación de estado, origen, mes y lote, y que un
 * anulado no cuenta en total, duplicados ni observaciones.
 */
import { describe, expect, it } from 'vitest'
import {
  CHIPS_EGRESO,
  esDirectoSinVinculoAbierto,
  filtrarEgresos,
  posibleDuplicado,
  situacionEgreso,
  textoValidacion,
  totalAprobado,
  type EgresoListado,
} from '../egreso'

type Entrada = Parameters<typeof situacionEgreso>[0]
const base: Entrada = { fecha: '2026-12-03', estado: 'aprobado', origen: 'sistema', mes_cerrado: false, naturaleza: 'general', vinculo: null, lote_id: null }
const sit = (extra: Partial<Entrada>) => situacionEgreso({ ...base, ...extra })
const acciones = (extra: Partial<Entrada>): string[] => sit(extra).acciones

describe('situacionEgreso: eliminar y anular (D40 y D41)', () => {
  it.each(['eliminar', 'anular'] as const)('«%s» nunca aparece en un mes cerrado, ni pendiente ni aprobado', (accion) => {
    for (const estado of ['pendiente', 'aprobado'] as const) {
      expect(acciones({ estado, mes_cerrado: true })).not.toContain(accion)
    }
  })

  it('un pendiente directo ofrece eliminar justo después de rechazar y antes de vincular', () => {
    expect(acciones({ estado: 'pendiente', naturaleza: 'directo' })).toEqual(['aprobar', 'rechazar', 'eliminar', 'vincular'])
  })

  it('un aprobado directo vinculado ofrece anular antes de cambiar o quitar el vínculo', () => {
    expect(acciones({ naturaleza: 'directo', vinculo: '3884-1' })).toEqual(['anular', 'vincular', 'quitar_vinculo'])
  })

  it('un aprobado nunca ofrece eliminar y un pendiente nunca ofrece anular', () => {
    expect(acciones({ estado: 'aprobado' })).not.toContain('eliminar')
    expect(acciones({ estado: 'pendiente' })).not.toContain('anular')
  })

  it('un rechazado no ofrece eliminar ni anular (D41)', () => {
    expect(acciones({ estado: 'rechazado' })).toEqual([])
  })

  it('un anulado no ofrece nada, tampoco vincular, aunque sea directo y conserve un vínculo', () => {
    expect(acciones({ estado: 'anulado', naturaleza: 'directo', vinculo: '3884-1' })).toEqual([])
    expect(sit({ estado: 'anulado', naturaleza: 'directo' }).textoVincular).toBeNull()
  })

  it('un anulado de un mes cerrado tampoco ofrece vincular', () => {
    expect(acciones({ estado: 'anulado', naturaleza: 'directo', mes_cerrado: true })).toEqual([])
  })

  it.each(['pendiente', 'aprobado', 'rechazado', 'anulado'] as const)('un histórico %s es solo lectura', (estado) => {
    const s = sit({ estado, origen: 'historico', naturaleza: 'directo' })
    expect(s.acciones).toEqual([])
    expect(s.alerta?.texto).toBe('Registro migrado de QuickBooks: solo lectura.')
  })

  it('un histórico de mes cerrado muestra la alerta de solo lectura y no la de mes cerrado', () => {
    expect(sit({ origen: 'historico', mes_cerrado: true }).alerta?.tipo).toBe('info')
  })

  it('de carga masiva (origen) no se elimina ni se anula (D41)', () => {
    expect(acciones({ estado: 'pendiente', origen: 'carga' })).toEqual(['aprobar', 'rechazar'])
    expect(acciones({ estado: 'aprobado', origen: 'carga' })).toEqual([])
  })

  it('con lote_id aunque el origen sea sistema tampoco se elimina ni se anula', () => {
    expect(acciones({ estado: 'pendiente', lote_id: 4 })).not.toContain('eliminar')
    expect(acciones({ estado: 'aprobado', lote_id: 4 })).not.toContain('anular')
  })

  it('lote_id 0 cuenta como lote (no es nulo)', () => {
    expect(acciones({ estado: 'aprobado', lote_id: 0 })).not.toContain('anular')
  })

  it('un aprobado directo de mes cerrado solo ofrece corregir el vínculo (D11), nunca anular', () => {
    expect(acciones({ naturaleza: 'directo', mes_cerrado: true, vinculo: '3884-1' })).toEqual(['vincular', 'quitar_vinculo'])
  })

  it('la alerta del mes cerrado menciona que no se elimina ni anula', () => {
    expect(sit({ mes_cerrado: true, fecha: '2026-09-12' }).alerta?.texto).toBe(
      'Sep 2026 está cerrado: este egreso no se puede aprobar, rechazar, eliminar ni anular.',
    )
  })
})

describe('Un anulado no cuenta (D40 y CP-02.6.9)', () => {
  const fila = (extra: Partial<EgresoListado>): EgresoListado =>
    ({
      id: 1, codigo: 'E-1', fecha: '2026-12-03', proveedor: 'CDW', proveedor_id: 1, monto: 100, estado: 'aprobado', origen: 'sistema',
      mes_cerrado: false, naturaleza: 'directo', vinculo: null, motivo_rechazo: null, registrado_por_nombre: 'Ana', aprobado_por_nombre: null,
      ...extra,
    }) as EgresoListado

  it('totalAprobado ignora anulados y rechazados', () => {
    expect(totalAprobado([fila({ monto: 100 }), fila({ estado: 'anulado', monto: 999 }), fila({ estado: 'rechazado', monto: 50 })])).toBe(100)
  })

  it('un anulado igual al nuevo no dispara «posible duplicado», pero uno aprobado sí', () => {
    const nuevo = { proveedorId: 1, monto: 100, fecha: '2026-12-03' }
    expect(posibleDuplicado([{ ...fila({ estado: 'anulado' }), proveedor_id: 1 }], nuevo)).toBeUndefined()
    expect(posibleDuplicado([{ ...fila({}), proveedor_id: 1 }], nuevo)).toBeDefined()
  })

  it('un directo sin vínculo anulado no es observación abierta; el aprobado sí', () => {
    expect(esDirectoSinVinculoAbierto(fila({ estado: 'anulado' }))).toBe(false)
    expect(esDirectoSinVinculoAbierto(fila({}))).toBe(true)
  })

  it('el chip «Anulados» existe y solo deja los anulados; «Todos» los conserva y «Rechazados» no los mezcla', () => {
    expect(CHIPS_EGRESO).toContain('Anulados')
    const filas = [fila({ id: 1 }), fila({ id: 2, estado: 'anulado' }), fila({ id: 3, estado: 'rechazado' })]
    expect(filtrarEgresos(filas, 'Anulados', 'Todas', '').map((f) => f.id)).toEqual([2])
    expect(filtrarEgresos(filas, 'Rechazados', 'Todas', '').map((f) => f.id)).toEqual([3])
    expect(filtrarEgresos(filas, 'Todos', 'Todas', '')).toHaveLength(3)
  })

  it('el chip «Por aprobar» y el de directos sin vínculo no incluyen anulados', () => {
    const filas = [fila({ id: 1, estado: 'pendiente' }), fila({ id: 2, estado: 'anulado' })]
    expect(filtrarEgresos(filas, 'Por aprobar', 'Todas', '').map((f) => f.id)).toEqual([1])
    expect(filtrarEgresos(filas, 'Directos sin vínculo en meses abiertos', 'Todas', '').map((f) => f.id)).toEqual([1])
  })

  it('textoValidacion de un anulado sin quién lo anuló omite esa parte', () => {
    expect(textoValidacion(fila({ estado: 'anulado', motivo_anulacion: 'Duplicado real' }))).toBe(
      'Anulado · Duplicado real · registrado por Ana',
    )
  })
})
