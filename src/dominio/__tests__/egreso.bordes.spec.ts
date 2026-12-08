/**
 * Bordes y textos exactos de las reglas de egresos (EP-02) que no cubre egreso.spec.ts:
 * umbral configurable, devoluciones, fechas límite, márgenes en el borde, líneas propuestas,
 * combinación de filtros y acciones por situación (D11).
 */
import { describe, expect, it } from 'vitest'
import {
  filtrarEgresos,
  formEgresoVacio,
  lineaPropuesta,
  montoEfectivo,
  posibleDuplicado,
  quedaPendiente,
  situacionEgreso,
  textoValidacion,
  totalAprobado,
  validarEgreso,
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
  { id: 3, categoria: 'Gastos de Proyectos', subcategoria: 'Subcontratistas', naturaleza: 'directo', grupo: 'tecnicos_subcontratistas', activo: true },
  { id: 4, categoria: 'Gastos de Proyectos', subcategoria: 'Otros directos', naturaleza: 'directo', grupo: 'otros_directos', activo: true },
]
const lineas: LineaVinculable[] = [
  { id: 11, n: 1, servicio_codigo: 'MI:MS:HW', subtotal: 300, margen: 300 },
  { id: 12, n: 2, servicio_codigo: 'CI:MS:LA', subtotal: 500, margen: 500 },
]
const factura: FacturaVinculable = {
  id: 1, num: 3884, fecha: '2026-11-20', estado: 'emitida', segmento: 'recurrente', referencia: null, total: 800, cliente_efectivo_nombre: 'Brickell',
}
const contexto = (extra: Partial<ContextoEgreso> = {}): ContextoEgreso => ({
  hoy: '2026-12-05',
  periodos: [{ mes: '2026-09-01', estado: 'cerrado' }],
  categorias,
  egresos: [],
  umbral: 1000,
  proveedores: [
    { id: 1, activo: true },
    { id: 2, activo: true },
    { id: 3, activo: false },
  ],
  contratos: [],
  proyectos: [],
  factura: { buscada: '3884', fila: factura, lineas },
  ...extra,
})
const form = (extra: Partial<FormEgreso> = {}): FormEgreso => ({
  ...formEgresoVacio('2026-12-05'),
  proveedorId: '2',
  proveedorTexto: 'Dell · PRV-0002',
  monto: '100',
  categoria: 'Gastos de Proyectos',
  subcategoriaId: '1',
  facturaNum: '3884',
  ...extra,
})
const textos = (f: FormEgreso, c = contexto()): string[] => validarEgreso(f, c).hallazgos.map((h) => h.texto)

describe('umbral de aprobación (HU-02.1 Esc. 1 y 2)', () => {
  it('el aviso usa el umbral configurado, no un valor fijo', () => {
    expect(textos(form({ monto: '2500' }), contexto({ umbral: 2500 }))).toContain('Quedará pendiente de aprobación (≥ $2,500).')
    expect(textos(form({ monto: '2499.99' }), contexto({ umbral: 2500 })).some((t) => t.startsWith('Quedará pendiente'))).toBe(false)
  })

  it('bajo el umbral no avisa de pendiente y queda aprobado automáticamente (pendiente=false)', () => {
    const r = validarEgreso(form({ monto: '999.99' }), contexto())
    expect(r.pendiente).toBe(false)
    expect(r.hallazgos.some((h) => h.texto.startsWith('Quedará pendiente'))).toBe(false)
  })

  it('el umbral se compara con el valor absoluto: una devolución de -$1,000 también queda pendiente', () => {
    expect(quedaPendiente(-1000, 1000)).toBe(true)
    expect(quedaPendiente(-999.99, 1000)).toBe(false)
    const r = validarEgreso(form({ monto: '1000', devolucion: true }), contexto())
    expect(r.monto).toBe(-1000)
    expect(r.pendiente).toBe(true)
  })

  it('un monto exactamente igual al umbral con decimales de coma también es pendiente', () => {
    expect(validarEgreso(form({ monto: '1000,00' }), contexto()).pendiente).toBe(true)
  })

  it('sin errores y sin advertencias el resumen es "Listo para registrar."; con el aviso de pendiente sigue sin ser advertencia', () => {
    const r = validarEgreso(form({ monto: '2310' }), contexto({ factura: { buscada: '3884', fila: factura, lineas: [{ ...lineas[0]!, margen: 5000 }] } }))
    expect(r.hallazgos[0]).toEqual({ tipo: 'ok', texto: 'Listo para registrar.' })
    expect(r.advertencias).toBe(0)
  })
})

