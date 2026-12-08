// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { mesesEntre, transformar } from '../transformar.ts'
import { OPCIONES_POR_DEFECTO, validarFuente } from '../validar.ts'
import { decidirEnBloque } from '../decisiones.ts'
import { normalizarBD } from '../normalizar.ts'
import { datosSinteticos, serial } from './fixtures/datos-sinteticos.ts'
import { destinoDe, filaDe, fuenteDe } from './apoyo/ayudas.ts'

describe('transformar · maestros', () => {
  it('unifica los clientes repetidos en el que tiene facturas y deja el otro nombre como alias (D31)', () => {
    const d = destinoDe(datosSinteticos())
    expect(d.clientes).toHaveLength(5)
    const epsilon = d.clientes.find((c) => c.nombre === 'EPSILON INDUSTRIAL')!
    expect(epsilon).toMatchObject({ alias: 'Épsilon Industrial', industria: 'Industria de prueba' })
    expect(d.clientes.filter((c) => c.alias !== null)).toHaveLength(1)
    expect(d.facturas.find((f) => f.num === 1007)!.cliente).toBe('EPSILON INDUSTRIAL')
  })

  it('carga IN:NSu:LA e IN:NSu:LI como servicios propios con la nota del código original (D29)', () => {
    const d = destinoDe(datosSinteticos())
    expect(d.servicios.map((s) => s.codigo)).toEqual(['MI:IM:LA', 'BI:AL:LI', 'NC:NC:HW', 'AD:DH:LA', 'IN:NU:LA', 'IN:NU:LI'])
    expect(d.servicios.find((s) => s.codigo === 'IN:NU:LA')).toMatchObject({ nombre: 'Infraestructura NSu mano de obra', notas: 'Código en QuickBooks: IN:NSu:LA' })
    expect(d.servicios.find((s) => s.codigo === 'IN:NU:LI')!.notas).toBe('Código en QuickBooks: IN:NSu:LI')
    expect(d.facturas.find((f) => f.num === 1007)!.lineas.map((l) => l.servicio)).toEqual(['IN:NU:LA', 'IN:NU:LI', 'MI:IM:LA'])
  })

  it('renombra solo las subcategorías repetidas en otra categoría', () => {
    const d = destinoDe(datosSinteticos())
    expect(d.categorias.map((c) => c.subcategoria)).toEqual([
      'Compras hardware',
      'Licencias software',
      'Otros (Gastos de Proyectos)',
      'Otros (Gastos Administrativos)',
      'Otros (Gastos Financieros)',
      'Sueldos',
    ])
  })

  it('mapea técnicos y cargas, y deja las horas ≤ 0 como nulas', () => {
    const d = destinoDe(datosSinteticos())
    expect(d.tecnicos[0]).toMatchObject({ nombre: 'Técnico Uno', tipo: 'planilla', pago: 2000, cargasPct: 25, otros: 100, horasProductivas: 160 })
    expect(d.tecnicos[1]).toMatchObject({ tipo: 'subcontratado', horasProductivas: null })
  })

  it('carga los proyectos con las fechas tal cual, aunque el fin sea anterior al inicio (D34)', () => {
    const d = destinoDe(datosSinteticos())
    expect(d.proyectos.find((p) => p.id === 3)).toMatchObject({ inicio: '2025-05-15', fin: '2025-05-10' })
    expect(d.proyectos.map((p) => p.id)).toEqual([1, 2, 3, 4])
  })

  it('un proyecto sin inicio toma la fecha de su primera factura', () => {
    const datos = datosSinteticos()
    filaDe(datos, 'Proyectos', 'PRY-1001')[3] = null
    expect(destinoDe(datos).proyectos.find((p) => p.id === 1)!.inicio).toBe('2025-03-05')
  })
})

