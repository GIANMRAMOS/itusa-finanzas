import { describe, expect, it } from 'vitest'
import { ROLES, ROLES_SIN_CONSULTA, type Rol } from '../roles'
import { MATRIZ_PERMISOS, type Accion } from '../permisos'
// Se leen como texto: las migraciones 013, 014, 015 y 017 (fuente de la verdad de los permisos reales) y el humo de roles.
import sql013 from '../../../supabase/migrations/20261211120000_limpieza_alcance.sql?raw'
import sql014 from '../../../supabase/migrations/20261212120000_correcciones_qa.sql?raw'
import sql015 from '../../../supabase/migrations/20261212180000_cobro_facturas.sql?raw'
import sql017 from '../../../supabase/migrations/20261215120000_vinculo_lineas_factura.sql?raw'
import humoRoles from '../../../supabase/tests/humo_roles_013.sql?raw'

/*
 * Compara la matriz del front (MATRIZ_PERMISOS) con los roles que exige el SQL de la 013 y la 014 en cada RPC y política.
 * La matriz del front solo decide qué mostrar; si deriva del SQL, la interfaz ofrece botones que la base rechaza
 * (o esconde acciones que sí podría hacer). Si cambias una regla en la base, esta prueba obliga a cambiar permisos.ts.
 */

/** Acción de la matriz -> funciones públicas que la ejercitan (el SQL manda). */
const ACCION_A_RPC: Partial<Record<Accion, string[]>> = {
  'egreso.registrar': ['registrar_egreso'],
  'egreso.vincular': ['vincular_egreso'],
  'carga.contabilizar': ['contabilizar_lote_facturas'],
  'lote.revertir': ['revertir_lote'],
  'egreso.aprobar': ['aprobar_egreso', 'rechazar_egreso'],
  'egreso.eliminar': ['eliminar_egreso'],
  'egreso.anular': ['anular_egreso'],
  'mes.cerrar': ['cerrar_mes'],
  'mes.reabrir': ['reabrir_mes'],
  'maestros.editar': ['guardar_cliente'],
  'factura.cobro': ['marcar_facturas_cobradas', 'quitar_cobro_facturas'],
  'factura.asignar': ['asignar_lineas_factura', 'quitar_lineas_factura'],
}

/** Funciones públicas con regla de rol que no tienen una acción propia (se cubren por política o por regla especial). */
const RPC_ESPECIALES = ['eliminar_maestro']

/** Acciones de solo lectura: no hay RPC que las proteja, las limita la visibilidad de vistas y rutas. */
const SOLO_LECTURA: Accion[] = ['consultar', 'reportes.ver', 'reportes.descargar', 'reportes.financieros', 'bitacora.ver']

const ROLES_VIEJOS = ['analista', 'aprobador', 'cierre', 'maestros']

/** Roles que aparecen entre comillas (simples o dobles, por el SQL dinámico) en un fragmento de SQL. */
function rolesEn(texto: string): Rol[] {
  const encontrados = [...texto.matchAll(/'{1,2}([a-z]+)'{1,2}/g)].map((m) => m[1] ?? '')
  return [...new Set(encontrados.filter((r): r is Rol => (ROLES as readonly string[]).includes(r)))].sort()
}

function ordenados(roles: readonly Rol[]): Rol[] {
  return [...roles].sort()
}

/** Cuerpo de cada `create [or replace] function public.X` (hasta la siguiente sentencia create). */
function funcionesPublicas(texto: string): Map<string, string> {
  const mapa = new Map<string, string>()
  const inicios = [...texto.matchAll(/^create (?:or replace )?function (public|interno)\.(\w+)/gm)]
  inicios.forEach((m, i) => {
    if (m[1] !== 'public') return
    const fin = inicios[i + 1]?.index ?? texto.length
    mapa.set(m[2] ?? '', texto.slice(m.index, fin))
  })
  return mapa
}

