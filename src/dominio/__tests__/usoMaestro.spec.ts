import { describe, expect, it } from 'vitest'
import {
  ENTIDAD_MAESTRO,
  explicacionNoEliminable,
  parsearDetalleUso,
  textoUso,
  type TipoMaestro,
  type UsoMaestro,
} from '../usoMaestro'

const uso = (parcial: Partial<UsoMaestro>): UsoMaestro => ({
  tipo: 'cliente',
  clave: '1',
  codigo: 'C001',
  nombre: 'Cliente',
  migrado: false,
  referencias: {},
  total: 0,
  eliminable: true,
  motivo: null,
  ...parcial,
})

describe('parsearDetalleUso', () => {
  it('lee pares clave=cantidad e ignora lo mal formado o en cero', () => {
    expect(parsearDetalleUso('facturas=2,tickets=1')).toEqual({ facturas: 2, tickets: 1 })
    expect(parsearDetalleUso('facturas=0,x,tickets=a, egresos = 3 ')).toEqual({ egresos: 3 })
    expect(parsearDetalleUso(null)).toEqual({})
    expect(parsearDetalleUso('referencia_nueva')).toEqual({})
  })
})

describe('textoUso', () => {
  it('singular, plural y orden fijo', () => {
    expect(textoUso({ tickets: 1, facturas: 2 })).toBe('tiene 2 facturas y 1 ticket')
    expect(textoUso({ facturas: 1, egresos: 3, tickets: 2 })).toBe('tiene 1 factura, 3 egresos y 2 tickets')
    expect(textoUso({ lineas_factura: 1 })).toBe('tiene 1 línea de factura')
  })

  it('cliente unificado', () => {
    expect(textoUso({ unificado_en_otro: 1 })).toBe('está unificado en otro cliente')
    expect(textoUso({ clientes_unificados: 2 })).toBe('tiene 2 clientes unificados en él')
    expect(textoUso({ facturas: 1, unificado_en_otro: 1 })).toBe('tiene 1 factura y está unificado en otro cliente')
  })

  it('sin referencias queda vacío', () => {
    expect(textoUso({ facturas: 0 })).toBe('')
  })
})

describe('explicacionNoEliminable', () => {
  it('eliminable: sin explicación', () => {
    expect(explicacionNoEliminable('cliente', uso({}))).toBeNull()
  })

  it('migrado: texto del código', () => {
    expect(explicacionNoEliminable('proveedor', uso({ eliminable: false, motivo: 'MAESTRO_MIGRADO', migrado: true }))).toBe(
      'Registro migrado de QuickBooks: no se elimina. Puedes desactivarlo.',
    )
  })

  const casos: [TipoMaestro, string][] = [
    ['cliente', 'Márcalo Inactivo'],
    ['servicio', 'Desactívalo'],
    ['subcategoria', 'Desactívala'],
    ['tecnico', 'Desactívalo'],
    ['proveedor', 'Desactívalo'],
    ['proyecto', 'Ciérralo o suspéndelo'],
    ['contrato', 'Fija su fecha de fin'],
  ]
  it.each(casos)('en uso (%s) ofrece la acción equivalente', (tipo, accion) => {
    const texto = explicacionNoEliminable(
      tipo,
      uso({ tipo, eliminable: false, motivo: 'MAESTRO_EN_USO', referencias: { tickets: 1 }, total: 1 }),
    )
    expect(texto).toContain('No se puede eliminar: tiene 1 ticket.')
    expect(texto).toContain(accion)
  })
})

describe('ENTIDAD_MAESTRO', () => {
  it('avisos con el género correcto', () => {
    expect(ENTIDAD_MAESTRO.servicio.aviso).toBe('Servicio eliminado.')
    expect(ENTIDAD_MAESTRO.subcategoria.aviso).toBe('Subcategoría eliminada.')
  })
})
