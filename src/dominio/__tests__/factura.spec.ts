import { describe, expect, it } from 'vitest'
import {
  ANIO_TODOS,
  claseFilaCobro,
  dividirLineas,
  dividirSeleccion,
  esSeleccionable,
  estadoAsignacion,
  estadoCobro,
  ETIQUETA_COBRO,
  filtrarFacturas,
  filtrarFacturasCliente,
  MAX_SELECCION_LINEAS,
  opcionesAnio,
  segmentoCorto,
  segmentoFactura,
  textoOrigen,
  textoAsignacion,
  textoCobro,
  textoDestino,
  textoSegmento,
  totalesListado,
  vacioListado,
  validarFechaCobro,
  type EstadoAsignacion,
  type FacturaListada,
} from '../factura'

const fila = (extra: Partial<FacturaListada> = {}): FacturaListada => ({
  id: 1,
  num: 3884,
  fecha: '2026-11-20',
  origen: 'historico',
  lote_codigo: null,
  cliente_efectivo_nombre: 'Brickell Dental Group',
  descripciones: 'Servicio administrado',
  total: 1000,
  cobrada_el: null,
  ...extra,
})

describe('textos de segmento y origen', () => {
  it('textoSegmento y segmentoCorto (detalle "Recurrente (anual)", listado "Recurrente")', () => {
    expect(textoSegmento('recurrente')).toBe('Recurrente (anual)')
    expect(segmentoCorto('recurrente')).toBe('Recurrente')
    expect(segmentoCorto('a_demanda')).toBe('A demanda')
  })

  it('textoOrigen: sistema, histórico y código del lote', () => {
    expect(textoOrigen('sistema', null)).toBe('Sistema')
    expect(textoOrigen('historico', null)).toBe('Histórico')
    expect(textoOrigen('carga', 'L-001')).toBe('L-001')
    expect(textoOrigen('carga', null)).toBe('Carga')
  })
})

describe('listado', () => {
  const filas = [
    fila({ id: 1, num: 3884 }),
    fila({ id: 2, num: 3890, total: 500 }),
    fila({ id: 3, num: 3700, cliente_efectivo_nombre: 'Doral Logistics', descripciones: 'Cableado de oficina', fecha: '2025-12-01' }),
    fila({ id: 4, num: 3895, cliente_efectivo_nombre: 'Doral Logistics' }),
  ]

  it('CP-01.5.1: año + búsqueda y orden por número descendente', () => {
    expect(filtrarFacturas(filas, '2026', '').map((f) => f.num)).toEqual([3895, 3890, 3884])
    expect(filtrarFacturas(filas, '2026', 'Brickell').map((f) => f.num)).toEqual([3890, 3884])
    expect(filtrarFacturas(filas, ANIO_TODOS, '')).toHaveLength(4)
  })

  it('CP-01.5.1: los totales suman todas las filas del listado', () => {
    expect(totalesListado(filas)).toEqual({ n: 4, total: 3500, pendientes: 4, pagadas: 0 })
    expect(totalesListado([])).toEqual({ n: 0, total: 0, pendientes: 0, pagadas: 0 })
  })

  it('suma sin error de flotante (0.1 + 0.2)', () => {
    expect(totalesListado([fila({ total: 0.1 }), fila({ id: 2, total: 0.2 })]).total).toBe(0.3)
  })

  it('CP-01.5.2: la búsqueda ignora mayúsculas y tildes, y mira número, cliente y descripción', () => {
    expect(filtrarFacturas(filas, ANIO_TODOS, 'BRICKELL')).toEqual(filtrarFacturas(filas, ANIO_TODOS, 'brickell'))
    expect(filtrarFacturas(filas, ANIO_TODOS, '3700').map((f) => f.num)).toEqual([3700])
    expect(filtrarFacturas(filas, ANIO_TODOS, 'cableádo').map((f) => f.num)).toEqual([3700])
  })

  it('CP-01.5.3: sin coincidencias, vacío con la sugerencia', () => {
    expect(filtrarFacturas(filas, ANIO_TODOS, 'zzzz')).toEqual([])
    expect(vacioListado()).toEqual({
      titulo: 'No hay facturas con estos filtros',
      sugerencia: 'Prueba con otro año o limpia la búsqueda.',
    })
  })

  it('filtrar no modifica la lista original', () => {
    const original = [fila({ id: 1, num: 1 }), fila({ id: 2, num: 3 }), fila({ id: 3, num: 2 })]
    const copia = original.map((f) => f.num)
    expect(filtrarFacturas(original, '2026', '').map((f) => f.num)).toEqual([3, 2, 1])
    expect(original.map((f) => f.num)).toEqual(copia)
  })

  it('opcionesAnio deriva los años de los datos e incluye el actual y «Todos»', () => {
    expect(opcionesAnio(filas, '2026')).toEqual(['2026', '2025', 'Todos'])
    expect(opcionesAnio([], '2026')).toEqual(['2026', 'Todos'])
  })
})

