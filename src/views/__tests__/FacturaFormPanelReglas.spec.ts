/**
 * Reglas del formulario de factura vistas desde la pantalla: textos exactos, estado de los botones,
 * casilla de advertencias, D13 (borrador), edición de un borrador y traducción de errores del servidor.
 * Cubre HU-01.1 Esc. 2, 4, 5, 6; HU-01.2 Esc. 1, 2, 3; CP-01.1.2, 01.1.4 a 01.1.9, 01.2.1 a 01.2.3.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { reiniciarSupabaseFalso, responderRpc, responderTabla } from '@/__tests__/apoyo/supabaseFalso'
import { abrirFacturacion, datosDeFacturacion, desmontar, FACTURAS, LINEAS } from '@/__tests__/apoyo/montarFacturacion'
import { avisoActual, boton, clic, el, escribir, llamadas, textoValidacion } from '@/__tests__/apoyo/interaccion'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeFacturacion()
})
afterEach(desmontar)

const SERVICIO = 'select[aria-label="Servicio de la línea 1"]'
const PRECIO = 'input[aria-label="Precio de la línea 1"]'
const ayuda = (): string => document.body.querySelector('.app-acts + .app-txt')?.textContent?.trim() ?? ''
const casilla = (): HTMLInputElement | null => document.body.querySelector('.app-valid input[type=checkbox]')

/** Brickell + una línea MI:MS:LA ($1,850.00), sin contrato ni proyecto: factura a demanda y válida. */
async function llenarADemanda(): Promise<void> {
  await escribir('#fac-cliente', '1')
  await escribir(SERVICIO, 'MI:MS:LA')
  await flushPromises()
}

/** Existe una factura emitida de Brickell por $1,850.00 hace 2 días: la nueva es un posible duplicado. */
function conDuplicadoDe3885(): void {
  responderTabla('v_facturas_listado', [
    ...FACTURAS,
    { ...FACTURAS[4], id: 7, num: 3885, fecha: '2026-12-03', total: 1850, descripciones: 'Otra' },
  ])
}