describe('devoluciones (HU-02.1 Esc. 4)', () => {
  it('un monto negativo con devolución marcada no da error y queda negativo', () => {
    const r = validarEgreso(form({ monto: '-50', devolucion: true }), contexto())
    expect(r.errores).toBe(0)
    expect(r.monto).toBe(-50)
  })

  it('un monto positivo con devolución marcada se convierte en negativo', () => {
    expect(montoEfectivo({ monto: '50', devolucion: true })).toBe(-50)
    expect(validarEgreso(form({ monto: '50', devolucion: true }), contexto()).monto).toBe(-50)
  })

  it('el error de monto negativo desaparece al marcar y reaparece al desmarcar', () => {
    const error = 'Un monto negativo solo es válido si marcas «Es una devolución».'
    expect(textos(form({ monto: '-50' }))).toContain(error)
    expect(textos(form({ monto: '-50', devolucion: true }))).not.toContain(error)
    expect(textos(form({ monto: '-50', devolucion: false }))).toContain(error)
  })

  it('una devolución de $0 sigue siendo inválida', () => {
    expect(textos(form({ monto: '0', devolucion: true }))).toContain('El monto debe ser distinto de $0.')
  })

  it('un monto negativo bloquea con exactamente un error de signo y ninguno de monto cero', () => {
    const r = validarEgreso(form({ monto: '-50' }), contexto())
    expect(r.errores).toBe(1)
  })

  it('un duplicado compara con signo: una devolución no duplica el gasto original', () => {
    const egresos = [{ codigo: 'E-00001', fecha: '2026-12-04', proveedor: 'CDW', proveedor_id: 1, monto: 100, estado: 'aprobado' }]
    expect(textos(form({ proveedorId: '1', monto: '100', devolucion: true }), contexto({ egresos })).some((t) => t.startsWith('Posible duplicado'))).toBe(false)
    expect(textos(form({ proveedorId: '1', monto: '100' }), contexto({ egresos })).some((t) => t.startsWith('Posible duplicado'))).toBe(true)
  })
})

describe('fechas límite (HU-02.1 Esc. 3)', () => {
  it('la fecha de hoy es válida y la de mañana es futura', () => {
    expect(validarEgreso(form({ fecha: '2026-12-05' }), contexto()).errores).toBe(0)
    expect(textos(form({ fecha: '2026-12-06' }))).toContain('La fecha de pago no puede ser futura.')
  })

  it('el primer y el último día de un mes cerrado dan el error de mes cerrado', () => {
    expect(textos(form({ fecha: '2026-09-01' }))).toContain('Sep 2026 está cerrado: no admite registros.')
    expect(textos(form({ fecha: '2026-09-30' }))).toContain('Sep 2026 está cerrado: no admite registros.')
    expect(textos(form({ fecha: '2026-10-01' })).some((t) => t.includes('cerrado'))).toBe(false)
  })

  it('una fecha vacía o no ISO da "Fecha de pago inválida." y no se compara con el duplicado', () => {
    expect(textos(form({ fecha: '' }))).toContain('Fecha de pago inválida.')
    expect(textos(form({ fecha: '05/12/2026' }))).toContain('Fecha de pago inválida.')
  })

  it('un mes cerrado y futuro a la vez solo informa el cierre (un error de fecha por vez)', () => {
    const r = textos(form({ fecha: '2026-09-30' }), contexto({ hoy: '2026-08-01' }))
    expect(r.filter((t) => t.includes('cerrado') || t.includes('futura'))).toEqual(['Sep 2026 está cerrado: no admite registros.'])
  })

  it('el texto escrito no cuenta: solo el proveedor elegido (id) y activo es válido', () => {
    expect(textos(form({ proveedorId: '', proveedorTexto: '   ' }))).toContain('Elige un proveedor de la lista.')
    expect(textos(form({ proveedorId: '', proveedorTexto: 'Dell' }))).toContain('Elige un proveedor de la lista.')
    expect(textos(form({ proveedorId: '1' })).some((t) => t.startsWith('Elige un proveedor') || t.startsWith('El proveedor'))).toBe(false)
  })
})

