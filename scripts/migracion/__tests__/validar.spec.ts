// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { serial, datosSinteticos } from './fixtures/datos-sinteticos.ts'
import { resolverLinea } from '../mapeos.ts'
import { PROVEEDOR_POR_DEFECTO } from '../validar.ts'
import { codigos, filaDe, validarDatos } from './apoyo/ayudas.ts'

describe('validarFuente · libro sintético', () => {
  it('no tiene errores cuando las decisiones D14 están completas y cuenta lo esperado', () => {
    const { resultado } = validarDatos(datosSinteticos())
    expect(codigos(resultado, 'error')).toEqual([])
    expect(resultado.conteos).toMatchObject({
      clientes: 6,
      clientesUnificados: 1,
      facturas: 8,
      lineas: 14,
      egresosFuente: 14,
      egresosExcluidosPorRango: 2,
      egresosMigrables: 12,
      egresosSinProveedor: 1,
      notApprovedEnRango: 2,
    })
  })

  it('sin archivo D14 bloquea con un error agregado', () => {
    const { resultado } = validarDatos(datosSinteticos(), null)
    expect(codigos(resultado, 'error')).toEqual(['E-D14-PENDIENTE'])
  })

  it('excluye por rango los egresos de 2024 y los informa (pregunta 1)', () => {
    const { resultado } = validarDatos(datosSinteticos())
    expect(resultado.casos.excluidosPorRango).toMatchObject({ n: 2, monto: 80, notApproved: 1, porMes: { '2024-11': 1, '2024-12': 1 } })
  })

  it('«José», «josé», «Itusa» y vacío cuentan como aprobados con su texto original (pregunta 2)', () => {
    const { resultado } = validarDatos(datosSinteticos())
    const valores = resultado.casos.aprobacion.porValorOriginal
    expect(valores['José']?.n).toBe(1)
    expect(valores['josé']?.n).toBe(1)
    expect(valores['Itusa']?.n).toBe(1)
    expect(valores['(vacío)']?.n).toBe(1)
    expect(valores['NOT approved']?.n).toBe(2)
    expect(resultado.casos.aprobacion.montoNotApproved).toBe(160)
  })

  it('una fila fuera de rango sin naturaleza se informa, no bloquea (pregunta 3)', () => {
    const { resultado } = validarDatos(datosSinteticos())
    expect(resultado.casos.sinNaturaleza).toMatchObject({ total: 1, fueraDeRango: 1, enRango: 0 })
  })

  it('un egreso en rango sin fecha ni monto y sin categoría es «no movimiento»; con fecha y monto es error (pregunta 3)', () => {
    const vacio = datosSinteticos()
    vacio['Costos']!.push(['', null, null, null, null, null, null, 'Gastos Inexistentes', 'Nada', 'Total', null, null, ...new Array(11).fill(null)])
    const a = validarDatos(vacio)
    expect(a.resultado.conteos['egresosNoMovimiento']).toBe(1)
    expect(codigos(a.resultado, 'error')).toEqual([])

    const real = datosSinteticos()
    const fila = filaDe(real, 'Costos', serial('2025-07-01'))
    fila[7] = null
    fila[8] = null
    fila[15] = null
    const b = validarDatos(real)
    expect(codigos(b.resultado, 'error')).toContain('E-EGR-SIN-NATURALEZA')
    expect(b.resultado.casos.sinNaturaleza.enRango).toBe(1)
  })

  it('un egreso con monto 0 o vacío es error', () => {
    const datos = datosSinteticos()
    filaDe(datos, 'Costos', serial('2025-07-01'))[11] = 0
    expect(codigos(validarDatos(datos).resultado, 'error')).toContain('E-EGR-MONTO')
  })

  it('subcategoría inexistente para su categoría es error', () => {
    const datos = datosSinteticos()
    filaDe(datos, 'Costos', serial('2025-07-01'))[8] = 'No existe'
    expect(codigos(validarDatos(datos).resultado, 'error')).toContain('E-EGR-SUBCATEGORIA-INEXISTENTE')
  })

  it('un monto negativo es válido (será devolución)', () => {
    const { resultado } = validarDatos(datosSinteticos())
    expect(codigos(resultado, 'error')).not.toContain('E-EGR-MONTO')
  })

  it('subcategorías con el mismo nombre en dos categorías se informan (pregunta 7)', () => {
    const { resultado } = validarDatos(datosSinteticos())
    expect(resultado.casos.subcategoriasRepetidas).toEqual([
      { subcategoria: 'Otros', categorias: ['Gastos de Proyectos', 'Gastos Administrativos', 'Gastos Financieros'] },
    ])
    expect(codigos(resultado, 'advertencia')).toContain('W-CAT-SUBCATEGORIA-REPETIDA')
  })

  it('directo sin grupo es error', () => {
    const datos = datosSinteticos()
    filaDe(datos, 'Categorias_Gasto', 'k1')[4] = null
    expect(codigos(validarDatos(datos).resultado, 'error')).toContain('E-CAT-DIRECTO-SIN-GRUPO')
  })

  it('proyecto con fin anterior al inicio genera advertencia (pregunta 8)', () => {
    const { resultado } = validarDatos(datosSinteticos())
    expect(resultado.casos.proyectos.finAnteriorAInicio).toBe(1)
    expect(codigos(resultado, 'advertencia')).toContain('W-PRY-FIN-ANTES-INICIO')
    expect(resultado.hallazgos.find((h) => h.codigo === 'W-PRY-FIN-ANTES-INICIO')!.mensaje).toContain('tal cual')
  })

  it('un proyecto con id PRY-0999 es error', () => {
    const datos = datosSinteticos()
    filaDe(datos, 'Proyectos', 'PRY-1002')[0] = 'PRY-0999'
    expect(codigos(validarDatos(datos).resultado, 'error')).toContain('E-PRY-ID')
  })

  it('un proyecto sin inicio toma el de su primera factura o egreso; sin ninguno es error', () => {
    const datos = datosSinteticos()
    filaDe(datos, 'Proyectos', 'PRY-1001')[3] = null
    const con = validarDatos(datos).resultado
    expect(con.casos.proyectos).toMatchObject({ sinInicio: 1, sinInicioConRespaldo: 1 })

    filaDe(datos, 'Proyectos', 'PRY-1001')[0] = 'PRY-1009'
    const sin = validarDatos(datos).resultado
    expect(codigos(sin, 'error')).toContain('E-PRY-SIN-INICIO')
  })

  it('dos clientes que chocan al normalizar se unifican en el que tiene facturas (D31)', () => {
    const { resultado } = validarDatos(datosSinteticos())
    expect(codigos(resultado, 'error')).toEqual([])
    expect(codigos(resultado, 'advertencia')).toContain('W-CLI-UNIFICADO')
    expect(resultado.casos.clientesUnificados).toEqual([{ conservado: 'EPSILON INDUSTRIAL', unificados: ['Épsilon Industrial'] }])
    expect(resultado.clientesResueltos).toHaveLength(5)
  })

  it('si ningún cliente repetido tiene facturas se conserva el de fila menor; si los dos tienen, el de más facturas (D31)', () => {
    const sinFacturas = datosSinteticos()
    sinFacturas['Clientes']!.push(['alfa  servicios sa', 'Nuevo'])
    const { resultado } = validarDatos(sinFacturas)
    expect(resultado.casos.clientesUnificados).toContainEqual({ conservado: 'Alfa Servicios SA', unificados: ['alfa  servicios sa'] })

    const ambos = datosSinteticos()
    ambos['Clientes']!.push(['alfa  servicios sa', 'Nuevo'])
    for (const f of ambos['Facturas']!.filter((x) => x[4] === 'Alfa Servicios SA' && x[0] === 1008)) f[4] = 'alfa  servicios sa'
    // 1008 usa la grafía nueva (1 factura) y 1001 y 1005 la original (2): gana la original por tener más facturas.
    expect(validarDatos(ambos).resultado.casos.clientesUnificados).toContainEqual({ conservado: 'Alfa Servicios SA', unificados: ['alfa  servicios sa'] })
  })

  it('lista clientes con nombres parecidos como advertencia', () => {
    const datos = datosSinteticos()
    datos['Clientes']!.push(['Alfa Servicio SA', 'Nuevo'])
    const { resultado } = validarDatos(datos)
    expect(resultado.clientesParecidos).toContainEqual(['Alfa Servicios SA', 'Alfa Servicio SA'])
  })
})

