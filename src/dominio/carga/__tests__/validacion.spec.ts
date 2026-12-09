import { describe, expect, it } from 'vitest'
import { seContabiliza, textoBotonContabilizar, validarCarga } from '../quickbooks/validacion'
import { TEXTO_NADA_QUE_CARGAR } from '../quickbooks/textos'
import type { BloqueCsv } from './fixtures'
import type { ContextoValidacion, DecisionesCarga, DocumentoImportado } from '../quickbooks/tipos'
import { CLIENTE_UNO, SERVICIO_HW, SIN_DECISIONES, contexto, documentosDe, existente } from './fixtures'

function validar(bloques: BloqueCsv[], ctx: Partial<ContextoValidacion> = {}, dec: Partial<DecisionesCarga> = {}, periodo?: string) {
  const { reporte, documentos } = documentosDe(bloques, periodo ? { periodo } : {})
  return validarCarga(documentos, contexto(ctx), { ...SIN_DECISIONES, ...dec }, reporte)
}

const FACTURA: BloqueCsv[] = [{ cliente: 'Cliente Uno SA', filas: [{ num: 9001, monto: '100.00' }] }]
const estados = (r: ReturnType<typeof validar>) => r.documentos.map((d) => d.estado)
const textos = (r: ReturnType<typeof validar>, i = 0) => r.documentos[i]!.hallazgos.map((h) => h.texto)

