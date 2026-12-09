import { describe, expect, it } from 'vitest'
import {
  CHIPS_FACTURA,
  aplicarServicio,
  esFacturaDeHoras,
  filtrarFacturas,
  formFacturaVacio,
  lineaVacia,
  numeroSugerido,
  opcionesAnio,
  posibleDuplicado,
  puedeEmitir,
  resumenFactura,
  segmentoCorto,
  segmentoDeReferencia,
  situacionDetalle,
  subtotalLinea,
  textoAyudaEmitir,
  textoOrigen,
  textoSegmento,
  totalFactura,
  totalesListado,
  vacioListado,
  validarFactura,
  validarMotivo,
  type ContextoFactura,
  type FacturaListada,
  type FormFactura,
} from '../factura'
import type { PeriodoMes } from '../periodos'

const periodos: PeriodoMes[] = [
  { mes: '2026-09-01', estado: 'cerrado' },
  { mes: '2026-10-01', estado: 'abierto' },
  { mes: '2026-11-01', estado: 'abierto' },
  { mes: '2026-12-01', estado: 'abierto' },
]

const contexto: ContextoFactura = {
  hoy: '2026-12-05',
  idEdicion: null,
  periodos,
  servicios: [{ codigo: 'MI:MS:LA' }, { codigo: 'BI:PC:LA' }, { codigo: 'BI:PC:HW' }],
  clientes: [
    { id: 1, nombre: 'Brickell Dental Group', estado: 'activo', unificado_en: null },
    { id: 2, nombre: 'Coral Gables Law', estado: 'inactivo', unificado_en: null },
    { id: 3, nombre: 'Brickell Dental', estado: 'activo', unificado_en: 1 },
    { id: 4, nombre: 'Doral Logistics', estado: 'activo', unificado_en: null },
  ],
  contratos: [
    { codigo: 'CTR-007', cliente_id: 1, inicio: '2026-01-01', fin: '2027-12-31' },
    { codigo: 'CTR-003', cliente_id: 1, inicio: '2025-01-01', fin: '2026-06-30' },
    { codigo: 'CTR-020', cliente_id: 1, inicio: '2027-01-01', fin: '2027-12-31' },
    { codigo: 'CTR-009', cliente_id: 1, inicio: '2026-01-01', fin: null },
    { codigo: 'CTR-012', cliente_id: 4, inicio: '2026-01-01', fin: '2027-12-31' },
  ],
  proyectos: [
    { codigo: 'PRY-1287', cliente_id: 1, estado: 'en_curso', venta_presup: 1500, facturado: 1000 },
    { codigo: 'PRY-1100', cliente_id: 1, estado: 'cerrado', venta_presup: null, facturado: 0 },
    { codigo: 'PRY-1200', cliente_id: 1, estado: 'suspendido', venta_presup: null, facturado: 0 },
    { codigo: 'PRY-1300', cliente_id: 4, estado: 'en_curso', venta_presup: null, facturado: 0 },
  ],
  facturas: [
    { id: 10, num: 3884, cliente_id: 1, fecha: '2026-11-20', total: 900, estado: 'emitida' },
    { id: 11, num: 3890, cliente_id: 4, fecha: '2026-12-01', total: 500, estado: 'borrador' },
  ],
}

const formValido = (): FormFactura => ({
  num: '3891',
  fecha: '2026-12-05',
  clienteId: '1',
  referencia: 'CTR-007',
  desde: '',
  hasta: '',
  lineas: [{ servicio: 'MI:MS:LA', descripcion: 'Servicio administrado', cantidad: '1', precio: '1850' }],
})

const textos = (f: FormFactura, c: ContextoFactura = contexto): string[] =>
  validarFactura(f, c).hallazgos.map((h) => h.texto)

