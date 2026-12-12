/**
 * QA-FUN-04: una edición que la RLS rechaza afecta 0 filas y no da error. Los servicios de maestros deben
 * convertir ese caso en SIN_PERMISO y seguir propagando los errores reales de la base.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  reiniciarSupabaseFalso,
  responderEscritura,
  responderTabla,
  ultimaEscritura,
} from '@/__tests__/apoyo/supabaseFalso'
import { traducirError } from '@/dominio/errores'
import { actualizarSubcategoria } from '../categorias'
import { actualizarContrato } from '../contratos'
import { errorNegocio, exigirFilas } from '../escritura'
import { guardarParametros } from '../parametros'
import { actualizarProveedor } from '../proveedores'
import { actualizarProyecto } from '../proyectos'
import { actualizarServicio } from '../servicios'
import { actualizarTecnico } from '../tecnicos'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  reiniciarSupabaseFalso()
})

describe('exigirFilas y errorNegocio', () => {
  it('errorNegocio tiene la forma de un error P0001 de la base', () => {
    expect(errorNegocio('SIN_PERMISO')).toEqual({ code: 'P0001', message: 'SIN_PERMISO', details: '' })
    expect(errorNegocio('X', 'detalle').details).toBe('detalle')
  })

  it('con al menos una fila no lanza', () => {
    expect(() => exigirFilas([{ id: 1 }])).not.toThrow()
  })

  it.each([[[]], [null], [undefined], [{ id: 1 }]])('con %j lanza SIN_PERMISO', (data) => {
    expect(() => exigirFilas(data)).toThrow()
    try {
      exigirFilas(data)
    } catch (e) {
      expect(traducirError(e)).toBe('No tienes permiso para esta acción.')
    }
  })
})

const datosContrato = { cliente_id: 1, servicio_codigo: 'MI:HD:LA', inicio: '2026-12-01', fin: null, fee: 1, horas_referenciales: null, notas: null }
const datosProyecto = { cliente_id: 1, nombre: 'Proyecto', inicio: '2026-12-01', fin: null, venta_presup: null, costo_presup: null, estado: 'abierto' }
const datosTecnico = { nombre: 'Ana', puesto: null, tipo: 'planilla', costo_hora: 5, horas_disponibles: 160, notas: null, activo: true }
const datosServicio = { nombre: 'Servicio', unidad: 'Servicio', precio_ref: 10, notas: null }
const datosSubcategoria = { categoria: 'Cat', subcategoria: 'Sub', naturaleza: 'general', grupo: null, activo: true }

const ediciones: Array<[string, string, () => Promise<void>, unknown[][]]> = [
  ['contratos', 'actualizarContrato', () => actualizarContrato(4, datosContrato), [['id', 4]]],
  ['proyectos', 'actualizarProyecto', () => actualizarProyecto(3, datosProyecto), [['id', 3]]],
  ['tecnicos', 'actualizarTecnico', () => actualizarTecnico(2, datosTecnico), [['id', 2]]],
  ['parametros', 'guardarParametros', () => guardarParametros({ umbral: 10, alerta_dias: 5 }), [['id', 1]]],
  ['proveedores', 'actualizarProveedor', () => actualizarProveedor(3, { nombre: 'CDW', activo: true }), [['id', 3]]],
  ['servicios', 'actualizarServicio', () => actualizarServicio('CI:BK:LA', datosServicio), [['codigo', 'CI:BK:LA']]],
  ['categorias_gasto', 'actualizarSubcategoria', () => actualizarSubcategoria(1, datosSubcategoria), [['id', 1]]],
]

describe.each(ediciones)('%s: %s', (tabla, _nombre, editar, filtros) => {
  it('con 1 fila afectada termina sin error y conserva los filtros', async () => {
    responderEscritura(tabla, [{ id: 1 }])
    await expect(editar()).resolves.toBeUndefined()
    expect(ultimaEscritura(tabla)?.filtros).toEqual(filtros)
  })

  it('con 0 filas (RLS) se rechaza con SIN_PERMISO', async () => {
    responderEscritura(tabla, [])
    const e = await editar().catch((x: unknown) => x)
    expect(e).toMatchObject({ code: 'P0001', message: 'SIN_PERMISO' })
    expect(traducirError(e)).toBe('No tienes permiso para esta acción.')
  })

  it('con data null se rechaza con SIN_PERMISO', async () => {
    responderEscritura(tabla, null)
    expect(await editar().catch((x: unknown) => x)).toMatchObject({ message: 'SIN_PERMISO' })
  })

  it('un error real de la base se propaga tal cual', async () => {
    responderEscritura(tabla, null, { code: '23505' })
    const e = await editar().catch((x: unknown) => x)
    expect(e).toEqual({ code: '23505' })
  })

  it('sin configurar la escritura, simula 1 fila afectada', async () => {
    responderTabla(tabla, null)
    await expect(editar()).resolves.toBeUndefined()
  })
})
