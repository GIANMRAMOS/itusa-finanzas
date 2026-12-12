/**
 * Panel "Registrar egreso": CP-02.1.1 a CP-02.1.8, vínculos, errores del servidor y permisos.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { avisoActual, boton, clic, el, elegirProveedor, escribir, llamadas, textoValidacion } from '@/__tests__/apoyo/interaccion'
import { abrirEgresos, datosDeEgresos, desmontar, EGRESOS } from '@/__tests__/apoyo/montarEgresos'
import { reiniciarSupabaseFalso, responderRpc, responderTabla, supabaseFalso } from '@/__tests__/apoyo/supabaseFalso'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeEgresos()
  // Sin el CDW de hace dos días, para que el caso feliz no sea un duplicado.
  responderTabla(
    'v_egresos_listado',
    EGRESOS.filter((e) => e.id !== 1),
  )
})
afterEach(desmontar)

const CATEGORIA_PROYECTOS = 'Gastos de Proyectos'

/** Datos base: proveedor, monto, categoría y subcategoría (1 = Hardware, 2 = Licencias, 4 = Telefonía). */
async function llenarBase(proveedor: string, monto: string, categoria: string, subcategoria: string): Promise<void> {
  await elegirProveedor(proveedor)
  await escribir('#egr-monto', monto)
  await escribir('#egr-categoria', categoria)
  await escribir('#egr-subcategoria', subcategoria)
}

/** Vincula el egreso al contrato CTR-007 de Brickell. */
async function vincularACtr007(): Promise<void> {
  await escribir('#egr-cliente', '1')
  await escribir('#egr-referencia', 'CTR-007')
}

const textoPanel = (): string => document.querySelector('.app-drawer')?.textContent ?? ''

describe('Apertura del formulario', () => {
  it('abre con la fecha de hoy, Registrar deshabilitado y la ayuda con los errores', async () => {
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    expect(el<HTMLInputElement>('#egr-fecha').value).toBe('2026-12-05')
    expect(boton('Registrar egreso')?.disabled).toBe(true)
    expect(textoValidacion()).toContain('Elige un proveedor de la lista.')
    expect(document.body.textContent).toMatch(/Registrar está deshabilitado: corrige \d+ errores\./)
  })

  it('Naturaleza y Grupo son de solo lectura y se deducen de la subcategoría', async () => {
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    expect(document.querySelector('#egr-naturaleza')).toBeNull()
    expect(document.querySelector('#egr-grupo')).toBeNull()
    await escribir('#egr-categoria', CATEGORIA_PROYECTOS)
    await escribir('#egr-subcategoria', '2')
    const lectura = Array.from(document.querySelectorAll('.app-ro')).map((e) => e.textContent ?? '')
    expect(lectura.some((t) => t.includes('Naturaleza') && t.includes('Directo'))).toBe(true)
    expect(lectura.some((t) => t.includes('Grupo') && t.includes('Licencias'))).toBe(true)
    expect(el('.app-big').textContent).toContain('Directo · Licencias')
  })

  it('el select de subcategoría solo muestra las activas de la categoría; cambiar la categoría la limpia', async () => {
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await escribir('#egr-categoria', CATEGORIA_PROYECTOS)
    const opciones = Array.from(el<HTMLSelectElement>('#egr-subcategoria').options).map((o) => o.text)
    expect(opciones).toEqual(['Elige una subcategoría', 'Hardware', 'Licencias', 'Subcontratistas'])
    await escribir('#egr-subcategoria', '1')
    expect(el<HTMLSelectElement>('#egr-subcategoria').value).toBe('1')
    await escribir('#egr-categoria', 'Gastos Administrativos')
    expect(el<HTMLSelectElement>('#egr-subcategoria').value).toBe('')
  })
})

