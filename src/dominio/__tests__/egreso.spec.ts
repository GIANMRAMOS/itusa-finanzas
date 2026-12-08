import { describe, expect, it } from 'vitest'
import {
  CHIPS_EGRESO,
  NATURALEZAS_FILTRO,
  esDirectoSinVinculoAbierto,
  filtrarEgresos,
  formEgresoVacio,
  lineaPropuesta,
  montoEfectivo,
  pendientes,
  posibleDuplicado,
  quedaPendiente,
  resumenFactura,
  situacionEgreso,
  textoValidacion,
  textoVinculo,
  tipoDeGrupo,
  totalAprobado,
  validarEgreso,
  validarVinculoDetalle,
  type CategoriaEgreso,
  type ContextoEgreso,
  type EgresoListado,
  type FacturaVinculable,
  type FormEgreso,
  type LineaVinculable,
} from '../egreso'

const categorias: CategoriaEgreso[] = [
  { id: 1, categoria: 'Gastos de Proyectos', subcategoria: 'Hardware', naturaleza: 'directo', grupo: 'hardware_materiales', activo: true },
  { id: 2, categoria: 'Gastos de Proyectos', subcategoria: 'Licencias', naturaleza: 'directo', grupo: 'licencias', activo: true },
  { id: 3, categoria: 'Gastos Administrativos', subcategoria: 'Telefonía e internet', naturaleza: 'general', grupo: null, activo: true },
  { id: 4, categoria: 'Gastos Financieros', subcategoria: 'Intereses', naturaleza: 'no_operativo', grupo: null, activo: true },
]

const lineas: LineaVinculable[] = [
  { id: 11, n: 1, servicio_codigo: 'MI:MS:HW', subtotal: 300, margen: 300 },
  { id: 12, n: 2, servicio_codigo: 'CI:MS:LI', subtotal: 1000, margen: 800 },
  { id: 13, n: 3, servicio_codigo: 'CI:MS:LI', subtotal: 500, margen: 450 },
]

const factura3884: FacturaVinculable = {
  id: 1,
  num: 3884,
  fecha: '2026-11-20',
  estado: 'emitida',
  segmento: 'recurrente',
  referencia: 'CTR-007',
  total: 1300,
  cliente_efectivo_nombre: 'Brickell Dental Group',
}

const contexto = (extra: Partial<ContextoEgreso> = {}): ContextoEgreso => ({
  hoy: '2026-12-05',
  periodos: [
    { mes: '2026-09-01', estado: 'cerrado' },
    { mes: '2026-10-01', estado: 'abierto' },
  ],
  categorias,
  egresos: [{ codigo: 'E-00001', fecha: '2026-12-03', proveedor: 'CDW', proveedor_id: 1, monto: 186.5, estado: 'aprobado' }],
  umbral: 1000,
  proveedores: [
    { id: 1, activo: true },
    { id: 2, activo: true },
    { id: 3, activo: false },
  ],
  contratos: [{ codigo: 'CTR-007', cliente_id: 1 }],
  proyectos: [{ codigo: 'PRY-1287', cliente_id: 1 }],
  factura: { buscada: '3884', fila: factura3884, lineas },
  ...extra,
})

const formCdw = (extra: Partial<FormEgreso> = {}): FormEgreso => ({
  ...formEgresoVacio('2026-12-05'),
  proveedorId: '2',
  proveedorTexto: 'Dell · PRV-0002',
  monto: '186.50',
  categoria: 'Gastos de Proyectos',
  subcategoriaId: '1',
  facturaNum: '3884',
  ...extra,
})

const textos = (form: FormEgreso, ctx = contexto()): string[] => validarEgreso(form, ctx).hallazgos.map((h) => h.texto)