describe('pago de la factura (F11)', () => {
  const pagada = fila({ id: 1, num: 3884, cobrada_el: '2026-11-28' })
  const pendiente = fila({ id: 2, num: 3889 })

  it('estadoCobro, claseFilaCobro y textoCobro distinguen pagada de pendiente de pago', () => {
    expect(estadoCobro(pagada)).toBe('pagada')
    expect(estadoCobro(pendiente)).toBe('pendiente')
    expect(claseFilaCobro(pagada)).toBe('rpagada')
    expect(claseFilaCobro(pendiente)).toBe('rporcobrar')
    expect(textoCobro(pagada)).toBe('Pagada el 2026-11-28')
    expect(textoCobro(pendiente)).toBe('Pendiente de pago')
    expect(ETIQUETA_COBRO).toEqual({ pagada: 'Pagada', pendiente: 'Pendiente de pago' })
  })

  describe('filtro de pago combinado con año y búsqueda', () => {
    const filas = [
      pagada,
      pendiente,
      fila({ id: 3, num: 3700, fecha: '2025-12-01', cobrada_el: '2025-12-20', cliente_efectivo_nombre: 'Doral Logistics' }),
      fila({ id: 4, num: 3895, cliente_efectivo_nombre: 'Doral Logistics' }),
    ]

    it('todas no filtra; pendientes y pagadas sí', () => {
      expect(filtrarFacturas(filas, ANIO_TODOS, '', 'todas')).toHaveLength(4)
      expect(filtrarFacturas(filas, ANIO_TODOS, '', 'pendientes').map((f) => f.num)).toEqual([3895, 3889])
      expect(filtrarFacturas(filas, ANIO_TODOS, '', 'pagadas').map((f) => f.num)).toEqual([3884, 3700])
    })

    it('se combina con el año y con la búsqueda', () => {
      expect(filtrarFacturas(filas, '2026', '', 'pagadas').map((f) => f.num)).toEqual([3884])
      expect(filtrarFacturas(filas, ANIO_TODOS, 'Doral', 'pendientes').map((f) => f.num)).toEqual([3895])
      expect(filtrarFacturas(filas, '2025', 'Doral', 'pendientes')).toEqual([])
    })

    it('los totales cuentan pendientes y pagadas', () => {
      expect(totalesListado(filas)).toMatchObject({ n: 4, pendientes: 2, pagadas: 2 })
    })
  })

  it('dividirSeleccion reparte una selección mixta y ignora lo no seleccionado', () => {
    const otra = fila({ id: 3, num: 3890 })
    const { marcables, quitables } = dividirSeleccion([pagada, pendiente, otra], new Set([1, 2]))
    expect(marcables.map((f) => f.num)).toEqual([3889])
    expect(quitables.map((f) => f.num)).toEqual([3884])
    expect(dividirSeleccion([pagada, pendiente], new Set())).toEqual({ marcables: [], quitables: [] })
  })

  describe('validarFechaCobro', () => {
    const facturas = [{ num: 3889, fecha: '2026-11-25' }]

    it('vacía o mal escrita: pide la fecha', () => {
      expect(validarFechaCobro('', '2026-12-05', facturas)).toEqual({ valido: false, error: 'Elige la fecha de cobro' })
      expect(validarFechaCobro('05/12/2026', '2026-12-05', facturas).valido).toBe(false)
    })

    it('futura: se rechaza; igual a hoy: se acepta', () => {
      expect(validarFechaCobro('2026-12-06', '2026-12-05', facturas).error).toBe('La fecha de cobro no puede ser futura')
      expect(validarFechaCobro('2026-12-05', '2026-12-05', facturas)).toEqual({ valido: true, error: null })
    })

    it('anterior a la fecha de una factura: nombra la factura', () => {
      expect(validarFechaCobro('2026-11-24', '2026-12-05', facturas).error).toBe(
        'La factura 3889 es del 2026-11-25: la fecha de cobro no puede ser anterior',
      )
      expect(validarFechaCobro('2026-11-25', '2026-12-05', facturas).valido).toBe(true)
    })

    it('con varias facturas posteriores lista todos los números', () => {
      const varias = [...facturas, { num: 3890, fecha: '2026-11-30' }]
      expect(validarFechaCobro('2026-11-20', '2026-12-05', varias).error).toBe(
        'Las facturas 3889, 3890 son más recientes: la fecha de cobro no puede ser anterior',
      )
    })
  })
})