describe('Errores que bloquean la emisión (Esc. 2, CP-01.1.2)', () => {
  it('un error por problema con su texto exacto y "corrige 7 errores" en Emitir', async () => {
    // Cliente inactivo (Doral), fecha en septiembre cerrado, línea 1 vacía y línea 2 con precio negativo.
    await abrirFacturacion('/facturacion/nueva?cliente=2', ['analista'])
    await escribir('#fac-fecha', '2026-09-15')
    await clic('Agregar línea')
    await escribir('select[aria-label="Servicio de la línea 2"]', 'MI:MS:LA')
    await escribir('input[aria-label="Precio de la línea 2"]', '-5')

    const v = textoValidacion()
    expect(v).toContain('Sep 2026 está cerrado: la fecha debe caer en un mes abierto (Oct 2026, Nov 2026, Dic 2026).')
    expect(v).toContain('Doral Logistics está inactivo.')
    expect(v).toContain('Línea 1: elige un código de servicio.')
    expect(v).toContain('Línea 1: falta la descripción.')
    expect(v).toContain('Línea 1: el precio debe ser ≥ $0.')
    expect(v).toContain('Línea 2: el precio debe ser ≥ $0.')
    expect(v).toContain('El total debe ser mayor que $0.')
    expect(document.body.querySelectorAll('.app-valid .app-vi.err')).toHaveLength(7)
    expect(boton('Emitir factura')?.disabled).toBe(true)
    expect(ayuda()).toBe('Emitir está deshabilitado: corrige 7 errores.')
    // Los bloqueos de base y de líneas también impiden guardar el borrador.
    expect(boton('Guardar borrador')?.disabled).toBe(true)
  })

  it('con un solo error el texto va en singular: "corrige 1 error."', async () => {
    await abrirFacturacion('/facturacion/nueva', ['analista'])
    await llenarADemanda()
    await escribir('#fac-fecha', '2026-12-20')
    expect(textoValidacion()).toContain('La fecha no puede ser futura.')
    expect(ayuda()).toBe('Emitir está deshabilitado: corrige 1 error.')
    expect(boton('Emitir factura')?.disabled).toBe(true)
  })

  it('al corregir el error, "Emitir" se habilita y desaparece la ayuda', async () => {
    await abrirFacturacion('/facturacion/nueva', ['analista'])
    await llenarADemanda()
    await escribir('#fac-fecha', '2026-12-20')
    expect(boton('Emitir factura')?.disabled).toBe(true)
    await escribir('#fac-fecha', '2026-12-05')
    expect(textoValidacion()).toContain('Lista para emitir.')
    expect(boton('Emitir factura')?.disabled).toBe(false)
    expect(ayuda()).toBe('')
  })

  it('número no entero y número repetido muestran su texto y bloquean ambos botones (CP-01.1.4, CP-01.2.2)', async () => {
    await abrirFacturacion('/facturacion/nueva', ['analista'])
    await llenarADemanda()
    await escribir('#fac-num', '38A1')
    expect(textoValidacion()).toContain('El número de factura debe ser un entero.')
    expect(boton('Emitir factura')?.disabled).toBe(true)
    expect(boton('Guardar borrador')?.disabled).toBe(true)
    await escribir('#fac-num', '3884')
    expect(textoValidacion()).toContain('La factura 3884 ya existe.')
    expect(boton('Emitir factura')?.disabled).toBe(true)
    expect(boton('Guardar borrador')?.disabled).toBe(true)
  })

  it('el cliente unificado se ofrece con su marca y el error nombra al destino (CP-01.1.9)', async () => {
    await abrirFacturacion('/facturacion/nueva?cliente=3', ['analista'])
    expect(textoValidacion()).toContain('Brickell Dental fue unificado en Brickell Dental Group: factura al cliente destino.')
    expect(el<HTMLSelectElement>('#fac-cliente').selectedOptions[0]?.textContent).toBe('Brickell Dental (unificado)')
    expect(boton('Emitir factura')?.disabled).toBe(true)
  })

  it('contrato vencido: error solo de emisión; el borrador sigue permitido (Esc. 5)', async () => {
    await abrirFacturacion('/facturacion/nueva', ['analista'])
    await llenarADemanda()
    await escribir('#fac-ref', 'CTR-003')
    expect(textoValidacion()).toContain('El contrato CTR-003 venció el 2025-12-31.')
    expect(boton('Emitir factura')?.disabled).toBe(true)
    expect(boton('Guardar borrador')?.disabled).toBe(false)
  })

  it('proyecto cerrado: error solo de emisión (Esc. 5)', async () => {
    // Un proyecto cerrado no se ofrece en la lista; solo llega por el enlace desde el proyecto.
    await abrirFacturacion('/facturacion/nueva?cliente=1&proyecto=2', ['analista'])
    await escribir(SERVICIO, 'MI:MS:LA')
    expect(textoValidacion()).toContain('El proyecto PRY-1100 está cerrado.')
    expect(boton('Emitir factura')?.disabled).toBe(true)
    expect(boton('Guardar borrador')?.disabled).toBe(false)
  })

  it('los contratos de otro cliente no se ofrecen en la lista de referencias (CP-01.1.7)', async () => {
    await abrirFacturacion('/facturacion/nueva', ['analista'])
    await escribir('#fac-cliente', '1')
    const opciones = Array.from(el<HTMLSelectElement>('#fac-ref').options).map((o) => o.value)
    expect(opciones).toContain('CTR-007')
    expect(opciones).not.toContain('CTR-010')
  })

  it('periodo de servicio con solo "desde": error de emisión, el borrador sigue permitido (Esc. 6)', async () => {
    await abrirFacturacion('/facturacion/nueva', ['analista'])
    await llenarADemanda()
    await escribir('#fac-desde', '2026-12-01')
    expect(textoValidacion()).toContain('Periodo de servicio: indica ambas fechas o ninguna.')
    expect(boton('Emitir factura')?.disabled).toBe(true)
    expect(boton('Guardar borrador')?.disabled).toBe(false)
  })

  it('periodo invertido: el texto nombra las dos fechas y bloquea también el borrador (Esc. 6)', async () => {
    await abrirFacturacion('/facturacion/nueva', ['analista'])
    await llenarADemanda()
    await escribir('#fac-desde', '2026-12-10')
    await escribir('#fac-hasta', '2026-12-01')
    expect(textoValidacion()).toContain('Periodo de servicio: el fin (2026-12-01) es anterior al inicio (2026-12-10).')
    expect(boton('Emitir factura')?.disabled).toBe(true)
    expect(boton('Guardar borrador')?.disabled).toBe(true)
  })

  it('proyecto que supera su venta: advertencia con los montos y casilla (CP-01.1.8)', async () => {
    await abrirFacturacion('/facturacion/nueva?cliente=1&proyecto=1', ['analista'])
    await escribir(SERVICIO, 'MI:MS:LA')
    await escribir(PRECIO, '10500')
    expect(textoValidacion()).toContain(
      'Con esta factura el proyecto llega a $10,500.00, sobre su venta presupuestada de $10,000.00.',
    )
    expect(casilla()).not.toBeNull()
    expect(boton('Emitir factura')?.disabled).toBe(true)
  })
})