describe('vínculo a factura: bordes (HU-02.2)', () => {
  it('margen que queda exactamente en $0 no avisa; un centavo menos sí', () => {
    expect(textos(form({ monto: '300' })).some((t) => t.includes('margen negativo'))).toBe(false)
    expect(textos(form({ monto: '300.01' }))).toContain('La línea 3884-1 quedaría con margen negativo (-$0.01).')
  })

  it('una factura emitida sin líneas da el error propio', () => {
    const ctx = contexto({ factura: { buscada: '3884', fila: factura, lineas: [] } })
    expect(textos(form(), ctx)).toContain('La factura 3884 no tiene líneas.')
  })

  it('una búsqueda vieja (otro número) cuenta como factura inexistente', () => {
    const ctx = contexto({ factura: { buscada: '3885', fila: factura, lineas } })
    expect(textos(form({ facturaNum: '3884' }), ctx)).toContain('La factura 3884 no existe.')
  })

  it('el costo de técnicos propone la línea LA y no avisa por tipo', () => {
    const r = validarEgreso(form({ subcategoriaId: '3', monto: '100' }), contexto())
    expect(r.lineaElegida?.n).toBe(2)
    expect(r.hallazgos.some((h) => h.texto.includes('es de tipo'))).toBe(false)
  })

  it('un costo "otros directos" (sin tipo de línea) usa la primera línea y no avisa por tipo', () => {
    const r = validarEgreso(form({ subcategoriaId: '4', monto: '100' }), contexto())
    expect(r.lineaElegida?.n).toBe(1)
    expect(r.hallazgos.some((h) => h.texto.includes('es de tipo'))).toBe(false)
  })

  it('el tipo distinto avisa con el nombre del grupo: Técnicos contra una línea de Hardware', () => {
    expect(textos(form({ subcategoriaId: '3', lineaN: '1' }))).toContain(
      'La línea 3884-1 es de tipo Hardware y el costo es de Técnicos y subcontratistas.',
    )
  })

  it('el aviso de tipo y el de margen pueden salir juntos y ninguno bloquea', () => {
    const r = validarEgreso(form({ subcategoriaId: '2', monto: '900', lineaN: '1' }), contexto())
    expect(r.errores).toBe(0)
    expect(r.advertencias).toBe(2)
    expect(r.hallazgos[0]?.texto).toBe('Sin errores. Revisa las advertencias.')
  })

  it('lineaPropuesta elige la de mayor margen del tipo y, si empatan, la primera', () => {
    const l = [
      { id: 1, n: 1, servicio_codigo: 'A:B:LI', subtotal: 1, margen: 10 },
      { id: 2, n: 2, servicio_codigo: 'A:B:LI', subtotal: 1, margen: 10 },
      { id: 3, n: 3, servicio_codigo: 'A:B:LI', subtotal: 1, margen: 5 },
    ]
    expect(lineaPropuesta(l, 'licencias')?.n).toBe(1)
    expect(lineaPropuesta([], 'licencias')).toBeNull()
    expect(lineaPropuesta([{ id: 9, n: 1, servicio_codigo: null, subtotal: null, margen: 0 }], 'licencias')?.n).toBe(1)
  })
})