describe('validarEgreso', () => {
  it('CP-02.1.1: un egreso completo vinculado a factura no tiene errores ni queda pendiente', () => {
    const r = validarEgreso(formCdw(), contexto())
    expect(r.errores).toBe(0)
    expect(r.hallazgos[0]).toEqual({ tipo: 'ok', texto: 'Listo para registrar.' })
    expect(r.pendiente).toBe(false)
    expect(r.lineaElegida?.n).toBe(1)
    expect(r.monto).toBe(186.5)
  })

  it('CP-02.1.2: un monto sobre el umbral queda pendiente de aprobación', () => {
    const r = validarEgreso(formCdw({ monto: '2310', subcategoriaId: '2' }), contexto())
    expect(r.hallazgos).toContainEqual({ tipo: 'info', texto: 'Quedará pendiente de aprobación (≥ $1,000).' })
    expect(r.pendiente).toBe(true)
  })

  it('CP-02.1.3: la regla es ≥ el umbral', () => {
    expect(validarEgreso(formCdw({ monto: '1000' }), contexto()).pendiente).toBe(true)
    expect(validarEgreso(formCdw({ monto: '999.99' }), contexto()).pendiente).toBe(false)
    expect(quedaPendiente(-2000, 1000)).toBe(true)
  })

  it('CP-02.1.4: fecha de mes cerrado, futura y monto cero', () => {
    expect(textos(formCdw({ fecha: '2026-09-10' }))).toContain('Sep 2026 está cerrado: no admite registros.')
    expect(textos(formCdw({ fecha: '2026-12-06' }))).toContain('La fecha de pago no puede ser futura.')
    expect(textos(formCdw({ fecha: '2026-13-01' }))).toContain('Fecha de pago inválida.')
    expect(textos(formCdw({ monto: '0' }))).toContain('El monto debe ser distinto de $0.')
    expect(textos(formCdw({ monto: 'abc' }))).toContain('El monto debe ser distinto de $0.')
  })

  it('CP-06.4.11: sin proveedor elegido pide uno de la lista y bloquea', () => {
    const r = validarEgreso(formCdw({ proveedorId: '', proveedorTexto: 'cdw' }), contexto())
    expect(r.hallazgos.map((h) => h.texto)).toContain('Elige un proveedor de la lista.')
    expect(r.errores).toBe(1)
    expect(r.hallazgos.every((h) => h.tipo !== 'ok')).toBe(true)
  })

  it('CP-06.4.12: un proveedor desactivado o que ya no existe da error', () => {
    expect(textos(formCdw({ proveedorId: '3' }))).toContain('El proveedor está desactivado: elige otro.')
    expect(textos(formCdw({ proveedorId: '99' }))).toContain('El proveedor está desactivado: elige otro.')
  })

  it('un mes sin fila en periodos se considera abierto', () => {
    expect(validarEgreso(formCdw({ fecha: '2026-11-30' }), contexto()).errores).toBe(0)
  })

  it('CP-02.1.5: una subcategoría de otra categoría da error', () => {
    expect(textos(formCdw({ categoria: 'Gastos Administrativos' }))).toContain(
      'La subcategoría Hardware no pertenece a Gastos Administrativos.',
    )
    expect(textos(formCdw({ subcategoriaId: '' }))).toContain('Elige una subcategoría.')
  })

  it('CP-02.1.6: un monto negativo exige marcar devolución', () => {
    const sin = validarEgreso(formCdw({ monto: '-50' }), contexto())
    expect(sin.hallazgos.map((h) => h.texto)).toContain('Un monto negativo solo es válido si marcas «Es una devolución».')
    const con = validarEgreso(formCdw({ monto: '-50', devolucion: true }), contexto())
    expect(con.errores).toBe(0)
    expect(con.monto).toBe(-50)
  })

  it('CP-02.1.7: detecta el duplicado y avisa con el código, proveedor, monto y fecha', () => {
    const r = validarEgreso(formCdw({ proveedorId: '1' }), contexto())
    expect(r.hallazgos.map((h) => h.texto)).toContain('Posible duplicado: E-00001 (CDW, $186.50, 2026-12-03).')
    expect(r.advertencias).toBeGreaterThan(0)
    expect(r.hallazgos[0]?.texto).toBe('Sin errores. Revisa las advertencias.')
  })

  it('CP-02.1.8: un gasto general no pide vínculo aunque el formulario traiga modo factura', () => {
    const r = validarEgreso(formCdw({ subcategoriaId: '3', categoria: 'Gastos Administrativos', facturaNum: '99999' }), contexto())
    const lista = r.hallazgos.map((h) => h.texto)
    expect(lista).toContain('Gasto general: no se vincula a facturas.')
    expect(lista.some((t) => t.includes('factura 99999'))).toBe(false)
    const noOperativo = textos(formCdw({ subcategoriaId: '4', categoria: 'Gastos Financieros' }))
    expect(noOperativo).toContain('Gasto no operativo: no se vincula a facturas.')
  })

  it('CP-02.2.2: factura inexistente o vacía', () => {
    expect(textos(formCdw({ facturaNum: '99999' }))).toContain('La factura 99999 no existe.')
    expect(textos(formCdw({ facturaNum: '' }))).toContain('La factura (vacía) no existe.')
    expect(textos(formCdw(), contexto({ factura: null }))).toContain('La factura 3884 no existe.')
  })

  it('CP-02.2.3: factura en borrador', () => {
    const borrador = { ...factura3884, num: 3890, estado: 'borrador' }
    const ctx = contexto({ factura: { buscada: '3890', fila: borrador, lineas: [] } })
    expect(textos(formCdw({ facturaNum: '3890' }), ctx)).toContain('La factura 3890 no está emitida.')
  })

  it('una línea que no existe en la factura da error', () => {
    expect(textos(formCdw({ lineaN: '9' }))).toContain('La línea 3884-9 no existe en la factura 3884.')
  })

  it('CP-02.2.4: avisa si el tipo de la línea no es el del grupo', () => {
    expect(textos(formCdw({ subcategoriaId: '2', lineaN: '1' }))).toContain(
      'La línea 3884-1 es de tipo Hardware y el costo es de Licencias.',
    )
  })

  it('CP-02.2.5: avisa si la línea queda con margen negativo', () => {
    expect(textos(formCdw({ monto: '2310' }))).toContain('La línea 3884-1 quedaría con margen negativo (-$2,010.00).')
  })

  it('una devolución aumenta el margen y no genera aviso de margen', () => {
    expect(textos(formCdw({ monto: '2310', devolucion: true })).some((t) => t.includes('margen negativo'))).toBe(false)
  })

  it('CP-02.2.6: sin vínculo es una advertencia', () => {
    const r = validarEgreso(formCdw({ modo: 'ninguno' }), contexto())
    expect(r.hallazgos).toContainEqual({
      tipo: 'warn',
      texto: 'Quedará sin vínculo: aparecerá como observación en el cierre del mes.',
    })
  })

  it('CP-02.2.7: vínculo a referencia sin cliente, sin referencia o de otro cliente', () => {
    expect(textos(formCdw({ modo: 'referencia' }))).toEqual(
      expect.arrayContaining(['Elige el cliente del vínculo.', 'Elige el contrato o proyecto.']),
    )
    expect(textos(formCdw({ modo: 'referencia', clienteId: '2', referencia: 'CTR-007' }))).toContain(
      'La referencia CTR-007 no es de ese cliente.',
    )
    expect(textos(formCdw({ modo: 'referencia', clienteId: '1', referencia: 'PRY-1287' })).some((t) => t.startsWith('La referencia'))).toBe(false)
    expect(validarEgreso(formCdw({ modo: 'referencia', clienteId: '1', referencia: 'CTR-007' }), contexto()).errores).toBe(0)
  })
})