describe('transformar · facturas', () => {
  it('elige la referencia de la factura: mayor subtotal y, si empatan, la línea de menor N° (D33)', () => {
    const d = destinoDe(datosSinteticos())
    expect(d.facturas.find((f) => f.num === 1004)).toMatchObject({ proyectoId: 2, contratoId: null })
    expect(d.facturas.find((f) => f.num === 1008)).toMatchObject({ proyectoId: 4, contratoId: null })
    expect(d.facturas.find((f) => f.num === 1001)).toMatchObject({ contratoId: 1, proyectoId: null })
    expect(d.facturas.find((f) => f.num === 1002)).toMatchObject({ contratoId: null, proyectoId: null })
  })

  it('carga los descuentos con cantidad positiva y precio negativo, y normaliza la cantidad negativa (D30)', () => {
    const lineas = destinoDe(datosSinteticos()).facturas.find((f) => f.num === 1007)!.lineas
    expect(lineas.map((l) => [l.cantidad, l.precio])).toEqual([[2, 50], [1, -25], [1, -20]])
  })

  it('una línea con decimales se carga como 1 × subtotal y deja [QB: …] en la descripción', () => {
    const linea = destinoDe(datosSinteticos()).facturas.find((f) => f.num === 1005)!.lineas[0]!
    expect(linea).toMatchObject({ cantidad: 1, precio: 100, descripcion: 'Servicio de prueba 1005-1 [QB: 3 × 33.3333]' })
  })

  it('el total de lo cargado cuadra con el subtotal del Excel al centavo', () => {
    const d = destinoDe(datosSinteticos())
    const total = d.facturas.flatMap((f) => f.lineas).reduce((s, l) => s + Math.round(l.cantidad * l.precio * 100), 0)
    expect(total / 100).toBe(2240)
  })

  it('desde y hasta salen de las fechas de servicio de las líneas y se dejan en orden', () => {
    const datos = datosSinteticos()
    const l1 = filaDe(datos, 'Facturas', 1002, 1)
    const l2 = filaDe(datos, 'Facturas', 1002, 2)
    l1[20] = serial('2025-02-01')
    l1[21] = serial('2025-02-28')
    l2[20] = serial('2025-02-05')
    l2[21] = serial('2025-03-05')
    expect(destinoDe(datos).facturas.find((f) => f.num === 1002)).toMatchObject({ desde: '2025-02-01', hasta: '2025-03-05' })
    l1[20] = serial('2025-03-20') // inicio posterior a todos los fines: se ordena con el mínimo y el máximo
    l2[20] = serial('2025-03-20')
    expect(destinoDe(datos).facturas.find((f) => f.num === 1002)).toMatchObject({ desde: '2025-02-28', hasta: '2025-03-20' })
  })
})

describe('transformar · proveedores (HU-06.4)', () => {
  it('«Proveedor Uno» y «proveedor  uno» dan un solo proveedor, con la grafía del primero en el orden de carga', () => {
    const { proveedores, egresos } = destinoDe(datosSinteticos())
    const uno = proveedores.filter((p) => p.nombre.toLowerCase().replace(/\s+/g, ' ') === 'proveedor uno')
    expect(uno).toEqual([{ nombre: 'Proveedor Uno', activo: true }])
    expect(egresos.filter((e) => e.proveedor.toLowerCase().replace(/\s+/g, ' ') === 'proveedor uno').map((e) => e.proveedor)).toEqual(['Proveedor Uno', 'proveedor  uno'])
  })

  it('«Sin proveedor» (D32) se crea desactivado y los demás activos', () => {
    const { proveedores } = destinoDe(datosSinteticos())
    expect(proveedores.find((p) => p.nombre === 'Sin proveedor')).toEqual({ nombre: 'Sin proveedor', activo: false })
    expect(proveedores.filter((p) => !p.activo)).toHaveLength(1)
  })

  it('crea uno por cada nombre normalizado distinto de los egresos migrados y los ordena por nombre normalizado', () => {
    const { proveedores, egresos } = destinoDe(datosSinteticos())
    expect(proveedores).toHaveLength(new Set(egresos.map((e) => normalizarBD(e.proveedor))).size)
    const normas = proveedores.map((p) => normalizarBD(p.nombre))
    expect(normas).toEqual([...normas].sort())
    expect(destinoDe(datosSinteticos()).proveedores).toEqual(proveedores)
  })
})

