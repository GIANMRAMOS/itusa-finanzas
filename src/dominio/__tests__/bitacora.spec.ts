import { describe, expect, it } from 'vitest'
import {
  CAMPOS_TECNICOS,
  detalleBitacora,
  etiquetaCampo,
  filtrarBitacora,
  ordenarBitacora,
  usuarioBitacora,
  valorCampo,
  type EntradaBitacora,
} from '../bitacora'

function entrada(parcial: Partial<EntradaBitacora> = {}): EntradaBitacora {
  return {
    id: 1,
    ts: '2026-12-05T15:00:00Z',
    usuario_id: 'u-2',
    usuario_nombre: 'Aprobador',
    origen: 'app',
    accion: 'Emitir factura',
    registro_texto: 'Factura 3886',
    detalle: 'Brickell Dental Group · $1,000.00',
    datos: null,
    ...parcial,
  }
}

describe('valorCampo y etiquetaCampo', () => {
  it('formatea nulos, booleanos y texto', () => {
    expect(valorCampo(null)).toBe('—')
    expect(valorCampo(undefined)).toBe('—')
    expect(valorCampo(true)).toBe('sí')
    expect(valorCampo(false)).toBe('no')
    expect(valorCampo(152)).toBe('152')
  })

  it('usa el mapa de etiquetas o cambia el guion bajo por espacio', () => {
    expect(etiquetaCampo('horas_productivas')).toBe('horas productivas')
    expect(etiquetaCampo('algun_campo_nuevo')).toBe('algun campo nuevo')
  })
})

describe('detalleBitacora', () => {
  it('devuelve el motivo tal cual cuando hay detalle (CP-09.2.2)', () => {
    const e = entrada({ accion: 'Anular factura', detalle: 'Cliente pidió nota de crédito' })
    expect(detalleBitacora(e)).toBe('Cliente pidió nota de crédito')
  })

  it('un detalle vacío no se reemplaza por los datos', () => {
    expect(detalleBitacora(entrada({ detalle: '', datos: { fee: 1 } }))).toBe('')
  })

  it('Modificar muestra antes → después y oculta campos técnicos (CP-09.2.4)', () => {
    const e = entrada({
      accion: 'Modificar técnico',
      detalle: null,
      datos: { horas_productivas: { antes: null, despues: 152 }, actualizado_en: { antes: 'a', despues: 'b' } },
    })
    expect(detalleBitacora(e)).toBe('horas productivas: — → 152')
  })

  it('Cambiar parámetros usa el mismo formato de cambios', () => {
    const e = entrada({
      accion: 'Cambiar parámetros',
      detalle: null,
      datos: { alerta_dias: { antes: 30, despues: 45 } },
    })
    expect(detalleBitacora(e)).toBe('días de alerta: 30 → 45')
  })

  it('Crear muestra los valores no nulos sin id ni código (CP-09.2.4)', () => {
    const e = entrada({
      accion: 'Crear contrato',
      detalle: null,
      datos: { id: 9, codigo: 'CTR-005', fee: 1850, horas_incluidas: 10, fecha_fin: null, activo: true, bolsa: false },
    })
    expect(detalleBitacora(e)).toBe('fee: 1850 · horas incluidas: 10 · activo: sí · bolsa: no')
  })

  it('sin detalle ni datos, o solo con campos técnicos, devuelve —', () => {
    expect(detalleBitacora(entrada({ detalle: null, datos: null }))).toBe('—')
    const soloTecnicos = Object.fromEntries(CAMPOS_TECNICOS.map((c) => [c, 'x']))
    expect(detalleBitacora(entrada({ accion: 'Crear cliente', detalle: null, datos: soloTecnicos }))).toBe('—')
  })
})

describe('usuarioBitacora', () => {
  it('"Tú" cuando es la sesión', () => {
    expect(usuarioBitacora(entrada({ usuario_id: 'u-1' }), 'u-1')).toEqual({ texto: 'Tú', tono: 'ink' })
  })

  it('el nombre del perfil cuando es otro usuario', () => {
    expect(usuarioBitacora(entrada(), 'u-1')).toEqual({ texto: 'Aprobador', tono: 'mut' })
  })

  it('"Migración" cuando viene de la carga inicial', () => {
    const e = entrada({ origen: 'migracion', usuario_id: null, usuario_nombre: null })
    expect(usuarioBitacora(e, 'u-1')).toEqual({ texto: 'Migración', tono: 'mut' })
  })
})

describe('ordenarBitacora', () => {
  it('ordena por ts descendente y desempata por id descendente sin mutar la entrada', () => {
    const original = [
      entrada({ id: 1, ts: '2026-12-01T10:00:00Z' }),
      entrada({ id: 2, ts: '2026-12-03T10:00:00Z' }),
      entrada({ id: 3, ts: '2026-12-03T10:00:00Z' }),
    ]
    expect(ordenarBitacora(original).map((e) => e.id)).toEqual([3, 2, 1])
    expect(original.map((e) => e.id)).toEqual([1, 2, 3])
  })
})

describe('filtrarBitacora', () => {
  const propia = entrada({ id: 1, usuario_id: 'u-1', usuario_nombre: 'Analista' })
  const ajena = entrada({ id: 2, accion: 'Aprobar egreso', registro_texto: 'E-00012', detalle: null })
  const migrada = entrada({
    id: 3,
    origen: 'migracion',
    usuario_id: null,
    usuario_nombre: null,
    accion: 'Modificar técnico',
    registro_texto: 'Pedro Pérez',
    detalle: null,
    datos: { horas_productivas: { antes: null, despues: 152 } },
  })
  const filas = [propia, ajena, migrada]

  it('"Todos" y búsqueda vacía conservan todo en su orden', () => {
    expect(filtrarBitacora(filas, 'Todos', '', 'u-1').map((e) => e.id)).toEqual([1, 2, 3])
  })

  it('"Tú" deja solo lo de la sesión', () => {
    expect(filtrarBitacora(filas, 'Tú', '', 'u-1').map((e) => e.id)).toEqual([1])
  })

  it('"Otro usuario" incluye la migración', () => {
    expect(filtrarBitacora(filas, 'Otro usuario', '', 'u-1').map((e) => e.id)).toEqual([2, 3])
  })

  it('busca sin tildes en acción, registro y detalle derivado', () => {
    expect(filtrarBitacora(filas, 'Todos', 'tecnico', 'u-1').map((e) => e.id)).toEqual([3])
    expect(filtrarBitacora(filas, 'Todos', 'e-00012', 'u-1').map((e) => e.id)).toEqual([2])
    expect(filtrarBitacora(filas, 'Todos', 'horas productivas', 'u-1').map((e) => e.id)).toEqual([3])
  })

  it('combina chip y búsqueda; sin coincidencias devuelve vacío', () => {
    expect(filtrarBitacora(filas, 'Tú', 'tecnico', 'u-1')).toEqual([])
    expect(filtrarBitacora(filas, 'Todos', 'zzz', 'u-1')).toEqual([])
  })

  it('sin sesión, "Tú" no deja nada', () => {
    expect(filtrarBitacora(filas, 'Tú', '', null)).toEqual([])
  })
})