describe('cálculos', () => {
  it('montoEfectivo trabaja en centavos y respeta la devolución', () => {
    expect(montoEfectivo({ monto: '0.1', devolucion: false })).toBe(0.1)
    expect(montoEfectivo({ monto: '0,30000000000000004', devolucion: false })).toBe(0.3)
    expect(montoEfectivo({ monto: '50', devolucion: true })).toBe(-50)
    expect(montoEfectivo({ monto: '-50', devolucion: true })).toBe(-50)
    expect(montoEfectivo({ monto: 'x', devolucion: false })).toBeNull()
  })

  it('tipoDeGrupo', () => {
    expect(tipoDeGrupo('licencias')).toBe('LI')
    expect(tipoDeGrupo('hardware_materiales')).toBe('HW')
    expect(tipoDeGrupo('tecnicos_subcontratistas')).toBe('LA')
    expect(tipoDeGrupo('otros_directos')).toBeNull()
    expect(tipoDeGrupo(null)).toBeNull()
  })

  it('CP-02.2.1: lineaPropuesta elige por tipo y mayor margen, o la primera', () => {
    expect(lineaPropuesta(lineas, 'hardware_materiales')?.n).toBe(1)
    expect(lineaPropuesta(lineas, 'licencias')?.n).toBe(2)
    expect(lineaPropuesta(lineas, 'tecnicos_subcontratistas')?.n).toBe(1)
    expect(lineaPropuesta([], 'licencias')).toBeNull()
  })

  it('CP-02.2.1: resumenFactura', () => {
    expect(resumenFactura(factura3884)).toBe('Brickell Dental Group · 2026-11-20 · Recurrente CTR-007 · $1,300.00')
    expect(resumenFactura({ ...factura3884, segmento: 'a_demanda', referencia: null })).toBe(
      'Brickell Dental Group · 2026-11-20 · A demanda · $1,300.00',
    )
  })

  it('posibleDuplicado: borde de 3 días, ignora rechazados y distingue el signo', () => {
    const base = { codigo: 'E-1', proveedor: 'CDW', proveedor_id: 1, monto: 186.5, estado: 'aprobado', fecha: '2026-12-02' }
    const consulta = { proveedorId: 1, monto: 186.5, fecha: '2026-12-05' }
    expect(posibleDuplicado([base], consulta)).toBeDefined()
    expect(posibleDuplicado([{ ...base, fecha: '2026-12-01' }], consulta)).toBeUndefined()
    expect(posibleDuplicado([{ ...base, estado: 'rechazado' }], consulta)).toBeUndefined()
    expect(posibleDuplicado([base], { ...consulta, monto: -186.5 })).toBeUndefined()
    // Mismo texto de proveedor pero otro proveedor del maestro: no es duplicado.
    expect(posibleDuplicado([base], { ...consulta, proveedorId: 2 })).toBeUndefined()
  })
})