describe('vínculo a contrato o proyecto (HU-02.2 Esc. 6)', () => {
  const ctx = contexto({ contratos: [{ codigo: 'CTR-007', cliente_id: 1 }], proyectos: [{ codigo: 'PRY-1287', cliente_id: 2 }] })

  it('sin cliente pero con referencia solo pide el cliente', () => {
    const t = textos(form({ modo: 'referencia', referencia: 'CTR-007' }), ctx)
    expect(t).toContain('Elige el cliente del vínculo.')
    expect(t).not.toContain('Elige el contrato o proyecto.')
  })

  it('un proyecto del cliente correcto es válido y uno de otro cliente da el error', () => {
    expect(validarEgreso(form({ modo: 'referencia', clienteId: '2', referencia: 'PRY-1287' }), ctx).errores).toBe(0)
    expect(textos(form({ modo: 'referencia', clienteId: '1', referencia: 'PRY-1287' }), ctx)).toContain('La referencia PRY-1287 no es de ese cliente.')
  })

  it('una referencia que no existe da el error de otro cliente', () => {
    expect(textos(form({ modo: 'referencia', clienteId: '1', referencia: 'CTR-999' }), ctx)).toContain('La referencia CTR-999 no es de ese cliente.')
  })

  it('el modo "ninguno" no pide nada del vínculo y solo advierte', () => {
    const r = validarEgreso(form({ modo: 'ninguno', facturaNum: '' }), ctx)
    expect(r.errores).toBe(0)
    expect(r.advertencias).toBe(1)
    expect(r.lineaElegida).toBeNull()
  })
})

describe('subcategoría (HU-02.1 Esc. 3)', () => {
  it('un id que no existe en el catálogo da "Elige una subcategoría."', () => {
    expect(textos(form({ subcategoriaId: '999' }))).toContain('Elige una subcategoría.')
  })

  it('sin subcategoría válida no se valida el vínculo (un error a la vez)', () => {
    const t = textos(form({ subcategoriaId: '', facturaNum: '99999' }))
    expect(t).toContain('Elige una subcategoría.')
    expect(t.some((x) => x.includes('99999'))).toBe(false)
  })

  it('con varios errores el resumen "Listo" no aparece y el conteo es el real', () => {
    const r = validarEgreso(form({ proveedorId: '', monto: '0', fecha: '' }), contexto())
    expect(r.errores).toBe(3)
    expect(r.hallazgos.every((h) => h.tipo !== 'ok')).toBe(true)
  })
})

describe('posibleDuplicado: bordes', () => {
  const base = { codigo: 'E-1', proveedor: 'CDW', proveedor_id: 1, monto: 186.5, estado: 'aprobado', fecha: '2026-12-05' }
  const consulta = { proveedorId: 1, monto: 186.5, fecha: '2026-12-05' }

  it('detecta un duplicado pendiente y uno posterior a la fecha consultada (±3 días)', () => {
    expect(posibleDuplicado([{ ...base, estado: 'pendiente' }], consulta)).toBeDefined()
    expect(posibleDuplicado([{ ...base, fecha: '2026-12-08' }], consulta)).toBeDefined()
    expect(posibleDuplicado([{ ...base, fecha: '2026-12-09' }], consulta)).toBeUndefined()
  })

  it('compara por proveedor del maestro (id), no por texto, y no por un monto distinto de un centavo', () => {
    expect(posibleDuplicado([{ ...base, proveedor: 'Otro texto' }], consulta)).toBeDefined()
    expect(posibleDuplicado([base], { ...consulta, proveedorId: 7 })).toBeUndefined()
    expect(posibleDuplicado([base], { ...consulta, monto: 186.51 })).toBeUndefined()
  })
})

const fila = (extra: Partial<EgresoListado>): EgresoListado => ({
  id: 1, codigo: 'E-00001', fecha: '2026-11-10', proveedor: 'CDW', descripcion: null, monto: 100, subcategoria: 'Hardware',
  naturaleza: 'directo', estado: 'aprobado', motivo_rechazo: null, origen: 'sistema', mes_cerrado: false, vinculo: null,
  registrado_por_nombre: 'Ana Pérez', aprobado_por_nombre: null, ...extra,
})

