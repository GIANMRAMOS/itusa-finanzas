import { describe, expect, it } from 'vitest'
import {
  alertaCerrado,
  avisoCierre,
  avisoReapertura,
  celdaConteo,
  claseConteo,
  destinoItem,
  estadoCierre,
  estadoReapertura,
  etiquetaMes,
  itemsCierre,
  kpisMes,
  largoTexto,
  pildorasMes,
  subtituloMeses,
  ymDe,
  type MesCierre,
} from '../cierre'

function mes(parcial: Partial<MesCierre> = {}): MesCierre {
  return {
    mes: '2026-10-01',
    estado: 'abierto',
    en_curso: false,
    cerrado_el: null,
    nota: null,
    ingresos: 10_000,
    utilidad_operativa: 2_500,
    borradores_n: 0,
    borradores_monto: 0,
    pendientes_n: 0,
    pendientes_monto: 0,
    anterior_abierto: false,
    primer_abierto: '2026-10-01',
    directos_sin_vinculo_n: 0,
    directos_sin_vinculo_monto: 0,
    horas_demanda_n: 0,
    horas_demanda_monto: 0,
    excedentes_n: 0,
    excedentes_monto: 0,
    posterior_cerrado: false,
    ...parcial,
  }
}

const OCTUBRE = mes()
const NOVIEMBRE = mes({
  mes: '2026-11-01',
  borradores_n: 1,
  borradores_monto: 150,
  pendientes_n: 3,
  pendientes_monto: 4_500,
  anterior_abierto: true,
  directos_sin_vinculo_n: 2,
  directos_sin_vinculo_monto: 800,
  horas_demanda_n: 1,
  horas_demanda_monto: 130,
  excedentes_n: 1,
  excedentes_monto: 245,
})
const SEPTIEMBRE = mes({
  mes: '2026-09-01',
  estado: 'cerrado',
  cerrado_el: '2026-10-31',
  nota: 'Migración QuickBooks',
})
const SIN_EN_CURSO = { enCursoBloquea: true }

describe('ymDe y etiquetaMes', () => {
  it('convierten la fecha del mes', () => {
    expect(ymDe('2026-10-01')).toBe('2026-10')
    expect(etiquetaMes('2026-10-01')).toBe('Oct 2026')
  })

  it('si el mes no es válido devuelve el texto recibido', () => {
    expect(etiquetaMes('2026-13-01')).toBe('2026-13-01')
  })
})

describe('largoTexto', () => {
  it('recorta espacios y cuenta caracteres con tildes y emojis como uno', () => {
    expect(largoTexto('  año ñandú  ')).toBe(9)
    expect(largoTexto('ab😀')).toBe(3)
    expect(largoTexto('          ')).toBe(0)
  })
})

describe('subtituloMeses (CP-07.1.1)', () => {
  it('lista los abiertos en orden cronológico', () => {
    const filas = [mes({ mes: '2026-12-01' }), mes({ mes: '2026-09-01', estado: 'cerrado' }), mes({ mes: '2026-11-01' }), OCTUBRE]
    expect(subtituloMeses(filas)).toBe('3 meses abiertos: Oct 2026, Nov 2026, Dic 2026')
  })

  it('con un solo mes abierto usa el singular', () => {
    expect(subtituloMeses([mes({ mes: '2026-12-01' })])).toBe('1 mes abierto: Dic 2026')
  })

  it('sin meses abiertos lo dice', () => {
    expect(subtituloMeses([SEPTIEMBRE])).toBe('Todos los meses están cerrados')
    expect(subtituloMeses([])).toBe('Todos los meses están cerrados')
  })
})

describe('celdaConteo y claseConteo', () => {
  it('un mes cerrado muestra raya y sin clase', () => {
    expect(celdaConteo(null)).toBe('—')
    expect(celdaConteo(0)).toBe('0')
    expect(celdaConteo(4)).toBe('4')
    expect(claseConteo('bloqueos', null)).toBe('')
  })

  it('bloqueos en rojo y observaciones en ámbar solo si hay', () => {
    expect(claseConteo('bloqueos', 2)).toBe('neg')
    expect(claseConteo('observaciones', 2)).toBe('warnt')
    expect(claseConteo('bloqueos', 0)).toBe('')
    expect(claseConteo('observaciones', 0)).toBe('')
  })
})

