import { describe, expect, it } from 'vitest'
import {
  MENSAJES_NEGOCIO,
  MENSAJE_NO_HABILITADO,
  mensajeErrorIngreso,
  traducirError,
  type CodigoNegocio,
} from '../errores'

const GENERICO = 'No se pudo completar la acción. Intenta de nuevo.'
const CONEXION = 'No se pudo conectar con el servidor. Revisa tu conexión.'

describe('traducirError: códigos de negocio (P0001)', () => {
  const casos: [CodigoNegocio, string][] = [
    ['MES_CERRADO', 'El mes está cerrado: no admite registros, cambios, anulaciones ni reversiones.'],
    ['MES_ANTERIOR_ABIERTO', 'Hay un mes anterior abierto: ciérralo primero.'],
    ['MES_POSTERIOR_CERRADO', 'Hay un mes posterior cerrado: reábrelo primero.'],
    ['ULTIMO_ADMIN', 'Debe quedar al menos un administrador activo.'],
    ['SIN_USUARIO', 'Tu sesión no es válida. Vuelve a ingresar.'],
    ['ALIAS_ES_OTRO_CLIENTE', 'El alias coincide con el nombre de otro cliente.'],
    [
      'UNIFICACION_EN_CADENA',
      'No se puede unificar: el cliente destino ya está unificado en otro, o hay clientes unificados en este.',
    ],
    ['SIN_PERMISO', 'No tienes permiso para esta acción.'],
    ['CLIENTE_NO_EXISTE', 'El cliente ya no existe. Recarga la lista.'],
    ['CLIENTE_YA_UNIFICADO', 'Ese cliente ya fue unificado en otro.'],
    ['UNIFICAR_MISMO_CLIENTE', 'Elige un cliente distinto para unificar.'],
    ['CLIENTE_DUPLICADO', 'Ya existe un cliente con ese nombre (sin distinguir mayúsculas, espacios ni tildes).'],
    ['ALIAS_DUPLICADO', 'El alias ya pertenece a otro cliente.'],
    ['NOMBRE_INVALIDO', 'El nombre debe tener al menos 3 letras.'],
    ['PROYECTO_CON_PENDIENTES', 'No se puede cerrar: tiene egresos pendientes de aprobación.'],
  ]

  it.each(casos)('%s se traduce a su texto en español', (codigo, texto) => {
    expect(traducirError({ code: 'P0001', message: codigo })).toBe(texto)
  })

  it('el catálogo no deja ningún código de negocio sin mensaje', () => {
    expect(Object.keys(MENSAJES_NEGOCIO).sort()).toEqual(casos.map(([c]) => c).sort())
  })

  it('MES_CERRADO con el mes en details nombra el mes', () => {
    const msg = traducirError({
      code: 'P0001',
      message: 'MES_CERRADO',
      details: 'egresos: el mes 2026-09 está cerrado.',
    })
    expect(msg).toBe('Sep 2026 está cerrado: no admite registros, cambios, anulaciones ni reversiones.')
  })

  it('PROYECTO_CON_PENDIENTES con el monto en details lo muestra en dólares', () => {
    const msg = traducirError({ code: 'P0001', message: 'PROYECTO_CON_PENDIENTES', details: '1250.5' })
    expect(msg).toBe('No se puede cerrar: tiene $1,250.50 en egresos pendientes de aprobación.')
  })

  it('MES_CERRADO con details sin mes válido usa el texto general', () => {
    expect(traducirError({ code: 'P0001', message: 'MES_CERRADO', details: 'egresos: el mes 2026-13' })).toBe(
      MENSAJES_NEGOCIO.MES_CERRADO,
    )
    expect(traducirError({ code: 'P0001', message: 'MES_CERRADO' })).toBe(MENSAJES_NEGOCIO.MES_CERRADO)
  })

  it('P0001 con un mensaje que no es un código del catálogo da el genérico', () => {
    expect(traducirError({ code: 'P0001', message: 'CODIGO_INVENTADO' })).toBe(GENERICO)
    expect(traducirError({ code: 'P0001', message: 'toString' })).toBe(GENERICO)
  })

  it('un código de negocio sin code P0001 no se traduce', () => {
    expect(traducirError({ message: 'ULTIMO_ADMIN' })).toBe(GENERICO)
  })
})

