/**
 * Bordes de EP-09 (dominio): cada tarjeta en 0 vs >0, duplicados con pares que comparten cliente
 * (con el detector real), KPI de un año sin filas, insignias en 0 y búsqueda de la bitácora con mayúsculas.
 */
import { describe, expect, it } from 'vitest'
import { detectarDuplicados } from '../cliente'
import { filtrarBitacora, type EntradaBitacora } from '../bitacora'
import { contarDuplicados, insigniasMenu, kpisAnio, tarjetasPendientes, type PendientesInicio } from '../inicio'

const BASE: PendientesInicio = {
  hoy: '2026-12-05', umbral: 1000,
  egresos_por_aprobar_n: 0, borradores_n: 0, directos_sin_vinculo_n: 0, directos_sin_vinculo_monto: 0,
  horas_demanda_tickets: 0, horas_demanda_horas: 0, horas_demanda_monto: 0,
  contratos_atencion_n: 0, proyectos_sin_presupuesto_n: 0, tecnicos_sin_costo_n: 0, meses_abiertos: [],
}

describe('tarjetasPendientes: cada tarjeta en 0 vs >0', () => {
  const CASOS: Array<[string, Partial<PendientesInicio>, number, boolean]> = [
    ['por_aprobar', { egresos_por_aprobar_n: 2 }, 0, true],
    ['borradores', { borradores_n: 2 }, 1, true],
    ['sin_vinculo', { directos_sin_vinculo_n: 2, directos_sin_vinculo_monto: 500 }, 2, true],
    ['horas_demanda', { horas_demanda_tickets: 2, horas_demanda_horas: 1.5, horas_demanda_monto: 100 }, 3, true],
    ['contratos', { contratos_atencion_n: 2 }, 4, false],
    ['proyectos', { proyectos_sin_presupuesto_n: 2 }, 5, false],
    ['tecnicos', { tecnicos_sin_costo_n: 2 }, 6, false],
  ]

  it.each(CASOS)('%s: con 0 queda al día y con datos pide resolver', (clave, parcial, posicion, critica) => {
    const enCero = tarjetasPendientes(BASE, 0)[posicion]!
    expect(enCero.clave).toBe(clave)
    expect(enCero).toMatchObject({ conteo: '0', nota: 'Al día', clase: 'ok', etiqueta: 'Al día', cta: 'Ver' })
    const conDatos = tarjetasPendientes({ ...BASE, ...parcial }, 0)[posicion]!
    expect(conDatos.conteo).not.toBe('0')
    expect(conDatos.nota).not.toBe('Al día')
    expect(conDatos.cta).toBe('Resolver')
    expect(conDatos.clase).toBe(critica ? 'crit' : '')
    expect(conDatos.etiqueta).toBe(critica ? 'Afecta el cierre' : null)
  })

  it('duplicados: con 0 queda al día y con 3 pide resolver', () => {
    expect(tarjetasPendientes(BASE, 0)[7]).toMatchObject({ clave: 'duplicados', conteo: '0', cta: 'Ver' })
    expect(tarjetasPendientes(BASE, 3)[7]).toMatchObject({ clave: 'duplicados', conteo: '3', cta: 'Resolver', clase: '' })
  })

  it('horas a demanda con tickets pero 0 horas sigue contando por tickets (no queda al día)', () => {
    const t = tarjetasPendientes({ ...BASE, horas_demanda_tickets: 1, horas_demanda_horas: 0, horas_demanda_monto: 0 }, 0)[3]!
    expect(t.cta).toBe('Resolver')
    expect(t.nota).toContain('1 ticket ·')
  })
})

describe('duplicados con el detector real (D19)', () => {
  const cliente = (id: number, nombre: string) => ({ id, nombre, unificado_en: null })

  it('dos pares que comparten un cliente cuentan 3 clientes, no 2 pares', () => {
    // A~B y B~C (y A~C) por una letra de diferencia: el cliente B está en dos pares.
    const clientes = [cliente(1, 'Reardon Yacht'), cliente(2, 'Reardon Yatch'), cliente(3, 'Reardon Yachts'), cliente(4, 'Wynwood Design')]
    const dup = detectarDuplicados(clientes)
    expect(dup.pares.length).toBeGreaterThanOrEqual(2)
    expect(contarDuplicados(dup)).toBe(3)
    expect(contarDuplicados(dup)).not.toBe(dup.pares.length)
    expect(tarjetasPendientes(BASE, contarDuplicados(dup))[7]!.conteo).toBe('3')
  })

  it('los clientes unificados no cuentan', () => {
    const dup = detectarDuplicados([cliente(1, 'Reardon Yacht'), { ...cliente(2, 'Reardon Yatch'), unificado_en: 1 }])
    expect(contarDuplicados(dup)).toBe(0)
  })
})

describe('kpisAnio: año sin filas', () => {
  it('con filas solo de otro año todo es $0 y el margen es "—"', () => {
    const filas = [{ mes: '2025-12-01', ingresos: 5000, costo_directo: 1000, mano_obra: 500, utilidad_bruta: 3500, utilidad_operativa: 3000 }]
    const k = kpisAnio(filas, '2026')
    expect(k.map((x) => x.valor)).toEqual(['$0', '$0', '$0', '$0'])
    expect(k[1]!.nota).toBe('$0 directos · $0 mano de obra')
    expect(k[2]!.nota).toBe('margen —')
  })
})

describe('insigniasMenu: ceros', () => {
  it('con todo en 0 todas las insignias son 0 (el menú no las muestra)', () => {
    expect(insigniasMenu(BASE)).toEqual({ inicio: 0, facturacion: 0, egresos: 0, horas: 0, cierre: 0 })
  })
})

describe('filtrarBitacora: mayúsculas y tildes', () => {
  const e = (id: number, accion: string, registro: string, detalle: string | null): EntradaBitacora => ({
    id, ts: '2026-12-01T10:00:00Z', usuario_id: 'u-2', usuario_nombre: 'B', origen: 'app', accion, registro_texto: registro, detalle, datos: null,
  })
  const filas = [e(1, 'Modificar técnico', 'Lucía Gómez', null), e(2, 'Emitir factura', 'Factura 1', 'Brickell')]

  it.each(['TECNICO', 'Técnico', 'tecnico', 'LUCIA', 'gómez'])('"%s" encuentra la fila del técnico', (q) => {
    expect(filtrarBitacora(filas, 'Todos', q, 'u-1').map((x) => x.id)).toEqual([1])
  })

  it('una búsqueda con solo espacios no filtra nada', () => {
    expect(filtrarBitacora(filas, 'Todos', '   ', 'u-1')).toHaveLength(2)
  })
})