describe('Números con coma decimal', () => {
  it('3 x 33,33 suma $99.99 en pantalla y la RPC recibe 33.33 (la BD solo entiende el punto)', async () => {
    responderRpc('emitir_factura', 100)
    await abrirFacturacion('/facturacion/nueva', ['analista'])
    await llenarADemanda()
    await escribir('input[aria-label="Cantidad de la línea 1"]', '3')
    await escribir(PRECIO, '33,33')
    expect(el('.app-big').textContent).toContain('$99.99')
    expect(boton('Emitir factura')?.disabled).toBe(false)
    await clic('Emitir factura')
    expect((llamadas('emitir_factura')[0]?.[1] as { p_lineas: unknown[] }).p_lineas).toEqual([
      { servicio_codigo: 'MI:MS:LA', descripcion: 'Servicio administrado', cantidad: '3', precio: '33.33' },
    ])
  })
})

describe('Casilla "Revisé las advertencias" (Esc. 4, CP-01.1.6)', () => {
  it('sin advertencias no hay casilla y Emitir se habilita directo', async () => {
    await abrirFacturacion('/facturacion/nueva', ['analista'])
    await llenarADemanda()
    expect(textoValidacion()).toContain('Lista para emitir.')
    expect(casilla()).toBeNull()
    expect(boton('Emitir factura')?.disabled).toBe(false)
  })

  it('con advertencia: texto exacto, casilla sin marcar, ayuda y Emitir deshabilitado', async () => {
    conDuplicadoDe3885()
    await abrirFacturacion('/facturacion/nueva', ['analista'])
    await llenarADemanda()
    expect(textoValidacion()).toContain(
      'Posible duplicado: la factura 3885 del 2026-12-03 tiene el mismo cliente y total.',
    )
    expect(textoValidacion()).toContain('Sin errores. Revisa las advertencias antes de emitir.')
    expect(textoValidacion()).toContain('Revisé las advertencias y quiero continuar')
    expect(casilla()?.checked).toBe(false)
    expect(boton('Emitir factura')?.disabled).toBe(true)
    expect(ayuda()).toBe('Marca «Revisé las advertencias…» para habilitar la emisión.')
  })

  it('al marcar se habilita Emitir, desaparece la ayuda y al desmarcar se vuelve a bloquear', async () => {
    conDuplicadoDe3885()
    await abrirFacturacion('/facturacion/nueva', ['analista'])
    await llenarADemanda()
    await new DOMWrapper(casilla()!).setValue(true)
    expect(boton('Emitir factura')?.disabled).toBe(false)
    expect(ayuda()).toBe('')
    await new DOMWrapper(casilla()!).setValue(false)
    expect(boton('Emitir factura')?.disabled).toBe(true)
  })

  it('emitir con la casilla marcada manda el texto de la advertencia; sin advertencias manda una lista vacía', async () => {
    conDuplicadoDe3885()
    responderRpc('emitir_factura', 100)
    await abrirFacturacion('/facturacion/nueva', ['analista'])
    await llenarADemanda()
    await new DOMWrapper(casilla()!).setValue(true)
    await clic('Emitir factura')
    expect(llamadas('emitir_factura')[0]?.[1]).toMatchObject({
      p_advertencias: ['Posible duplicado: la factura 3885 del 2026-12-03 tiene el mismo cliente y total.'],
    })
  })

  it('si la advertencia desaparece, la casilla se esconde y Emitir queda habilitado sin enviar advertencias', async () => {
    conDuplicadoDe3885()
    responderRpc('emitir_factura', 100)
    await abrirFacturacion('/facturacion/nueva', ['analista'])
    await llenarADemanda()
    await new DOMWrapper(casilla()!).setValue(true)
    await escribir('input[aria-label="Cantidad de la línea 1"]', '2')
    expect(textoValidacion()).not.toContain('Posible duplicado')
    expect(casilla()).toBeNull()
    expect(boton('Emitir factura')?.disabled).toBe(false)
    await clic('Emitir factura')
    expect(llamadas('emitir_factura')[0]?.[1]).toMatchObject({ p_advertencias: [] })
  })

  it('si aparece otra advertencia, la confirmación anterior se descarta', async () => {
    conDuplicadoDe3885()
    await abrirFacturacion('/facturacion/nueva', ['analista'])
    await llenarADemanda()
    await new DOMWrapper(casilla()!).setValue(true)
    expect(boton('Emitir factura')?.disabled).toBe(false)
    await escribir('#fac-ref', 'PRY-1200')
    expect(textoValidacion()).toContain('El proyecto PRY-1200 está suspendido.')
    expect(casilla()?.checked).toBe(false)
    expect(boton('Emitir factura')?.disabled).toBe(true)
  })

  it('guardar borrador no exige la casilla y no manda advertencias sin confirmar', async () => {
    conDuplicadoDe3885()
    responderRpc('guardar_borrador', 101)
    await abrirFacturacion('/facturacion/nueva', ['analista'])
    await llenarADemanda()
    expect(boton('Guardar borrador')?.disabled).toBe(false)
    await clic('Guardar borrador')
    expect(llamadas('guardar_borrador')[0]?.[1]).toMatchObject({ p_advertencias: [] })
  })

  it('una factura anulada del mismo cliente y total no cuenta como posible duplicado', async () => {
    responderTabla('v_facturas_listado', [
      ...FACTURAS,
      { ...FACTURAS[5], id: 7, num: 3885, fecha: '2026-12-03', total: 1850 },
    ])
    await abrirFacturacion('/facturacion/nueva', ['analista'])
    await llenarADemanda()
    expect(textoValidacion()).not.toContain('Posible duplicado')
    expect(casilla()).toBeNull()
  })
})