const fila = (extra: Partial<EgresoListado>): EgresoListado => ({
  id: 1,
  codigo: 'E-00001',
  fecha: '2026-11-10',
  proveedor: 'CDW',
  descripcion: 'Switch de 24 puertos',
  monto: 100,
  subcategoria: 'Hardware',
  naturaleza: 'directo',
  estado: 'aprobado',
  motivo_rechazo: null,
  origen: 'sistema',
  mes_cerrado: false,
  vinculo: null,
  registrado_por_nombre: 'Ana Pérez',
  aprobado_por_nombre: null,
  ...extra,
})

const DETALLE_HISTORICO = 'Para corregirlo, registra el ajuste en un mes abierto.'

const listado: EgresoListado[] = [
  fila({ id: 1, codigo: 'E-00001', vinculo: '3884-1', fecha: '2026-12-03' }),
  fila({ id: 2, codigo: 'E-00002', proveedor: 'Pax8', estado: 'pendiente', monto: 2310, subcategoria: 'Licencias', fecha: '2026-12-04' }),
  fila({ id: 3, codigo: 'E-00003', proveedor: 'Office Depot', estado: 'rechazado', descripcion: 'Papelería', naturaleza: 'general', subcategoria: 'Teléfonos' }),
  fila({ id: 4, codigo: 'E-00004', proveedor: 'Graybar', fecha: '2026-11-20' }),
  fila({ id: 5, codigo: 'E-00005', proveedor: 'Cierre', fecha: '2026-09-10', mes_cerrado: true }),
  fila({ id: 6, codigo: 'E-00006', proveedor: 'Contrato', vinculo: 'CTR-001' }),
  fila({ id: 7, codigo: 'E-00007', proveedor: 'Histórico', estado: 'pendiente', origen: 'historico', monto: 5000 }),
]