describe('traducirError: códigos de Postgres y PostgREST', () => {
  it.each([
    ['42501', 'No tienes permiso para esta acción.'],
    ['23505', 'Ya existe un registro con ese dato.'],
    ['23503', 'El registro está en uso por otros datos.'],
    ['23514', 'Algún dato no cumple las reglas del sistema.'],
    ['PGRST301', 'Tu sesión expiró. Vuelve a ingresar.'],
  ])('%s se traduce', (code, texto) => {
    expect(traducirError({ code, message: 'texto técnico en inglés' })).toBe(texto)
  })

  it('un código desconocido da el mensaje genérico', () => {
    expect(traducirError({ code: 'XX999', message: 'boom' })).toBe(GENERICO)
  })
})

describe('traducirError: bordes', () => {
  it.each([[null], [undefined], ['texto suelto'], [42], [{}], [{ message: 'algo' }]])(
    'entrada %j devuelve el genérico',
    (entrada) => {
      expect(traducirError(entrada)).toBe(GENERICO)
    },
  )

  it('un TypeError (fallo de fetch) da el mensaje de conexión', () => {
    expect(traducirError(new TypeError('Failed to fetch'))).toBe(CONEXION)
  })

  it('un objeto con mensaje de red también da el de conexión', () => {
    expect(traducirError({ message: 'NetworkError when attempting to fetch resource' })).toBe(CONEXION)
  })

  it('ningún resultado filtra jerga técnica ni códigos en mayúsculas', () => {
    const entradas: unknown[] = [
      ...Object.keys(MENSAJES_NEGOCIO).map((message) => ({ code: 'P0001', message })),
      { code: '42501' }, { code: '23505' }, { code: 'PGRST301' }, { code: 'ZZ' }, null,
    ]
    for (const e of entradas) {
      expect(traducirError(e)).not.toMatch(/[A-Z]{2,}_[A-Z_]+|P0001|PGRST|42501|23505/)
    }
  })
})

describe('mensajeErrorIngreso (CP-11.1.2: no revela qué dato falló)', () => {
  const CREDENCIALES = 'Correo o contraseña incorrectos.'

  it.each([
    [{ code: 'invalid_credentials', status: 400 }],
    [{ code: 'email_not_confirmed', status: 400 }],
    [{ code: 'user_not_found', status: 400 }],
    [{ status: 400 }],
    [{ code: 'otro_codigo_desconocido' }],
    [{}],
    [null],
  ])('%j da siempre el mismo mensaje genérico', (error) => {
    expect(mensajeErrorIngreso(error)).toBe(CREDENCIALES)
  })

  it('el mensaje no menciona correo inexistente ni clave sola', () => {
    expect(CREDENCIALES).not.toMatch(/no existe|no registrado|solo la contraseña/i)
  })

  it('429 y over_request_rate_limit indican demasiados intentos', () => {
    const texto = 'Demasiados intentos. Espera unos minutos y vuelve a intentar.'
    expect(mensajeErrorIngreso({ status: 429 })).toBe(texto)
    expect(mensajeErrorIngreso({ code: 'over_request_rate_limit' })).toBe(texto)
  })

  it('estado 0 (red caída) da el mensaje de conexión', () => {
    expect(mensajeErrorIngreso({ status: 0 })).toBe(CONEXION)
  })
})

describe('MENSAJE_NO_HABILITADO', () => {
  it('es el texto acordado para usuario desactivado', () => {
    expect(MENSAJE_NO_HABILITADO).toBe('Tu usuario no está habilitado en el sistema. Habla con el administrador.')
  })
})
