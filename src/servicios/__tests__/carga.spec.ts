import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  reiniciarSupabaseFalso,
  responderRpc,
  responderTabla,
  supabaseFalso,
} from '@/__tests__/apoyo/supabaseFalso'
import { traducirError } from '@/dominio/errores'
import type { PayloadCarga } from '@/dominio/carga/quickbooks/payload'
import {
  contabilizarLoteFacturas,
  detalleLote,
  documentosExistentes,
  documentosImportadosEnRango,
  enBloques,
  listarLotes,
  lotesConHash,
  revertirLote,
} from '../carga'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => reiniciarSupabaseFalso())

const payload: PayloadCarga = {
  p_lote: { archivo: 'a.csv', hash: 'a'.repeat(64), periodo_reporte: 'December 1-8, 2026', base: 'accrual', filas: 1, rechazadas: 0 },
  p_documentos: [],
  p_alias: { clientes: [], servicios: [] },
}

describe('enBloques', () => {
  it('parte los números en bloques de 200', () => {
    const nums = Array.from({ length: 450 }, (_, i) => i + 1)
    expect(enBloques(nums).map((b) => b.length)).toEqual([200, 200, 50])
    expect(enBloques([])).toEqual([])
  })
})

describe('documentosExistentes', () => {
  it('sin números no consulta', async () => {
    expect(await documentosExistentes([])).toEqual({ facturas: [], notas: [] })
    expect(supabaseFalso.from).not.toHaveBeenCalled()
  })

  it('pide los números en bloques de 200 sin repetirlos', async () => {
    responderTabla('v_facturas_listado', [])
    responderTabla('v_notas_credito', [])
    const nums = Array.from({ length: 450 }, (_, i) => i + 1)
    await documentosExistentes([...nums, 1, 2])
    const consultas = supabaseFalso.from.mock.calls.map(([tabla]) => tabla)
    expect(consultas.filter((t) => t === 'v_facturas_listado')).toHaveLength(3)
    expect(consultas.filter((t) => t === 'v_notas_credito')).toHaveLength(3)
  })

  it('arma facturas con líneas y vínculos, y notas con líneas', async () => {
    responderTabla('v_facturas_listado', [
      { id: 1, num: 9001, fecha: '2026-12-02', cliente_id: 7, cliente_nombre: 'Cliente Uno', estado: 'emitida', origen: 'carga', lote_codigo: 'L-001', total: 100 },
    ])
    responderTabla('v_factura_lineas', [
      { id: 10, factura_id: 1, n: 2, servicio_codigo: 'BI:OI:HW', descripcion: 'B', cantidad: 1, precio: 40 },
      { id: 11, factura_id: 1, n: 1, servicio_codigo: 'BI:OI:HW', descripcion: 'A', cantidad: 1, precio: 60 },
    ])
    responderTabla('egresos', [{ id: 1, factura_linea_id: 10 }])
    responderTabla('tickets', [{ id: 1, factura_linea_id: 11 }, { id: 2, factura_linea_id: 11 }])
    responderTabla('excedentes_facturados', [{ contrato_id: 1, mes: '2026-11-01', factura_id: 1 }])
    responderTabla('v_notas_credito', [
      { id: 3, num: 9003, fecha: '2026-12-03', cliente_id: 7, cliente_nombre: 'Cliente Uno', origen: 'carga', lote_codigo: 'L-001', total: 40 },
    ])
    responderTabla('nota_credito_lineas', [
      { id: 1, nota_credito_id: 3, n: 1, servicio_codigo: 'BI:OI:HW', descripcion: 'N', cantidad: 1, precio: 40 },
    ])
    const { facturas, notas } = await documentosExistentes([9001, 9003])
    expect(facturas).toHaveLength(1)
    expect(facturas[0]?.lineas.map((l) => l.descripcion)).toEqual(['A', 'B'])
    expect(facturas[0]?.vinculos).toEqual({ egresos: 1, tickets: 2, excedentes: 1 })
    expect(facturas[0]?.loteCodigo).toBe('L-001')
    expect(notas[0]).toMatchObject({ tipo: 'nota_credito', num: 9003, estado: 'emitida', vinculos: { egresos: 0, tickets: 0, excedentes: 0 } })
    expect(notas[0]?.lineas).toHaveLength(1)
  })

  it('propaga el error de lectura', async () => {
    responderTabla('v_facturas_listado', null, new TypeError('Failed to fetch'))
    responderTabla('v_notas_credito', [])
    await expect(documentosExistentes([1])).rejects.toBeInstanceOf(TypeError)
  })
})