describe('listado', () => {
  it('los chips y las naturalezas son los del prototipo', () => {
    expect(CHIPS_EGRESO).toEqual(['Todos', 'Por aprobar', 'Rechazados', 'Anulados', 'Directos sin vínculo en meses abiertos'])
    expect(NATURALEZAS_FILTRO).toEqual(['Todas', 'Directo', 'General', 'No operativo'])
  })

  it('CP-02.5.1: pendientes cuenta también los históricos', () => {
    expect(pendientes(listado).map((f) => f.id)).toEqual([2, 7])
  })

  it('CP-02.5.2: el chip de directos sin vínculo excluye cerrados, rechazados y vinculados', () => {
    const r = filtrarEgresos(listado, 'Directos sin vínculo en meses abiertos', 'Directo', '')
    expect(r.map((f) => f.id)).toEqual([2, 4, 7])
    expect(esDirectoSinVinculoAbierto(listado[4]!)).toBe(false)
    expect(totalAprobado(r)).toBe(100)
  })

  it('chips Por aprobar y Rechazados y filtro de naturaleza', () => {
    expect(filtrarEgresos(listado, 'Por aprobar', 'Todas', '').map((f) => f.id)).toEqual([2, 7])
    expect(filtrarEgresos(listado, 'Rechazados', 'Todas', '').map((f) => f.id)).toEqual([3])
    expect(filtrarEgresos(listado, 'Todos', 'General', '').map((f) => f.id)).toEqual([3])
  })

  it('HU-06.4: la búsqueda también encuentra por el código del proveedor', () => {
    const filas = [
      fila({ id: 1, codigo: 'E-00001', proveedor: 'CDW Corporation', proveedor_codigo: 'PRV-0001' }),
      fila({ id: 2, codigo: 'E-00002', proveedor: 'Amazon Business', proveedor_codigo: 'PRV-0002' }),
    ]
    expect(filtrarEgresos(filas, 'Todos', 'Todas', 'prv-0002').map((f) => f.id)).toEqual([2])
  })

  it('CP-02.5.3: busca por código, proveedor, descripción y subcategoría sin tildes', () => {
    expect(filtrarEgresos(listado, 'Todos', 'Todas', 'E-00001').map((f) => f.id)).toEqual([1])
    expect(filtrarEgresos(listado, 'Todos', 'Todas', 'e-00001').map((f) => f.id)).toEqual([1])
    expect(filtrarEgresos(listado, 'Todos', 'Todas', 'papeleria').map((f) => f.id)).toEqual([3])
    expect(filtrarEgresos(listado, 'Todos', 'Todas', 'telefonos').map((f) => f.id)).toEqual([3])
    expect(filtrarEgresos(listado, 'Todos', 'Todas', 'pax8').map((f) => f.id)).toEqual([2])
  })

  it('ordena por fecha descendente', () => {
    const ids = filtrarEgresos(listado, 'Todos', 'Todas', '').map((f) => f.id)
    expect(ids[0]).toBe(2)
    expect(ids[ids.length - 1]).toBe(5)
  })

  it('totalAprobado suma solo aprobados con signo', () => {
    expect(totalAprobado([fila({ monto: 0.1 }), fila({ monto: 0.2 }), fila({ monto: -50 }), fila({ estado: 'pendiente', monto: 999 })])).toBe(-49.7)
  })
})