describe('validarFuente · facturas', () => {
  it('un N° de factura no entero es error', () => {
    const datos = datosSinteticos()
    filaDe(datos, 'Facturas', 1001, 1)[0] = 1001.5
    expect(codigos(validarDatos(datos).resultado, 'error')).toContain('E-FAC-NUM-INVALIDO')
  })

  it('una línea repetida es error', () => {
    const datos = datosSinteticos()
    filaDe(datos, 'Facturas', 1002, 2)[1] = 1
    expect(codigos(validarDatos(datos).resultado, 'error')).toContain('E-FAC-LINEA-REPETIDA')
  })

  it('cliente o fecha distintos dentro de una factura son error; el mismo número con otro cliente también', () => {
    const datos = datosSinteticos()
    filaDe(datos, 'Facturas', 1002, 2)[4] = 'Gamma Logística'
    filaDe(datos, 'Facturas', 1002, 1)[3] = serial('2025-02-11')
    const codigosError = codigos(validarDatos(datos).resultado, 'error')
    expect(codigosError).toContain('E-FAC-CLIENTE-DISTINTO')
    expect(codigosError).toContain('E-FAC-FECHA-DISTINTA')
  })

  it('cliente, servicio o referencia inexistentes son error', () => {
    const datos = datosSinteticos()
    filaDe(datos, 'Facturas', 1002, 1)[4] = 'Cliente fantasma'
    filaDe(datos, 'Facturas', 1002, 2)[6] = 'ZZ:ZZ:LA'
    filaDe(datos, 'Facturas', 1003, 1)[5] = 'PRY-1999'
    const c = codigos(validarDatos(datos).resultado, 'error')
    expect(c).toContain('E-FAC-CLIENTE-INEXISTENTE')
    expect(c).toContain('E-FAC-SERVICIO-INEXISTENTE')
    expect(c).toContain('E-FAC-REFERENCIA-INEXISTENTE')
  })

  it('un código de servicio con formato inválido es error de formato', () => {
    const datos = datosSinteticos()
    filaDe(datos, 'Facturas', 1002, 2)[6] = 'NC:NSu:LA'
    expect(codigos(validarDatos(datos).resultado, 'error')).toContain('E-FAC-SERVICIO-FORMATO')
  })

  it('una línea de servicio fuera del catálogo es error', () => {
    const datos = datosSinteticos()
    filaDe(datos, 'Servicios', 'AD:DH:LA')[0] = 'ZZ:DH:LA'
    expect(codigos(validarDatos(datos).resultado, 'error')).toContain('E-SRV-LINEA')
  })

  it('una referencia de otro cliente es error', () => {
    const datos = datosSinteticos()
    filaDe(datos, 'Facturas', 1003, 1)[5] = 'CTR-001'
    expect(codigos(validarDatos(datos).resultado, 'error')).toContain('E-FAC-REFERENCIA-OTRO-CLIENTE')
  })

  it('referencias distintas por línea: advertencia y gana la de mayor subtotal (pregunta 5)', () => {
    const { resultado } = validarDatos(datosSinteticos())
    const factura = resultado.facturas.find((g) => g.num === 1004)!
    expect(factura.referencia).toMatchObject({ tipo: 'proyecto', codigo: 'PRY-1002' })
    expect(factura.referenciasDistintas).toBe(2)
    expect(resultado.casos.referenciasMixtas).toMatchObject({ facturasConReferenciasDistintas: 2, lineasAfectadas: 5 })
    expect(codigos(resultado, 'advertencia')).toContain('W-FAC-REFERENCIAS-DISTINTAS')
    // 1004: la línea de 100 (PRY-1003) y la de 25 sin referencia pasan a PRY-1002 (proyecto +25, a demanda -25).
    // 1008: las dos líneas de 100 pasan a PRY-1004 (proyecto +100, recurrente -100).
    expect(resultado.casos.referenciasMixtas.diferenciaFacturadoPorSegmento).toEqual({ recurrente: -100, proyecto: 125, a_demanda: -25 })
  })

  it('con referencias de igual subtotal gana la de la línea de menor N° (D33)', () => {
    const { resultado } = validarDatos(datosSinteticos())
    expect(resultado.facturas.find((g) => g.num === 1008)!.referencia).toMatchObject({ tipo: 'proyecto', codigo: 'PRY-1004' })

    const datos = datosSinteticos()
    filaDe(datos, 'Facturas', 1008, 1)[1] = 3 // ahora la línea del contrato es la de menor N°
    expect(validarDatos(datos).resultado.facturas.find((g) => g.num === 1008)!.referencia).toMatchObject({ tipo: 'contrato', codigo: 'CTR-001' })
  })

  it('líneas con decimales que no cuadran se informan para cargarse como 1 × subtotal (pregunta 6)', () => {
    const { resultado } = validarDatos(datosSinteticos())
    expect(resultado.casos.lineasEsquema).toMatchObject({ conDecimales: 1, subtotalNoCuadra: 0, subtotalNegativo: 2, precioNegativo: 2, signoNormalizado: 1 })
    expect(codigos(resultado, 'advertencia')).toContain('W-FAC-DECIMALES')
    expect(codigos(resultado, 'error')).toEqual([])
  })

  it('una línea cuyo subtotal no es round(cantidad × precio, 2) también se informa (pregunta 6)', () => {
    const datos = datosSinteticos()
    filaDe(datos, 'Facturas', 1001, 1)[11] = 499.99
    const { resultado } = validarDatos(datos)
    expect(resultado.casos.lineasEsquema).toMatchObject({ conDecimales: 2, subtotalNoCuadra: 1 })
  })

  it('un descuento (precio negativo) se acepta con advertencia (D30)', () => {
    const datos = datosSinteticos()
    const linea = filaDe(datos, 'Facturas', 1002, 2)
    linea[10] = -5
    linea[11] = -5
    const { resultado } = validarDatos(datos)
    expect(codigos(resultado, 'error')).toEqual([])
    expect(codigos(resultado, 'advertencia')).toContain('W-FAC-PRECIO-NEGATIVO')
    expect(resultado.casos.lineasEsquema.subtotalNegativo).toBe(3)
  })

  it('una cantidad negativa con precio positivo se normaliza a cantidad positiva y precio negativo (D30)', () => {
    const { resultado } = validarDatos(datosSinteticos())
    expect(codigos(resultado, 'advertencia')).toContain('W-FAC-SIGNO-NORMALIZADO')
    expect(resolverLinea(-1, 25, -25)).toMatchObject({ cantidad: 1, precio: -25, subtotal: -25, signoNormalizado: true })
    expect(resolverLinea(-2, -10, 20)).toMatchObject({ cantidad: 2, precio: 10, subtotal: 20, signoNormalizado: true })
  })

  it('una factura con total negativo es error (D30)', () => {
    const datos = datosSinteticos()
    const linea = filaDe(datos, 'Facturas', 1002, 2)
    linea[10] = -500
    linea[11] = -500
    expect(codigos(validarDatos(datos).resultado, 'error')).toContain('E-FAC-TOTAL-NEGATIVO')
  })

  it('los servicios IN:NSu:LA e IN:NSu:LI se remapean a IN:NU:LA e IN:NU:LI con advertencia (D29)', () => {
    const { resultado } = validarDatos(datosSinteticos())
    expect(codigos(resultado, 'error')).toEqual([])
    expect(resultado.casos.serviciosRemapeados).toEqual([
      { original: 'IN:NSu:LA', nuevo: 'IN:NU:LA', lineas: 1 },
      { original: 'IN:NSu:LI', nuevo: 'IN:NU:LI', lineas: 1 },
    ])
    expect(codigos(resultado, 'advertencia')).toEqual(expect.arrayContaining(['W-SRV-REMAPEADO', 'W-FAC-SERVICIO-REMAPEADO']))
  })

  it('si el código nuevo de D29 ya existe en el Excel, es error', () => {
    const datos = datosSinteticos()
    datos['Servicios']!.push(['IN:NU:LA', 'Servicio repetido', 'Infra', 'Mes', 1])
    expect(codigos(validarDatos(datos).resultado, 'error')).toContain('E-SRV-DUPLICADO')
  })

  it('una cantidad 0 es error', () => {
    const datos = datosSinteticos()
    filaDe(datos, 'Facturas', 1002, 2)[9] = 0
    expect(codigos(validarDatos(datos).resultado, 'error')).toContain('E-FAC-CANTIDAD-NO-POSITIVA')
  })

  it('una factura anterior al rango es error', () => {
    const datos = datosSinteticos()
    filaDe(datos, 'Facturas', 1001, 1)[3] = serial('2024-12-31')
    expect(codigos(validarDatos(datos).resultado, 'error')).toContain('E-FAC-ANTES-DE-RANGO')
  })
})