describe('valores iniciales y sugerencias', () => {
  it('numeroSugerido: máximo + 1, y 1 si no hay facturas', () => {
    expect(numeroSugerido(contexto.facturas)).toBe(3891)
    expect(numeroSugerido([])).toBe(1)
  })

  it('formFacturaVacio parte de hoy con una línea de cantidad 1', () => {
    const f = formFacturaVacio('2026-12-05', '3891')
    expect(f).toMatchObject({ num: '3891', fecha: '2026-12-05', clienteId: '', referencia: '' })
    expect(f.lineas).toEqual([lineaVacia()])
    expect(lineaVacia().cantidad).toBe('1')
  })

  it('segmentoDeReferencia y sus textos (formulario "Recurrente (anual)", listado "Recurrente")', () => {
    expect(segmentoDeReferencia('CTR-007')).toBe('recurrente')
    expect(segmentoDeReferencia('PRY-1287')).toBe('proyecto')
    expect(segmentoDeReferencia('')).toBe('a_demanda')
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

describe('totales y líneas', () => {
  it('3 × 33.33 = $99.99 exacto, en centavos', () => {
    expect(totalFactura([{ cantidad: '3', precio: '33.33' }])).toBe(99.99)
    expect(totalFactura([{ cantidad: '1', precio: '0.1' }, { cantidad: '1', precio: '0.2' }])).toBe(0.3)
  })

  it('las líneas inválidas no suman y su subtotal es null', () => {
    expect(subtotalLinea({ cantidad: '0', precio: '10' })).toBeNull()
    expect(subtotalLinea({ cantidad: '2', precio: '-5' })).toBeNull()
    expect(subtotalLinea({ cantidad: '2', precio: '' })).toBeNull()
    expect(totalFactura([{ cantidad: '2', precio: '10' }, { cantidad: '0', precio: '10' }])).toBe(20)
  })

  it('aplicarServicio completa el precio y no pisa una descripción escrita', () => {
    const servicio = { codigo: 'MI:MS:LA', nombre: 'Soporte mensual', precio_ref: 1850 }
    expect(aplicarServicio(lineaVacia(), servicio)).toEqual({
      servicio: 'MI:MS:LA',
      descripcion: 'Soporte mensual',
      cantidad: '1',
      precio: '1850',
    })
    const escrita = { ...lineaVacia(), descripcion: 'Mi texto' }
    expect(aplicarServicio(escrita, servicio).descripcion).toBe('Mi texto')
  })

  it('aplicarServicio sin precio de referencia conserva el precio escrito', () => {
    const linea = { ...lineaVacia(), precio: '77' }
    expect(aplicarServicio(linea, { codigo: 'X', nombre: 'X', precio_ref: null }).precio).toBe('77')
  })
})

describe('validarFactura', () => {
  it('CP-01.1.1: el formulario sugerido no tiene errores y abre con «Lista para emitir.»', () => {
    const r = validarFactura(formValido(), contexto)
    expect(r.errores).toBe(0)
    expect(r.hallazgos[0]).toEqual({ tipo: 'ok', texto: 'Lista para emitir.' })
    expect(r.total).toBe(1850)
    expect(r.datosBaseValidos && r.lineasValidas && r.borradorValido).toBe(true)
    expect(segmentoDeReferencia(formValido().referencia)).toBe('recurrente')
    expect(puedeEmitir(r.hallazgos, false)).toBe(true)
  })

  it('CP-01.1.2: una regla rota por hallazgo y la ayuda cuenta los errores', () => {
    const f: FormFactura = {
      ...formValido(),
      fecha: '2026-09-15',
      clienteId: '2',
      referencia: 'PRY-1287',
      desde: '2026-12-10',
      hasta: '2026-12-01',
      lineas: [
        { servicio: '', descripcion: '', cantidad: '0', precio: '' },
        { servicio: 'MI:MS:LA', descripcion: 'x', cantidad: '1', precio: '-5' },
      ],
    }
    const r = validarFactura(f, contexto)
    const t = r.hallazgos.map((h) => h.texto)
    expect(t).toContain('Sep 2026 está cerrado: la fecha debe caer en un mes abierto (Oct 2026, Nov 2026, Dic 2026).')
    expect(t).toContain('Coral Gables Law está inactivo.')
    expect(t).toContain('El proyecto PRY-1287 no es de este cliente.')
    expect(t).toContain('Periodo de servicio: el fin (2026-12-01) es anterior al inicio (2026-12-10).')
    expect(t).toContain('Línea 1: elige un código de servicio.')
    expect(t).toContain('Línea 1: falta la descripción.')
    expect(t).toContain('Línea 1: la cantidad debe ser mayor que 0.')
    expect(t).toContain('Línea 1: el precio debe ser ≥ $0.')
    expect(t).toContain('Línea 2: el precio debe ser ≥ $0.')
    expect(t).toContain('El total debe ser mayor que $0.')
    expect(r.errores).toBe(10)
    expect(textoAyudaEmitir(r.errores, r.advertencias, false)).toBe('Emitir está deshabilitado: corrige 10 errores.')
    expect(puedeEmitir(r.hallazgos, true)).toBe(false)
  })

  it('CP-01.1.3: número repetido se marca, pero no al editar esa misma factura', () => {
    expect(textos({ ...formValido(), num: '3884' })).toContain('La factura 3884 ya existe.')
    expect(textos({ ...formValido(), num: '3884' }, { ...contexto, idEdicion: 10 })).not.toContain('La factura 3884 ya existe.')
  })

  it.each([['38A1'], [''], ['0'], ['-4'], ['12.5']])('CP-01.1.4: el número «%s» no es un entero válido', (num) => {
    expect(textos({ ...formValido(), num })).toContain('El número de factura debe ser un entero.')
  })

  it('CP-01.1.5: una fecha futura es error; hoy no', () => {
    expect(textos({ ...formValido(), fecha: '2026-12-20' })).toContain('La fecha no puede ser futura.')
    expect(textos({ ...formValido(), fecha: '2026-12-05' })).not.toContain('La fecha no puede ser futura.')
  })

  it('una fecha mal escrita o inexistente es «Fecha inválida.»', () => {
    expect(textos({ ...formValido(), fecha: '' })).toContain('Fecha inválida.')
    expect(textos({ ...formValido(), fecha: '2026-02-30' })).toContain('Fecha inválida.')
  })

  it('CP-01.1.6: mismo cliente y total hace 3 días avisa y exige confirmar', () => {
    const c: ContextoFactura = {
      ...contexto,
      facturas: [...contexto.facturas, { id: 12, num: 3885, cliente_id: 1, fecha: '2026-12-02', total: 1850, estado: 'emitida' }],
    }
    const r = validarFactura(formValido(), c)
    expect(r.hallazgos.map((h) => h.texto)).toContain(
      'Posible duplicado: la factura 3885 del 2026-12-02 tiene el mismo cliente y total.',
    )
    expect(r.hallazgos[0]).toEqual({ tipo: 'ok', texto: 'Sin errores. Revisa las advertencias antes de emitir.' })
    expect(puedeEmitir(r.hallazgos, false)).toBe(false)
    expect(puedeEmitir(r.hallazgos, true)).toBe(true)
    expect(textoAyudaEmitir(r.errores, r.advertencias, false)).toBe('Marca «Revisé las advertencias…» para habilitar la emisión.')
    expect(textoAyudaEmitir(r.errores, r.advertencias, true)).toBeNull()
  })

  it('CP-01.1.7: contrato de otro cliente', () => {
    expect(textos({ ...formValido(), referencia: 'CTR-012' })).toContain('El contrato CTR-012 no es de este cliente.')
  })

  it('CP-01.1.8: proyecto que supera su venta presupuestada', () => {
    const f = { ...formValido(), referencia: 'PRY-1287', lineas: [{ servicio: 'MI:MS:LA', descripcion: 'x', cantidad: '1', precio: '600' }] }
    expect(textos(f)).toContain(
      'Con esta factura el proyecto llega a $1,600.00, sobre su venta presupuestada de $1,500.00.',
    )
  })

  it('CP-01.1.9: cliente unificado nombra al destino', () => {
    expect(textos({ ...formValido(), clienteId: '3', referencia: '' })).toContain(
      'Brickell Dental fue unificado en Brickell Dental Group: factura al cliente destino.',
    )
  })

  it('Esc. 5: contrato que aún no inicia, vencido, proyecto cerrado y suspendido', () => {
    expect(textos({ ...formValido(), referencia: 'CTR-020' })).toContain('El contrato CTR-020 aún no inicia (2027-01-01).')
    expect(textos({ ...formValido(), referencia: 'CTR-003' })).toContain('El contrato CTR-003 venció el 2026-06-30.')
    const cerrado = validarFactura({ ...formValido(), referencia: 'PRY-1100' }, contexto)
    expect(cerrado.hallazgos.map((h) => h.texto)).toContain('El proyecto PRY-1100 está cerrado.')
    expect(cerrado.errores).toBe(1)
    const suspendido = validarFactura({ ...formValido(), referencia: 'PRY-1200' }, contexto)
    expect(suspendido.hallazgos).toContainEqual({ tipo: 'warn', texto: 'El proyecto PRY-1200 está suspendido.' })
    expect(suspendido.errores).toBe(0)
  })

  it('contrato sin fecha fin avisa; sin periodo y con hardware informa', () => {
    const f = {
      ...formValido(),
      referencia: 'CTR-009',
      lineas: [{ servicio: 'BI:PC:HW', descripcion: 'Equipo', cantidad: '1', precio: '100' }],
    }
    const h = validarFactura(f, contexto).hallazgos
    expect(h).toContainEqual({ tipo: 'warn', texto: 'El contrato CTR-009 no tiene fecha fin.' })
    expect(h).toContainEqual({ tipo: 'info', texto: 'Factura de contrato sin periodo de servicio.' })
    expect(h).toContainEqual({
      tipo: 'info',
      texto: 'La factura de contrato incluye hardware: se reportará dentro del segmento Recurrente.',
    })
  })

  it('Esc. 6: solo «desde» pide ambas fechas', () => {
    expect(textos({ ...formValido(), desde: '2026-12-01' })).toContain('Periodo de servicio: indica ambas fechas o ninguna.')
  })

  it('sin líneas y total en cero son errores', () => {
    expect(textos({ ...formValido(), lineas: [] })).toContain('Agrega al menos una línea.')
    const cero = { ...formValido(), lineas: [{ servicio: 'MI:MS:LA', descripcion: 'x', cantidad: '1', precio: '0' }] }
    expect(textos(cero)).toContain('El total debe ser mayor que $0.')
  })

  it('un código de servicio que no existe se nombra', () => {
    const f = { ...formValido(), lineas: [{ servicio: 'ZZ:ZZ:ZZ', descripcion: 'x', cantidad: '1', precio: '5' }] }
    expect(textos(f)).toContain('Línea 1: el código ZZ:ZZ:ZZ no existe.')
  })

  it('sin cliente elegido pide uno', () => {
    expect(textos({ ...formValido(), clienteId: '', referencia: '' })).toContain('Elige un cliente.')
  })
})

describe('borrador (decisión D13: líneas completas y válidas)', () => {
  it('CP-01.2.1: una línea sin precio deja los datos base válidos pero no el borrador', () => {
    const f = { ...formValido(), lineas: [{ servicio: 'MI:MS:LA', descripcion: 'x', cantidad: '1', precio: '' }] }
    const r = validarFactura(f, contexto)
    expect(r.datosBaseValidos).toBe(true)
    expect(r.lineasValidas).toBe(false)
    expect(r.borradorValido).toBe(false)
  })

  it('sin líneas el borrador tampoco es válido', () => {
    const r = validarFactura({ ...formValido(), lineas: [] }, contexto)
    expect(r.datosBaseValidos).toBe(true)
    expect(r.borradorValido).toBe(false)
  })

  it('CP-01.2.2: número repetido, mes cerrado o sin cliente invalidan los datos base', () => {
    for (const cambio of [{ num: '3884' }, { fecha: '2026-09-15' }, { clienteId: '', referencia: '' }]) {
      const r = validarFactura({ ...formValido(), ...cambio }, contexto)
      expect(r.datosBaseValidos).toBe(false)
      expect(r.borradorValido).toBe(false)
    }
  })

  it('el periodo invertido y la referencia de otro cliente bloquean también el borrador', () => {
    expect(validarFactura({ ...formValido(), desde: '2026-12-10', hasta: '2026-12-01' }, contexto).borradorValido).toBe(false)
    expect(validarFactura({ ...formValido(), referencia: 'CTR-012' }, contexto).borradorValido).toBe(false)
  })

  it('los errores solo de emisión no bloquean el borrador', () => {
    for (const cambio of [{ referencia: 'CTR-003' }, { referencia: 'CTR-020' }, { referencia: 'PRY-1100' }, { desde: '2026-12-01' }]) {
      const r = validarFactura({ ...formValido(), ...cambio }, contexto)
      expect(r.errores).toBeGreaterThan(0)
      expect(r.borradorValido).toBe(true)
    }
    const cero = { ...formValido(), lineas: [{ servicio: 'MI:MS:LA', descripcion: 'x', cantidad: '1', precio: '0' }] }
    expect(validarFactura(cero, contexto).borradorValido).toBe(true)
  })
})

describe('posibleDuplicado', () => {
  const base = { clienteId: 1, fecha: '2026-12-05', total: 900, idEdicion: null }
  const facturas = (fecha: string, estado = 'emitida') => [{ id: 1, num: 1, cliente_id: 1, fecha, total: 900, estado }]

  it('7 días de diferencia avisa; 8 no', () => {
    expect(posibleDuplicado(facturas('2026-11-28'), base)).toBeDefined()
    expect(posibleDuplicado(facturas('2026-11-27'), base)).toBeUndefined()
  })

  it('ignora anuladas, la propia factura, otros clientes y otros totales', () => {
    expect(posibleDuplicado(facturas('2026-12-04', 'anulada'), base)).toBeUndefined()
    expect(posibleDuplicado(facturas('2026-12-04'), { ...base, idEdicion: 1 })).toBeUndefined()
    expect(posibleDuplicado(facturas('2026-12-04'), { ...base, clienteId: 2 })).toBeUndefined()
    expect(posibleDuplicado(facturas('2026-12-04'), { ...base, total: 901 })).toBeUndefined()
  })

  it('con una fecha inválida no compara', () => {
    expect(posibleDuplicado(facturas('2026-12-04'), { ...base, fecha: '' })).toBeUndefined()
  })
})

describe('resumenFactura y textoAyudaEmitir', () => {
  it('no antepone resumen si hay errores', () => {
    const hallazgos = [{ tipo: 'err' as const, texto: 'x' }]
    expect(resumenFactura(hallazgos)).toEqual(hallazgos)
  })

  it('un solo error usa el singular', () => {
    expect(textoAyudaEmitir(1, 0, false)).toBe('Emitir está deshabilitado: corrige 1 error.')
  })
})

const fila = (extra: Partial<FacturaListada> = {}): FacturaListada => ({
  id: 1,
  num: 3884,
  fecha: '2026-11-20',
  estado: 'emitida',
  origen: 'sistema',
  lote_codigo: null,
  cliente_efectivo_nombre: 'Brickell Dental Group',
  descripciones: 'Servicio administrado',
  total: 1000,
  costo_vinculado: 400,
  mes_cerrado: false,
  egresos_vinculados: 0,
  ...extra,
})

describe('listado', () => {
  const filas = [
    fila({ id: 1, num: 3884 }),
    fila({ id: 2, num: 3890, estado: 'borrador', total: 500, costo_vinculado: 0 }),
    fila({ id: 3, num: 3700, cliente_efectivo_nombre: 'Doral Logistics', descripciones: 'Cableado de oficina', fecha: '2025-12-01' }),
    fila({ id: 4, num: 3895, estado: 'anulada', cliente_efectivo_nombre: 'Doral Logistics' }),
  ]

  it('CP-01.5.1: año + chip + búsqueda y orden por número descendente', () => {
    expect(filtrarFacturas(filas, '2026', 'Todas', '').map((f) => f.num)).toEqual([3895, 3890, 3884])
    expect(filtrarFacturas(filas, '2026', 'Emitida', 'Brickell').map((f) => f.num)).toEqual([3884])
    expect(filtrarFacturas(filas, 'Todos', 'Todas', '').length).toBe(4)
  })

  it('CP-01.5.1: los totales cuentan solo las emitidas', () => {
    expect(totalesListado(filas)).toEqual({ n: 4, emitidas: 2, total: 2000, costo: 800, margen: 1200 })
  })

  it('CP-01.5.2: la búsqueda ignora mayúsculas y tildes, y mira número y descripción', () => {
    expect(filtrarFacturas(filas, 'Todos', 'Todas', 'BRICKELL')).toEqual(filtrarFacturas(filas, 'Todos', 'Todas', 'brickell'))
    expect(filtrarFacturas(filas, 'Todos', 'Todas', '3700').map((f) => f.num)).toEqual([3700])
    expect(filtrarFacturas(filas, 'Todos', 'Todas', 'cableádo').map((f) => f.num)).toEqual([3700])
  })

  it('CP-01.5.3: sin coincidencias, vacío con la sugerencia', () => {
    expect(filtrarFacturas(filas, 'Todos', 'Todas', 'zzzz')).toEqual([])
    expect(vacioListado('Todas')).toEqual({
      titulo: 'No hay facturas con estos filtros',
      sugerencia: 'Prueba con otro año, otro estado o limpia la búsqueda.',
    })
  })

  it('CP-01.5.4: el chip Anulada explica que el histórico no trae anuladas', () => {
    expect(vacioListado('Anulada').sugerencia).toBe(
      'El histórico de QuickBooks no trae facturas anuladas. Las anulaciones del sistema aparecerán aquí con su motivo.',
    )
  })

  it('opcionesAnio deriva los años de los datos e incluye el actual y «Todos»', () => {
    expect(opcionesAnio(filas, '2026')).toEqual(['2026', '2025', 'Todos'])
    expect(opcionesAnio([], '2026')).toEqual(['2026', 'Todos'])
    expect(CHIPS_FACTURA).toEqual(['Todas', 'Emitida', 'Borrador', 'Anulada'])
  })
})

describe('situacionDetalle', () => {
  it('CP-01.3.3: con egresos vinculados avisa y no ofrece anular', () => {
    expect(situacionDetalle(fila({ egresos_vinculados: 2 }))).toEqual({
      alerta: { tipo: 'err', texto: 'No se puede anular: tiene 2 egresos vinculados. Desvincúlalos primero.', detalle: null },
      acciones: [],
    })
  })

  it('CP-01.3.4: histórico es solo lectura', () => {
    const s = situacionDetalle(fila({ origen: 'historico' }))
    expect(s.alerta).toEqual({
      tipo: 'info',
      texto: 'Registro migrado de QuickBooks: solo lectura.',
      detalle: 'Para corregirlo, registra el ajuste en un mes abierto.',
    })
    expect(s.acciones).toEqual([])
  })

  it('CP-01.3.5: factura de lote se corrige revirtiendo el lote', () => {
    const s = situacionDetalle(fila({ origen: 'carga', lote_codigo: 'L-001' }))
    expect(s.alerta?.texto).toBe('Importada de QuickBooks (L-001): se corrige en QuickBooks y se vuelve a importar.')
    expect(s.acciones).toEqual([])
  })

  it('CP-01.3.6: mes cerrado no admite acciones', () => {
    const s = situacionDetalle(fila({ fecha: '2026-09-10', mes_cerrado: true, estado: 'borrador' }))
    expect(s.alerta).toEqual({
      tipo: 'err',
      texto: 'Sep 2026 está cerrado: no se puede modificar.',
      detalle: 'Reabre el mes desde Cierre de periodo si es imprescindible.',
    })
    expect(s.acciones).toEqual([])
  })

  it('un borrador abierto se edita o se elimina; una emitida del sistema se anula; una anulada no tiene acciones', () => {
    expect(situacionDetalle(fila({ estado: 'borrador' }))).toEqual({ alerta: null, acciones: ['editar', 'eliminar'] })
    expect(situacionDetalle(fila())).toEqual({ alerta: null, acciones: ['anular'] })
    expect(situacionDetalle(fila({ estado: 'anulada' }))).toEqual({ alerta: null, acciones: [] })
  })
})

describe('validarMotivo', () => {
  it('CP-01.3.2: menos de 5 caracteres es inválido y avisa; vacío es inválido sin mensaje', () => {
    expect(validarMotivo('abc')).toEqual({ valido: false, error: 'Mínimo 5 caracteres' })
    expect(validarMotivo('')).toEqual({ valido: false, error: null })
    expect(validarMotivo('  abcd  ')).toEqual({ valido: false, error: 'Mínimo 5 caracteres' })
    expect(validarMotivo('Error de cliente')).toEqual({ valido: true, error: null })
  })
})

describe('facturas de horas (EP-03)', () => {
  const excedenteNov = { contratoId: 1, contratoCodigo: 'CTR-007', mes: '2026-11', horas: 3.5 }
  const formExcedente = (): FormFactura => ({
    ...formValido(),
    desde: '2026-11-01',
    hasta: '2026-11-30',
    lineas: [{ servicio: 'MI:MS:LA', descripcion: 'Horas excedentes', cantidad: '3.5', precio: '70' }],
    excedente: excedenteNov,
  })
  const formTickets = (): FormFactura => ({
    ...formValido(),
    referencia: '',
    lineas: [{ servicio: 'BI:PC:LA', descripcion: 'Ticket NJ-48201', cantidad: '2', precio: '65', tickets: [12] }],
  })

  it('esFacturaDeHoras: solo con tickets en alguna línea o con excedente', () => {
    expect(esFacturaDeHoras(formValido())).toBe(false)
    expect(esFacturaDeHoras({ ...formValido(), excedente: null })).toBe(false)
    expect(esFacturaDeHoras({ ...formValido(), lineas: [{ ...lineaVacia(), tickets: [] }] })).toBe(false)
    expect(esFacturaDeHoras(formTickets())).toBe(true)
    expect(esFacturaDeHoras(formExcedente())).toBe(true)
  })

  it('el borrador no es válido si la factura es de horas, aunque lo demás esté bien', () => {
    expect(validarFactura(formValido(), contexto).borradorValido).toBe(true)
    expect(validarFactura(formTickets(), contexto).borradorValido).toBe(false)
    expect(validarFactura(formExcedente(), contexto).borradorValido).toBe(false)
  })

  it('un excedente de un mes ya pasado, con la cantidad correcta, queda listo para emitir', () => {
    const r = validarFactura(formExcedente(), contexto)
    expect(r.errores).toBe(0)
    expect(r.advertencias).toBe(0)
    expect(r.hallazgos[0]).toEqual({ tipo: 'ok', texto: 'Lista para emitir.' })
  })

  it('advierte si el excedente es del mes en curso', () => {
    const f = { ...formExcedente(), excedente: { ...excedenteNov, mes: '2026-12' } }
    expect(textos(f)).toContain('Dic 2026 sigue en curso: el excedente puede crecer después de facturarlo.')
  })

  it('advierte si la línea factura una cantidad distinta de las horas excedentes', () => {
    const f = formExcedente()
    f.lineas = [{ ...f.lineas[0]!, cantidad: '2' }]
    expect(textos(f)).toContain('La línea 1 factura 2.00 h y el excedente es de 3.50 h.')
  })

  it('error si la referencia no es el contrato del excedente', () => {
    const f = { ...formExcedente(), referencia: '' }
    const r = validarFactura(f, contexto)
    expect(r.hallazgos.map((h) => h.texto)).toContain('La factura del excedente debe ir al contrato CTR-007.')
    expect(r.errores).toBeGreaterThan(0)
  })

  it('una factura de tickets sin advertencias de excedente queda lista', () => {
    expect(validarFactura(formTickets(), contexto).hallazgos[0]).toEqual({ tipo: 'ok', texto: 'Lista para emitir.' })
  })
})