describe('Guardar borrador según D13 (HU-01.2)', () => {
  it('sin referencia ni periodo y con líneas completas: habilitado, guarda y avisa; no suma a ingresos (CP-01.2.1)', async () => {
    responderRpc('guardar_borrador', 101)
    const { w, router } = await abrirFacturacion('/facturacion/nueva', ['analista'])
    await llenarADemanda()
    expect(el<HTMLSelectElement>('#fac-ref').value).toBe('')
    expect(el<HTMLInputElement>('#fac-desde').value).toBe('')
    expect(boton('Guardar borrador')?.disabled).toBe(false)

    // Tras guardar, el servidor devuelve el borrador en la lista: el pie de "Total emitido" no cambia.
    responderTabla('v_facturas_listado', [
      ...FACTURAS,
      { ...FACTURAS[1], id: 101, num: 3891, fecha: '2026-12-05', total: 1850 },
    ])
    await clic('Guardar borrador')
    expect(llamadas('guardar_borrador')).toHaveLength(1)
    expect(llamadas('emitir_factura')).toHaveLength(0)
    expect(llamadas('guardar_borrador')[0]?.[1]).toMatchObject({
      p_id: null,
      p_datos: { num: '3891', cliente_id: 1, contrato_id: null, proyecto_id: null, desde: null, hasta: null },
    })
    expect(avisoActual()).toBe('Borrador 3891 guardado: no cuenta hasta emitirse.')
    expect(router.currentRoute.value.name).toBe('facturacion')
    const fila = Array.from(w.findAll('tbody tr')).find((f) => f.text().includes('3891'))
    expect(fila?.text()).toContain('Borrador')
    expect(w.text()).toContain('7 facturas · 4 emitidas')
    expect(w.find('tfoot').text()).toContain('$5,000.00')
  })

  it('una línea con servicio pero sin precio deshabilita "Guardar borrador" y nombra la línea', async () => {
    await abrirFacturacion('/facturacion/nueva', ['analista'])
    await llenarADemanda()
    expect(boton('Guardar borrador')?.disabled).toBe(false)
    await escribir(PRECIO, '')
    expect(textoValidacion()).toContain('Línea 1: el precio debe ser ≥ $0.')
    expect(boton('Guardar borrador')?.disabled).toBe(true)
    expect(boton('Emitir factura')?.disabled).toBe(true)
  })

  it('sin líneas no se puede guardar el borrador y se pide agregar una', async () => {
    await abrirFacturacion('/facturacion/nueva', ['analista'])
    await llenarADemanda()
    await clic('Quitar')
    expect(textoValidacion()).toContain('Agrega al menos una línea.')
    expect(boton('Guardar borrador')?.disabled).toBe(true)
  })

  it('un mes cerrado o la falta de cliente deshabilitan el borrador (Esc. 2)', async () => {
    await abrirFacturacion('/facturacion/nueva', ['analista'])
    await llenarADemanda()
    await escribir('#fac-fecha', '2026-09-15')
    expect(boton('Guardar borrador')?.disabled).toBe(true)
    await escribir('#fac-fecha', '2026-12-05')
    expect(boton('Guardar borrador')?.disabled).toBe(false)
    await escribir('#fac-cliente', '')
    expect(textoValidacion()).toContain('Elige un cliente.')
    expect(boton('Guardar borrador')?.disabled).toBe(true)
  })
})

