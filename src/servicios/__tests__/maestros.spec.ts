/**
 * Escrituras directas de los maestros simples (bajo RLS): verifica tabla, payload y filtro,
 * y que los errores de la BD se propaguen para traducirlos. Cubre CP-05.3.1, CP-05.4.1, CP-05.5.1,
 * CP-06.1.1, CP-06.2.1 y CP-06.3.1 a nivel de acceso a datos.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { reiniciarSupabaseFalso, responderRpc, responderTabla, supabaseFalso, ultimaEscritura } from '@/__tests__/apoyo/supabaseFalso'
import { traducirError } from '@/dominio/errores'
import {
  actualizarNivelGasto,
  actualizarSubcategoria,
  agregarConcepto,
  cambiarEstadoConcepto,
  crearNivelGasto,
  crearSubcategoria,
  listarCategorias,
  listarConceptosCombinaciones,
  quitarConcepto,
} from '../categorias'
import { actualizarContrato, crearContrato, listarContratos } from '../contratos'
import { actualizarProyecto, crearProyecto, listarProyectos } from '../proyectos'
import {
  actualizarServicio,
  actualizarSubservicio,
  crearServicio,
  crearSubservicio,
  listarServicios,
  listarSubservicios,
} from '../servicios'
import { actualizarTecnico, crearTecnico, listarTecnicos } from '../tecnicos'
import { fechaHoy, guardarParametros, leerParametros } from '../parametros'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  reiniciarSupabaseFalso()
  for (const t of ['servicios', 'contratos', 'proyectos', 'tecnicos', 'categorias_gasto', 'parametros']) responderTabla(t, null)
})

describe('servicios', () => {
  const datos = { nombre: 'Restauración de respaldo', unidad: 'Servicio', precio_ref: 350, notas: null }
  it('crear inserta el código junto con los datos', async () => {
    await crearServicio('CI:BK:LA', datos)
    expect(ultimaEscritura('servicios')).toMatchObject({ tipo: 'insert', payload: { codigo: 'CI:BK:LA', ...datos } })
  })
  it('actualizar filtra por código y no envía el código en el payload', async () => {
    await actualizarServicio('CI:BK:LA', datos)
    const w = ultimaEscritura('servicios')
    expect(w?.tipo).toBe('update')
    expect(w?.payload).toEqual(datos)
    expect(w?.filtros).toEqual([['codigo', 'CI:BK:LA']])
  })
  it('un código repetido (23505) se propaga y se traduce', async () => {
    responderTabla('servicios', null, { code: '23505' })
    expect(traducirError(await crearServicio('BI:PC:LA', datos).catch((e: unknown) => e))).toBe('Ya existe un registro con ese dato.')
  })
  it('sin permiso (42501) al crear', async () => {
    responderTabla('servicios', null, { code: '42501' })
    expect(traducirError(await crearServicio('BI:PC:LA', datos).catch((e: unknown) => e))).toBe('No tienes permiso para esta acción.')
  })
  it('listar devuelve [] sin datos', async () => {
    expect(await listarServicios()).toEqual([])
  })
})

describe('contratos', () => {
  const datos = {
    cliente_id: 7, servicio_codigo: 'MI:HD:LA', inicio: '2026-12-01', fin: '2027-11-30',
    fee: 1200, horas_referenciales: 10, notas: null,
  }
  it('crear inserta en contratos', async () => {
    await crearContrato(datos)
    expect(ultimaEscritura('contratos')).toMatchObject({ tipo: 'insert', payload: datos })
  })
  it('actualizar filtra por id', async () => {
    await actualizarContrato(4, datos)
    expect(ultimaEscritura('contratos')?.filtros).toEqual([['id', 4]])
  })
  it('listar lee v_contratos', async () => {
    responderTabla('v_contratos', [{ id: 1 }])
    expect(await listarContratos()).toEqual([{ id: 1 }])
    expect(supabaseFalso.from).toHaveBeenCalledWith('v_contratos')
  })
})

describe('proyectos', () => {
  const datos = { cliente_id: 7, nombre: 'Cableado', inicio: '2026-12-01', fin: null, venta_presup: 10000, costo_presup: null, estado: 'en_curso' }
  it('crear y actualizar', async () => {
    await crearProyecto(datos)
    expect(ultimaEscritura('proyectos')).toMatchObject({ tipo: 'insert', payload: datos })
    await actualizarProyecto(3, { ...datos, estado: 'cerrado' })
    expect(ultimaEscritura('proyectos')).toMatchObject({ tipo: 'update', payload: { estado: 'cerrado' }, filtros: [['id', 3]] })
  })
  it('cerrar con pendientes: PROYECTO_CON_PENDIENTES trae el monto y se traduce', async () => {
    responderTabla('proyectos', null, { code: 'P0001', message: 'PROYECTO_CON_PENDIENTES', details: '1250.5' })
    const e = await actualizarProyecto(3, datos).catch((x: unknown) => x)
    expect(traducirError(e)).toBe('No se puede cerrar: tiene $1,250.50 en egresos pendientes de aprobación.')
  })
  it('listar lee v_proyectos', async () => {
    responderTabla('v_proyectos', [])
    expect(await listarProyectos()).toEqual([])
  })
})

describe('técnicos', () => {
  const datos = { nombre: 'Marta Díaz', puesto: null, tipo: 'planilla', costo_hora: 30.63, horas_disponibles: 160, notas: null, activo: true }
  it('crear y actualizar', async () => {
    await crearTecnico(datos)
    expect(ultimaEscritura('tecnicos')).toMatchObject({ tipo: 'insert', payload: datos })
    await actualizarTecnico(2, { ...datos, tipo: 'subcontratado', costo_hora: 0, horas_disponibles: null })
    expect(ultimaEscritura('tecnicos')).toMatchObject({ tipo: 'update', payload: { costo_hora: 0, horas_disponibles: null }, filtros: [['id', 2]] })
  })
  it('listar lee la tabla tecnicos con el costo hora registrado', async () => {
    responderTabla('tecnicos', [{ id: 1, costo_hora: 30.63, horas_disponibles: 160 }])
    const fila = (await listarTecnicos())[0]
    expect(fila?.costo_hora).toBe(30.63)
    expect(fila?.horas_disponibles).toBe(160)
    expect(supabaseFalso.from).toHaveBeenCalledWith('tecnicos')
    expect(supabaseFalso.from).not.toHaveBeenCalledWith('v_costo_hora')
  })
})

describe('categorías de gasto', () => {
  const datos = { categoria_codigo: 'GPR', subcategoria_codigo: 'SUB047', naturaleza: 'directo', grupo: 'otros_directos', activo: true }
  it('crear y actualizar contra categorias_gasto (los textos salen del maestro de niveles)', async () => {
    await crearSubcategoria(datos)
    expect(ultimaEscritura('categorias_gasto')).toMatchObject({ tipo: 'insert', payload: datos })
    await actualizarSubcategoria(1, { naturaleza: 'general', grupo: null, activo: true })
    expect(ultimaEscritura('categorias_gasto')).toMatchObject({ tipo: 'update', payload: { grupo: null }, filtros: [['id', 1]] })
  })
  it('listar lee v_categorias', async () => {
    responderTabla('v_categorias', [{ id: 1 }])
    expect(await listarCategorias()).toEqual([{ id: 1 }])
  })
})

describe('subservicios (nivel 2 de servicios)', () => {
  it('crear y actualizar contra subservicios, con la clave (línea, código)', async () => {
    await crearSubservicio('IN', 'NSu', 'Network Support')
    expect(ultimaEscritura('subservicios')).toMatchObject({ tipo: 'insert', payload: { linea: 'IN', codigo: 'NSu', nombre: 'Network Support' } })
    await actualizarSubservicio('IN', 'NSu', { nombre: 'Network Support 24/7', activo: false })
    expect(ultimaEscritura('subservicios')).toMatchObject({
      tipo: 'update',
      payload: { nombre: 'Network Support 24/7', activo: false },
      filtros: [['linea', 'IN'], ['codigo', 'NSu']],
    })
  })
  it('listar lee la tabla subservicios', async () => {
    responderTabla('subservicios', [{ linea: 'IN', codigo: 'NSu', nombre: 'Network Support', activo: true }])
    expect(await listarSubservicios()).toHaveLength(1)
  })
})

describe('niveles y conceptos de gasto (tres niveles)', () => {
  it('crear y renombrar un nivel contra su tabla', async () => {
    await crearNivelGasto('gasto_conceptos', 'C248', 'Nuevo concepto')
    expect(ultimaEscritura('gasto_conceptos')).toMatchObject({ tipo: 'insert', payload: { codigo: 'C248', nombre: 'Nuevo concepto' } })
    await actualizarNivelGasto('gasto_categorias', 'GAD', { nombre: 'Gastos Admin', activo: true })
    expect(ultimaEscritura('gasto_categorias')).toMatchObject({ tipo: 'update', filtros: [['codigo', 'GAD']] })
  })
  it('agregar, cambiar de estado y quitar un concepto de una combinación', async () => {
    await agregarConcepto(7, 'C057')
    expect(ultimaEscritura('categoria_gasto_conceptos')).toMatchObject({ tipo: 'insert', payload: { categoria_gasto_id: 7, concepto_codigo: 'C057' } })
    await cambiarEstadoConcepto(7, 'C057', false)
    expect(ultimaEscritura('categoria_gasto_conceptos')).toMatchObject({
      tipo: 'update',
      payload: { activo: false },
      filtros: [['categoria_gasto_id', 7], ['concepto_codigo', 'C057']],
    })
    await quitarConcepto(7, 'C057')
    expect(ultimaEscritura('categoria_gasto_conceptos')).toMatchObject({
      tipo: 'delete',
      filtros: [['categoria_gasto_id', 7], ['concepto_codigo', 'C057']],
    })
  })
  it('listar los conceptos aplana el nombre del concepto embebido', async () => {
    responderTabla('categoria_gasto_conceptos', [
      { categoria_gasto_id: 7, concepto_codigo: 'C057', activo: true, gasto_conceptos: { nombre: 'Amazon', activo: false } },
    ])
    expect(await listarConceptosCombinaciones()).toEqual([
      { categoria_gasto_id: 7, concepto_codigo: 'C057', activo: true, nombre: 'Amazon', concepto_activo: false },
    ])
  })
})

describe('parámetros (CP-06.3.1)', () => {
  const cambios = { umbral: 1500, alerta_dias: 30 }
  it('guardar actualiza la fila 1 con los cambios y la marca de tiempo', async () => {
    await guardarParametros(cambios)
    const w = ultimaEscritura('parametros')
    expect(w?.tipo).toBe('update')
    expect(w?.payload).toMatchObject(cambios)
    expect(typeof (w?.payload as { actualizado_en: string }).actualizado_en).toBe('string')
    expect(w?.filtros).toEqual([['id', 1]])
  })
  it('un usuario sin rol (RLS 42501) recibe el error traducido', async () => {
    responderTabla('parametros', null, { code: '42501' })
    expect(traducirError(await guardarParametros(cambios).catch((e: unknown) => e))).toBe('No tienes permiso para esta acción.')
  })
  it('leer devuelve la fila única', async () => {
    responderTabla('parametros', { umbral: 1000 })
    expect(await leerParametros()).toEqual({ umbral: 1000 })
  })
  it('"hoy" sale de la RPC fecha_hoy (servidor), no del navegador', async () => {
    responderRpc('fecha_hoy', '2026-12-06')
    expect(await fechaHoy()).toBe('2026-12-06')
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('fecha_hoy')
  })
})