describe('itemsCierre (CP-07.1.2)', () => {
  it('devuelve los 6 ítems en el orden del prototipo', () => {
    expect(itemsCierre(NOVIEMBRE).map((i) => i.texto)).toEqual([
      'Facturas en borrador',
      'Egresos pendientes de aprobación',
      'Hay un mes anterior abierto: ciérralo primero',
      'Costos directos sin vínculo',
      'Horas a demanda sin facturar',
      'Contratos con horas excedentes sin facturar',
    ])
  })

  it('marca los bloqueos con rerr y las observaciones con rwarn', () => {
    const items = itemsCierre(NOVIEMBRE)
    expect(items[0]).toMatchObject({ clave: 'borradores', tipo: 'Bloqueo', etiqueta: 'Bloqueo', conteo: 1, monto: 150, claseFila: 'rerr' })
    expect(items[1]).toMatchObject({ conteo: 3, monto: 4_500, claseFila: 'rerr' })
    expect(items[2]).toMatchObject({ clave: 'mes-anterior', conteo: 1, monto: null, claseFila: 'rerr' })
    expect(items[3]).toMatchObject({ tipo: 'Observación', etiqueta: 'Observación', conteo: 2, monto: 800, claseFila: 'rwarn' })
    expect(items[5]).toMatchObject({ clave: 'excedentes', monto: 245, claseFila: 'rwarn' })
  })

  it('un ítem sin conteo queda "Al día" y sin clase', () => {
    for (const item of itemsCierre(OCTUBRE)) {
      expect(item.etiqueta).toBe('Al día')
      expect(item.claseFila).toBe('')
      expect(item.conteo).toBe(0)
    }
    expect(itemsCierre(OCTUBRE)[2]?.monto).toBeNull()
  })
})

describe('destinoItem (CP-07.1.3)', () => {
  it('lleva cada ítem a su pantalla', () => {
    expect(destinoItem('borradores', NOVIEMBRE)).toEqual({ name: 'facturacion', query: { chip: 'Borrador', anio: 'Todos' } })
    expect(destinoItem('pendientes', NOVIEMBRE)).toEqual({ name: 'egresos', query: { chip: 'Por aprobar' } })
    expect(destinoItem('mes-anterior', NOVIEMBRE)).toEqual({ name: 'cierre-mes', params: { ym: '2026-10' } })
    expect(destinoItem('directos-sin-vinculo', NOVIEMBRE)).toEqual({
      name: 'egresos',
      query: { chip: 'Directos sin vínculo en meses abiertos' },
    })
    expect(destinoItem('horas-demanda', NOVIEMBRE)).toEqual({ name: 'horas' })
    expect(destinoItem('excedentes', NOVIEMBRE)).toEqual({ name: 'horas' })
  })

  it('sin primer mes abierto el mes anterior vuelve a la lista', () => {
    expect(destinoItem('mes-anterior', mes({ primer_abierto: null }))).toEqual({ name: 'cierre' })
  })
})

describe('estadoCierre', () => {
  it('CP-07.2.1: mes limpio se cierra sin justificación', () => {
    const e = estadoCierre(OCTUBRE, '', SIN_EN_CURSO)
    expect(e).toMatchObject({
      bloqueos: 0,
      observaciones: 0,
      exigeJustificacion: false,
      etiquetaJustificacion: 'Justificación de observaciones',
      faltan: 0,
      mensajeFaltan: null,
      campoConError: false,
      alertaBloqueos: null,
      alertaEnCurso: null,
      puedeCerrar: true,
    })
  })

  const conObservaciones = mes({ directos_sin_vinculo_n: 2, horas_demanda_n: 1, excedentes_n: 1 })

  it('CP-07.2.2: con observaciones y justificación suficiente se cierra', () => {
    const e = estadoCierre(conObservaciones, 'Costos de Pax8 sin factura aún, se vinculan en Dic', SIN_EN_CURSO)
    expect(e.exigeJustificacion).toBe(true)
    expect(e.observaciones).toBe(4)
    expect(e.etiquetaJustificacion).toBe('Justificación de observaciones (mínimo 10 caracteres)')
    expect(e.puedeCerrar).toBe(true)
  })

  it('CP-07.2.3: justificación corta indica cuántos caracteres faltan', () => {
    const corta = estadoCierre(conObservaciones, 'ok', SIN_EN_CURSO)
    expect(corta).toMatchObject({ puedeCerrar: false, faltan: 8, mensajeFaltan: 'Faltan 8 caracteres', campoConError: true })
    const vacia = estadoCierre(conObservaciones, '', SIN_EN_CURSO)
    expect(vacia).toMatchObject({ puedeCerrar: false, mensajeFaltan: 'Faltan 10 caracteres', campoConError: false })
  })

  it('el límite es de 10 caracteres y los espacios se recortan', () => {
    expect(estadoCierre(conObservaciones, 'abcdefghij', SIN_EN_CURSO).puedeCerrar).toBe(true)
    expect(estadoCierre(conObservaciones, 'abcdefghi', SIN_EN_CURSO).mensajeFaltan).toBe('Faltan 1 caracteres')
    expect(estadoCierre(conObservaciones, '          ', SIN_EN_CURSO)).toMatchObject({
      mensajeFaltan: 'Faltan 10 caracteres',
      campoConError: false,
    })
  })

  it('sin observaciones la justificación no se exige', () => {
    expect(estadoCierre(OCTUBRE, 'ok', SIN_EN_CURSO)).toMatchObject({ exigeJustificacion: false, faltan: 0, puedeCerrar: true })
  })

  it('CP-07.2.4: un borrador bloquea aunque haya justificación', () => {
    const e = estadoCierre(mes({ borradores_n: 1, directos_sin_vinculo_n: 1 }), 'Justificación suficiente', SIN_EN_CURSO)
    expect(e.alertaBloqueos).toBe('No se puede cerrar: hay 1 bloqueos.')
    expect(e.puedeCerrar).toBe(false)
  })

  it('CP-07.2.5: el mes anterior abierto cuenta como bloqueo', () => {
    const e = estadoCierre(NOVIEMBRE, 'Justificación suficiente', SIN_EN_CURSO)
    expect(e.bloqueos).toBe(5)
    expect(e.alertaBloqueos).toBe('No se puede cerrar: hay 5 bloqueos.')
    expect(e.puedeCerrar).toBe(false)
    expect(estadoCierre(mes({ anterior_abierto: true }), '', SIN_EN_CURSO)).toMatchObject({ bloqueos: 1, puedeCerrar: false })
  })

  it('el mes en curso bloquea el cierre cuando enCursoBloquea es verdadero', () => {
    const enCurso = mes({ mes: '2026-12-01', en_curso: true })
    const e = estadoCierre(enCurso, '', SIN_EN_CURSO)
    expect(e.alertaEnCurso).toBe('El mes sigue en curso: se cierra cuando termine.')
    expect(e.puedeCerrar).toBe(false)
    expect(estadoCierre(enCurso, '', { enCursoBloquea: false })).toMatchObject({ alertaEnCurso: null, puedeCerrar: true })
  })

  it('un mes ya cerrado no se puede cerrar', () => {
    expect(estadoCierre(SEPTIEMBRE, '', SIN_EN_CURSO).puedeCerrar).toBe(false)
  })
})