/** Primera guarda `if not ... then` del cuerpo: es la comprobación de rol (va antes de cualquier trabajo). */
function guardaDeRol(cuerpo: string): string | null {
  const m = cuerpo.match(/if not\b[\s\S]*?\bthen\b/)
  return m && /tiene_(algun_)?rol\(/.test(m[0]) ? m[0] : null
}

/** La última definición gana: lo que la 014 recrea (registrar_egreso, contabilizar_lote_facturas) reemplaza a la 013. */
const FUNCIONES = new Map<string, string>([...funcionesPublicas(sql013), ...funcionesPublicas(sql014), ...funcionesPublicas(sql015), ...funcionesPublicas(sql017)])
const CON_GUARDA = new Map<string, string>(
  [...FUNCIONES].flatMap(([nombre, cuerpo]) => {
    const guarda = guardaDeRol(cuerpo)
    return guarda ? [[nombre, guarda] as [string, string]] : []
  }),
)

describe('el lector del SQL funciona (si no encuentra nada, las demás pruebas serían vacías)', () => {
  it('encuentra las RPC de la 013 y su guarda de rol', () => {
    for (const nombre of [...Object.values(ACCION_A_RPC).flat(), ...RPC_ESPECIALES]) {
      expect(FUNCIONES.has(nombre as string), `la 013 define public.${nombre}`).toBe(true)
      expect(CON_GUARDA.has(nombre as string), `public.${nombre} tiene guarda de rol`).toBe(true)
    }
  })
})

describe('matriz del front vs RPC de la 013', () => {
  const CASOS = (Object.entries(ACCION_A_RPC) as [Accion, string[]][]).flatMap(([accion, rpcs]) =>
    rpcs.map((rpc) => ({ accion, rpc })),
  )

  it.each(CASOS)('$accion = roles que exige public.$rpc', ({ accion, rpc }) => {
    expect(rolesEn(CON_GUARDA.get(rpc) ?? '')).toEqual(ordenados(MATRIZ_PERMISOS[accion]))
  })

  it('eliminar_maestro: admin siempre; operaciones solo con contratos y proyectos (maestros.eliminar vs referencias.editar)', () => {
    const guarda = CON_GUARDA.get('eliminar_maestro') ?? ''
    expect(guarda).toMatch(/tiene_rol\('admin'\)\s*or \(coalesce\(p_tipo in \('contrato', 'proyecto'\), false\) and interno\.tiene_rol\('operaciones'\)\)/)
    expect(ordenados(MATRIZ_PERMISOS['maestros.eliminar'])).toEqual(['admin'])
    expect(ordenados(MATRIZ_PERMISOS['referencias.editar'])).toEqual(['admin', 'operaciones'])
  })

  it('toda función pública de la 013 con regla de rol está mapeada a una acción (una RPC nueva sin cobertura falla aquí)', () => {
    const cubiertas = new Set([...Object.values(ACCION_A_RPC).flat(), ...RPC_ESPECIALES])
    const sinCubrir = [...CON_GUARDA.keys()].filter((nombre) => !cubiertas.has(nombre))
    expect(sinCubrir).toEqual([])
  })

  it('toda acción de escritura de la matriz tiene SQL que la respalde (RPC, política o excepción declarada)', () => {
    const conRpc = new Set(Object.keys(ACCION_A_RPC))
    // Respaldadas por política RLS (se comprueban abajo) o sin SQL propio en la 013.
    const porPolitica: Accion[] = ['maestros.editar', 'maestros.eliminar', 'referencias.editar', 'personal.editar']
    // usuarios.administrar: la 013 no define RPC ni política de usuarios; se gestiona fuera de este SQL.
    const sinSql013: Accion[] = ['usuarios.administrar']
    const huerfanas = (Object.keys(MATRIZ_PERMISOS) as Accion[]).filter(
      (a) => !SOLO_LECTURA.includes(a) && !conRpc.has(a) && !porPolitica.includes(a) && !sinSql013.includes(a),
    )
    expect(huerfanas).toEqual([])
  })

  it('ningún rol retirado (analista, aprobador, cierre, maestros) aparece en una guarda de la 013', () => {
    for (const [nombre, guarda] of CON_GUARDA) {
      for (const viejo of ROLES_VIEJOS) {
        expect(guarda, `public.${nombre}`).not.toContain(`'${viejo}'`)
      }
    }
  })

  it('todos los roles de las guardas son roles vigentes de roles.ts', () => {
    for (const [nombre, guarda] of CON_GUARDA) {
      const literales = [...guarda.matchAll(/tiene_rol\('(\w+)'\)|'(\w+)'/g)].map((m) => m[1] ?? m[2] ?? '')
      const roles = literales.filter((l) => ['admin', 'finanzas', 'operaciones', 'gerencia', 'consulta', ...ROLES_VIEJOS].includes(l))
      for (const r of roles) expect((ROLES as readonly string[]).includes(r), `public.${nombre}: ${r}`).toBe(true)
    }
  })
})

describe('las RPC recreadas en la 014 conservan la guarda de la 013', () => {
  const RECREADAS = ['registrar_egreso', 'contabilizar_lote_facturas']
  const en013 = funcionesPublicas(sql013)
  const en014 = funcionesPublicas(sql014)

  it.each(RECREADAS)('public.%s está en la 014 y su guarda de rol es la misma que la de la 013', (nombre) => {
    expect(en014.has(nombre), `la 014 define public.${nombre}`).toBe(true)
    expect(guardaDeRol(en014.get(nombre) ?? '')).toBe(guardaDeRol(en013.get(nombre) ?? ''))
  })

  it('las funciones públicas de la 014 con guarda de rol son solo las recreadas', () => {
    const conGuarda = [...en014].filter(([, cuerpo]) => guardaDeRol(cuerpo) !== null).map(([nombre]) => nombre)
    expect(conGuarda.sort()).toEqual([...RECREADAS].sort())
  })
})

describe('la 015 solo agrega las dos RPC de cobro y no cambia guardas de RPC anteriores', () => {
  const en013 = funcionesPublicas(sql013)
  const en014 = funcionesPublicas(sql014)
  const en015 = funcionesPublicas(sql015)

  it('las funciones públicas de la 015 son exactamente las dos de cobro, ambas con guarda de rol', () => {
    expect([...en015.keys()].sort()).toEqual(['marcar_facturas_cobradas', 'quitar_cobro_facturas'])
    for (const [nombre, cuerpo] of en015) expect(guardaDeRol(cuerpo), `public.${nombre}`).not.toBeNull()
  })

  it('la 015 no redefine ninguna función pública de la 013 ni de la 014', () => {
    for (const nombre of en015.keys()) {
      expect(en013.has(nombre) || en014.has(nombre), `public.${nombre} ya existía`).toBe(false)
    }
  })
})

describe('la 017 agrega las dos RPC de líneas y recrea la carga sin cambiar sus guardas', () => {
  const en013 = funcionesPublicas(sql013)
  const en014 = funcionesPublicas(sql014)
  const en017 = funcionesPublicas(sql017)

  it('las funciones públicas de la 017 son las dos nuevas y las dos recreadas de la carga, todas con guarda de rol', () => {
    expect([...en017.keys()].sort()).toEqual(['asignar_lineas_factura', 'contabilizar_lote_facturas', 'quitar_lineas_factura', 'revertir_lote'])
    for (const [nombre, cuerpo] of en017) expect(guardaDeRol(cuerpo), `public.${nombre}`).not.toBeNull()
  })

  it.each(['contabilizar_lote_facturas', 'revertir_lote'])('public.%s conserva la guarda de rol de la 013/014', (nombre) => {
    expect(guardaDeRol(en017.get(nombre) ?? '')).toBe(guardaDeRol(en014.get(nombre) ?? en013.get(nombre) ?? ''))
  })

  it('las dos RPC nuevas exigen exactamente los roles de factura.asignar', () => {
    for (const nombre of ['asignar_lineas_factura', 'quitar_lineas_factura']) {
      expect(rolesEn(guardaDeRol(en017.get(nombre) ?? '') ?? ''), nombre).toEqual(ordenados(MATRIZ_PERMISOS['factura.asignar']))
    }
  })

  it('operaciones, gerencia y consulta no pueden asignar líneas', () => {
    expect(MATRIZ_PERMISOS['factura.asignar']).not.toContain('operaciones')
    expect(MATRIZ_PERMISOS['factura.asignar']).not.toContain('gerencia')
    expect(MATRIZ_PERMISOS['factura.asignar']).not.toContain('consulta')
  })
})

describe('matriz del front vs políticas RLS de lectura (014)', () => {
  const TABLAS_GRUPO_A = ['bitacora', 'egresos', 'facturas', 'factura_lineas', 'notas_credito', 'nota_credito_lineas', 'lotes', 'lote_documentos']
  const bloque = sql014.match(/foreach t in array array\['bitacora'[\s\S]*?end loop;/)?.[0] ?? ''

  it('el lector encuentra el bucle de políticas con las 8 tablas del grupo A', () => {
    expect(bloque).not.toBe('')
    expect(bloque).toContain("t || '_leer'")
    for (const tabla of TABLAS_GRUPO_A) expect(bloque, tabla).toContain(`'${tabla}'`)
  })

  it('la política <tabla>_leer de las 8 tablas deja leer exactamente a los roles sin consulta (ROLES_SIN_CONSULTA)', () => {
    expect(rolesEn(bloque)).toEqual(ordenados(ROLES_SIN_CONSULTA))
  })

  it('esos roles son los de bitacora.ver (la interfaz oculta lo que la base ya no deja leer)', () => {
    expect(rolesEn(bloque)).toEqual(ordenados(MATRIZ_PERMISOS['bitacora.ver']))
  })

  it('la lectura exige un rol (tiene_algun_rol) y ya no basta con ser usuario activo', () => {
    expect(bloque).toContain('tiene_algun_rol')
    expect(bloque).not.toContain('usuario_activo')
  })
})

describe('matriz del front vs políticas RLS de escritura (013)', () => {
  it('personal.editar = políticas de escritura de tecnicos', () => {
    const crear = sql013.match(/create policy tecnicos_crear[^\n]*/)?.[0] ?? ''
    const modificar = sql013.match(/create policy tecnicos_modificar[^\n]*/)?.[0] ?? ''
    expect(crear).not.toBe('')
    expect(rolesEn(crear)).toEqual(ordenados(MATRIZ_PERMISOS['personal.editar']))
    expect(rolesEn(modificar)).toEqual(ordenados(MATRIZ_PERMISOS['personal.editar']))
  })

  it('referencias.editar = políticas de escritura de contratos y proyectos', () => {
    const bloque = sql013.match(/array\['contratos', 'proyectos'\][\s\S]*?end loop;/)?.[0] ?? ''
    expect(bloque).toContain('_crear')
    expect(bloque).toContain('_modificar')
    // El bloque solo menciona roles en las dos políticas (insert/update): deben ser exactamente los de la matriz.
    expect(rolesEn(bloque)).toEqual(ordenados(MATRIZ_PERMISOS['referencias.editar']))
  })

  it('maestros.editar = políticas de escritura de clientes, servicios, categorías, alias, proveedores y parámetros', () => {
    const bloque = sql013.match(/array\['lineas_servicio', 'servicios', 'clientes', 'cliente_alias', 'categorias_gasto'\][\s\S]*?end loop;/)?.[0] ?? ''
    expect(bloque).toContain('_crear')
    expect(rolesEn(bloque)).toEqual(ordenados(MATRIZ_PERMISOS['maestros.editar']))
    for (const politica of ['proveedores_crear', 'proveedores_modificar', 'parametros_modificar', 'servicio_alias_crear']) {
      const texto = sql013.match(new RegExp(`create policy ${politica}[\\s\\S]*?;`))?.[0] ?? ''
      expect(texto, politica).not.toBe('')
      expect(rolesEn(texto), politica).toEqual(ordenados(MATRIZ_PERMISOS['maestros.editar']))
    }
  })
})

describe('el humo SQL de roles (tabla `reglas`) coincide con la matriz del front', () => {
  const FILAS = [...humoRoles.matchAll(/\('([a-z]+\.[a-z]+)', '(\w+)', \$\$([\s\S]*?)\$\$, '\{([a-z,]+)\}'\)/g)].map((m) => ({
    accion: m[1] as Accion,
    funcion: m[2] ?? '',
    roles: (m[4] ?? '').split(',') as Rol[],
  }))

  it('el lector encuentra las filas de la tabla', () => {
    expect(FILAS.length).toBeGreaterThanOrEqual(15)
  })

  it.each(FILAS.map((f) => ({ ...f, etiqueta: `${f.accion} / ${f.funcion}` })))('$etiqueta: roles del humo = matriz', ({ accion, roles }) => {
    expect(accion in MATRIZ_PERMISOS).toBe(true)
    expect(ordenados(roles)).toEqual(ordenados(MATRIZ_PERMISOS[accion]))
  })

  it('el humo ejercita cada RPC mapeada y cada función de la tabla existe en la 013', () => {
    const delHumo = new Set(FILAS.map((f) => f.funcion))
    for (const rpc of [...Object.values(ACCION_A_RPC).flat(), ...RPC_ESPECIALES]) {
      expect(delHumo.has(rpc as string), `el humo prueba public.${rpc}`).toBe(true)
    }
    for (const f of delHumo) expect(FUNCIONES.has(f), `la 013 define public.${f}`).toBe(true)
  })
})