describe('bordes del pago de la factura (F11)', () => {
  const hoy = '2026-12-05'

  describe('validarFechaCobro en los bordes', () => {
    it('mañana es futura y hoy es válida aunque la factura sea de hoy', () => {
      const deHoy = [{ num: 4000, fecha: hoy }]
      expect(validarFechaCobro('2026-12-06', hoy, deHoy).error).toBe('La fecha de cobro no puede ser futura')
      expect(validarFechaCobro(hoy, hoy, deHoy)).toEqual({ valido: true, error: null })
    })

    it('2024-12-31 queda antes de una factura del primer día del sistema; 2025-01-01 es válida', () => {
      const primera = [{ num: 1, fecha: '2025-01-01' }]
      expect(validarFechaCobro('2024-12-31', hoy, primera).error).toBe(
        'La factura 1 es del 2025-01-01: la fecha de cobro no puede ser anterior',
      )
      expect(validarFechaCobro('2025-01-01', hoy, primera)).toEqual({ valido: true, error: null })
    })

    it.each(['2026-1-5', '20261205', '2026-12-05T00:00', ' 2026-12-05', 'hoy', '05-12-2026'])('formato inválido «%s» pide la fecha', (texto) => {
      expect(validarFechaCobro(texto, hoy, [{ num: 1, fecha: '2026-01-01' }])).toEqual({ valido: false, error: 'Elige la fecha de cobro' })
    })

    it('la futura se rechaza antes de mirar las facturas', () => {
      expect(validarFechaCobro('2027-01-01', hoy, [{ num: 9, fecha: '2026-12-01' }]).error).toBe('La fecha de cobro no puede ser futura')
    })

    it('solo cuentan las posteriores: con una anterior y una posterior nombra solo la posterior', () => {
      const mezcla = [{ num: 10, fecha: '2026-10-01' }, { num: 11, fecha: '2026-11-30' }]
      expect(validarFechaCobro('2026-11-15', hoy, mezcla).error).toBe(
        'La factura 11 es del 2026-11-30: la fecha de cobro no puede ser anterior',
      )
    })

    it('sin facturas y con fecha bien formada y no futura es válida', () => {
      expect(validarFechaCobro('2026-12-01', hoy, [])).toEqual({ valido: true, error: null })
    })
  })

  describe('dividirSeleccion en los bordes', () => {
    it('lista vacía, ids que no existen y selección solo de un tipo', () => {
      expect(dividirSeleccion([], new Set([1]))).toEqual({ marcables: [], quitables: [] })
      expect(dividirSeleccion([fila({ id: 1 })], new Set([99]))).toEqual({ marcables: [], quitables: [] })
      const dos = [fila({ id: 1, num: 1 }), fila({ id: 2, num: 2, cobrada_el: '2026-11-01' })]
      expect(dividirSeleccion(dos, new Set([2]))).toMatchObject({ marcables: [], quitables: [{ num: 2 }] })
      expect(dividirSeleccion(dos, new Set([1]))).toMatchObject({ marcables: [{ num: 1 }], quitables: [] })
    })

    it('conserva el orden de la lista recibida', () => {
      const filas = [fila({ id: 3, num: 30 }), fila({ id: 1, num: 10 }), fila({ id: 2, num: 20 })]
      expect(dividirSeleccion(filas, new Set([1, 2, 3])).marcables.map((f) => f.num)).toEqual([30, 10, 20])
    })
  })

  it('estadoCobro trata la cadena vacía como pendiente', () => {
    expect(estadoCobro({ cobrada_el: '' })).toBe('pendiente')
    expect(claseFilaCobro({ cobrada_el: '' })).toBe('rporcobrar')
  })

  describe('totalesListado y filtrarFacturas con pago', () => {
    it('lista vacía: todo en cero', () => {
      expect(totalesListado([])).toEqual({ n: 0, total: 0, pendientes: 0, pagadas: 0 })
    })

    it('solo pagadas y solo pendientes', () => {
      const pagadas = [fila({ id: 1, cobrada_el: '2026-11-28' }), fila({ id: 2, cobrada_el: '2026-11-29', total: 0.1 })]
      expect(totalesListado(pagadas)).toEqual({ n: 2, total: 1000.1, pendientes: 0, pagadas: 2 })
      expect(totalesListado([fila({ id: 3 })])).toMatchObject({ pendientes: 1, pagadas: 0 })
    })

    it('el filtro de pago no cambia el orden descendente por número ni muta la lista', () => {
      const filas = [fila({ id: 1, num: 1 }), fila({ id: 2, num: 3 }), fila({ id: 3, num: 2, cobrada_el: '2026-11-30' }), fila({ id: 4, num: 4 })]
      const copia = filas.map((f) => f.num)
      expect(filtrarFacturas(filas, ANIO_TODOS, '', 'pendientes').map((f) => f.num)).toEqual([4, 3, 1])
      expect(filas.map((f) => f.num)).toEqual(copia)
    })

    it('los tres filtros juntos: año, búsqueda y pago sin resultados da lista vacía', () => {
      const filas = [fila({ id: 1, cobrada_el: '2026-11-28' })]
      expect(filtrarFacturas(filas, '2026', 'brickell', 'pendientes')).toEqual([])
      expect(filtrarFacturas(filas, '2026', 'BRICKELL', 'pagadas')).toHaveLength(1)
    })
  })
})