describe('validarFuente · vínculos de egresos', () => {
  it('un ID de línea inexistente es error', () => {
    const datos = datosSinteticos()
    filaDe(datos, 'Costos', serial('2025-02-12'))[3] = '9999-1'
    expect(codigos(validarDatos(datos).resultado, 'error')).toContain('E-EGR-LINEA-INEXISTENTE')
  })

  it('referencia contradictoria con la línea es error; cliente distinto solo advierte', () => {
    const datos = datosSinteticos()
    const egreso = filaDe(datos, 'Costos', serial('2025-02-12'))
    egreso[1] = 'Delta Tech'
    const a = validarDatos(datos).resultado
    expect(codigos(a, 'error')).toEqual([])
    expect(codigos(a, 'advertencia')).toContain('W-EGR-CLIENTE-DISTINTO-DE-LINEA')

    filaDe(datos, 'Facturas', 1002, 1)[5] = 'CTR-002'
    egreso[2] = 'CTR-001'
    const b = validarDatos(datos).resultado
    expect(codigos(b, 'error')).toContain('E-EGR-VINCULO-CONTRADICTORIO')
  })

  it('una referencia de otro cliente en el egreso es error', () => {
    const datos = datosSinteticos()
    filaDe(datos, 'Costos', serial('2025-03-06'))[1] = 'Alfa Servicios SA'
    expect(codigos(validarDatos(datos).resultado, 'error')).toContain('E-EGR-REFERENCIA-OTRO-CLIENTE')
  })

  it('un egreso migrable sin proveedor es advertencia y se carga como «Sin proveedor» (D32)', () => {
    const { resultado } = validarDatos(datosSinteticos())
    expect(codigos(resultado, 'error')).toEqual([])
    expect(codigos(resultado, 'advertencia')).toContain('W-EGR-SIN-PROVEEDOR')
    expect(resultado.casos.egresosSinProveedor).toEqual({ n: 1, monto: 12.34 })
    expect(PROVEEDOR_POR_DEFECTO).toBe('Sin proveedor')
  })

  it('un egreso cuyo monto se redondea a 0 es error', () => {
    const datos = datosSinteticos()
    filaDe(datos, 'Costos', serial('2025-07-01'))[11] = 0.004
    expect(codigos(validarDatos(datos).resultado, 'error')).toContain('E-EGR-MONTO')
  })
})

