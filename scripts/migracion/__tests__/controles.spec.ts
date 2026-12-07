// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { calcularControles, contarMeses, sufijoAprobacion } from '../controles.ts'
import { decidirEnBloque } from '../decisiones.ts'
import { OPCIONES_POR_DEFECTO, validarFuente } from '../validar.ts'
import { datosSinteticos } from './fixtures/datos-sinteticos.ts'
import { fuenteDe } from './apoyo/ayudas.ts'

function controles(decision: 'aprobado' | 'rechazado' | null) {
  const fuente = fuenteDe(datosSinteticos())
  const previa = validarFuente(fuente, { ...OPCIONES_POR_DEFECTO, decisionesD14: null })
  const decisiones = decision ? decidirEnBloque(previa.notApprovedEnRango, decision) : null
  const validacion = validarFuente(fuente, { ...OPCIONES_POR_DEFECTO, decisionesD14: decisiones })
  const lista = calcularControles(fuente, validacion, { ...OPCIONES_POR_DEFECTO, decisionesD14: decisiones, sha256: 'abc123' })
  return new Map(lista.map((c) => [c.clave, c]))
}

describe('calcularControles', () => {
  it('calcula los controles de facturas desde las filas crudas', () => {
    const c = controles('aprobado')
    expect(c.get('facturas_n')).toMatchObject({ valorFuente: 8, bloqueante: true, nota: 'sha256 del archivo: abc123' })
    expect(c.get('lineas_n')!.valorFuente).toBe(14)
    expect(c.get('facturado_total')!.valorFuente).toBe(2240) // incluye dos descuentos (-25 y -20)
    expect(c.get('facturado_2025')!.valorFuente).toBe(1840)
    expect(c.get('facturado_2026')!.valorFuente).toBe(400)
    expect(c.get('facturado_recurrente')).toMatchObject({ valorFuente: 1000, bloqueante: false })
    expect(c.get('facturado_proyecto')!.valorFuente).toBe(1100)
    expect(c.get('facturado_a_demanda')!.valorFuente).toBe(140)
  })

  it('cumple fuente = migrados + excluidos + no movimiento, al centavo', () => {
    const c = controles('aprobado')
    expect(c.get('egresos_fuente_n')!.valorFuente).toBe(14)
    expect(c.get('egresos_excluidos_n')!.valorFuente).toBe(2)
    expect(c.get('egresos_n')!.valorFuente).toBe(12)
    // 10.005 se redondea por fila a 10.01 (mitad hacia afuera del cero) antes de sumar.
    expect(c.get('egresos_fuente_monto')!.valorFuente).toBe(1567.85)
    expect(c.get('egresos_excluidos_monto')!.valorFuente).toBe(80)
    expect(c.get('egresos_monto')!.valorFuente).toBe(1487.85)
  })

  it('los controles D14 dependen de las decisiones', () => {
    const rechazado = controles('rechazado')
    expect(rechazado.get('not_approved_n')!.valorFuente).toBe(2)
    expect(rechazado.get('not_approved_rechazado_n')!.valorFuente).toBe(2)
    expect(rechazado.get('not_approved_rechazado_monto')!.valorFuente).toBe(160)
    expect(rechazado.get('egresos_aprobado_monto')!.valorFuente).toBe(1327.85)
    expect(controles('aprobado').get('egresos_aprobado_monto')!.valorFuente).toBe(1487.85)
    expect(controles(null).has('egresos_aprobado_monto')).toBe(false)
  })

  it('cuenta la aprobación con la misma regla que la base: agrupa «José» y «josé», «Approved» y «approved»', () => {
    const c = controles('aprobado')
    expect(c.get('aprobacion_jose_n')!.valorFuente).toBe(2)
    expect(c.get('aprobacion_itusa_n')!.valorFuente).toBe(1)
    expect(c.get('aprobacion_vacio_n')!.valorFuente).toBe(1)
    expect(c.get('aprobacion_not_approved_n')!.valorFuente).toBe(2)
    expect(c.get('aprobacion_approved_n')!.valorFuente).toBe(6)
    expect(c.get('aprobacion_jose_n')).toMatchObject({ bloqueante: false })
  })

  it('informa los «NOT approved» excluidos por rango', () => {
    expect(controles('aprobado').get('not_approved_excluidos_n')).toMatchObject({ valorFuente: 1, bloqueante: false })
  })

  it('trae maestros, cierre y controles informativos de la fuente', () => {
    const c = controles('aprobado')
    expect(c.get('meses_cerrados')!.valorFuente).toBe(21)
    // 6 filas en Clientes menos 1 unificada por nombre repetido al normalizar (D31).
    expect(c.get('clientes_n')).toMatchObject({ valorFuente: 5, bloqueante: true })
    expect(c.get('clientes_n')!.nota).toContain('unificada')
    expect(c.get('servicios_n')!.valorFuente).toBe(6)
    expect(c.get('categorias_n')!.valorFuente).toBe(6)
    expect(c.get('egresos_pendientes_historicos')!.valorFuente).toBe(0)
    expect(c.get('resumen_ingresos_2026_01_10')).toMatchObject({ valorFuente: 1560, bloqueante: false })
    expect(c.get('fecha_corte')!.valorFuente).toBe(20261030)
  })

  it('numera los controles en orden', () => {
    const fuente = fuenteDe(datosSinteticos())
    const validacion = validarFuente(fuente, { ...OPCIONES_POR_DEFECTO, decisionesD14: null })
    const lista = calcularControles(fuente, validacion, { ...OPCIONES_POR_DEFECTO, decisionesD14: null, sha256: null })
    expect(lista.map((x) => x.orden)).toEqual(lista.map((_, i) => i + 1))
  })
})

describe('utilidades de controles', () => {
  it('arma el sufijo de aprobación como la base y cuenta meses', () => {
    expect(sufijoAprobacion('NOT approved')).toBe('not_approved')
    expect(sufijoAprobacion('José')).toBe('jose')
    expect(sufijoAprobacion('(vacío)')).toBe('vacio')
    expect(contarMeses('2025-01', '2026-09')).toBe(21)
  })
})
