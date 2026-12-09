/**
 * Bordes de las reglas de facturación que no cubre factura.spec.ts: límites de fechas, redondeo,
 * prioridad de las situaciones del detalle, totales con margen negativo y efectos sobre el filtro.
 */
import { describe, expect, it } from 'vitest'
import {
  filtrarFacturas,
  numeroSugerido,
  posibleDuplicado,
  situacionDetalle,
  subtotalLinea,
  totalFactura,
  totalesListado,
  validarFactura,
  validarMotivo,
  type ContextoFactura,
  type FacturaListada,
  type FormFactura,
} from '../factura'

const contexto: ContextoFactura = {
  hoy: '2026-12-05',
  idEdicion: null,
  periodos: [
    { mes: '2026-09-01', estado: 'cerrado' },
    { mes: '2026-10-01', estado: 'abierto' },
    { mes: '2026-11-01', estado: 'abierto' },
    { mes: '2026-12-01', estado: 'abierto' },
  ],
  servicios: [{ codigo: 'MI:MS:LA' }, { codigo: 'BI:PC:LA' }],
  clientes: [
    { id: 1, nombre: 'Brickell Dental Group', estado: 'activo', unificado_en: null },
    { id: 2, nombre: 'Doral Logistics', estado: 'inactivo', unificado_en: null },
    { id: 3, nombre: 'Brickell Dental', estado: 'inactivo', unificado_en: 1 },
  ],
  contratos: [{ codigo: 'CTR-007', cliente_id: 1, inicio: '2026-12-05', fin: '2026-12-05' }],
  proyectos: [{ codigo: 'PRY-1', cliente_id: 1, estado: 'en_curso', venta_presup: 1850, facturado: 0 }],
  facturas: [],
}

const valido = (): FormFactura => ({
  num: '3891',
  fecha: '2026-12-05',
  clienteId: '1',
  referencia: '',
  desde: '',
  hasta: '',
  lineas: [{ servicio: 'MI:MS:LA', descripcion: 'Servicio', cantidad: '1', precio: '1850' }],
})
const textos = (f: FormFactura, c: ContextoFactura = contexto): string[] => validarFactura(f, c).hallazgos.map((h) => h.texto)

describe('Esc. 2 de HU-01.1: un error por cada problema, exactamente', () => {
  it('mes cerrado + cliente inactivo + línea sin código + línea con precio negativo = 4 errores con sus textos (la línea 2 no suma, el total es 100)', () => {
    const f: FormFactura = {
      ...valido(),
      fecha: '2026-09-15',
      clienteId: '2',
      lineas: [
        { servicio: '', descripcion: 'Sin código', cantidad: '1', precio: '100' },
        { servicio: 'MI:MS:LA', descripcion: 'Negativa', cantidad: '1', precio: '-5' },
      ],
    }
    const r = validarFactura(f, contexto)
    const errores = r.hallazgos.filter((h) => h.tipo === 'err').map((h) => h.texto)
    expect(errores).toEqual([
      'Sep 2026 está cerrado: la fecha debe caer en un mes abierto (Oct 2026, Nov 2026, Dic 2026).',
      'Doral Logistics está inactivo.',
      'Línea 1: elige un código de servicio.',
      'Línea 2: el precio debe ser ≥ $0.',
    ])
    expect(r.errores).toBe(4)
    expect(r.hallazgos[0]?.tipo).toBe('err')
    expect(r.total).toBe(100)
  })

  it('el resumen "Lista para emitir." nunca aparece cuando hay errores', () => {
    expect(textos({ ...valido(), clienteId: '' })).not.toContain('Lista para emitir.')
  })
})

describe('Límites de fechas y referencias', () => {
  it('un contrato que inicia y vence el mismo día de la factura es válido', () => {
    const r = validarFactura({ ...valido(), referencia: 'CTR-007' }, contexto)
    expect(r.errores).toBe(0)
  })

  it('el día anterior al inicio y el día posterior al fin son errores', () => {
    expect(textos({ ...valido(), fecha: '2026-12-04', referencia: 'CTR-007' })).toContain('El contrato CTR-007 aún no inicia (2026-12-05).')
    const posterior: ContextoFactura = { ...contexto, hoy: '2026-12-31' }
    expect(textos({ ...valido(), fecha: '2026-12-06', referencia: 'CTR-007' }, posterior)).toContain('El contrato CTR-007 venció el 2026-12-05.')
  })

  it('un mes sin fila de periodo se considera abierto (igual que la base de datos)', () => {
    expect(textos({ ...valido(), fecha: '2026-12-01' }, { ...contexto, periodos: [] })).not.toEqual(expect.arrayContaining([expect.stringContaining('cerrado')]))
  })

  it('cliente unificado e inactivo a la vez: manda el aviso de unificado', () => {
    const t = textos({ ...valido(), clienteId: '3' })
    expect(t).toContain('Brickell Dental fue unificado en Brickell Dental Group: factura al cliente destino.')
    expect(t).not.toContain('Brickell Dental está inactivo.')
  })

  it('el id del cliente inexistente pide elegir cliente', () => {
    expect(textos({ ...valido(), clienteId: '999' })).toContain('Elige un cliente.')
  })

  it('el proyecto exactamente en su venta presupuestada no avisa; un centavo más sí', () => {
    const f = (precio: string): FormFactura => ({ ...valido(), referencia: 'PRY-1', lineas: [{ servicio: 'MI:MS:LA', descripcion: 'x', cantidad: '1', precio }] })
    expect(textos(f('1850'))).not.toEqual(expect.arrayContaining([expect.stringContaining('venta presupuestada')]))
    expect(textos(f('1850.01'))).toContain('Con esta factura el proyecto llega a $1,850.01, sobre su venta presupuestada de $1,850.00.')
  })
})