describe('validarFuente · proveedores (HU-06.4)', () => {
  const COLUMNA_PROVEEDOR = 9

  it('informa cuántos proveedores se crearán, contando «Sin proveedor» y fusionando las grafías del mismo nombre', () => {
    const { resultado } = validarDatos(datosSinteticos())
    const resumen = resultado.hallazgos.find((h) => h.codigo === 'W-PRV-RESUMEN')!
    expect(resumen.severidad).toBe('advertencia')
    expect(resultado.proveedores).toHaveLength(11)
    expect(resultado.conteos.proveedores).toBe(11)
    expect(resumen.mensaje).toContain('11 proveedor(es)')
  })

  it('un nombre de más de 100 caracteres es advertencia, no error', () => {
    const datos = datosSinteticos()
    filaDe(datos, 'Costos', serial('2025-07-01'))[COLUMNA_PROVEEDOR] = 'P'.repeat(101)
    const { resultado } = validarDatos(datos)
    expect(codigos(resultado, 'advertencia')).toContain('W-PRV-LARGO')
    expect(codigos(resultado, 'error')).toEqual([])
  })

  it('«CDW, Inc» y «CDW Inc» no se fusionan pero se informan como parecidos', () => {
    const datos = datosSinteticos()
    filaDe(datos, 'Costos', serial('2025-07-01'))[COLUMNA_PROVEEDOR] = 'CDW, Inc'
    filaDe(datos, 'Costos', serial('2025-06-11'))[COLUMNA_PROVEEDOR] = 'CDW Inc'
    const { resultado } = validarDatos(datos)
    expect(codigos(resultado, 'advertencia')).toContain('W-PRV-PARECIDOS')
    expect(resultado.proveedoresParecidos.some(([a, b]) => [a, b].sort().join('|') === 'CDW Inc|CDW, Inc')).toBe(true)
  })
})

describe('validarFuente · muestreo', () => {
  it('es reproducible (semilla fija) y no repite elementos', () => {
    const a = validarDatos(datosSinteticos()).resultado.muestreo
    const b = validarDatos(datosSinteticos()).resultado.muestreo
    expect(a).toEqual(b)
    expect(new Set(a.facturas).size).toBe(a.facturas.length)
    expect(a.facturas).toHaveLength(8)
    expect(a.egresos).toHaveLength(10) // el muestreo toma como máximo 10
  })
})