describe('vínculo de líneas a proyecto o contrato (017)', () => {
  const libre = { proyecto_id: null, contrato_id: null, mes_cerrado: false }
  const proyecto = { tipo: 'proyecto', id: 7 } as const
  const contrato = { tipo: 'contrato', id: 3 } as const

  it('estadoAsignacion: libre, propia, ajena y mes cerrado', () => {
    expect(estadoAsignacion(libre, proyecto)).toBe('libre')
    expect(estadoAsignacion({ ...libre, proyecto_id: 7 }, proyecto)).toBe('propia')
    expect(estadoAsignacion({ ...libre, proyecto_id: 8 }, proyecto)).toBe('ajena')
    expect(estadoAsignacion({ ...libre, contrato_id: 3 }, contrato)).toBe('propia')
    expect(estadoAsignacion({ ...libre, contrato_id: 4 }, contrato)).toBe('ajena')
  })

  it('un contrato y un proyecto con el mismo id no se confunden', () => {
    expect(estadoAsignacion({ ...libre, contrato_id: 7 }, proyecto)).toBe('ajena')
    expect(estadoAsignacion({ ...libre, proyecto_id: 3 }, contrato)).toBe('ajena')
  })

  it('el mes cerrado manda sobre cualquier otro estado', () => {
    expect(estadoAsignacion({ proyecto_id: null, contrato_id: null, mes_cerrado: true }, proyecto)).toBe('mes_cerrado')
    expect(estadoAsignacion({ proyecto_id: 7, contrato_id: null, mes_cerrado: true }, proyecto)).toBe('mes_cerrado')
  })

  it('esSeleccionable: solo las libres y las propias', () => {
    expect(['libre', 'propia', 'ajena', 'mes_cerrado'].map((e) => esSeleccionable(e as EstadoAsignacion))).toEqual([true, true, false, false])
  })

  it('dividirLineas reparte la selección en asignables (libres) y quitables (propias) y descarta ajenas y no elegidas', () => {
    const lineas = [
      { id: 1, ...libre },
      { id: 2, ...libre, proyecto_id: 7 },
      { id: 3, ...libre, proyecto_id: 8 },
      { id: 4, ...libre },
      { id: 5, ...libre, mes_cerrado: true },
    ]
    const { asignables, quitables } = dividirLineas(lineas, new Set([1, 2, 3, 5]), proyecto)
    expect(asignables.map((l) => l.id)).toEqual([1])
    expect(quitables.map((l) => l.id)).toEqual([2])
  })

  it('textoDestino: código o «Sin asignar»', () => {
    expect(textoDestino({ destino_codigo: 'PRY-1287' })).toBe('PRY-1287')
    expect(textoDestino({ destino_codigo: null })).toBe('Sin asignar')
  })

  it('textoAsignacion: dónde está cada línea frente al destino abierto', () => {
    const destino = { codigo: 'PRY-1287' }
    expect(textoAsignacion('libre', { destino_codigo: null }, destino)).toBe('Sin asignar')
    expect(textoAsignacion('propia', { destino_codigo: 'PRY-1287' }, destino)).toBe('Asignada a PRY-1287')
    expect(textoAsignacion('ajena', { destino_codigo: 'CTR-007' }, destino)).toBe('Asignada a CTR-007')
    expect(textoAsignacion('mes_cerrado', { destino_codigo: 'CTR-007' }, destino)).toBe('CTR-007 · mes cerrado')
    expect(textoAsignacion('mes_cerrado', { destino_codigo: null }, destino)).toBe('Mes cerrado')
  })

  it('segmentoFactura: «Repartida» si las líneas van a varios destinos; si no, el segmento de siempre', () => {
    expect(segmentoFactura({ segmento: 'a_demanda', destino: 'repartida' })).toBe('Repartida')
    expect(segmentoFactura({ segmento: 'proyecto', destino: 'PRY-1287' })).toBe('Proyecto')
    expect(segmentoFactura({ segmento: 'recurrente' })).toBe('Recurrente')
  })

  it('el tope de líneas es el de las RPC (1000)', () => {
    expect(MAX_SELECCION_LINEAS).toBe(1000)
  })
})

