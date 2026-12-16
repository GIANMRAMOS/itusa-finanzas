import { describe, expect, it } from 'vitest'
import {
  MENSAJES_NEGOCIO,
  MENSAJE_NO_HABILITADO,
  mensajeErrorIngreso,
  textoBloqueoReversion,
  traducirError,
  type CodigoNegocio,
} from '../errores'

const GENERICO = 'No se pudo completar la acción. Intenta de nuevo.'
const CONEXION = 'No se pudo conectar con el servidor. Revisa tu conexión.'

describe('traducirError: códigos de negocio (P0001)', () => {
  const casos: [CodigoNegocio, string][] = [
    ['MES_CERRADO', 'El mes está cerrado: no admite registros, cambios, anulaciones ni reversiones.'],
    ['MES_ANTERIOR_ABIERTO', 'Hay un mes anterior abierto: ciérralo primero.'],
    ['MES_POSTERIOR_CERRADO', 'Hay meses posteriores cerrados: reabre primero el más reciente.'],
    ['MES_INVALIDO', 'El mes no es válido.'],
    ['MES_FUTURO', 'No se puede cerrar un mes futuro.'],
    ['MES_EN_CURSO', 'El mes sigue en curso: se cierra cuando termine.'],
    ['MES_YA_CERRADO', 'El mes ya está cerrado. Recarga la lista.'],
    ['MES_NO_CERRADO', 'El mes no está cerrado. Recarga la lista.'],
    ['MES_CON_BLOQUEOS', 'No se puede cerrar: hay bloqueos.'],
    ['JUSTIFICACION_CORTA', 'La justificación de las observaciones debe tener al menos 10 caracteres.'],
    ['MOTIVO_REAPERTURA_CORTO', 'El motivo debe tener al menos 10 caracteres.'],
    ['ULTIMO_ADMIN', 'Debe quedar al menos un administrador activo.'],
    ['SIN_USUARIO', 'Tu sesión no es válida. Vuelve a ingresar.'],
    ['ALIAS_ES_OTRO_CLIENTE', 'El alias coincide con el nombre de otro cliente.'],
    ['SIN_PERMISO', 'No tienes permiso para esta acción.'],
    ['CLIENTE_NO_EXISTE', 'El cliente ya no existe. Recarga la lista.'],
    ['CLIENTE_DUPLICADO', 'Ya existe un cliente con ese nombre (sin distinguir mayúsculas, espacios ni tildes).'],
    ['ALIAS_DUPLICADO', 'El alias ya pertenece a otro cliente.'],
    ['NOMBRE_INVALIDO', 'El nombre debe tener al menos 3 letras.'],
    ['PROYECTO_CON_PENDIENTES', 'No se puede cerrar: tiene egresos pendientes de aprobación.'],
    ['FECHA_FUTURA', 'La fecha no puede ser futura.'],
    ['FECHA_INVALIDA', 'La fecha no es válida.'],
    ['CLIENTE_INACTIVO', 'El cliente está inactivo.'],
    ['REFERENCIA_DOBLE', 'Elige un contrato o un proyecto, no ambos.'],
    ['REFERENCIA_OTRO_CLIENTE', 'El contrato o proyecto no es de este cliente.'],
    ['PROYECTO_CERRADO', 'El proyecto está cerrado.'],
    ['MOTIVO_CORTO', 'El motivo debe tener al menos 5 caracteres.'],
    ['PROVEEDOR_INVALIDO', 'El proveedor debe tener al menos 2 caracteres.'],
    ['MONTO_INVALIDO', 'El monto debe ser distinto de $0.'],
    ['MONTO_NEGATIVO_SIN_DEVOLUCION', 'Un monto negativo solo es válido si marcas «Es una devolución».'],
    ['SUBCATEGORIA_NO_EXISTE', 'La subcategoría ya no existe. Recarga la lista.'],
    ['SUBCATEGORIA_INACTIVA', 'La subcategoría está inactiva.'],
    ['CONCEPTO_NO_VALIDO', 'El concepto no pertenece a la subcategoría elegida. Elige otro o déjalo vacío.'],
    ['CONCEPTO_INACTIVO', 'El concepto está inactivo para esta subcategoría: elige otro o déjalo vacío.'],
    ['CATEGORIA_NO_EXISTE', 'La categoría no existe en el maestro. Créala primero en Categorías de gasto.'],
    ['SUBCATEGORIA_MAESTRO_NO_EXISTE', 'La subcategoría no existe en el maestro. Créala primero en Categorías de gasto.'],
    ['CATALOGO_CODIGO_AMBIGUO', 'Hay códigos de servicio que solo difieren en mayúsculas del catálogo.'],
    ['SUBCATEGORIA_OTRA_CATEGORIA', 'La subcategoría no pertenece a la categoría elegida.'],
    ['VINCULO_INVALIDO', 'Elige el tipo de vínculo.'],
    ['VINCULO_SIN_CLIENTE', 'Elige el cliente del vínculo.'],
    ['VINCULO_SIN_REFERENCIA', 'Elige el contrato o proyecto.'],
    ['EGRESO_NO_EXISTE', 'El egreso ya no existe. Recarga la lista.'],
    ['EGRESO_HISTORICO', 'Registro migrado de QuickBooks: solo lectura.'],
    ['EGRESO_NO_PENDIENTE', 'El egreso ya no está pendiente. Recarga la lista.'],
    ['EGRESO_RECHAZADO', 'Un egreso rechazado no se vincula.'],
    ['EGRESO_NO_DIRECTO', 'Gasto general o no operativo: no se vincula a facturas.'],
    ['TECNICO_NO_EXISTE', 'El técnico ya no existe. Recarga la lista.'],
    ['TECNICO_INACTIVO', 'El técnico está inactivo.'],
    ['SERVICIO_NO_EXISTE', 'El código de servicio no existe.'],
    ['PROVEEDOR_REQUERIDO', 'Elige un proveedor de la lista.'],
    ['PROVEEDOR_NO_EXISTE', 'El proveedor ya no existe. Recarga la lista.'],
    ['PROVEEDOR_INACTIVO', 'El proveedor está desactivado: elige otro.'],
    ['EGRESO_NO_APROBADO', 'Solo se puede anular un egreso aprobado. Recarga la lista.'],
    ['EGRESO_ANULADO', 'Un egreso anulado no se vincula.'],
    ['EGRESO_DE_LOTE', 'Egreso de una carga: se corrige revirtiendo el lote.'],
    ['MAESTRO_TIPO_INVALIDO', 'No se pudo completar la acción. Intenta de nuevo.'],
    ['MAESTRO_NO_EXISTE', 'El registro ya no existe. Recarga la lista.'],
    ['MAESTRO_MIGRADO', 'Registro migrado de QuickBooks: no se elimina. Puedes desactivarlo.'],
    ['MAESTRO_EN_USO', 'No se puede eliminar: está en uso. Desactívalo.'],
    ['CARGA_DATOS_INVALIDOS', 'Los datos de la carga no son válidos. Vuelve a subir el archivo.'],
    ['CARGA_BASE_NO_ACCRUAL', 'El reporte debe estar en base Accrual (devengado).'],
    ['CARGA_SIN_DOCUMENTOS', 'El archivo no trae documentos para cargar.'],
    ['CARGA_SIN_CAMBIOS', 'No hay nada nuevo que cargar'],
    ['CARGA_DEMASIADOS_DOCUMENTOS', 'El archivo supera el máximo de 5,000 documentos o 10,000 líneas. Genera el reporte por un rango menor.'],
    ['CARGA_ALIAS_OTRO_CLIENTE', 'Un alias de cliente ya pertenece a otro cliente.'],
    ['CARGA_ALIAS_SERVICIO_INVALIDO', 'Un alias de servicio no es válido: el servicio no existe, el alias ya apunta a otro servicio o es un código de SiFi.'],
    ['CARGA_DOC_INVALIDO', 'Un documento tiene datos inválidos (tipo, número o líneas).'],
    ['CARGA_DOC_REPETIDO', 'Un documento aparece más de una vez en la carga.'],
    ['CARGA_NUM_EN_OTRO_TIPO', 'Un número ya existe en SiFi como otro tipo de documento (factura o nota de crédito).'],
    ['CARGA_FECHA_INVALIDA', 'Un documento tiene una fecha no válida.'],
    ['CARGA_FECHA_FUTURA', 'Un documento tiene una fecha futura.'],
    ['PRECIO_NEGATIVO', 'Solo las facturas históricas admiten líneas con precio negativo.'],
    ['BITACORA_INMUTABLE', 'La bitácora no se puede modificar ni borrar.'],
    ['FECHA_ANTERIOR_A_SISTEMA', 'La fecha es anterior al inicio del sistema.'],
    ['CARGA_FECHA_ANTERIOR_A_SISTEMA', 'Un documento tiene una fecha anterior al inicio del sistema.'],
    ['CLIENTE_ES_ALIAS_DE_OTRO', 'El nombre coincide con un alias de otro cliente.'],
    ['COBRO_SIN_FACTURAS', 'Selecciona al menos una factura.'],
    ['COBRO_DEMASIADAS', 'Selecciona como máximo 1000 facturas por vez.'],
    ['FACTURA_NO_EXISTE', 'Una factura seleccionada ya no existe. Recarga la lista.'],
    ['FACTURA_YA_COBRADA', 'Alguna factura seleccionada ya estaba pagada. Recarga la lista.'],
    ['FACTURA_NO_COBRADA', 'Alguna factura seleccionada ya estaba pendiente de pago. Recarga la lista.'],
    ['COBRO_ANTES_DE_FACTURA', 'La fecha de cobro no puede ser anterior a la fecha de la factura.'],
    ['CARGA_MES_CERRADO', 'Un documento cae en un mes cerrado.'],
    ['CARGA_CLIENTE_INVALIDO', 'Un documento tiene un cliente que no existe o está inactivo.'],
    ['CARGA_REFERENCIA_INVALIDA', 'Un documento tiene un contrato o proyecto no válido.'],
    ['CARGA_FACTURA_ORIGEN_INVALIDA', 'La factura de origen de una nota de crédito no es válida.'],
    ['CARGA_SERVICIO_INVALIDO', 'Un documento tiene un servicio que no existe o está inactivo.'],
    ['CARGA_LINEA_INVALIDA', 'Un documento tiene líneas incompletas o que no cuadran.'],
    ['CARGA_TOTAL_CERO', 'Un documento tiene un total que no es mayor que $0.'],
    ['CARGA_DOC_YA_EXISTE', 'Un documento ya existe en SiFi: los datos están desactualizados. Vuelve a validar el archivo.'],
    ['CARGA_DOC_NO_EXISTE', 'Un documento por actualizar ya no existe en SiFi. Vuelve a validar el archivo.'],
    ['LOTE_TIPO_NO_SOPORTADO', 'Solo se pueden revertir lotes de facturas.'],
    ['LOTE_NO_EXISTE', 'El lote ya no existe. Recarga la lista.'],
    ['LOTE_NO_CONTABILIZADO', 'El lote no está contabilizado: ya fue revertido o sigue en proceso.'],
    ['LOTE_SUPERADO', 'No se puede revertir: otra carga posterior actualizó documentos de este lote.'],
    ['LOTE_MES_CERRADO', 'No se puede revertir: hay documentos en un mes cerrado.'],
    [
      'LOTE_CON_NOTAS',
      'No se puede revertir: hay notas de crédito de otro lote que apuntan a facturas de este lote. Revierte primero el lote de esas notas.',
    ],
    ['CARGAS_QUICKBOOKS_EXISTEN', 'Hay cargas de QuickBooks registradas: revierte los lotes desde la aplicación antes de deshacer esta migración.'],
    ['SELECCION_VACIA', 'Selecciona al menos una línea.'],
    ['SELECCION_EXCEDE_TOPE', 'Selecciona como máximo 1000 líneas por vez.'],
    ['DESTINO_INVALIDO', 'Elige un proyecto o un contrato (solo uno).'],
    ['DESTINO_NO_EXISTE', 'El proyecto o contrato ya no existe. Recarga la lista.'],
    ['LINEA_NO_EXISTE', 'Una línea seleccionada ya no existe. Recarga la lista.'],
    ['CLIENTE_DISTINTO', 'Las líneas deben ser de facturas del mismo cliente del proyecto o contrato.'],
    ['LINEA_YA_ASIGNADA', 'Una línea ya está asignada a otro destino. Quítala primero y vuelve a asignarla.'],
    ['LINEA_SIN_ASIGNAR', 'Una línea seleccionada no tiene destino asignado. Recarga la lista.'],
    ['FACTURA_DESTINO_DERIVADO', 'El destino de una factura se asigna por líneas.'],
  ]

  it.each(casos)('%s se traduce a su texto en español', (codigo, texto) => {
    expect(traducirError({ code: 'P0001', message: codigo })).toBe(texto)
  })

  it('el catálogo no deja ningún código de negocio sin mensaje', () => {
    expect(Object.keys(MENSAJES_NEGOCIO).sort()).toEqual(casos.map(([c]) => c).sort())
  })

  it.each([
    ['FACTURA_YA_COBRADA', '4001, 4002', 'Facturas ya pagadas: 4001, 4002. Recarga la lista.'],
    ['FACTURA_NO_COBRADA', '4003', 'Facturas ya pendientes de pago: 4003. Recarga la lista.'],
    ['COBRO_ANTES_DE_FACTURA', '4004', 'La fecha de cobro es anterior a la fecha de las facturas: 4004.'],
  ])('%s con el número en details lo nombra', (message, details, texto) => {
    expect(traducirError({ code: 'P0001', message, details })).toBe(texto)
  })

  it.each([
    ['facturas=2,tickets=1', 'No se puede eliminar: tiene 2 facturas y 1 ticket.'],
    ['referencia_nueva', 'No se puede eliminar: acaba de usarse en otro registro. Recarga.'],
    ['', 'No se puede eliminar: está en uso. Desactívalo.'],
    ['basura', 'No se puede eliminar: está en uso. Desactívalo.'],
  ])('MAESTRO_EN_USO con details «%s» se enriquece', (details, texto) => {
    expect(traducirError({ code: 'P0001', message: 'MAESTRO_EN_USO', details })).toBe(texto)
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

  it.each([
    ['REFERENCIA_OTRO_CLIENTE', 'CTR-012', 'El contrato CTR-012 no es de este cliente.'],
    ['REFERENCIA_OTRO_CLIENTE', 'PRY-1287', 'El proyecto PRY-1287 no es de este cliente.'],
    ['SUBCATEGORIA_OTRA_CATEGORIA', 'Hardware|Gastos Administrativos', 'La subcategoría Hardware no pertenece a Gastos Administrativos.'],
    ['SERVICIO_NO_EXISTE', 'BI:ZZ:LA', 'El código de servicio BI:ZZ:LA no existe.'],
    ['MES_CON_BLOQUEOS', '2', 'No se puede cerrar: hay 2 bloqueos.'],
    ['MES_EN_CURSO', '2026-12', 'Dic 2026 sigue en curso: se cierra cuando termine.'],
    ['MES_YA_CERRADO', '2026-10', 'Oct 2026 ya está cerrado.'],
    ['MES_NO_CERRADO', '2026-09', 'Sep 2026 no está cerrado.'],
    ['JUSTIFICACION_CORTA', '8', 'Faltan 8 caracteres en la justificación.'],
    ['MES_CERRADO', 'tickets: el mes 2026-09 está cerrado.', 'Sep 2026 está cerrado: no admite registros, cambios, anulaciones ni reversiones.'],
  ])('%s con details «%s» da el mensaje enriquecido', (message, details, texto) => {
    expect(traducirError({ code: 'P0001', message, details })).toBe(texto)
  })

  it.each([
    ['REFERENCIA_OTRO_CLIENTE', 'XYZ-1'],
    ['SUBCATEGORIA_OTRA_CATEGORIA', 'Hardware'],
    ['MES_CON_BLOQUEOS', 'dos'],
    ['MES_EN_CURSO', '2026-13'],
    ['MES_YA_CERRADO', ''],
    ['MES_NO_CERRADO', 'Oct'],
    ['JUSTIFICACION_CORTA', 'x'],
  ] as const)('%s con details «%s» inservibles usa el texto general', (message, details) => {
    expect(traducirError({ code: 'P0001', message, details })).toBe(MENSAJES_NEGOCIO[message])
  })

  it('MES_CERRADO que viene de la RPC de facturas nombra el mes', () => {
    expect(
      traducirError({ code: 'P0001', message: 'MES_CERRADO', details: 'facturas: el mes 2026-09 está cerrado.' }),
    ).toBe('Sep 2026 está cerrado: no admite registros, cambios, anulaciones ni reversiones.')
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

  it('un 23505 de la pareja categoría-subcategoría o del código de servicio sin distinguir mayúsculas da su texto', () => {
    expect(traducirError({ code: '23505', message: 'duplicate key value violates unique constraint "categorias_gasto_combinacion_unica"' })).toBe(
      'Esa subcategoría ya existe en esa categoría.',
    )
    expect(traducirError({ code: '23505', message: 'duplicate key value violates unique constraint "servicios_codigo_ci"' })).toBe(
      'Ya existe un servicio con ese código (sin distinguir mayúsculas).',
    )
  })

  it('un 23505 de proveedores_nombre_unico (en message o en details) da el texto del nombre repetido', () => {
    const texto = 'Ya existe un proveedor con ese nombre.'
    expect(
      traducirError({ code: '23505', message: 'duplicate key value violates unique constraint "proveedores_nombre_unico"' }),
    ).toBe(texto)
    expect(
      traducirError({ code: '23505', message: 'duplicate key', details: 'Key violates "proveedores_nombre_unico".' }),
    ).toBe(texto)
  })

  it('un 23505 de otra restricción conserva el mensaje genérico de siempre', () => {
    expect(traducirError({ code: '23505', message: 'violates unique constraint "clientes_nombre_unico"' })).toBe(
      'Ya existe un registro con ese dato.',
    )
  })
})

describe('traducirError: restricción de proveedores', () => {
  const NOMBRE_REPETIDO = 'Ya existe un proveedor con ese nombre.'

  it('un 23505 sin message ni details conserva el genérico de siempre', () => {
    expect(traducirError({ code: '23505' })).toBe('Ya existe un registro con ese dato.')
    expect(traducirError({ code: '23505', message: null, details: null })).toBe('Ya existe un registro con ese dato.')
  })

  it('el nombre de la restricción solo cuenta con el código 23505', () => {
    expect(traducirError({ code: 'XX999', message: 'proveedores_nombre_unico' })).toBe(GENERICO)
    expect(traducirError({ message: 'proveedores_nombre_unico' })).toBe(GENERICO)
  })

  it('una restricción parecida pero distinta no se confunde', () => {
    expect(traducirError({ code: '23505', message: 'unique constraint "proveedores_codigo_key"' })).toBe('Ya existe un registro con ese dato.')
  })

  it('el texto de PostgREST con el detalle completo se traduce igual', () => {
    expect(
      traducirError({
        code: '23505',
        message: 'duplicate key value violates unique constraint "proveedores_nombre_unico"',
        details: 'Key (nombre_norm)=(cdw corporation) already exists.',
      }),
    ).toBe(NOMBRE_REPETIDO)
  })

  it.each(['PROVEEDOR_REQUERIDO', 'PROVEEDOR_NO_EXISTE', 'PROVEEDOR_INACTIVO'])('%s dentro de un P0001 con detalle se traduce', (codigo) => {
    const texto = traducirError({ code: 'P0001', message: codigo, details: 'x' })
    expect(texto).not.toBe(GENERICO)
    expect(texto).toBe(MENSAJES_NEGOCIO[codigo as keyof typeof MENSAJES_NEGOCIO])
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

describe('textoBloqueoReversion', () => {
  it('no hay texto si el lote se puede revertir', () => {
    expect(textoBloqueoReversion(null, null)).toBeNull()
  })

  it('traduce cada bloqueo de v_lotes, incluidos notas y tipo_no_soportado', () => {
    expect(textoBloqueoReversion('notas', 'NC:9031,NC:9032')).toContain('9031, 9032')
    expect(textoBloqueoReversion('notas', null)).toBe(MENSAJES_NEGOCIO.LOTE_CON_NOTAS)
    expect(textoBloqueoReversion('tipo_no_soportado', 'egresos')).toBe(MENSAJES_NEGOCIO.LOTE_TIPO_NO_SOPORTADO)
    expect(textoBloqueoReversion('mes_cerrado', '2026-10')).toContain('Oct 2026')
    expect(textoBloqueoReversion('superado', 'F:9002 (L-007)')).toContain('F:9002 (L-007)')
  })
})

describe('traducirError: fecha anterior al inicio del sistema', () => {
  it('FECHA_ANTERIOR_A_SISTEMA con detalle YYYY-MM nombra el mes de inicio', () => {
    expect(traducirError({ code: 'P0001', message: 'FECHA_ANTERIOR_A_SISTEMA', details: '2025-01' })).toBe(
      'La fecha es anterior al inicio del sistema (Ene 2025).',
    )
  })

  it('FECHA_ANTERIOR_A_SISTEMA con detalle mal formado usa el texto general', () => {
    expect(traducirError({ code: 'P0001', message: 'FECHA_ANTERIOR_A_SISTEMA', details: 'xx' })).toBe(
      'La fecha es anterior al inicio del sistema.',
    )
  })

  it('CARGA_FECHA_ANTERIOR_A_SISTEMA con F:9001|2025-01 nombra el documento y el mes', () => {
    expect(traducirError({ code: 'P0001', message: 'CARGA_FECHA_ANTERIOR_A_SISTEMA', details: 'F:9001|2025-01' })).toBe(
      'Factura 9001: la fecha es anterior al inicio del sistema (Ene 2025).',
    )
  })

  it('CARGA_FECHA_ANTERIOR_A_SISTEMA con detalle mal formado usa el texto general', () => {
    for (const details of ['basura', 'F:9001|no-es-mes', 'F:9001']) {
      expect(traducirError({ code: 'P0001', message: 'CARGA_FECHA_ANTERIOR_A_SISTEMA', details })).toBe(
        'Un documento tiene una fecha anterior al inicio del sistema.',
      )
    }
  })
})