describe('Editar un borrador (Esc. 3, CP-01.2.3)', () => {
  beforeEach(() => {
    responderTabla('v_factura_lineas', [{ ...LINEAS[0], id: 31, factura_id: 2, precio: 500, subtotal: 500, descripcion: 'Revisión pendiente' }])
  })

  it('carga sus datos y líneas, no marca su propio número como repetido y queda lista para emitir', async () => {
    await abrirFacturacion('/facturacion/3890/editar', ['analista'])
    expect(document.body.textContent).toContain('Editando el borrador 3890.')
    expect(el<HTMLInputElement>('#fac-num').value).toBe('3890')
    expect(el<HTMLInputElement>('#fac-fecha').value).toBe('2026-12-01')
    expect(el<HTMLSelectElement>('#fac-cliente').value).toBe('1')
    expect(el<HTMLInputElement>('input[aria-label="Descripción de la línea 1"]').value).toBe('Revisión pendiente')
    expect(textoValidacion()).not.toContain('ya existe')
    expect(textoValidacion()).toContain('Lista para emitir.')
    expect(boton('Emitir factura')?.disabled).toBe(false)
  })

  it('cambiar el número a uno ajeno sí lo marca como repetido', async () => {
    await abrirFacturacion('/facturacion/3890/editar', ['analista'])
    await escribir('#fac-num', '3884')
    expect(textoValidacion()).toContain('La factura 3884 ya existe.')
    expect(boton('Emitir factura')?.disabled).toBe(true)
  })

  it('guardar el borrador editado actualiza el mismo id y no crea una factura nueva', async () => {
    responderRpc('guardar_borrador', 2)
    const { w } = await abrirFacturacion('/facturacion/3890/editar', ['analista'])
    await escribir('input[aria-label="Descripción de la línea 1"]', 'Revisión completada')
    await clic('Guardar borrador')
    expect(llamadas('guardar_borrador')).toHaveLength(1)
    expect(llamadas('guardar_borrador')[0]?.[1]).toMatchObject({ p_id: 2, p_datos: { num: '3890' } })
    expect(llamadas('emitir_factura')).toHaveLength(0)
    expect(avisoActual()).toBe('Borrador 3890 guardado: no cuenta hasta emitirse.')
    expect(w.findAll('tbody tr')).toHaveLength(6)
    expect(w.findAll('tbody tr').filter((f) => f.text().includes('3890'))).toHaveLength(1)
  })

  it('emitir el borrador editado mantiene el número y el listado no se duplica', async () => {
    responderRpc('emitir_factura', 2)
    const { w } = await abrirFacturacion('/facturacion/3890/editar', ['analista'])
    responderTabla('v_facturas_listado', FACTURAS.map((f) => (f.num === 3890 ? { ...f, estado: 'emitida', total: 500 } : f)))
    await clic('Emitir factura')
    expect(llamadas('emitir_factura')[0]?.[1]).toMatchObject({ p_id: 2, p_datos: { num: '3890' } })
    expect(avisoActual()).toBe('Factura 3890 emitida.')
    const filas = w.findAll('tbody tr').filter((f) => f.text().includes('3890'))
    expect(filas).toHaveLength(1)
    expect(filas[0]?.text()).toContain('Emitida')
  })

  it('un borrador de un mes cerrado no se puede editar', async () => {
    responderTabla('v_facturas_listado', FACTURAS.map((f) => (f.num === 3890 ? { ...f, mes_cerrado: true } : f)))
    await abrirFacturacion('/facturacion/3890/editar', ['analista'])
    expect(document.body.textContent).toContain('Esta factura ya no se puede editar')
    expect(boton('Emitir factura')).toBeUndefined()
  })
})