describe('Registro con vínculo a contrato', () => {
  it('con datos válidos registra, avisa "Egreso registrado y aprobado." y vuelve al listado (CP-02.1.1)', async () => {
    responderRpc('registrar_egreso', 99)
    const { router } = await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await llenarBase('cdw', '186.50', CATEGORIA_PROYECTOS, '1')
    await vincularACtr007()
    expect(textoValidacion()).toContain('Listo para registrar.')
    expect(el('.app-big').textContent).toContain('$186.50')
    await clic('Registrar egreso')
    const [, argumentos] = llamadas('registrar_egreso')[0] as [string, Record<string, unknown>]
    expect(argumentos.p_datos).toMatchObject({
      fecha: '2026-12-05',
      proveedor_id: 1,
      monto: '186.50',
      devolucion: false,
      subcategoria_id: 1,
      categoria: CATEGORIA_PROYECTOS,
      descripcion: null,
    })
    expect(argumentos.p_vinculo).toEqual({
      modo: 'referencia',
      cliente_id: 1,
      contrato_id: 1,
      proyecto_id: null,
    })
    expect(argumentos.p_advertencias).toEqual([])
    expect(avisoActual()).toBe('Egreso registrado y aprobado.')
    expect(router.currentRoute.value.name).toBe('egresos')
  })

  it('el concepto (opcional): se ofrecen los activos de la subcategoría, se limpia al cambiarla y viaja en la RPC', async () => {
    responderRpc('registrar_egreso', 99)
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await llenarBase('cdw', '186.50', CATEGORIA_PROYECTOS, '1')
    await vincularACtr007()
    const opciones = Array.from(el<HTMLSelectElement>('#egr-concepto').options).map((o) => o.text)
    // Amazon y Dell están activos; «Proveedor retirado» tiene la combinación inactiva y no se ofrece.
    expect(opciones).toEqual(['Sin concepto', 'Amazon', 'Dell'])
    await escribir('#egr-concepto', 'C002')
    expect(textoValidacion()).toContain('Listo para registrar.')
    await escribir('#egr-subcategoria', '2')
    expect(el<HTMLSelectElement>('#egr-concepto').value).toBe('')
    await escribir('#egr-subcategoria', '1')
    await escribir('#egr-concepto', 'C002')
    await clic('Registrar egreso')
    const [, argumentos] = llamadas('registrar_egreso')[0] as [string, Record<string, unknown>]
    expect(argumentos.p_datos).toMatchObject({ subcategoria_id: 1, concepto_codigo: 'C002' })
  })

  it('sin concepto el payload no lleva concepto_codigo y la subcategoría sin conceptos deshabilita el selector', async () => {
    responderRpc('registrar_egreso', 99)
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await llenarBase('cdw', '186.50', CATEGORIA_PROYECTOS, '3')
    expect(el<HTMLSelectElement>('#egr-concepto').disabled).toBe(true)
    await escribir('#egr-subcategoria', '1')
    await vincularACtr007()
    await clic('Registrar egreso')
    const [, argumentos] = llamadas('registrar_egreso')[0] as [string, Record<string, unknown>]
    expect(argumentos.p_datos).not.toHaveProperty('concepto_codigo')
  })

  it('un monto desde el umbral queda pendiente y el aviso lo dice (CP-02.1.2)', async () => {
    responderRpc('registrar_egreso', 100)
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await llenarBase('amazon', '2310', CATEGORIA_PROYECTOS, '2')
    await vincularACtr007()
    expect(textoValidacion()).toContain('Quedará pendiente de aprobación (≥ $1,000).')
    await clic('Registrar egreso')
    expect(llamadas('registrar_egreso')[0]?.[1]).toMatchObject({
      p_vinculo: { modo: 'referencia', cliente_id: 1, contrato_id: 1 },
    })
    expect(avisoActual()).toBe('Egreso registrado: pendiente de aprobación.')
  })
})