describe('validarCarga · documentos nuevos y errores', () => {
  it('Esc. 1/5: factura nueva con correspondencias automáticas', () => {
    const r = validar(FACTURA)
    expect(estados(r)).toEqual(['nuevo'])
    expect(r.documentos[0]).toMatchObject({ clienteId: 7, total: 100, lineas: [{ servicioCodigo: 'BI:OI:HW' }] })
    expect(r.resumen).toMatchObject({ nuevos: 1, contabilizables: 1, montoNeto: 100, hayAlgoQueContabilizar: true, mensajeSinNada: null })
  })

  it('Esc. 6: cliente sin correspondencia → error con pendiente', () => {
    const r = validar([{ cliente: 'Desconocido', filas: [{ num: 1, monto: '10.00' }] }])
    expect(estados(r)).toEqual(['error'])
    expect(textos(r).join()).toContain('no tiene correspondencia')
    expect(r.clientes[0]!.estado).toBe('pendiente')
  })

  it('al elegir el cliente (decisión) el documento pasa a nuevo', () => {
    const r = validar([{ cliente: 'Desconocido', filas: [{ num: 1, monto: '10.00' }] }], {}, { clientes: { Desconocido: 7 } })
    expect(estados(r)).toEqual(['nuevo'])
  })

  it('cliente inactivo es error', () => {
    const r = validar(FACTURA, { clientes: [{ ...CLIENTE_UNO, estado: 'inactivo' }] })
    expect(estados(r)).toEqual(['error'])
    expect(textos(r).join()).toContain('inactivo')
  })

  it('Esc. 7: servicio por alias (Fee, IN:NSu:LA) resuelve al código de SiFi', () => {
    const r = validar(
      [{ cliente: 'Cliente Uno SA', filas: [{ num: 1, producto: 'Fee', monto: '10.00' }, { num: 2, producto: 'IN:NSu:LA', monto: '20.00' }] }],
      {
        servicios: [SERVICIO_HW, { ...SERVICIO_HW, codigo: 'IN:NS:LA' }],
        aliasServicios: [{ alias: 'Fee', servicioCodigo: 'BI:OI:HW' }, { alias: 'IN:NSu:LA', servicioCodigo: 'IN:NS:LA' }],
      },
    )
    expect(estados(r)).toEqual(['nuevo', 'nuevo'])
    expect(r.documentos.map((d) => d.lineas[0]!.servicioCodigo)).toEqual(['BI:OI:HW', 'IN:NS:LA'])
  })

  it('Esc. 7: servicio libre sin correspondencia → error pidiendo elegir', () => {
    const r = validar([{ cliente: 'Cliente Uno SA', filas: [{ num: 1, producto: 'Algo raro', monto: '10.00' }] }])
    expect(estados(r)).toEqual(['error'])
    expect(textos(r).join()).toContain('falta elegir el servicio')
  })

  it('Esc. 8: servicio inexistente, inactivo o vacío', () => {
    const inexistente = validar([{ cliente: 'Cliente Uno SA', filas: [{ num: 1, producto: 'ZZ:ZZ:ZZ', monto: '10.00' }] }])
    expect(textos(inexistente).join()).toContain('no existe')
    const inactivo = validar(FACTURA, { servicios: [{ ...SERVICIO_HW, activo: false }] })
    expect(textos(inactivo).join()).toContain('inactivo')
    const vacio = validar([{ cliente: 'Cliente Uno SA', filas: [{ num: 1, producto: '', monto: '10.00' }] }])
    expect(textos(vacio).join()).toContain('falta el servicio')
  })

  it('Esc. 9: qty × precio ≠ monto → error', () => {
    const r = validar([{ cliente: 'Cliente Uno SA', filas: [{ num: 1, cantidad: '2', precio: '50.00', monto: '90.00' }] }])
    expect(estados(r)).toEqual(['error'])
    expect(textos(r).join()).toContain('no coincide')
  })

  it('Esc. 10: mismo número con otro cliente o fecha → error en ambos', () => {
    const r = validar(
      [
        { cliente: 'Cliente Uno SA', filas: [{ num: 9001, monto: '10.00' }] },
        { cliente: 'Cliente Uno SA', filas: [{ num: 9001, fecha: '12/03/2026', monto: '20.00' }] },
      ],
    )
    expect(estados(r)).toEqual(['error', 'error'])
    expect(textos(r, 1).join()).toContain('otro cliente u otra fecha')
  })

  it('el mismo número como factura y como nota de crédito en el archivo → error', () => {
    const r = validar([
      { cliente: 'Cliente Uno SA', filas: [{ num: 5, monto: '10.00' }, { tipo: 'Credit Memo', num: 5, cantidad: '-1', precio: '10', monto: '-10.00' }] },
    ])
    expect(estados(r)).toEqual(['error', 'error'])
    expect(textos(r).join()).toContain('factura y como nota de crédito')
  })

  it('el número ya existe en SiFi como el otro tipo → error', () => {
    const r = validar(FACTURA, { notasExistentes: [existente({ num: 9001, tipo: 'nota_credito' })] })
    expect(estados(r)).toEqual(['error'])
    expect(textos(r).join()).toContain('ya existe en SiFi como una nota de crédito')
  })

  it('fecha futura es error; fecha inválida es error', () => {
    const futura = validar([{ cliente: 'Cliente Uno SA', filas: [{ num: 1, fecha: '12/09/2026', monto: '10.00' }] }])
    expect(textos(futura).join()).toContain('futura')
    const invalida = validar([{ cliente: 'Cliente Uno SA', filas: [{ num: 1, fecha: '13/45/2026', monto: '10.00' }] }])
    expect(estados(invalida)).toEqual(['error'])
  })

  it('Esc. 11: factura nueva en un mes cerrado → error', () => {
    const r = validar(FACTURA, { periodos: [{ mes: '2026-12-01', estado: 'cerrado' }] })
    expect(estados(r)).toEqual(['error'])
    expect(textos(r).join()).toContain('cerrado')
  })

  it('Esc. 16: otro tipo de transacción → rechazado, no cuenta como contabilizable', () => {
    const r = validar([{ cliente: 'Cliente Uno SA', filas: [{ tipo: 'Payment', num: 7, monto: '10.00' }] }])
    expect(estados(r)).toEqual(['rechazado'])
    expect(r.resumen).toMatchObject({ rechazados: 1, contabilizables: 0 })
  })

  it('Esc. 15: nota de crédito nueva suma al monto de notas y resta al neto', () => {
    const r = validar([
      {
        cliente: 'Cliente Uno SA',
        filas: [
          { num: 9001, monto: '100.00' },
          { tipo: 'Credit Memo', num: 9003, cantidad: '-1', precio: '40.00', monto: '-40.00' },
        ],
      },
    ])
    expect(r.documentos[1]).toMatchObject({ tipo: 'nota_credito', estado: 'nuevo', total: 40 })
    expect(r.resumen).toMatchObject({ facturasContabilizables: 1, notasContabilizables: 1, montoFacturas: 100, montoNotas: 40, montoNeto: 60 })
  })
})

