import { describe, expect, it } from 'vitest'
import {
  buscarProveedores,
  filtrarProveedores,
  formProveedorVacio,
  textoProveedor,
  validarProveedor,
  type ProveedorBuscable,
} from '../proveedor'
import { normalizarComoBd } from '../texto'

const proveedor = (id: number, nombre: string, activo = true): ProveedorBuscable => ({
  id,
  codigo: `PRV-${String(id).padStart(4, '0')}`,
  nombre,
  nombre_norm: normalizarComoBd(nombre),
  activo,
})

const PROVEEDORES = [
  proveedor(1, 'CDW Corporation'),
  proveedor(2, 'Amazon Business'),
  proveedor(3, 'Cdwise LLC'),
  proveedor(4, 'Línea Técnica'),
  proveedor(5, 'Old Vendor Inc', false),
]

const nombres = (r: ReturnType<typeof buscarProveedores<ProveedorBuscable>>): string[] =>
  r.estado === 'resultados' ? r.filas.map((f) => f.nombre) : []

describe('formProveedorVacio', () => {
  it('arranca activo y acepta un nombre sugerido', () => {
    expect(formProveedorVacio()).toEqual({ nombre: '', estado: 'activo' })
    expect(formProveedorVacio('CDW').nombre).toBe('CDW')
  })
})

describe('validarProveedor (CP-06.4.2 y CP-06.4.5)', () => {
  const MENSAJE_LARGO = 'El nombre debe tener entre 2 y 100 caracteres.'
  const textos = (nombre: string, idActual: number | null = null): string[] =>
    validarProveedor({ nombre }, PROVEEDORES, idActual).map((h) => h.texto)

  it('un nombre válido no tiene hallazgos', () => {
    expect(textos('Nuevo Proveedor')).toEqual([])
  })

  it('vacío, de 1 carácter o de más de 100 es un error', () => {
    expect(textos('')).toEqual([MENSAJE_LARGO])
    expect(textos('   ')).toEqual([MENSAJE_LARGO])
    expect(textos('A')).toEqual([MENSAJE_LARGO])
    expect(textos('x'.repeat(101))).toEqual([MENSAJE_LARGO])
  })

  it('2 y 100 caracteres son válidos', () => {
    expect(textos('HP')).toEqual([])
    expect(textos('x'.repeat(100))).toEqual([])
  })

  it('un nombre repetido (sin distinguir mayúsculas, tildes ni espacios) es un error', () => {
    expect(textos('cdw  corporation')).toEqual(['Ya existe un proveedor con ese nombre.'])
    expect(textos('LINEA TECNICA')).toEqual(['Ya existe un proveedor con ese nombre.'])
    expect(validarProveedor({ nombre: 'cdw corporation' }, PROVEEDORES, null)[0]?.tipo).toBe('err')
  })

  it('los signos cuentan: «CDW Corporation.» es otro nombre', () => {
    expect(textos('CDW Corporation.')).toEqual([])
  })

  it('al editar, el propio proveedor no cuenta como repetido', () => {
    expect(textos('CDW Corporation', 1)).toEqual([])
    expect(textos('CDW Corporation', 2)).toEqual(['Ya existe un proveedor con ese nombre.'])
  })
})

describe('textoProveedor', () => {
  it('une nombre y código', () => {
    expect(textoProveedor(PROVEEDORES[0]!)).toBe('CDW Corporation · PRV-0001')
  })
})

describe('buscarProveedores (Esc. 5 a 7 y 9)', () => {
  it('CP-06.4.7: «cdw» trae CDW Corporation y Cdwise LLC, en ese orden y sin Amazon', () => {
    expect(nombres(buscarProveedores(PROVEEDORES, 'cdw'))).toEqual(['CDW Corporation', 'Cdwise LLC'])
  })

  it('CP-06.4.8: encuentra por nombre, por guion y por código', () => {
    expect(nombres(buscarProveedores(PROVEEDORES, 'lin'))).toEqual(['Línea Técnica'])
    expect(nombres(buscarProveedores([...PROVEEDORES, proveedor(6, 'LT-Redes')], 'lt-'))).toEqual(['LT-Redes'])
    expect(nombres(buscarProveedores(PROVEEDORES, 'prv-0004'))).toEqual(['Línea Técnica'])
  })

  it('ignora mayúsculas, tildes y espacios repetidos', () => {
    expect(nombres(buscarProveedores(PROVEEDORES, '  LÍNEA   tecnica '))).toEqual(['Línea Técnica'])
  })

  it('CP-06.4.9: con menos de 3 caracteres devuelve «corto»', () => {
    expect(buscarProveedores(PROVEEDORES, 'cd')).toEqual({ estado: 'corto' })
    expect(buscarProveedores(PROVEEDORES, '')).toEqual({ estado: 'corto' })
    expect(buscarProveedores(PROVEEDORES, 'c d')).toEqual({ estado: 'corto' })
  })

  it('CP-06.4.10: sin coincidencias devuelve «sin_coincidencias»', () => {
    expect(buscarProveedores(PROVEEDORES, 'xyz')).toEqual({ estado: 'sin_coincidencias' })
  })

  it('CP-06.4.12: no trae los proveedores desactivados', () => {
    expect(buscarProveedores(PROVEEDORES, 'old')).toEqual({ estado: 'sin_coincidencias' })
    expect(buscarProveedores(PROVEEDORES, 'prv-0005')).toEqual({ estado: 'sin_coincidencias' })
  })

  it('los que empiezan por el texto van antes que los que solo lo contienen', () => {
    const filas = [proveedor(1, 'Llama Amazon'), proveedor(2, 'Zeta Amazon Sur'), proveedor(3, 'Amazon Business')]
    expect(nombres(buscarProveedores(filas, 'ama'))).toEqual(['Amazon Business', 'Llama Amazon', 'Zeta Amazon Sur'])
  })

  it('con 12 coincidencias devuelve 10 en orden alfabético', () => {
    const filas = Array.from({ length: 12 }, (_, i) => proveedor(i + 1, `Acme ${String.fromCharCode(76 - i)}`))
    const r = nombres(buscarProveedores(filas, 'acme'))
    expect(r).toHaveLength(10)
    expect(r).toEqual([...r].sort((a, b) => a.localeCompare(b, 'es')))
    expect(nombres(buscarProveedores(filas, 'acme', 3))).toHaveLength(3)
  })
})