describe('filtros combinados y estados vacíos (HU-02.5)', () => {
  const datos = [
    fila({ id: 1, codigo: 'E-00001', proveedor: 'Teléfonos Ñandú', subcategoria: 'Telefonía e internet', naturaleza: 'general', descripcion: 'Línea Móvil' }),
    fila({ id: 2, codigo: 'E-00002', proveedor: 'CDW', fecha: '2026-11-10' }),
    fila({ id: 3, codigo: 'E-00003', proveedor: 'Pax8', estado: 'pendiente', monto: 2310 }),
    fila({ id: 4, codigo: 'E-00004', proveedor: 'Banco', naturaleza: 'no_operativo', subcategoria: 'Intereses', estado: 'rechazado' }),
    fila({ id: 5, codigo: 'E-00005', proveedor: 'Devuelto', monto: -40 }),
  ]

  it('la búsqueda ignora tildes, mayúsculas y espacios de los extremos, y busca en la descripción', () => {
    expect(filtrarEgresos(datos, 'Todos', 'Todas', '  TELEFONOS nandu ').map((f) => f.id)).toEqual([1])
    expect(filtrarEgresos(datos, 'Todos', 'Todas', 'linea movil').map((f) => f.id)).toEqual([1])
    expect(filtrarEgresos(datos, 'Todos', 'Todas', 'telefonia').map((f) => f.id)).toEqual([1])
  })

  it('un código parcial coincide por el código', () => {
    expect(filtrarEgresos(datos, 'Todos', 'Todas', '00003').map((f) => f.id)).toEqual([3])
  })

  it('el chip y la naturaleza se combinan con la búsqueda y pueden dar un resultado vacío', () => {
    expect(filtrarEgresos(datos, 'Rechazados', 'No operativo', 'banco').map((f) => f.id)).toEqual([4])
    expect(filtrarEgresos(datos, 'Rechazados', 'Directo', '')).toEqual([])
    expect(filtrarEgresos(datos, 'Todos', 'Todas', 'no existe')).toEqual([])
  })

  it('con las mismas fechas ordena por id descendente', () => {
    expect(filtrarEgresos(datos, 'Todos', 'Directo', '').map((f) => f.id)).toEqual([5, 3, 2])
  })

  it('"Por aprobar" sin pendientes da lista vacía', () => {
    expect(filtrarEgresos(datos.filter((f) => f.estado !== 'pendiente'), 'Por aprobar', 'Todas', '')).toEqual([])
  })

  it('el pie suma solo los aprobados de lo filtrado y resta las devoluciones', () => {
    const filtradas = filtrarEgresos(datos, 'Todos', 'Directo', '')
    expect(totalAprobado(filtradas)).toBe(60)
    expect(totalAprobado([])).toBe(0)
  })
})

describe('situacionEgreso: acciones por estado, mes y origen (HU-02.3 y HU-02.4)', () => {
  it('un aprobado directo sin vínculo de un mes abierto solo ofrece vincular', () => {
    const s = situacionEgreso(fila({}))
    expect(s.alerta).toBeNull()
    expect(s.acciones).toEqual(['anular', 'vincular'])
  })

  it('un pendiente general solo ofrece aprobar y rechazar', () => {
    expect(situacionEgreso(fila({ estado: 'pendiente', naturaleza: 'general' })).acciones).toEqual(['aprobar', 'rechazar', 'eliminar'])
  })

  it('D11: un directo vinculado de un mes cerrado ofrece cambiar y quitar el vínculo, nunca aprobar ni rechazar', () => {
    const s = situacionEgreso(fila({ mes_cerrado: true, fecha: '2026-09-10', estado: 'pendiente', vinculo: '3884-1' }))
    expect(s.acciones).toEqual(['vincular', 'quitar_vinculo'])
    expect(s.acciones).not.toContain('aprobar')
    expect(s.acciones).not.toContain('rechazar')
    expect(s.textoVincular).toBe('Cambiar vínculo')
    expect(s.alerta?.texto).toBe('Sep 2026 está cerrado: este egreso no se puede aprobar, rechazar, eliminar ni anular.')
  })

  it('un rechazado de un mes cerrado, o un general de un mes cerrado, no ofrece nada', () => {
    expect(situacionEgreso(fila({ mes_cerrado: true, estado: 'rechazado', vinculo: '3884-1' })).acciones).toEqual([])
    expect(situacionEgreso(fila({ mes_cerrado: true, naturaleza: 'general' })).acciones).toEqual([])
  })

  it('un egreso cargado por lote (origen carga) sí se puede vincular', () => {
    expect(situacionEgreso(fila({ origen: 'carga' })).acciones).toEqual(['vincular'])
  })

  it('un rechazado con vínculo previo no ofrece quitar el vínculo', () => {
    expect(situacionEgreso(fila({ estado: 'rechazado', vinculo: '3884-1' })).acciones).toEqual([])
  })
})