describe('validarCarga · documentos ya registrados', () => {
  const IGUAL = existente({ num: 9001 })

  it('Esc. 12: idéntico → sin_cambios y se omite', () => {
    const r = validar(FACTURA, { facturasExistentes: [IGUAL] })
    expect(estados(r)).toEqual(['sin_cambios'])
    expect(seContabiliza(r.documentos[0]!)).toBe(false)
  })

  it('descripción con espacios o CRLF distintos sigue siendo sin_cambios', () => {
    const r = validar(FACTURA, { facturasExistentes: [existente({ num: 9001, lineas: [{ servicio_codigo: 'BI:OI:HW', descripcion: ' Equipo\r\n ', cantidad: 1, precio: 100 }] })] })
    expect(estados(r)).toEqual(['sin_cambios'])
  })

  it('Esc. 13: con cambios, actualizable y sin confirmar no se contabiliza', () => {
    const r = validar(FACTURA, { facturasExistentes: [existente({ num: 9001, lineas: [{ servicio_codigo: 'BI:OI:HW', descripcion: 'Equipo', cantidad: 1, precio: 80 }], total: 80 })] })
    const d = r.documentos[0]!
    expect(d).toMatchObject({ estado: 'con_cambios', actualizable: true, confirmado: false, soloDescripcion: false })
    expect(d.diferencias.map((x) => x.tipo)).toEqual(['linea_cambiada', 'total'])
    expect(r.resumen).toMatchObject({ conCambios: 1, conCambiosSinConfirmar: 1, contabilizables: 0, hayAlgoQueContabilizar: false, mensajeSinNada: TEXTO_NADA_QUE_CARGAR })
  })

  it('confirmado con la casilla (decisión) entra a contabilizables', () => {
    const cambiada = existente({ num: 9001, fecha: '2026-12-01' })
    const r = validar(FACTURA, { facturasExistentes: [cambiada] }, { actualizar: new Set(['F:9001']) })
    expect(r.documentos[0]).toMatchObject({ estado: 'con_cambios', confirmado: true })
    expect(r.resumen).toMatchObject({ conCambiosConfirmados: 1, contabilizables: 1, hayAlgoQueContabilizar: true })
  })

  it('solo cambia la descripción → soloDescripcion', () => {
    const r = validar(FACTURA, { facturasExistentes: [existente({ num: 9001, lineas: [{ servicio_codigo: 'BI:OI:HW', descripcion: 'Otro texto', cantidad: 1, precio: 100 }] })] })
    expect(r.documentos[0]).toMatchObject({ estado: 'con_cambios', soloDescripcion: true })
  })

  it('Esc. 14: anulada con cambios queda bloqueada (error), no actualizable', () => {
    const r = validar(FACTURA, { facturasExistentes: [existente({ num: 9001, estado: 'anulada', fecha: '2026-12-01' })] })
    expect(r.documentos[0]).toMatchObject({ estado: 'error', actualizable: false })
    expect(textos(r).join()).toContain('anulada')
  })

  it('Esc. 14: con vínculos (egresos, tickets, excedentes) queda bloqueada', () => {
    const r = validar(FACTURA, { facturasExistentes: [existente({ num: 9001, fecha: '2026-12-01', vinculos: { egresos: 2, tickets: 1, excedentes: 0 } })] })
    expect(r.documentos[0]!.estado).toBe('error')
    expect(textos(r).join()).toContain('2 egresos, 1 tickets y 0 excedentes')
  })

  it('Esc. 14: mes de la fecha registrada (viejo) cerrado bloquea', () => {
    const r = validar(FACTURA, {
      facturasExistentes: [existente({ num: 9001, fecha: '2026-11-20' })],
      periodos: [{ mes: '2026-11-01', estado: 'cerrado' }, { mes: '2026-12-01', estado: 'abierto' }],
    })
    expect(r.documentos[0]!.estado).toBe('error')
    expect(textos(r).join()).toContain('mes de la fecha registrada')
  })

  it('Esc. 14: mes de la fecha nueva cerrado bloquea (el registrado está abierto)', () => {
    const r = validar(FACTURA, {
      facturasExistentes: [existente({ num: 9001, fecha: '2026-10-20' })],
      periodos: [{ mes: '2026-10-01', estado: 'abierto' }, { mes: '2026-12-01', estado: 'cerrado' }],
    })
    expect(r.documentos[0]!.estado).toBe('error')
    expect(textos(r).join()).toContain('mes de la fecha nueva')
  })

  it('un cambio dentro del mismo mes cerrado no duplica el motivo de la fecha nueva', () => {
    const r = validar(FACTURA, {
      facturasExistentes: [existente({ num: 9001, fecha: '2026-12-01' })],
      periodos: [{ mes: '2026-12-01', estado: 'cerrado' }],
    })
    expect(textos(r).filter((t) => t.includes('cerrado'))).toHaveLength(1)
  })

  it('una nota de crédito existente idéntica es sin_cambios', () => {
    const r = validar(
      [{ cliente: 'Cliente Uno SA', filas: [{ tipo: 'Credit Memo', num: 9003, cantidad: '-1', precio: '40.00', monto: '-40.00' }] }],
      { notasExistentes: [existente({ num: 9003, tipo: 'nota_credito', lineas: [{ servicio_codigo: 'BI:OI:HW', descripcion: 'Equipo', cantidad: 1, precio: 40 }] })] },
    )
    expect(estados(r)).toEqual(['sin_cambios'])
  })
})