describe('lotesConHash y documentos importados', () => {
  it('lotesConHash devuelve los códigos', async () => {
    responderTabla('v_lotes', [{ codigo: 'L-007' }])
    expect(await lotesConHash('a'.repeat(64))).toEqual([{ codigo: 'L-007' }])
  })

  it('documentosImportadosEnRango sin rango no consulta', async () => {
    expect(await documentosImportadosEnRango(null)).toEqual([])
    expect(supabaseFalso.from).not.toHaveBeenCalled()
  })

  it('documentosImportadosEnRango convierte las filas', async () => {
    responderTabla('v_documentos_quickbooks', [
      { tipo: 'factura', num: 9001, fecha: '2026-12-02', cliente_nombre: 'Cliente Uno', total: 100, lote_codigo: 'L-001' },
    ])
    expect(await documentosImportadosEnRango({ desde: '2026-12-01', hasta: '2026-12-08' })).toEqual([
      { tipo: 'factura', num: 9001, fecha: '2026-12-02', clienteNombre: 'Cliente Uno', total: 100, loteCodigo: 'L-001' },
    ])
  })
})

describe('contabilizarLoteFacturas', () => {
  it('llama a la RPC con los tres parámetros', async () => {
    responderRpc('contabilizar_lote_facturas', { lote_id: 1, codigo: 'L-001' })
    const resultado = await contabilizarLoteFacturas(payload)
    expect(resultado.codigo).toBe('L-001')
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('contabilizar_lote_facturas', {
      p_lote: payload.p_lote,
      p_documentos: payload.p_documentos,
      p_alias: payload.p_alias,
    })
  })

  it('propaga el error de la base y se traduce', async () => {
    responderRpc('contabilizar_lote_facturas', null, { code: 'P0001', message: 'CARGA_SIN_CAMBIOS', details: '3' })
    const error = await contabilizarLoteFacturas(payload).catch((e: unknown) => e)
    expect(traducirError(error)).toBe('No hay nada nuevo que cargar')
  })
})

describe('lotes', () => {
  it('listarLotes lee v_lotes', async () => {
    responderTabla('v_lotes', [{ id: 1, codigo: 'L-001' }])
    expect(await listarLotes()).toHaveLength(1)
  })

  it('detalleLote devuelve null si el lote no existe', async () => {
    responderTabla('v_lotes', null)
    expect(await detalleLote(99)).toBeNull()
  })

  it('detalleLote trae el lote y sus documentos', async () => {
    responderTabla('v_lotes', { id: 1, codigo: 'L-001' })
    responderTabla('v_lote_documentos', [{ lote_id: 1, tipo: 'factura', num: 9001 }])
    const detalle = await detalleLote(1)
    expect(detalle?.lote.codigo).toBe('L-001')
    expect(detalle?.documentos).toHaveLength(1)
  })

  it('revertirLote llama a la RPC con el id y el motivo', async () => {
    responderRpc('revertir_lote', null)
    await revertirLote(4, 'Archivo equivocado')
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('revertir_lote', { p_id: 4, p_motivo: 'Archivo equivocado' })
  })

  it('revertirLote propaga LOTE_CON_NOTAS con un mensaje claro', async () => {
    responderRpc('revertir_lote', null, { code: 'P0001', message: 'LOTE_CON_NOTAS', details: 'NC:9031,NC:9032' })
    const error = await revertirLote(4, 'Archivo equivocado').catch((e: unknown) => e)
    expect(traducirError(error)).toContain('9031, 9032')
    expect(traducirError(error)).toContain('Revierte primero el lote de esas notas')
  })
})
