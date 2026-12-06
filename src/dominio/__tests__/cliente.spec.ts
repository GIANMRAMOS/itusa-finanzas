/** Cubre CP-05.1.1 a CP-05.1.4, CP-05.2.1, CP-05.2.3 y HU-05.2 esc. 3 (dominio de clientes). */
import { describe, expect, it } from 'vitest'
import {
  detectarDuplicados,
  filtrarClientes,
  formClienteVacio,
  parecidosDe,
  parsearAlias,
  textoUnificacion,
  validarCliente,
  type ClienteExistente,
  type FormCliente,
} from '../cliente'
import { conResumen, puedeGuardar } from '../validacion'

const existentes: ClienteExistente[] = [
  { id: 1, nombre: 'Reardon Yacht', unificado_en: null },
  { id: 2, nombre: 'Reardon Yatch', unificado_en: null },
  { id: 3, nombre: 'SBK LEGAL', unificado_en: null },
  { id: 4, nombre: 'Wynwood Design Co', unificado_en: null },
  { id: 5, nombre: 'Café Vista Antiguo', unificado_en: 4 },
]

const form = (cambios: Partial<FormCliente>): FormCliente => ({ ...formClienteVacio(), ...cambios })

describe('validarCliente', () => {
  it('un nombre nuevo y distinto no genera hallazgos (CP-05.1.1)', () => {
    const h = validarCliente(form({ nombre: 'Little Havana Bakery', correo: 'ana@littlehavana.com' }), existentes)
    expect(h).toEqual([])
    expect(conResumen(h)).toEqual([{ tipo: 'ok', texto: 'Listo para guardar.' }])
  })

  it('"S.B.K. Legal" es duplicado de "SBK LEGAL": error que bloquea (CP-05.1.2)', () => {
    const h = validarCliente(form({ nombre: 'S.B.K. Legal' }), existentes)
    expect(h).toEqual([{ tipo: 'err', texto: 'Ya existe «SBK LEGAL» (sin distinguir mayúsculas, espacios ni tildes).' }])
    expect(puedeGuardar(h, true)).toBe(false)
  })

  it('mayúsculas, espacios y tildes no distinguen: "sbk   legal" y "Café Vista Antiguo"', () => {
    expect(validarCliente(form({ nombre: '  sbk   legal ' }), existentes)[0]?.tipo).toBe('err')
    // Un unificado también cuenta como duplicado exacto.
    const h = validarCliente(form({ nombre: 'CAFE vista antiguo' }), existentes)
    expect(h[0]).toEqual({ tipo: 'err', texto: 'Ya existe «Café Vista Antiguo» (sin distinguir mayúsculas, espacios ni tildes).' })
  })

  it('al editar, el propio cliente no cuenta como duplicado', () => {
    expect(validarCliente(form({ nombre: 'sbk legal' }), existentes, 3)).toEqual([])
  })

  it('"Reardon Yacht Club" y correo sin punto: advertencia + error, no se puede guardar (CP-05.1.3)', () => {
    const h = validarCliente(form({ nombre: 'Reardon Yacht Club', correo: 'mark@reardonyacht' }), existentes)
    expect(h).toContainEqual({ tipo: 'warn', texto: 'Se parece a «Reardon Yacht». ¿Es el mismo cliente?' })
    expect(h).toContainEqual({ tipo: 'err', texto: 'El correo «mark@reardonyacht» no es válido.' })
    expect(puedeGuardar(h, true)).toBe(false)
  })

  it('un parecido solo es advertencia: exige confirmar para guardar', () => {
    const h = validarCliente(form({ nombre: 'Reardon Yacht Club' }), existentes)
    expect(h.every((x) => x.tipo === 'warn')).toBe(true)
    expect(conResumen(h)[0]).toEqual({ tipo: 'ok', texto: 'Sin errores. Revisa las advertencias.' })
    expect(puedeGuardar(h, false)).toBe(false)
    expect(puedeGuardar(h, true)).toBe(true)
  })

  it('un nombre de menos de 3 letras es error (CP-05.1.4); los números no cuentan como letras', () => {
    expect(validarCliente(form({ nombre: 'AB' }), existentes)).toContainEqual({
      tipo: 'err',
      texto: 'El nombre debe tener al menos 3 letras.',
    })
    expect(validarCliente(form({ nombre: '12345' }), existentes)[0]?.texto).toBe('El nombre debe tener al menos 3 letras.')
  })

  it('un correo vacío es válido; uno bien formado también', () => {
    expect(validarCliente(form({ nombre: 'Zeta Corp', correo: '' }), existentes)).toEqual([])
    expect(validarCliente(form({ nombre: 'Zeta Corp', correo: 'a@b.co' }), existentes)).toEqual([])
  })

  it('con duplicado exacto no se agregan además los "Se parece a"', () => {
    const h = validarCliente(form({ nombre: 'Reardon Yacht' }), existentes)
    expect(h).toHaveLength(1)
    expect(h[0]?.tipo).toBe('err')
  })
})