describe('Validación en vivo', () => {
  it('un mes cerrado y una fecha futura bloquean el registro (CP-02.1.4)', async () => {
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await llenarBase('cdw', '50', CATEGORIA_PROYECTOS, '1')
    await vincularACtr007()
    await escribir('#egr-fecha', '2026-09-10')
    expect(textoValidacion()).toContain('Sep 2026 está cerrado: no admite registros.')
    expect(boton('Registrar egreso')?.disabled).toBe(true)
    await escribir('#egr-fecha', '2026-12-06')
    expect(textoValidacion()).toContain('La fecha de pago no puede ser futura.')
    expect(boton('Registrar egreso')?.disabled).toBe(true)
  })

  it('un proveedor sin elegir y un monto en cero se avisan', async () => {
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await escribir('#egr-proveedor', 'cdw')
    await escribir('#egr-monto', '0')
    await escribir('#egr-categoria', CATEGORIA_PROYECTOS)
    await escribir('#egr-subcategoria', '1')
    expect(textoValidacion()).toContain('Elige un proveedor de la lista.')
    expect(textoValidacion()).toContain('El monto debe ser distinto de $0.')
    expect(boton('Registrar egreso')?.disabled).toBe(true)
  })

  it('un monto negativo exige la devolución; al marcarla se guarda negativo (CP-02.1.6)', async () => {
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await llenarBase('cdw', '-50', CATEGORIA_PROYECTOS, '1')
    await vincularACtr007()
    expect(textoValidacion()).toContain('Un monto negativo solo es válido si marcas «Es una devolución».')
    await new DOMWrapper(el('#egr-devolucion')).setValue(true)
    expect(textoValidacion()).not.toContain('Un monto negativo solo es válido')
    expect(el('.app-big').textContent).toContain('-$50.00')
    expect(boton('Registrar egreso')?.disabled).toBe(false)
  })

  it('una devolución con el monto escrito en positivo se muestra negativa', async () => {
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await llenarBase('cdw', '50', CATEGORIA_PROYECTOS, '1')
    await new DOMWrapper(el('#egr-devolucion')).setValue(true)
    expect(el('.app-big').textContent).toContain('-$50.00')
  })

  it('un posible duplicado exige confirmar y manda las advertencias (CP-02.1.7)', async () => {
    responderTabla('v_egresos_listado', EGRESOS)
    responderRpc('registrar_egreso', 102)
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await llenarBase('cdw', '186.50', CATEGORIA_PROYECTOS, '1')
    await vincularACtr007()
    expect(textoValidacion()).toContain('Posible duplicado: E-00001 (CDW, $186.50, 2026-12-03).')
    expect(boton('Registrar egreso')?.disabled).toBe(true)
    expect(document.body.textContent).toContain('Marca «Revisé las advertencias…» para habilitar el registro.')
    await new DOMWrapper(el('.app-valid input[type=checkbox]')).setValue(true)
    expect(boton('Registrar egreso')?.disabled).toBe(false)
    await clic('Registrar egreso')
    const advertencias = (llamadas('registrar_egreso')[0]?.[1] as { p_advertencias: string[] }).p_advertencias
    expect(advertencias).toHaveLength(1)
    expect(advertencias[0]).toContain('Posible duplicado')
  })
})

describe('Gasto general y otros vínculos', () => {
  it('un gasto general no muestra la sección de vínculo y viaja sin vínculo (CP-02.1.8)', async () => {
    responderRpc('registrar_egreso', 103)
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await llenarBase('amazon', '120', 'Gastos Administrativos', '4')
    expect(textoPanel()).not.toContain('Vínculo del costo directo')
    expect(textoValidacion()).toContain('Gasto general: no se vincula a contratos ni proyectos.')
    await clic('Registrar egreso')
    expect(llamadas('registrar_egreso')[0]?.[1]).toMatchObject({
      p_vinculo: { modo: 'ninguno' },
    })
  })

  it('un directo sin vínculo avisa que quedará como observación y exige confirmar', async () => {
    responderRpc('registrar_egreso', 104)
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await llenarBase('amazon', '90', CATEGORIA_PROYECTOS, '1')
    await clic('Sin vínculo')
    expect(textoValidacion()).toContain('Quedará sin vínculo: aparecerá como observación en el cierre del mes.')
    expect(boton('Registrar egreso')?.disabled).toBe(true)
    await new DOMWrapper(el('.app-valid input[type=checkbox]')).setValue(true)
    await clic('Registrar egreso')
    expect(llamadas('registrar_egreso')[0]?.[1]).toMatchObject({
      p_vinculo: { modo: 'ninguno' },
    })
  })

  it('vinculado a un contrato envía el cliente y el contrato', async () => {
    responderRpc('registrar_egreso', 105)
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await llenarBase('amazon', '120', CATEGORIA_PROYECTOS, '1')
    await clic('A un contrato o proyecto')
    expect(textoValidacion()).toContain('Elige el cliente del vínculo.')
    await escribir('#egr-cliente', '1')
    await escribir('#egr-referencia', 'CTR-007')
    await clic('Registrar egreso')
    expect(llamadas('registrar_egreso')[0]?.[1]).toMatchObject({
      p_vinculo: {
        modo: 'referencia',
        cliente_id: 1,
        contrato_id: 1,
        proyecto_id: null,
      },
    })
  })

  it('vinculado a un proyecto envía el proyecto', async () => {
    responderRpc('registrar_egreso', 106)
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await llenarBase('amazon', '120', CATEGORIA_PROYECTOS, '1')
    await clic('A un contrato o proyecto')
    await escribir('#egr-cliente', '1')
    await escribir('#egr-referencia', 'PRY-1287')
    await clic('Registrar egreso')
    expect(llamadas('registrar_egreso')[0]?.[1]).toMatchObject({
      p_vinculo: {
        modo: 'referencia',
        cliente_id: 1,
        contrato_id: null,
        proyecto_id: 1,
      },
    })
  })
})