describe('filtrarProveedores', () => {
  it('filtra por chip de estado', () => {
    expect(filtrarProveedores(PROVEEDORES, 'Todos', '')).toHaveLength(5)
    expect(filtrarProveedores(PROVEEDORES, 'Activos', '').map((p) => p.id)).toEqual([2, 1, 3, 4])
    expect(filtrarProveedores(PROVEEDORES, 'Inactivos', '').map((p) => p.id)).toEqual([5])
  })

  it('busca por nombre o código y ordena alfabéticamente', () => {
    expect(filtrarProveedores(PROVEEDORES, 'Todos', 'cdw').map((p) => p.nombre)).toEqual(['CDW Corporation', 'Cdwise LLC'])
    expect(filtrarProveedores(PROVEEDORES, 'Todos', 'prv-0002').map((p) => p.id)).toEqual([2])
  })

  it('no modifica la lista original', () => {
    const copia = [...PROVEEDORES]
    filtrarProveedores(PROVEEDORES, 'Todos', '')
    expect(PROVEEDORES).toEqual(copia)
  })
})

describe('validarProveedor: bordes de largo y de repetidos', () => {
  const MENSAJE_LARGO = 'El nombre debe tener entre 2 y 100 caracteres.'
  const textos = (nombre: string, idActual: number | null = null): string[] =>
    validarProveedor({ nombre }, PROVEEDORES, idActual).map((h) => h.texto)

  it('100 caracteres exactos con espacios alrededor valen (se recorta); 101 no', () => {
    expect(textos(`  ${'x'.repeat(100)}  `)).toEqual([])
    expect(textos(`${'x'.repeat(100)}y`)).toEqual([MENSAJE_LARGO])
  })

  it('1 carácter con espacios alrededor sigue siendo 1; 2 caracteres valen', () => {
    expect(textos('  A  ')).toEqual([MENSAJE_LARGO])
    expect(textos(' AB ')).toEqual([])
  })

  it('un nombre largo y además repetido solo informa el largo', () => {
    const existentes = [{ id: 1, nombre: 'x'.repeat(101) }]
    expect(validarProveedor({ nombre: 'x'.repeat(101) }, existentes, null).map((h) => h.texto)).toEqual([MENSAJE_LARGO])
  })

  it('un proveedor desactivado también cuenta como nombre repetido', () => {
    expect(textos('OLD  vendor INC')).toEqual(['Ya existe un proveedor con ese nombre.'])
  })

  it('la ñ y las tildes cuentan igual que en la base: «Nandu» repite a «Ñandú»', () => {
    const existentes = [{ id: 9, nombre: 'Ñandú' }]
    expect(validarProveedor({ nombre: 'NANDU' }, existentes, null)).toHaveLength(1)
    expect(validarProveedor({ nombre: 'Ñandú' }, existentes, 9)).toEqual([])
  })

  it('sin proveedores existentes no hay repetidos', () => {
    expect(validarProveedor({ nombre: 'CDW Corporation' }, [], null)).toEqual([])
  })
})