describe('textos del detalle', () => {
  it('textoVinculo', () => {
    expect(textoVinculo(fila({ vinculo: '3884-2' }))).toBe('3884-2')
    expect(textoVinculo(fila({}))).toBe('sin vínculo')
    expect(textoVinculo(fila({ naturaleza: 'general' }))).toBe('')
    expect(textoVinculo(fila({ naturaleza: 'general' }), 'no aplica')).toBe('no aplica')
  })

  it('CP-02.3.5: textoValidacion con la misma persona que registró y aprobó', () => {
    expect(textoValidacion(fila({ registrado_por_nombre: 'Ana Pérez', aprobado_por_nombre: 'Ana Pérez' }))).toBe(
      'Aprobado · registrado por Ana Pérez · aprobado por Ana Pérez',
    )
  })

  it('textoValidacion de aprobación automática, pendiente, rechazado e histórico', () => {
    expect(textoValidacion(fila({}))).toBe('Aprobado automáticamente (bajo el umbral) · registrado por Ana Pérez')
    expect(textoValidacion(fila({ estado: 'pendiente' }))).toBe('Pendiente · registrado por Ana Pérez')
    expect(textoValidacion(fila({ estado: 'rechazado', motivo_rechazo: 'Duplicado de E-00004' }))).toBe(
      'Rechazado · Duplicado de E-00004 · registrado por Ana Pérez',
    )
    expect(textoValidacion(fila({ origen: 'historico', registrado_por_nombre: null }))).toBe('Aprobado')
    expect(textoValidacion(fila({ origen: 'historico', estado: 'pendiente', registrado_por_nombre: 'Ana' }))).toBe('Pendiente')
  })

  it('CP-02.3.4: un egreso de mes cerrado no se aprueba ni rechaza, pero sí se vincula (D11)', () => {
    const s = situacionEgreso(fila({ fecha: '2026-09-10', mes_cerrado: true, estado: 'pendiente' }))
    expect(s.alerta?.tipo).toBe('err')
    expect(s.alerta?.texto).toBe('Sep 2026 está cerrado: este egreso no se puede aprobar, rechazar, eliminar ni anular.')
    expect(s.acciones).toEqual(['vincular'])
    expect(s.textoVincular).toBe('Vincular a factura')
  })

  it('un histórico de mes abierto es solo lectura', () => {
    const s = situacionEgreso(fila({ origen: 'historico', estado: 'pendiente' }))
    expect(s.alerta).toEqual({ tipo: 'info', texto: 'Registro migrado de QuickBooks: solo lectura.', detalle: DETALLE_HISTORICO })
    expect(s.acciones).toEqual([])
    expect(s.textoVincular).toBeNull()
  })

  it('HU-10.1 Esc. 1 y 2: un histórico de mes cerrado muestra solo lectura y no la alerta de mes cerrado', () => {
    const s = situacionEgreso(fila({ origen: 'historico', mes_cerrado: true, fecha: '2025-01-15', naturaleza: 'directo' }))
    expect(s.alerta).toEqual({ tipo: 'info', texto: 'Registro migrado de QuickBooks: solo lectura.', detalle: DETALLE_HISTORICO })
    expect(s.acciones).toEqual([])
    expect(s.textoVincular).toBeNull()
  })

  it('un histórico rechazado o pendiente de mes cerrado tampoco ofrece aprobar, rechazar ni vincular', () => {
    for (const estado of ['pendiente', 'rechazado', 'aprobado']) {
      const s = situacionEgreso(fila({ origen: 'historico', mes_cerrado: true, estado, vinculo: '3884-1' }))
      expect(s.acciones).toEqual([])
      expect(s.textoVincular).toBeNull()
    }
  })

  it('textoValidacion distingue el aprobado D14 (NOT approved) de otros aprobados migrados', () => {
    const d14 = 'Aprobado en la revisión previa a la migración (D14)'
    expect(textoValidacion(fila({ origen: 'historico', registrado_por_nombre: null, qbo_aprobacion: 'NOT approved' }))).toBe(d14)
    expect(textoValidacion(fila({ origen: 'historico', registrado_por_nombre: null, qbo_aprobacion: 'not Approved ' }))).toBe(d14)
    expect(textoValidacion(fila({ origen: 'historico', registrado_por_nombre: null, qbo_aprobacion: 'Approved' }))).toBe('Aprobado')
    expect(textoValidacion(fila({ origen: 'sistema', qbo_aprobacion: 'NOT approved' }))).not.toBe(d14)
  })

  it('un rechazado D14 sigue mostrando «Rechazado · motivo»', () => {
    expect(
      textoValidacion(
        fila({ origen: 'historico', estado: 'rechazado', motivo_rechazo: 'Duplicado', registrado_por_nombre: null, qbo_aprobacion: 'NOT approved' }),
      ),
    ).toBe('Rechazado · Duplicado')
  })

  it('un histórico de mes cerrado no ofrece ninguna acción', () => {
    expect(situacionEgreso(fila({ origen: 'historico', mes_cerrado: true })).acciones).toEqual([])
  })

  it('un pendiente directo ofrece aprobar, rechazar y vincular', () => {
    expect(situacionEgreso(fila({ estado: 'pendiente' })).acciones).toEqual(['aprobar', 'rechazar', 'eliminar', 'vincular'])
  })

  it('con vínculo ofrece Cambiar vínculo y Quitar vínculo', () => {
    const s = situacionEgreso(fila({ vinculo: '3884-1' }))
    expect(s.acciones).toEqual(['anular', 'vincular', 'quitar_vinculo'])
    expect(s.textoVincular).toBe('Cambiar vínculo')
  })

  it('un rechazado o un gasto general no ofrecen vínculo', () => {
    expect(situacionEgreso(fila({ estado: 'rechazado' })).acciones).toEqual([])
    expect(situacionEgreso(fila({ naturaleza: 'general' })).acciones).toEqual(['anular'])
  })

  it('un pendiente ofrece eliminar y un aprobado anular, salvo los de una carga o ya anulados (HU-02.6)', () => {
    expect(situacionEgreso(fila({ estado: 'pendiente', naturaleza: 'general' })).acciones).toEqual(['aprobar', 'rechazar', 'eliminar'])
    expect(situacionEgreso(fila({ naturaleza: 'general' })).acciones).toEqual(['anular'])
    expect(situacionEgreso(fila({ estado: 'pendiente', origen: 'carga', naturaleza: 'general' })).acciones).toEqual(['aprobar', 'rechazar'])
    expect(situacionEgreso(fila({ origen: 'carga', naturaleza: 'general' })).acciones).toEqual([])
    expect(situacionEgreso(fila({ estado: 'anulado' })).acciones).toEqual([])
  })

  it('un anulado muestra su motivo y quién lo anuló, y no cuenta como duplicado ni como directo sin vínculo', () => {
    expect(
      textoValidacion(fila({ estado: 'anulado', motivo_anulacion: 'Registrado dos veces', anulado_por_nombre: 'Rosa Díaz' })),
    ).toBe('Anulado · Registrado dos veces · registrado por Ana Pérez · anulado por Rosa Díaz')
    const anulado = { ...fila({ estado: 'anulado' }), proveedor_id: 1 }
    expect(posibleDuplicado([anulado], { proveedorId: 1, monto: anulado.monto, fecha: anulado.fecha })).toBeUndefined()
    expect(esDirectoSinVinculoAbierto(fila({ estado: 'anulado' }))).toBe(false)
    expect(filtrarEgresos([fila({ estado: 'anulado' }), fila({ id: 2 })], 'Anulados', 'Todas', '')).toHaveLength(1)
  })

  it('CP-02.4.2: validarVinculoDetalle', () => {
    expect(validarVinculoDetalle('3884', '', factura3884)).toEqual({ valido: false, textoLinea: null })
    expect(validarVinculoDetalle('3884', '2', factura3884)).toEqual({ valido: true, textoLinea: null })
    expect(validarVinculoDetalle('', '', null)).toEqual({ valido: false, textoLinea: 'Escribe el número' })
    expect(validarVinculoDetalle('3890', '1', { num: 3890, estado: 'borrador' })).toEqual({
      valido: false,
      textoLinea: 'La factura no existe o no está emitida',
    })
    expect(validarVinculoDetalle('3885', '1', factura3884).textoLinea).toBe('La factura no existe o no está emitida')
  })
})