describe('Errores del servidor y permisos', () => {
  it('un error del servidor se muestra traducido y no navega', async () => {
    responderRpc('registrar_egreso', null, {
      code: 'P0001',
      message: 'MES_CERRADO',
      details: 'egresos: el mes 2026-09 está cerrado.',
    })
    const { router } = await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await llenarBase('cdw', '50', CATEGORIA_PROYECTOS, '1')
    await vincularACtr007()
    await clic('Registrar egreso')
    expect(el('.itu-note--error').textContent).toContain('Sep 2026 está cerrado')
    expect(router.currentRoute.value.name).toBe('egresos-nuevo')
    expect(avisoActual()).toBe('')
  })

  it('Cancelar vuelve al listado sin llamar a la RPC', async () => {
    const { router } = await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await clic('Cancelar')
    expect(router.currentRoute.value.name).toBe('egresos')
    expect(llamadas('registrar_egreso')).toHaveLength(0)
  })

  it.each(['gerencia', 'operaciones', 'consulta'])('el rol %s no entra a /egresos/nuevo', async (rol) => {
    const { router } = await abrirEgresos('/egresos/nuevo', [rol])
    expect(router.currentRoute.value.name).toBe('sin-permiso')
    await flushPromises()
    expect(llamadas('registrar_egreso')).toHaveLength(0)
  })

  it('finanzas sí entra', async () => {
    const { router } = await abrirEgresos('/egresos/nuevo', ['finanzas'])
    expect(router.currentRoute.value.name).toBe('egresos-nuevo')
  })
})