describe('transformar · egresos', () => {
  it('ordena por fecha y fila, y marca devolución, sin proveedor y redondeo por fila', () => {
    const { egresos } = destinoDe(datosSinteticos())
    expect(egresos).toHaveLength(12)
    expect(egresos.map((e) => e.pos)).toEqual(egresos.map((_, i) => i + 1))
    expect([...egresos].map((e) => e.fecha)).toEqual([...egresos].map((e) => e.fecha).sort())
    expect(egresos.find((e) => e.proveedor === 'Banco')).toMatchObject({ monto: -15, devolucion: true })
    expect(egresos.find((e) => e.proveedor === 'Sin proveedor')).toMatchObject({ monto: 12.34, devolucion: false })
    expect(egresos.find((e) => e.proveedor === 'Redondeo')!.monto).toBe(10.01)
  })

  it('no migra los egresos de 2024', () => {
    expect(destinoDe(datosSinteticos()).egresos.some((e) => e.fecha < '2025-01-01')).toBe(false)
  })

  it('vincula a la línea de factura (sin cliente propio) o al cliente con su contrato o proyecto', () => {
    const { egresos } = destinoDe(datosSinteticos())
    expect(egresos.find((e) => e.proveedor === 'Proveedor infraestructura')).toMatchObject({ facturaNum: 1007, facturaLinea: 1, cliente: null, contratoId: null, proyectoId: null })
    expect(egresos.find((e) => e.proveedor === 'Proveedor licencias')).toMatchObject({ cliente: 'Gamma Logística', proyectoId: 1, facturaNum: null })
    expect(egresos.find((e) => e.proveedor === 'proveedor  uno')).toMatchObject({ cliente: 'Beta Comercial', contratoId: 2 })
  })

  it('un egreso con referencia y sin cliente toma el cliente de la referencia', () => {
    const datos = datosSinteticos()
    filaDe(datos, 'Costos', serial('2025-03-06'))[1] = null
    expect(destinoDe(datos).egresos.find((e) => e.proveedor === 'Proveedor licencias')!.cliente).toBe('Gamma Logística')
  })

  it('aplica las decisiones D14: rechazados con motivo, aprobados sin él, y deja el texto original de aprobación', () => {
    const rechazado = destinoDe(datosSinteticos(), 'rechazado')
    const pendientes = rechazado.egresos.filter((e) => e.qboAprobacion === 'NOT approved')
    expect(pendientes).toHaveLength(2)
    expect(pendientes.every((e) => e.estado === 'rechazado' && e.motivoRechazo !== null)).toBe(true)
    expect(rechazado.decisionesD14.map((x) => x.pos)).toEqual(pendientes.map((e) => e.pos))
    const aprobado = destinoDe(datosSinteticos(), 'aprobado')
    expect(aprobado.egresos.every((e) => e.estado === 'aprobado' && e.motivoRechazo === null)).toBe(true)
    expect(aprobado.egresos.map((e) => e.qboAprobacion)).toEqual(expect.arrayContaining(['José', 'josé', 'Itusa', 'Approved', null]))
  })

  it('congela naturaleza y grupo solo en los meses que se cierran; octubre de 2026 queda abierto', () => {
    const { egresos } = destinoDe(datosSinteticos())
    const septiembre = egresos.find((e) => e.fecha === '2026-09-30')!
    expect(septiembre).toMatchObject({ naturalezaCierre: 'general', grupoCierre: null })
    expect(egresos.find((e) => e.fecha === '2025-03-06')).toMatchObject({ naturalezaCierre: 'directo', grupoCierre: 'licencias' })
    const octubre = egresos.find((e) => e.fecha === '2026-10-05')!
    expect(octubre).toMatchObject({ naturalezaCierre: null, grupoCierre: null })
  })
})

describe('transformar · cierre y controles', () => {
  it('cierra de enero de 2025 a septiembre de 2026 (21 meses)', () => {
    const d = destinoDe(datosSinteticos())
    expect(d.mesesACerrar).toHaveLength(21)
    expect(d.mesesACerrar[0]).toBe('2025-01-01')
    expect(d.mesesACerrar[20]).toBe('2026-09-01')
    expect(mesesEntre('2025-11', '2026-02')).toEqual(['2025-11-01', '2025-12-01', '2026-01-01', '2026-02-01'])
  })

  it('trae todos los controles bloqueantes que sabe calcular la base', () => {
    const claves = new Set(destinoDe(datosSinteticos()).controles.filter((c) => c.bloqueante).map((c) => c.clave))
    for (const clave of [
      'facturas_n', 'lineas_n', 'facturado_total', 'facturado_2025', 'facturado_2026', 'egresos_n', 'egresos_monto', 'egresos_aprobado_monto',
      'not_approved_n', 'not_approved_rechazado_n', 'not_approved_rechazado_monto', 'egresos_pendientes_historicos', 'egresos_cierre_nulo',
      'meses_cerrados', 'clientes_n', 'contratos_n', 'proyectos_n', 'servicios_n', 'categorias_n', 'tecnicos_n',
    ]) {
      expect(claves.has(clave), clave).toBe(true)
    }
  })

  it('se niega a transformar si la validación tiene errores', () => {
    const datos = datosSinteticos()
    filaDe(datos, 'Facturas', 1002, 1)[4] = 'Cliente fantasma'
    const fuente = fuenteDe(datos)
    const previa = validarFuente(fuente, { ...OPCIONES_POR_DEFECTO, decisionesD14: null })
    const decisiones = decidirEnBloque(previa.notApprovedEnRango, 'aprobado')
    const validacion = validarFuente(fuente, { ...OPCIONES_POR_DEFECTO, decisionesD14: decisiones })
    expect(() =>
      transformar({ fuente, validacion, decisiones, opciones: { rangoDesde: '2025-01-01', cerrarHasta: '2026-09' }, nombreArchivo: 'x.xlsx', sha256: 'a' }),
    ).toThrow(/error/)
  })
})