describe('buscarProveedores: bordes', () => {
  it('exactamente 3 caracteres busca; 2 caracteres más un espacio sigue siendo corto', () => {
    expect(nombres(buscarProveedores(PROVEEDORES, 'cdw'))).toHaveLength(2)
    expect(buscarProveedores(PROVEEDORES, 'cd ')).toEqual({ estado: 'corto' })
    expect(buscarProveedores(PROVEEDORES, '   cd   ')).toEqual({ estado: 'corto' })
  })

  it('«lt-» (3 caracteres con signo) busca; «lt» no', () => {
    const filas = [...PROVEEDORES, proveedor(6, 'LT-Redes'), proveedor(7, 'Altas LTD')]
    expect(nombres(buscarProveedores(filas, 'lt-'))).toEqual(['LT-Redes'])
    expect(buscarProveedores(filas, 'lt')).toEqual({ estado: 'corto' })
  })

  it('el texto con tildes encuentra el nombre sin tildes y al revés', () => {
    const filas = [proveedor(1, 'Corporación Técnica'), proveedor(2, 'Tecnica Norte')]
    expect(nombres(buscarProveedores(filas, 'técnica'))).toEqual(['Tecnica Norte', 'Corporación Técnica'])
    expect(nombres(buscarProveedores(filas, 'CORPORACIÓN'))).toEqual(['Corporación Técnica'])
  })

  it('la ñ se encuentra con n y con ñ', () => {
    const filas = [proveedor(1, 'Ñandú SA')]
    expect(nombres(buscarProveedores(filas, 'ñan'))).toEqual(['Ñandú SA'])
    expect(nombres(buscarProveedores(filas, 'nandu'))).toEqual(['Ñandú SA'])
  })

  it('con más de 10 coincidencias corta en 10 y los que empiezan por el texto van primero', () => {
    const empiezan = ['Acme Zulu', 'Acme Beta'].map((n, i) => proveedor(i + 1, n))
    const contienen = Array.from({ length: 11 }, (_, i) => proveedor(100 + i, `Casa Acme ${String.fromCharCode(65 + i)}`))
    const filas = [...contienen, ...empiezan]
    const r = nombres(buscarProveedores(filas, 'acme'))
    expect(r).toHaveLength(10)
    expect(r.slice(0, 2)).toEqual(['Acme Beta', 'Acme Zulu'])
    expect(r.slice(2)).toEqual(Array.from({ length: 8 }, (_, i) => `Casa Acme ${String.fromCharCode(65 + i)}`))
  })

  it('exactamente 10 y 11 coincidencias: 10 en ambos casos', () => {
    const hace = (n: number) => Array.from({ length: n }, (_, i) => proveedor(i + 1, `Acme ${i}`))
    expect(nombres(buscarProveedores(hace(10), 'acme'))).toHaveLength(10)
    expect(nombres(buscarProveedores(hace(11), 'acme'))).toHaveLength(10)
  })

  it('los inactivos no ocupan lugar entre los 10 devueltos', () => {
    const inactivos = Array.from({ length: 5 }, (_, i) => proveedor(i + 1, `Acme A${i}`, false))
    const activos = Array.from({ length: 10 }, (_, i) => proveedor(i + 20, `Acme Z${i}`))
    const r = nombres(buscarProveedores([...inactivos, ...activos], 'acme'))
    expect(r).toHaveLength(10)
    expect(r.every((n) => n.startsWith('Acme Z'))).toBe(true)
  })

  it('el código se busca como texto: en minúsculas, mayúsculas o solo los dígitos', () => {
    expect(nombres(buscarProveedores(PROVEEDORES, 'PRV-0004'))).toEqual(['Línea Técnica'])
    expect(nombres(buscarProveedores(PROVEEDORES, 'prv-0004'))).toEqual(['Línea Técnica'])
    expect(nombres(buscarProveedores(PROVEEDORES, '0004'))).toEqual(['Línea Técnica'])
    expect(buscarProveedores(PROVEEDORES, '04')).toEqual({ estado: 'corto' })
  })

  it('un código parcial como «prv» trae todos los activos con el código que empieza por él', () => {
    expect(nombres(buscarProveedores(PROVEEDORES, 'prv'))).toEqual(['Amazon Business', 'CDW Corporation', 'Cdwise LLC', 'Línea Técnica'])
  })

  it('si nombre_norm viene vacío se recalcula desde el nombre', () => {
    const filas = [{ ...proveedor(1, 'Línea Técnica'), nombre_norm: '' }]
    expect(nombres(buscarProveedores(filas, 'linea'))).toEqual(['Línea Técnica'])
  })

  it('no modifica la lista de entrada', () => {
    const copia = PROVEEDORES.map((p) => ({ ...p }))
    buscarProveedores(PROVEEDORES, 'cdw')
    expect(PROVEEDORES).toEqual(copia)
  })

  it('sin filas devuelve sin_coincidencias si el texto es largo y corto si no lo es', () => {
    expect(buscarProveedores([], 'cdw')).toEqual({ estado: 'sin_coincidencias' })
    expect(buscarProveedores([], 'cd')).toEqual({ estado: 'corto' })
  })
})

describe('filtrarProveedores: bordes', () => {
  it('la búsqueda ignora tildes y mayúsculas y combina con el chip', () => {
    expect(filtrarProveedores(PROVEEDORES, 'Activos', 'LINEA').map((p) => p.id)).toEqual([4])
    expect(filtrarProveedores(PROVEEDORES, 'Inactivos', 'linea')).toEqual([])
    expect(filtrarProveedores(PROVEEDORES, 'Todos', '   ')).toHaveLength(5)
  })
})