describe('parecidosDe', () => {
  it('"Reardon Yatch" se parece a "Reardon Yacht" (lev 1)', () => {
    expect(parecidosDe('Reardon Yatch', existentes, 2).map((c) => c.id)).toEqual([1])
  })

  it('excluye al propio cliente y a los unificados', () => {
    const lista = [...existentes, { id: 6, nombre: 'Reardon Yacht Old', unificado_en: 1 }]
    const ids = parecidosDe('Reardon Yacht Club', lista).map((c) => c.id)
    expect(ids).not.toContain(6)
    expect(parecidosDe('Reardon Yacht', lista, 1).map((c) => c.id)).not.toContain(1)
  })

  it('devuelve máximo 4 y nada si el nombre recortado tiene menos de 3 caracteres', () => {
    const muchos = Array.from({ length: 8 }, (_, i) => ({ id: 100 + i, nombre: `Acme Holdings ${i}`, unificado_en: null }))
    expect(parecidosDe('Acme Holdings', muchos)).toHaveLength(4)
    expect(parecidosDe(' ab ', existentes)).toEqual([])
  })
})

describe('detectarDuplicados (CP-05.2.1)', () => {
  it('encuentra el par Reardon y excluye unificados', () => {
    const { pares, porId } = detectarDuplicados(existentes)
    expect(pares.map(([a, b]) => [a.nombre, b.nombre])).toEqual([['Reardon Yacht', 'Reardon Yatch']])
    expect(porId.get(1)?.map((c) => c.id)).toEqual([2])
    expect(porId.get(2)?.map((c) => c.id)).toEqual([1])
    expect(porId.has(5)).toBe(false)
  })

  it('"SBK LEGAL" y "SBK Legal" forman par', () => {
    const { pares } = detectarDuplicados([
      { id: 1, nombre: 'SBK LEGAL', unificado_en: null },
      { id: 2, nombre: 'SBK Legal', unificado_en: null },
    ])
    expect(pares).toHaveLength(1)
  })

  it('un cliente unificado deja de formar pares (HU-05.2 esc. 3)', () => {
    const { pares } = detectarDuplicados([
      { id: 1, nombre: 'Reardon Yacht', unificado_en: null },
      { id: 2, nombre: 'Reardon Yatch', unificado_en: 1 },
    ])
    expect(pares).toEqual([])
  })
})

describe('parsearAlias', () => {
  it('separa por coma, recorta y descarta vacíos', () => {
    expect(parsearAlias('a, b ,, c')).toEqual(['a', 'b', 'c'])
    expect(parsearAlias('   ')).toEqual([])
  })
})

describe('filtrarClientes', () => {
  const filas = [
    { id: 1, nombre: 'Reardon Yacht', tipo: 'recurrente', estado: 'activo', unificado_en: null, alias: ['Reardon Yatch'] },
    { id: 2, nombre: 'Reardon Yatch', tipo: null, estado: 'inactivo', unificado_en: 1, alias: [] },
    { id: 3, nombre: 'Álamo Tech', tipo: 'nuevo', estado: 'inactivo', unificado_en: null, alias: [] },
    { id: 4, nombre: 'Beta', tipo: null, estado: 'activo', unificado_en: null, alias: [] },
  ]
  const porId = new Map<number, unknown[]>([[1, [{}]]])
  const ids = (chip: string, q = '') => filtrarClientes(filas, chip, q, porId).map((c) => c.id)

  it('chips: Todos, Activos, Inactivos, Posibles duplicados, Sin tipo', () => {
    expect(ids('Todos')).toEqual([3, 4, 1, 2])
    expect(ids('Activos')).toEqual([4, 1])
    expect(ids('Inactivos').sort()).toEqual([2, 3])
    expect(ids('Posibles duplicados')).toEqual([1])
    expect(ids('Sin tipo').sort()).toEqual([2, 4])
  })

  it('la búsqueda encuentra por alias y sin tildes ni mayúsculas (CP-05.2.3)', () => {
    expect(ids('Todos', 'YATCH')).toEqual([1, 2])
    expect(ids('Todos', 'alamo')).toEqual([3])
    expect(ids('Todos', 'zzz')).toEqual([])
  })
})

describe('textoUnificacion', () => {
  it('coincide con el detalle de la bitácora', () => {
    expect(textoUnificacion('Reardon Yatch', 3, 1200)).toBe(
      '3 facturas y $1,200.00 pasan al destino; «Reardon Yatch» queda como alias',
    )
  })
})