describe('validarCarga · resumen y nada que contabilizar (Esc. 18/19)', () => {
  it('Esc. 19: todo idéntico o con error → nada que contabilizar con el mensaje', () => {
    const r = validar(FACTURA, { facturasExistentes: [existente({ num: 9001 })] })
    expect(r.resumen).toMatchObject({ hayAlgoQueContabilizar: false, mensajeSinNada: 'No hay nada nuevo que cargar', contabilizables: 0, sinCambios: 1 })
  })

  it('cuenta cada estado y construye el texto del botón', () => {
    const r = validar(
      [
        { cliente: 'Cliente Uno SA', filas: [{ num: 1, monto: '10.00' }, { num: 2, monto: '20.00' }, { num: 3, monto: '30.00' }, { tipo: 'Payment', num: 4, monto: '1.00' }] },
        { cliente: 'Desconocido', filas: [{ num: 5, monto: '5.00' }] },
      ],
      { facturasExistentes: [existente({ num: 2, total: 20, lineas: [{ servicio_codigo: 'BI:OI:HW', descripcion: 'Equipo', cantidad: 1, precio: 20 }] }), existente({ num: 3, fecha: '2026-12-01' })] },
    )
    expect(r.resumen).toMatchObject({ documentos: 5, nuevos: 1, sinCambios: 1, conCambios: 1, conCambiosSinConfirmar: 1, conError: 1, rechazados: 1, contabilizables: 1 })
    expect(textoBotonContabilizar(r.resumen)).toBe('Contabilizar 1 documentos (1 sin cambios, 1 sin confirmar, 2 rechazados)')
  })

  it('el texto del botón sin detalle', () => {
    expect(textoBotonContabilizar(validar(FACTURA).resumen)).toBe('Contabilizar 1 documentos')
  })
})

describe('validarCarga · faltantes y archivo ya cargado (Esc. 17/20)', () => {
  const imp = (num: number, fecha: string, extra: Partial<DocumentoImportado> = {}): DocumentoImportado => ({
    tipo: 'factura', num, fecha, clienteNombre: 'Cliente Uno SA', total: 100, loteCodigo: 'LT-0001', ...extra,
  })

  it('faltante dentro del rango que no viene en el archivo → aviso', () => {
    const r = validar(FACTURA, { importados: [imp(9500, '2026-12-05')] })
    expect(r.faltantes).toMatchObject({ calculado: true, documentos: [{ num: 9500 }] })
    expect(r.avisosArchivo.map((a) => a.tipo)).toEqual(['warn'])
    expect(r.avisosArchivo[0]!.texto).toContain('Factura 9500 (12/05/2026')
  })

  it('no son faltantes: fuera del rango, o los que sí vienen en el archivo (mismo tipo y número)', () => {
    const r = validar(FACTURA, { importados: [imp(9500, '2026-11-30'), imp(9501, '2026-12-09'), imp(9001, '2026-12-02')] })
    expect(r.faltantes.documentos).toEqual([])
    expect(r.avisosArchivo).toEqual([])
  })

  it('los extremos del rango se incluyen y una nota del mismo número sí falta (distinto tipo)', () => {
    const r = validar(FACTURA, { importados: [imp(1, '2026-12-01'), imp(2, '2026-12-08'), imp(9001, '2026-12-02', { tipo: 'nota_credito' })] })
    expect(r.faltantes.documentos.map((d) => d.num)).toEqual([1, 9001, 2])
  })

  it('«All Dates» o rango no interpretable: no se calcula y avisa con información', () => {
    const r = validar(FACTURA, { importados: [imp(9500, '2026-12-05')] }, {}, 'All Dates')
    expect(r.faltantes).toMatchObject({ calculado: false, rango: null, documentos: [] })
    expect(r.avisosArchivo[0]).toMatchObject({ tipo: 'info' })
    expect(r.avisosArchivo[0]!.texto).toContain('No se revisaron')
  })

  it('el aviso lista los primeros 10 y cuenta el resto', () => {
    const muchos = Array.from({ length: 12 }, (_, i) => imp(8000 + i, '2026-12-05'))
    const r = validar(FACTURA, { importados: muchos })
    expect(r.avisosArchivo[0]!.texto).toContain('Hay 12 documentos')
    expect(r.avisosArchivo[0]!.texto).toContain('y 2 más')
  })

  it('Esc. 17: archivo ya cargado avisa con los códigos de lote y no bloquea', () => {
    const r = validar(FACTURA, { lotesConHash: [{ codigo: 'LT-0007' }] })
    expect(r.avisosArchivo[0]).toMatchObject({ tipo: 'warn' })
    expect(r.avisosArchivo[0]!.texto).toContain('LT-0007')
    expect(r.resumen.hayAlgoQueContabilizar).toBe(true)
  })
})