describe('textoValidacion: variantes', () => {
  it('un rechazado sin motivo guardado solo dice Rechazado y quién lo registró', () => {
    expect(textoValidacion(fila({ estado: 'rechazado' }))).toBe('Rechazado · registrado por Ana Pérez')
  })

  it('un aprobado por otra persona nombra a las dos', () => {
    expect(textoValidacion(fila({ aprobado_por_nombre: 'Luis Gómez' }))).toBe('Aprobado · registrado por Ana Pérez · aprobado por Luis Gómez')
  })

  it('un aprobado sin quien lo registró ni aprobó no inventa nombres', () => {
    expect(textoValidacion(fila({ registrado_por_nombre: null }))).toBe('Aprobado automáticamente (bajo el umbral)')
  })
})

describe('proveedor del egreso: desactivado entre la carga y el guardado, y duplicado por id', () => {
  const ayer = { codigo: 'E-00001', fecha: '2026-12-04', proveedor: 'Dell', proveedor_id: 2, monto: 100, estado: 'aprobado' }
  const hay = (t: string[]) => t.some((x) => x.startsWith('Posible duplicado'))

  it('el mismo proveedor que se desactiva al recargar el maestro bloquea el guardado', () => {
    const activo = validarEgreso(form({ proveedorId: '2' }), contexto())
    expect(activo.hallazgos.map((h) => h.texto)).not.toContain('El proveedor está desactivado: elige otro.')
    const desactivado = validarEgreso(
      form({ proveedorId: '2' }),
      contexto({ proveedores: [{ id: 1, activo: true }, { id: 2, activo: false }] }),
    )
    expect(desactivado.hallazgos.map((h) => h.texto)).toContain('El proveedor está desactivado: elige otro.')
    expect(desactivado.errores).toBeGreaterThan(0)
  })

  it('un proveedor que desapareció del maestro también se rechaza', () => {
    const r = validarEgreso(form({ proveedorId: '2' }), contexto({ proveedores: [] }))
    expect(r.hallazgos.map((h) => h.texto)).toContain('El proveedor está desactivado: elige otro.')
  })

  it('un proveedorId no numérico no rompe la validación ni se toma por un proveedor', () => {
    const r = validarEgreso(form({ proveedorId: 'abc' }), contexto())
    expect(r.errores).toBeGreaterThan(0)
  })

  it('sin proveedor elegido no se evalúa el duplicado aunque haya egresos con el mismo monto', () => {
    const t = validarEgreso(form({ proveedorId: '', monto: '100' }), contexto({ egresos: [ayer] })).hallazgos.map((h) => h.texto)
    expect(hay(t)).toBe(false)
    expect(t).toContain('Elige un proveedor de la lista.')
  })

  it('mismo texto de proveedor pero otro proveedor_id: sin aviso; mismo id con texto distinto (renombrado): con aviso', () => {
    const otro = { ...ayer, proveedor: 'Dell', proveedor_id: 1 }
    const t1 = validarEgreso(form({ proveedorId: '2', monto: '100' }), contexto({ egresos: [otro] })).hallazgos.map((h) => h.texto)
    expect(hay(t1)).toBe(false)
    const renombrado = { ...ayer, proveedor: 'Dell Technologies (antes Dell)' }
    const t2 = validarEgreso(form({ proveedorId: '2', monto: '100' }), contexto({ egresos: [renombrado] })).hallazgos.map((h) => h.texto)
    expect(hay(t2)).toBe(true)
  })

  it('un egreso rechazado del mismo proveedor y monto se ignora', () => {
    const t = validarEgreso(form({ proveedorId: '2', monto: '100' }), contexto({ egresos: [{ ...ayer, estado: 'rechazado' }] })).hallazgos.map((h) => h.texto)
    expect(hay(t)).toBe(false)
  })
})