describe('Número de factura: el límite de la base de datos (1 a 9 dígitos)', () => {
  it.each([['123456789', false], ['1234567890', true], ['99999999999999999999', true]])(
    'el número «%s» %s',
    (num, rechazado) => {
      const t = textos({ ...valido(), num })
      expect(t.includes('El número de factura debe ser un entero.')).toBe(rechazado)
    },
  )
})

describe('Líneas y totales', () => {
  it('el error de cada línea lleva su número', () => {
    const f: FormFactura = {
      ...valido(),
      lineas: [
        valido().lineas[0]!,
        { servicio: 'MI:MS:LA', descripcion: '', cantidad: '1', precio: '10' },
        { servicio: 'MI:MS:LA', descripcion: 'x', cantidad: '0', precio: '10' },
      ],
    }
    const t = textos(f)
    expect(t).toContain('Línea 2: falta la descripción.')
    expect(t).toContain('Línea 3: la cantidad debe ser mayor que 0.')
    expect(t.filter((x) => x.startsWith('Línea 1'))).toEqual([])
  })

  it('una descripción de solo espacios cuenta como vacía', () => {
    const f = { ...valido(), lineas: [{ servicio: 'MI:MS:LA', descripcion: '   ', cantidad: '1', precio: '10' }] }
    expect(textos(f)).toContain('Línea 1: falta la descripción.')
  })

  it('acepta coma decimal y evita el error de flotante (0.1 + 0.2 y 2.5 x 10.10)', () => {
    expect(subtotalLinea({ cantidad: '2,5', precio: '10,10' })).toBe(25.25)
    expect(totalFactura([{ cantidad: '1', precio: '0.1' }, { cantidad: '1', precio: '0.2' }])).toBe(0.3)
  })

  it('un precio de 0 es válido en la línea pero el total en cero es error de emisión', () => {
    const f = { ...valido(), lineas: [{ servicio: 'MI:MS:LA', descripcion: 'x', cantidad: '1', precio: '0' }] }
    const r = validarFactura(f, contexto)
    expect(r.lineasValidas).toBe(true)
    expect(r.hallazgos.map((h) => h.texto)).toContain('El total debe ser mayor que $0.')
    expect(r.borradorValido).toBe(true)
  })

  it('cantidad o precio con texto no numérico invalidan la línea', () => {
    const f = { ...valido(), lineas: [{ servicio: 'MI:MS:LA', descripcion: 'x', cantidad: 'abc', precio: '1,2,3' }] }
    const t = textos(f)
    expect(t).toContain('Línea 1: la cantidad debe ser mayor que 0.')
    expect(t).toContain('Línea 1: el precio debe ser ≥ $0.')
  })

  it('numeroSugerido ignora el orden de la lista', () => {
    expect(numeroSugerido([{ num: 5 }, { num: 3890 }, { num: 12 }])).toBe(3891)
  })
})

describe('Posible duplicado: bordes', () => {
  const existente = { id: 9, num: 3885, cliente_id: 1, fecha: '2026-12-03', total: 1850, estado: 'emitida' }

  it('una diferencia de un centavo en el total ya no es duplicado', () => {
    expect(posibleDuplicado([{ ...existente, total: 1850.01 }], { clienteId: 1, fecha: '2026-12-05', total: 1850, idEdicion: null })).toBeUndefined()
  })

  it('el aviso no aparece si el total es cero o no hay cliente válido', () => {
    const c = { ...contexto, facturas: [{ ...existente, total: 0 }] }
    const cero = { ...valido(), lineas: [{ servicio: 'MI:MS:LA', descripcion: 'x', cantidad: '1', precio: '0' }] }
    expect(textos(cero, c).filter((x) => x.startsWith('Posible duplicado'))).toEqual([])
    expect(textos({ ...valido(), clienteId: '' }, { ...contexto, facturas: [existente] }).filter((x) => x.startsWith('Posible duplicado'))).toEqual([])
  })

  it('al editar un borrador no se compara contra sí mismo', () => {
    const c: ContextoFactura = { ...contexto, idEdicion: 9, facturas: [{ ...existente, estado: 'borrador' }] }
    expect(textos(valido(), c).filter((x) => x.startsWith('Posible duplicado'))).toEqual([])
  })

  it('el aviso es una advertencia y no un error: no impide el borrador', () => {
    const r = validarFactura(valido(), { ...contexto, facturas: [existente] })
    expect(r.advertencias).toBe(1)
    expect(r.errores).toBe(0)
    expect(r.borradorValido).toBe(true)
  })
})

