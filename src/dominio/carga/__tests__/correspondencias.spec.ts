import { describe, expect, it } from 'vitest'
import { resolverClientes, resolverServicios } from '../quickbooks/correspondencias'
import type { ClienteCarga, ServicioCarga } from '../quickbooks/tipos'

const cli = (id: number, nombre: string, extra: Partial<ClienteCarga> = {}): ClienteCarga => ({
  id, nombre, estado: 'activo', alias: [], ...extra,
})
const srv = (codigo: string, extra: Partial<ServicioCarga> = {}): ServicioCarga => ({ codigo, nombre: codigo, activo: true, notas: null, ...extra })

describe('resolverClientes', () => {
  const clientes = [cli(1, 'Cliente Uno SA'), cli(2, 'Gamma Corp', { alias: ['Gamma Corporation'] }), cli(3, 'Acme Industrial')]

  it('Esc. 5: automática por nombre sin distinguir mayúsculas, acentos ni espacios repetidos', () => {
    const [r] = resolverClientes(['  cliente   UNO sa '], clientes, {})
    expect(r).toMatchObject({ estado: 'automatica', via: 'nombre', cliente: { id: 1 } })
  })

  it('automática por alias', () => {
    const [r] = resolverClientes(['gamma corporation'], clientes, {})
    expect(r).toMatchObject({ estado: 'automatica', via: 'alias', cliente: { id: 2 } })
  })

  it('Esc. 6: sin correspondencia queda pendiente y sugiere clientes parecidos', () => {
    const [r] = resolverClientes(['Acme Industrial, Inc.'], clientes, {})
    expect(r!.estado).toBe('pendiente')
    expect(r!.cliente).toBeNull()
    expect(r!.sugerencias.map((c) => c.id)).toContain(3)
  })

  it('un nombre sin ningún parecido queda pendiente sin sugerencias', () => {
    const [r] = resolverClientes(['Zzzz Qqqq'], clientes, {})
    expect(r).toMatchObject({ estado: 'pendiente', sugerencias: [] })
  })

  it('elegida por el usuario', () => {
    const [r] = resolverClientes(['Zzzz Qqqq'], clientes, { 'Zzzz Qqqq': 3 })
    expect(r).toMatchObject({ estado: 'elegida', via: 'elegido', cliente: { id: 3 } })
  })

  it('una elección con un id que no existe sigue pendiente', () => {
    expect(resolverClientes(['Zzzz'], clientes, { Zzzz: 999 })[0]!.estado).toBe('pendiente')
  })
})

describe('resolverServicios', () => {
  const servicios = [
    srv('BI:OI:HW'),
    srv('IN:NS:LA'),
    srv('SO:LI:AA', { notas: 'Código en QuickBooks: Licencias Mensuales; otro' }),
  ]
  const alias = [
    { alias: 'Fee', servicioCodigo: 'BI:OI:HW' },
    { alias: 'IN:NSu:LA', servicioCodigo: 'IN:NS:LA' },
  ]

  it('Esc. 7: un código de SiFi (en minúsculas) resuelve por código', () => {
    expect(resolverServicios(['bi:oi:hw'], servicios, alias, {})[0]).toMatchObject({ estado: 'automatica', via: 'codigo', servicio: { codigo: 'BI:OI:HW' } })
  })

  it('Fee e IN:NSu:LA se resuelven vía alias', () => {
    const r = resolverServicios(['Fee', 'IN:NSu:LA'], servicios, alias, {})
    expect(r.map((x) => [x.estado, x.via, x.servicio?.codigo])).toEqual([
      ['automatica', 'alias', 'BI:OI:HW'],
      ['automatica', 'alias', 'IN:NS:LA'],
    ])
  })

  it('el alias se compara sin distinguir mayúsculas ni espacios repetidos', () => {
    expect(resolverServicios(['  FEE '], servicios, alias, {})[0]!.via).toBe('alias')
  })

  it('un texto libre queda pendiente y sugiere por la nota «Código en QuickBooks»', () => {
    const [r] = resolverServicios(['licencias mensuales'], servicios, alias, {})
    expect(r!.estado).toBe('pendiente')
    expect(r!.sugeridos.map((s) => s.codigo)).toEqual(['SO:LI:AA'])
  })

  it('elegido por el usuario', () => {
    expect(resolverServicios(['Otro'], servicios, alias, { Otro: 'IN:NS:LA' })[0]).toMatchObject({ estado: 'elegida', via: 'elegido' })
  })

  it('Esc. 8: con formato de código pero inexistente queda «inexistente»', () => {
    expect(resolverServicios(['ZZ:ZZ:ZZ'], servicios, alias, {})[0]).toMatchObject({ estado: 'inexistente', servicio: null })
  })

  it('A1 (016): IN:NSu:LA con minúscula en el medio casa por código, aunque exista un alias viejo que lo apunta a otro', () => {
    const conNsu = [...servicios, srv('IN:NSu:LA')]
    for (const texto of ['IN:NSu:LA', 'in:nsu:la']) {
      expect(resolverServicios([texto], conNsu, alias, {})[0]).toMatchObject({ estado: 'automatica', via: 'codigo', servicio: { codigo: 'IN:NSu:LA' } })
    }
  })

  it('un código válido de 3 caracteres que no existe (IN:NSu:HW) queda «inexistente»', () => {
    expect(resolverServicios(['IN:NSu:HW'], [...servicios, srv('IN:NSu:LA')], [], {})[0]).toMatchObject({ estado: 'inexistente' })
  })
})