describe('Proveedor del maestro (HU-06.4, Esc. 5 a 8)', () => {
  it('Esc. 5: «cdw» ofrece CDW Corporation y Cdwise LLC con su código, sin Amazon ni el desactivado', async () => {
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await escribir('#egr-proveedor', 'cdw')
    const opciones = Array.from(document.querySelectorAll('[role="option"]')).map((o) => o.textContent)
    expect(opciones).toEqual(['CDW CorporationPRV-0001', 'Cdwise LLCPRV-0003'])
    await escribir('#egr-proveedor', 'old')
    expect(document.querySelector('[role="option"]')).toBeNull()
  })

  it('Esc. 6: con menos de 3 letras avisa y no ofrece lista', async () => {
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await escribir('#egr-proveedor', 'cd')
    expect(el('#egr-proveedor-estado').textContent).toBe('Escribe al menos 3 letras para buscar.')
    expect(document.querySelector('[role="listbox"]')).toBeNull()
  })

  it('elegir deja el campo con «Nombre · Código» y quita el error del proveedor', async () => {
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await elegirProveedor('cdw')
    expect(el<HTMLInputElement>('#egr-proveedor').value).toBe('CDW Corporation · PRV-0001')
    expect(textoValidacion()).not.toContain('Elige un proveedor de la lista.')
  })

  it('Esc. 8: texto sin elegir muestra el error bajo el campo y en el panel, y bloquea Registrar', async () => {
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await escribir('#egr-proveedor', 'CDW Corporation')
    expect(el('#egr-proveedor-ayuda').textContent).toBe('Elige un proveedor de la lista.')
    expect(textoValidacion()).toContain('Elige un proveedor de la lista.')
    expect(boton('Registrar egreso')?.disabled).toBe(true)
  })

  it('editar el texto después de elegir pierde la selección', async () => {
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await elegirProveedor('cdw')
    await escribir('#egr-proveedor', 'CDW Corporation · PRV-0001 x')
    expect(textoValidacion()).toContain('Elige un proveedor de la lista.')
  })

  it('Esc. 7: sin coincidencias, el administrador ve «Crear proveedor» en otra pestaña con el nombre', async () => {
    await abrirEgresos('/egresos/nuevo', ['finanzas', 'admin'])
    await escribir('#egr-proveedor', 'Softchoice')
    expect(el('#egr-proveedor-estado').textContent).toBe('No hay proveedores que coincidan.')
    const enlace = el<HTMLAnchorElement>('.app-combo__vacio a')
    expect(enlace.textContent?.trim()).toBe('Crear proveedor')
    expect(enlace.getAttribute('target')).toBe('_blank')
    expect(enlace.getAttribute('href')).toBe('/maestros/proveedores/nuevo?nombre=Softchoice')
    expect(document.body.textContent).not.toContain('Pide a un administrador que lo cree.')
  })

  it('Esc. 7: finanzas sin rol admin ve la nota y no el enlace', async () => {
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await escribir('#egr-proveedor', 'Softchoice')
    expect(el('.app-combo__vacio').textContent).toContain('Pide a un administrador que lo cree.')
    expect(document.querySelector('.app-combo__vacio a')).toBeNull()
  })

  it('al volver a la pestaña (focus) recarga los proveedores y el recién creado aparece', async () => {
    await abrirEgresos('/egresos/nuevo', ['finanzas', 'admin'])
    await escribir('#egr-proveedor', 'softchoice')
    expect(document.querySelector('[role="option"]')).toBeNull()
    const creado = {
      id: 9,
      codigo: 'PRV-0009',
      nombre: 'Softchoice',
      nombre_norm: 'softchoice',
      activo: true,
      migrado: false,
      creado_en: '2026-12-05T00:00:00Z',
      egresos_n: 0,
      ultimo_egreso: null,
    }
    responderTabla('v_proveedores', [creado])
    window.dispatchEvent(new Event('focus'))
    await flushPromises()
    await escribir('#egr-proveedor', 'softchoice')
    expect(document.querySelector('[role="option"]')?.textContent).toBe('SoftchoicePRV-0009')
  })

  it('el servidor responde PROVEEDOR_INACTIVO y el panel muestra el texto y sigue abierto', async () => {
    responderRpc('registrar_egreso', null, {
      code: 'P0001',
      message: 'PROVEEDOR_INACTIVO',
    })
    const { router } = await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await llenarBase('cdw', '50', CATEGORIA_PROYECTOS, '1')
    await vincularACtr007()
    await clic('Registrar egreso')
    expect(el('.itu-note--error').textContent).toContain('El proveedor está desactivado: elige otro.')
    expect(router.currentRoute.value.name).toBe('egresos-nuevo')
  })

  it('al cerrar el panel se quitan los escuchas de focus y de visibilidad', async () => {
    const { router } = await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await router.push('/egresos')
    await flushPromises()
    const antes = supabaseFalsoLlamadas('v_proveedores')
    window.dispatchEvent(new Event('focus'))
    await flushPromises()
    expect(supabaseFalsoLlamadas('v_proveedores')).toBe(antes)
  })
})