describe('Errores del servidor traducidos en el panel', () => {
  it.each([
    ['FACTURA_DUPLICADA', '3891', 'La factura 3891 ya existe.'],
    ['FACTURA_NUM_INVALIDO', null, 'El número de factura debe ser un entero.'],
    ['FECHA_FUTURA', null, 'La fecha no puede ser futura.'],
    ['MES_CERRADO', 'facturas: el mes 2026-09 está cerrado.', 'Sep 2026 está cerrado: no admite registros, cambios, anulaciones ni reversiones.'],
    ['CLIENTE_INACTIVO', null, 'El cliente está inactivo.'],
    ['CLIENTE_UNIFICADO', 'Brickell Dental Group', 'El cliente fue unificado en Brickell Dental Group: factura al cliente destino.'],
    ['REFERENCIA_OTRO_CLIENTE', 'CTR-010', 'El contrato CTR-010 no es de este cliente.'],
    ['CONTRATO_VENCIDO', '2025-12-31', 'El contrato venció el 2025-12-31.'],
    ['PERIODO_INCOMPLETO', null, 'Periodo de servicio: indica ambas fechas o ninguna.'],
    ['LINEA_INVALIDA', '2', 'Línea 2: revisa código, descripción, cantidad y precio.'],
    ['SIN_PERMISO', null, 'No tienes permiso para esta acción.'],
  ])('%s se muestra como «%s»', async (codigo, details, texto) => {
    responderRpc('emitir_factura', null, { code: 'P0001', message: codigo, details })
    const { router } = await abrirFacturacion('/facturacion/nueva', ['analista'])
    await llenarADemanda()
    await clic('Emitir factura')
    expect(el('.itu-note--error').textContent?.trim()).toBe(texto)
    // El panel sigue abierto, sin aviso de éxito y con los botones otra vez disponibles.
    expect(router.currentRoute.value.name).toBe('facturacion-nueva')
    expect(avisoActual()).toBe('')
    expect(boton('Emitir factura')?.disabled).toBe(false)
  })

  it('un fallo de red se explica sin jerga y el error se limpia al reintentar con éxito', async () => {
    responderRpc('guardar_borrador', null, new TypeError('Failed to fetch'))
    const { router } = await abrirFacturacion('/facturacion/nueva', ['analista'])
    await llenarADemanda()
    await clic('Guardar borrador')
    expect(el('.itu-note--error').textContent?.trim()).toBe('No se pudo conectar con el servidor. Revisa tu conexión.')
    responderRpc('guardar_borrador', 101)
    await clic('Guardar borrador')
    expect(router.currentRoute.value.name).toBe('facturacion')
  })
})