describe('filtrarFacturasCliente', () => {
  const f = (num: number, fecha: string, cobrada_el: string | null = null) => ({ num, fecha, cobrada_el })
  const filas = [f(10, '2026-10-05', '2026-10-20'), f(12, '2026-11-20'), f(11, '2026-11-20', '2026-12-01'), f(9, '2026-09-30')]

  it('ordena de la más reciente a la más antigua (a igual fecha, por número)', () => {
    expect(filtrarFacturasCliente(filas, '', '').map((x) => x.num)).toEqual([12, 11, 10, 9])
  })

  it('el rango de fechas es inclusive y cada extremo vacío no limita', () => {
    expect(filtrarFacturasCliente(filas, '2026-10-05', '2026-11-20').map((x) => x.num)).toEqual([12, 11, 10])
    expect(filtrarFacturasCliente(filas, '2026-11-01', '').map((x) => x.num)).toEqual([12, 11])
    expect(filtrarFacturasCliente(filas, '', '2026-09-30').map((x) => x.num)).toEqual([9])
  })

  it('filtra por pago: pagadas tienen fecha de cobro, pendientes no', () => {
    expect(filtrarFacturasCliente(filas, '', '', 'pagadas').map((x) => x.num)).toEqual([11, 10])
    expect(filtrarFacturasCliente(filas, '', '', 'pendientes').map((x) => x.num)).toEqual([12, 9])
  })

  it('no modifica el arreglo recibido', () => {
    const copia = [...filas]
    filtrarFacturasCliente(filas, '', '')
    expect(filas).toEqual(copia)
  })
})