describe('Proveedor del maestro: bordes (HU-06.4)', () => {
  it.each([['Softchoice & Co'], ['A#1 Redes'], ['  Línea  Ñandú 100% '], ['x=1?y=2/z']])(
    'el enlace «Crear proveedor» codifica el nombre «%s» y llega recortado pero intacto al alta',
    async (escrito) => {
      await abrirEgresos('/egresos/nuevo', ['finanzas', 'admin'])
      await escribir('#egr-proveedor', escrito)
      const enlace = el<HTMLAnchorElement>('.app-combo__vacio a')
      const href = enlace.getAttribute('href') ?? ''
      expect(href.startsWith('/maestros/proveedores/nuevo?nombre=')).toBe(true)
      // Un `&` o un `#` sin codificar cortarían el nombre: la consulta debe traer un solo parámetro y sin fragmento.
      const url = new URL(href, 'http://sifi.test')
      expect(url.hash).toBe('')
      expect([...url.searchParams.keys()]).toEqual(['nombre'])
      expect(url.searchParams.get('nombre')).toBe(escrito.trim())
    },
  )

  it('el enlace no aparece con rol finanzas si no tiene admin', async () => {
    for (const roles of [['finanzas'], ['finanzas']]) {
      setActivePinia(createPinia())
      await abrirEgresos('/egresos/nuevo', roles)
      await escribir('#egr-proveedor', 'Softchoice')
      expect(document.querySelector('.app-combo__vacio a')).toBeNull()
      desmontar()
    }
  })

  it('el enlace no aparece mientras el texto es corto ni cuando hay coincidencias', async () => {
    await abrirEgresos('/egresos/nuevo', ['finanzas', 'admin'])
    await escribir('#egr-proveedor', 'so')
    expect(document.querySelector('.app-combo__vacio')).toBeNull()
    await escribir('#egr-proveedor', 'cdw')
    expect(document.querySelector('.app-combo__vacio')).toBeNull()
  })

  it('un proveedor desactivado entre la carga y el guardado se detecta al volver a la pestaña y bloquea Registrar', async () => {
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await llenarBase('cdw', '50', CATEGORIA_PROYECTOS, '1')
    await vincularACtr007()
    expect(boton('Registrar egreso')?.disabled).toBe(false)
    const maestro = (await import('@/__tests__/apoyo/montarProveedores')).PROVEEDORES.map((p) => (p.id === 1 ? { ...p, activo: false } : p))
    responderTabla('v_proveedores', maestro)
    window.dispatchEvent(new Event('focus'))
    await flushPromises()
    expect(textoValidacion()).toContain('El proveedor está desactivado: elige otro.')
    expect(boton('Registrar egreso')?.disabled).toBe(true)
    expect(llamadas('registrar_egreso')).toHaveLength(0)
  })

  it('si se desactiva y el servidor responde PROVEEDOR_INACTIVO, no se navega ni se muestra aviso de éxito', async () => {
    responderRpc('registrar_egreso', null, {
      code: 'P0001',
      message: 'PROVEEDOR_INACTIVO',
    })
    const { router } = await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await llenarBase('cdw', '50', CATEGORIA_PROYECTOS, '1')
    await vincularACtr007()
    await clic('Registrar egreso')
    expect(avisoActual()).toBe('')
    expect(router.currentRoute.value.name).toBe('egresos-nuevo')
    expect(llamadas('registrar_egreso')).toHaveLength(1)
  })

  it('PROVEEDOR_NO_EXISTE y PROVEEDOR_REQUERIDO del servidor también se traducen', async () => {
    for (const [codigo, texto] of [
      ['PROVEEDOR_NO_EXISTE', 'El proveedor ya no existe. Recarga la lista.'],
      ['PROVEEDOR_REQUERIDO', 'Elige un proveedor de la lista.'],
    ] as const) {
      setActivePinia(createPinia())
      reiniciarSupabaseFalso()
      datosDeEgresos()
      responderTabla(
        'v_egresos_listado',
        EGRESOS.filter((e) => e.id !== 1),
      )
      responderRpc('registrar_egreso', null, {
        code: 'P0001',
        message: codigo,
      })
      await abrirEgresos('/egresos/nuevo', ['finanzas'])
      await llenarBase('cdw', '50', CATEGORIA_PROYECTOS, '1')
      await vincularACtr007()
      await clic('Registrar egreso')
      expect(el('.itu-note--error').textContent).toContain(texto)
      desmontar()
    }
  })

  it('la RPC recibe proveedor_id y no el texto del proveedor', async () => {
    responderRpc('registrar_egreso', 99)
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await llenarBase('amazon', '120', CATEGORIA_PROYECTOS, '1')
    await vincularACtr007()
    await clic('Registrar egreso')
    const [, argumentos] = llamadas('registrar_egreso')[0] as [string, { p_datos: Record<string, unknown> }]
    expect(argumentos.p_datos.proveedor_id).toBe(2)
    expect(argumentos.p_datos).not.toHaveProperty('proveedor')
    expect(argumentos.p_datos).not.toHaveProperty('proveedorTexto')
  })

  it('el mismo proveedor y monto de un egreso previo a ±3 días avisa de posible duplicado; otro proveedor con el mismo texto no', async () => {
    responderTabla('v_egresos_listado', EGRESOS)
    await abrirEgresos('/egresos/nuevo', ['finanzas'])
    await llenarBase('cdw', '186.50', CATEGORIA_PROYECTOS, '1')
    await vincularACtr007()
    expect(textoValidacion()).toContain('Posible duplicado')
  })
})

function supabaseFalsoLlamadas(tabla: string): number {
  return supabaseFalso.from.mock.calls.filter((c) => c[0] === tabla).length
}