const fila = (extra: Partial<FacturaListada> = {}): FacturaListada => ({
  id: 1, num: 1, fecha: '2026-11-20', estado: 'emitida', origen: 'sistema', lote_codigo: null,
  cliente_efectivo_nombre: 'Brickell', descripciones: null, total: 100, costo_vinculado: 0, mes_cerrado: false,
  egresos_vinculados: 0, ...extra,
})

describe('situacionDetalle: orden de prioridad', () => {
  it('histórico gana a mes cerrado y a egresos', () => {
    const s = situacionDetalle(fila({ origen: 'historico', mes_cerrado: true, egresos_vinculados: 3 }))
    expect(s.alerta?.texto).toBe('Registro migrado de QuickBooks: solo lectura.')
  })

  it('mes cerrado gana a lote y a egresos', () => {
    const s = situacionDetalle(fila({ origen: 'carga', lote_codigo: 'L-002', mes_cerrado: true, fecha: '2026-09-02', egresos_vinculados: 1 }))
    expect(s.alerta?.texto).toBe('Sep 2026 está cerrado: no se puede modificar.')
    expect(s.alerta?.tipo).toBe('err')
  })

  it('lote gana a egresos', () => {
    const s = situacionDetalle(fila({ origen: 'carga', lote_codigo: 'L-002', egresos_vinculados: 2 }))
    expect(s.alerta?.texto).toBe('Importada de QuickBooks (L-002): se corrige en QuickBooks y se vuelve a importar.')
  })

  it('un solo egreso usa el mismo texto con "1 egresos vinculados"', () => {
    expect(situacionDetalle(fila({ egresos_vinculados: 1 })).alerta?.texto).toBe(
      'No se puede anular: tiene 1 egresos vinculados. Desvincúlalos primero.',
    )
  })

  it('un borrador con egresos (dato anómalo) igual se puede editar y eliminar', () => {
    expect(situacionDetalle(fila({ estado: 'borrador', egresos_vinculados: 2 })).acciones).toEqual(['editar', 'eliminar'])
  })

  it('ninguna situación sin acciones ofrece anular', () => {
    for (const extra of [{ origen: 'historico' }, { origen: 'carga', lote_codigo: 'L-1' }, { mes_cerrado: true }, { egresos_vinculados: 1 }, { estado: 'anulada' }]) {
      expect(situacionDetalle(fila(extra)).acciones).not.toContain('anular')
    }
  })
})

describe('totalesListado y filtros: bordes', () => {
  it('sin filas devuelve ceros', () => {
    expect(totalesListado([])).toEqual({ n: 0, emitidas: 0, total: 0, costo: 0, margen: 0 })
  })

  it('con margen negativo el margen total es negativo', () => {
    const t = totalesListado([fila({ total: 200, costo_vinculado: 300 })])
    expect(t.margen).toBe(-100)
  })

  it('suma sin error de flotante (0.1 + 0.2 centavos)', () => {
    const t = totalesListado([fila({ total: 0.1 }), fila({ id: 2, total: 0.2 })])
    expect(t.total).toBe(0.3)
  })

  it('los borradores y anuladas no suman al total, pero sí al conteo n', () => {
    const t = totalesListado([fila(), fila({ id: 2, estado: 'borrador', total: 500 }), fila({ id: 3, estado: 'anulada', total: 700 })])
    expect(t).toMatchObject({ n: 3, emitidas: 1, total: 100 })
  })

  it('filtrar no modifica la lista original ni depende de su orden', () => {
    const original = [fila({ id: 1, num: 1 }), fila({ id: 2, num: 3 }), fila({ id: 3, num: 2 })]
    const copia = original.map((f) => f.num)
    expect(filtrarFacturas(original, '2026', 'Todas', '').map((f) => f.num)).toEqual([3, 2, 1])
    expect(original.map((f) => f.num)).toEqual(copia)
  })

  it('un estado desconocido no aparece bajo ningún chip salvo Todas', () => {
    const rara = [fila({ estado: 'rara' })]
    expect(filtrarFacturas(rara, '2026', 'Emitida', '')).toHaveLength(0)
    expect(filtrarFacturas(rara, '2026', 'Todas', '')).toHaveLength(1)
  })

  it('la búsqueda ignora signos: "L-001" y "l001" coinciden con una descripción "L-001"', () => {
    const f = [fila({ descripciones: 'Carga L-001' })]
    expect(filtrarFacturas(f, 'Todos', 'Todas', 'l001')).toHaveLength(1)
  })
})

describe('validarMotivo: bordes', () => {
  it('exactamente 5 caracteres es válido y 4 no', () => {
    expect(validarMotivo('abcde').valido).toBe(true)
    expect(validarMotivo('abcd').valido).toBe(false)
  })

  it('solo espacios es inválido sin mensaje; 5 espacios + 3 letras es inválido con mensaje', () => {
    expect(validarMotivo('     ')).toEqual({ valido: false, error: null })
    expect(validarMotivo('     abc     ')).toEqual({ valido: false, error: 'Mínimo 5 caracteres' })
  })
})
