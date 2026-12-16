import { describe, expect, it } from 'vitest'
import { origenDeConsulta } from '../egreso'

const contratos = [{ id: 4, codigo: 'CTR-007', cliente_id: 1 }]
const proyectos = [{ id: 9, codigo: 'PRY-1287', cliente_id: 2 }]

describe('origenDeConsulta (Registrar egreso desde un proyecto o contrato)', () => {
  it('sin consulta no hay origen ni código pedido', () => {
    expect(origenDeConsulta({}, contratos, proyectos)).toEqual({ origen: null, solicitado: null })
  })

  it('?proyecto=PRY-1287 resuelve el proyecto y su cliente', () => {
    expect(origenDeConsulta({ proyecto: 'PRY-1287' }, contratos, proyectos).origen).toEqual({
      tipo: 'proyecto', id: 9, codigo: 'PRY-1287', clienteId: 2,
    })
  })

  it('?contrato=CTR-007 resuelve el contrato y su cliente', () => {
    expect(origenDeConsulta({ contrato: 'CTR-007' }, contratos, proyectos).origen).toEqual({
      tipo: 'contrato', id: 4, codigo: 'CTR-007', clienteId: 1,
    })
  })

  it('una referencia que no existe da origen nulo pero conserva el código pedido', () => {
    expect(origenDeConsulta({ proyecto: 'PRY-9999' }, contratos, proyectos)).toEqual({ origen: null, solicitado: 'PRY-9999' })
  })

  it('un código de proyecto en ?contrato (o al revés) no existe', () => {
    expect(origenDeConsulta({ contrato: 'PRY-1287' }, contratos, proyectos).origen).toBeNull()
    expect(origenDeConsulta({ proyecto: 'CTR-007' }, contratos, proyectos).origen).toBeNull()
  })

  it('con las dos consultas manda el proyecto; los valores vacíos o no texto se ignoran', () => {
    expect(origenDeConsulta({ proyecto: 'PRY-1287', contrato: 'CTR-007' }, contratos, proyectos).origen?.tipo).toBe('proyecto')
    expect(origenDeConsulta({ proyecto: '  ', contrato: ['CTR-007'] }, contratos, proyectos)).toEqual({ origen: null, solicitado: null })
  })
})