describe('estadoReapertura', () => {
  const MOTIVO = 'Se corrige un costo mal clasificado'

  it('CP-07.3.1: el mes cerrado más reciente se reabre con motivo válido', () => {
    expect(estadoReapertura(SEPTIEMBRE, MOTIVO)).toEqual({ alertaPosterior: null, puedeReabrir: true })
  })

  it('CP-07.3.2: con un mes posterior cerrado no se puede reabrir', () => {
    const agosto = mes({ mes: '2026-08-01', estado: 'cerrado', posterior_cerrado: true })
    expect(estadoReapertura(agosto, MOTIVO)).toEqual({
      alertaPosterior: 'Hay meses posteriores cerrados: reabre primero el más reciente.',
      puedeReabrir: false,
    })
  })

  it('CP-07.3.3: un motivo corto no habilita el botón', () => {
    expect(estadoReapertura(SEPTIEMBRE, 'error').puedeReabrir).toBe(false)
    expect(estadoReapertura(SEPTIEMBRE, '   123456789   ').puedeReabrir).toBe(false)
    expect(estadoReapertura(SEPTIEMBRE, '1234567890').puedeReabrir).toBe(true)
  })

  it('un mes abierto no se reabre', () => {
    expect(estadoReapertura(OCTUBRE, MOTIVO).puedeReabrir).toBe(false)
  })
})

describe('alertaCerrado, avisos y píldoras', () => {
  it('alertaCerrado nombra el mes y la fecha de cierre', () => {
    expect(alertaCerrado(SEPTIEMBRE)).toBe('Sep 2026 está cerrado desde 2026-10-31.')
    expect(alertaCerrado(mes({ estado: 'cerrado' }))).toBe('Oct 2026 está cerrado.')
  })

  it('avisos de cierre y reapertura', () => {
    expect(avisoCierre(OCTUBRE)).toBe('Oct 2026 cerrado.')
    expect(avisoReapertura(SEPTIEMBRE)).toBe('Sep 2026 reabierto.')
  })

  it('píldoras según el estado y los bloqueos', () => {
    expect(pildorasMes(SEPTIEMBRE)).toEqual(['Cerrado'])
    expect(pildorasMes(OCTUBRE)).toEqual(['Abierto', 'Sin bloqueos'])
    expect(pildorasMes(NOVIEMBRE)).toEqual(['Abierto', 'Bloqueo'])
  })
})

describe('kpisMes', () => {
  it('un mes abierto muestra las cuatro tarjetas con sus notas', () => {
    expect(kpisMes(NOVIEMBRE)).toEqual([
      { etiqueta: 'ingresos', valor: 10_000 },
      { etiqueta: 'utilidad operativa', valor: 2_500, nota: 'margen 25.0%' },
      { etiqueta: 'bloqueos', valor: 5, nota: 'impiden cerrar' },
      { etiqueta: 'observaciones', valor: 4, nota: 'requieren justificación' },
    ])
  })

  it('sin bloqueos ni observaciones usa "ninguno" y "ninguna"', () => {
    const [, , bloqueos, observaciones] = kpisMes(OCTUBRE)
    expect(bloqueos).toEqual({ etiqueta: 'bloqueos', valor: 0, nota: 'ninguno' })
    expect(observaciones).toEqual({ etiqueta: 'observaciones', valor: 0, nota: 'ninguna' })
  })

  it('un mes cerrado muestra solo ingresos y utilidad, sin margen', () => {
    expect(kpisMes(SEPTIEMBRE)).toEqual([
      { etiqueta: 'ingresos', valor: 10_000 },
      { etiqueta: 'utilidad operativa', valor: 2_500 },
    ])
  })
})
