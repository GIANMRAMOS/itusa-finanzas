/**
 * Panel "Registrar horas": CP-03.1.1 a CP-03.1.6, la barra de consumo de la bolsa, el origen de solo lectura,
 * los errores del servidor y los permisos por rol.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { avisoActual, boton, clic, el, escribir, llamadas, textoValidacion } from '@/__tests__/apoyo/interaccion'
import {
  abrirHoras,
  datosDeHoras,
  desmontar,
  FACTURA_3884_OTRO,
  FACTURA_3886,
  FACTURA_3890,
  LINEAS_3884_OTRO,
  LINEAS_3886,
} from '@/__tests__/apoyo/montarHoras'
import { esperarBusqueda, responderFactura } from '@/__tests__/apoyo/montarEgresos'
import { reiniciarSupabaseFalso, responderRpc } from '@/__tests__/apoyo/supabaseFalso'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeHoras()
})
afterEach(desmontar)

const confirmarAdvertencias = async (): Promise<void> => {
  await new DOMWrapper(el('input[type="checkbox"]')).setValue(true)
}
const panel = (): string => document.querySelector('.app-drawer')?.textContent ?? ''

/** Llena el ticket válido de CP-03.1.1 (T01, Brickell, CTR-007, 5.25 h); la fecha 12-04 evita la jornada del 12-05. */
async function llenarValido(): Promise<void> {
  await escribir('#hor-codigo', 'NJ-48213')
  await escribir('#hor-fecha', '2026-12-04')
  await escribir('#hor-tecnico', '1')
  await escribir('#hor-cliente', '1')
  await escribir('#hor-referencia', 'CTR-007')
  await escribir('#hor-servicio', 'MI:HD:LA')
  await escribir('#hor-horas', '5.25')
}

describe('Apertura del formulario', () => {
  it('abre con la fecha de hoy, Registrar horas deshabilitado y la ayuda con los errores', async () => {
    await abrirHoras('/horas/nuevo', ['analista'])
    expect(el<HTMLInputElement>('#hor-fecha').value).toBe('2026-12-05')
    expect(boton('Registrar horas')?.disabled).toBe(true)
    expect(textoValidacion()).toContain('Indica el número de ticket.')
    expect(textoValidacion()).toContain('Elige un técnico.')
    expect(panel()).toMatch(/Registrar está deshabilitado: corrige \d+ errores\./)
  })

  it('el origen es de solo lectura: NinjaOne sin referencia y Proyecto con PRY-1287', async () => {
    await abrirHoras('/horas/nuevo', ['analista'])
    expect(document.querySelector('#hor-origen')).toBeNull()
    const origen = (): string => Array.from(document.querySelectorAll('.app-ro')).find((e) => e.textContent?.includes('Origen'))?.textContent ?? ''
    expect(origen()).toContain('NinjaOne')
    await escribir('#hor-cliente', '1')
    await escribir('#hor-referencia', 'PRY-1287')
    expect(origen()).toContain('Proyecto')
  })

  it('el técnico lista solo activos, el cliente solo vigentes y la referencia solo contratos y proyectos del cliente en curso', async () => {
    await abrirHoras('/horas/nuevo', ['analista'])
    const textos = (selector: string): string[] => Array.from(el<HTMLSelectElement>(selector).options).map((o) => o.text)
    expect(textos('#hor-tecnico')).toEqual([
      'Elige un técnico', 'Carlos Medina · Técnico', 'Marta Ruiz · Planilla', 'Pedro Soto · Subcontratado', 'Lucía Vega · Planilla',
    ])
    expect(textos('#hor-cliente')).not.toContain('Brickell Dental')
    await escribir('#hor-cliente', '1')
    expect(textos('#hor-referencia')).toEqual(['Sin referencia (a demanda)', 'CTR-007 · Vigente', 'CTR-012 · Vencido', 'PRY-1287 · Migración a la nube'])
  })

  it('cambiar el cliente limpia la referencia', async () => {
    await abrirHoras('/horas/nuevo', ['analista'])
    await escribir('#hor-cliente', '1')
    await escribir('#hor-referencia', 'CTR-007')
    await escribir('#hor-cliente', '2')
    expect(el<HTMLSelectElement>('#hor-referencia').value).toBe('')
  })
})

describe('Registro válido (CP-03.1.1)', () => {
  it('con datos válidos muestra el cálculo, registra, avisa y vuelve a Horas', async () => {
    responderRpc('registrar_horas', 99)
    const { router } = await abrirHoras('/horas/nuevo', ['analista'])
    await llenarValido()
    expect(textoValidacion()).toContain('Listo para registrar.')
    expect(el('.app-big').textContent).toContain('5.25 h')
    expect(el('.app-big').textContent).toContain('$70.00/h · valor $367.50 · costo $182.18 · margen $185.32')
    expect(boton('Registrar horas')?.disabled).toBe(false)
    await clic('Registrar horas')
    expect(llamadas('registrar_horas')[0]![1]).toEqual({
      p_datos: {
        codigo: 'NJ-48213', fecha: '2026-12-04', tecnico_id: 1, cliente_id: 1, contrato_id: 1, proyecto_id: null,
        servicio_codigo: 'MI:HD:LA', horas: '5.25', ajuste: null, descripcion: null, linea_factura: null,
      },
      p_advertencias: [],
    })
    expect(avisoActual()).toBe('Horas registradas: 5.25 h a cobrar.')
    expect(router.currentRoute.value.name).toBe('horas')
  })

  it('un ticket de un proyecto envía proyecto_id y el ajuste manual cambia las horas a cobrar', async () => {
    responderRpc('registrar_horas', 100)
    await abrirHoras('/horas/nuevo', ['analista'])
    await escribir('#hor-codigo', 'NJ-50000')
    await escribir('#hor-fecha', '2026-12-04')
    await escribir('#hor-tecnico', '1')
    await escribir('#hor-cliente', '1')
    await escribir('#hor-referencia', 'PRY-1287')
    await escribir('#hor-servicio', 'BI:PC:LA')
    await escribir('#hor-horas', '5')
    await escribir('#hor-ajuste', '2')
    expect(el('.app-big').textContent).toContain('2.00 h')
    await clic('Registrar horas')
    const datos = (llamadas('registrar_horas')[0]![1] as { p_datos: Record<string, unknown> }).p_datos
    expect(datos).toMatchObject({ contrato_id: null, proyecto_id: 1, ajuste: '2' })
    expect(avisoActual()).toBe('Horas registradas: 2.00 h a cobrar.')
  })
})

describe('Errores de validación (CP-03.1.2 y CP-03.1.3)', () => {
  it('reúne los errores del prototipo y deja Registrar horas deshabilitado', async () => {
    await abrirHoras('/horas/nuevo', ['analista'])
    await escribir('#hor-codigo', 'NJ-48188')
    await escribir('#hor-tecnico', '11')
    await escribir('#hor-cliente', '1')
    await escribir('#hor-referencia', 'PRY-1287')
    await escribir('#hor-horas', '14')
    expect(textoValidacion()).toContain('El ticket NJ-48188 ya está registrado.')
    expect(textoValidacion()).toContain('Falta el costo hora de Lucía Vega: completa sus horas productivas en Personal.')
    expect(textoValidacion()).toContain('Elige un código de servicio.')
    expect(textoValidacion()).toContain('Máximo 12 h por ticket.')
    expect(boton('Registrar horas')?.disabled).toBe(true)
  })

  it('un código repetido con otra capitalización o espacios es duplicado', async () => {
    await abrirHoras('/horas/nuevo', ['analista'])
    await escribir('#hor-codigo', ' nj-48188 ')
    expect(textoValidacion()).toContain('El ticket nj-48188 ya está registrado.')
  })

  it('un mes cerrado y una fecha futura se rechazan', async () => {
    await abrirHoras('/horas/nuevo', ['analista'])
    await escribir('#hor-fecha', '2026-09-10')
    expect(textoValidacion()).toContain('El mes de 2026-09-10 está cerrado.')
    await escribir('#hor-fecha', '2026-12-06')
    expect(textoValidacion()).toContain('La fecha no puede ser futura.')
  })

  it('un contrato vencido por la fecha del ticket se rechaza', async () => {
    await abrirHoras('/horas/nuevo', ['analista'])
    await escribir('#hor-cliente', '1')
    await escribir('#hor-fecha', '2026-12-01')
    await escribir('#hor-referencia', 'CTR-012')
    expect(textoValidacion()).toContain('El contrato CTR-012 está vencido.')
  })
})

describe('Técnico subcontratado (CP-03.1.4) y jornada (CP-03.1.5)', () => {
  it('el subcontratado solo informa, no pide costo hora y el costo sale "vía egresos"', async () => {
    await abrirHoras('/horas/nuevo', ['analista'])
    await escribir('#hor-tecnico', '9')
    await escribir('#hor-horas', '2')
    expect(textoValidacion()).toContain('Pedro Soto es subcontratado: su costo se registra por sus pagos en egresos.')
    expect(textoValidacion()).not.toContain('Falta el costo hora')
    expect(el('.app-big').textContent).toContain('costo vía egresos')
  })

  it('pasar de 16 h en el día exige confirmar y envía la advertencia revisada', async () => {
    responderRpc('registrar_horas', 101)
    await abrirHoras('/horas/nuevo', ['analista'])
    await llenarValido()
    await escribir('#hor-fecha', '2026-12-05')
    expect(textoValidacion()).toContain('Carlos Medina pasaría de 16 h el 2026-12-05 (17.25 h).')
    expect(boton('Registrar horas')?.disabled).toBe(true)
    expect(panel()).toContain('Marca «Revisé las advertencias…» para habilitar el registro.')
    await confirmarAdvertencias()
    expect(boton('Registrar horas')?.disabled).toBe(false)
    await clic('Registrar horas')
    const enviado = llamadas('registrar_horas')[0]![1] as { p_advertencias: string[] }
    expect(enviado.p_advertencias).toEqual(['Carlos Medina pasaría de 16 h el 2026-12-05 (17.25 h).'])
  })
})

describe('Línea de factura (CP-03.1.6)', () => {
  it('una línea de otro cliente es error', async () => {
    responderFactura(FACTURA_3884_OTRO, LINEAS_3884_OTRO)
    await abrirHoras('/horas/nuevo', ['analista'])
    await llenarValido()
    await escribir('#hor-linea', '3884-1')
    await esperarBusqueda()
    expect(textoValidacion()).toContain('La línea 3884-1 es de otro cliente.')
    expect(boton('Registrar horas')?.disabled).toBe(true)
  })

  it('una línea inexistente es error', async () => {
    responderFactura(FACTURA_3886, LINEAS_3886)
    await abrirHoras('/horas/nuevo', ['analista'])
    await llenarValido()
    await escribir('#hor-linea', '3886-9')
    await esperarBusqueda()
    expect(textoValidacion()).toContain('La línea de factura 3886-9 no existe.')
  })

  it('una factura en borrador es error', async () => {
    responderFactura(FACTURA_3890, [])
    await abrirHoras('/horas/nuevo', ['analista'])
    await llenarValido()
    await escribir('#hor-linea', '3890-1')
    await esperarBusqueda()
    expect(textoValidacion()).toContain('La factura de la línea 3890-1 no está emitida.')
  })

  it('una línea de otra referencia es advertencia y viaja en el registro tras confirmar', async () => {
    responderFactura(FACTURA_3886, LINEAS_3886)
    responderRpc('registrar_horas', 102)
    await abrirHoras('/horas/nuevo', ['analista'])
    await llenarValido()
    await escribir('#hor-linea', '3886-1')
    await esperarBusqueda()
    expect(textoValidacion()).toContain('La línea 3886-1 es de otra referencia (a demanda).')
    expect(boton('Registrar horas')?.disabled).toBe(true)
    await confirmarAdvertencias()
    expect(boton('Registrar horas')?.disabled).toBe(false)
    await clic('Registrar horas')
    const enviado = llamadas('registrar_horas')[0]![1] as { p_datos: { linea_factura: string }; p_advertencias: string[] }
    expect(enviado.p_datos.linea_factura).toBe('3886-1')
    expect(enviado.p_advertencias).toEqual(['La línea 3886-1 es de otra referencia (a demanda).'])
  })

  it('un formato inválido se avisa sin consultar la factura', async () => {
    await abrirHoras('/horas/nuevo', ['analista'])
    await escribir('#hor-linea', 'abc')
    expect(textoValidacion()).toContain('Escribe la línea como número de factura y línea (ej. 3883-1).')
  })
})

describe('Errores del servidor y permisos', () => {
  it('muestra el error traducido del servidor y no cierra el panel', async () => {
    responderRpc('registrar_horas', null, { code: 'P0001', message: 'TICKET_DUPLICADO', details: 'NJ-48213' })
    const { router } = await abrirHoras('/horas/nuevo', ['analista'])
    await llenarValido()
    await clic('Registrar horas')
    expect(panel()).toContain('El ticket NJ-48213 ya está registrado.')
    expect(router.currentRoute.value.name).toBe('horas-nuevo')
    expect(boton('Registrar horas')?.disabled).toBe(false)
  })

  it('el mes cerrado que rechaza la base de datos se muestra con el mes', async () => {
    responderRpc('registrar_horas', null, { code: 'P0001', message: 'MES_CERRADO', details: 'tickets: el mes 2026-09 está cerrado.' })
    await abrirHoras('/horas/nuevo', ['analista'])
    await llenarValido()
    await clic('Registrar horas')
    expect(panel()).toContain('Sep 2026 está cerrado')
  })

  it.each(['gerencia', 'aprobador', 'cierre', 'maestros', 'admin'])('el rol %s no entra a /horas/nuevo: va a sin-permiso', async (rol) => {
    const { router } = await abrirHoras('/horas/nuevo', [rol])
    expect(router.currentRoute.value.name).toBe('sin-permiso')
  })
})

describe('Barra de consumo de la bolsa', () => {
  it('con CTR-007 en un mes con consumo muestra la barra con el excedente por facturar', async () => {
    await abrirHoras('/horas/nuevo', ['analista'])
    await escribir('#hor-fecha', '2026-11-25')
    await escribir('#hor-cliente', '1')
    await escribir('#hor-referencia', 'CTR-007')
    await escribir('#hor-horas', '2')
    const barra = el('.app-prog')
    expect(barra.textContent).toContain('13.50 de 10.00 h consumidas en Nov 2026; con este ticket 15.50 h; 5.50 h excedentes × $70.00 = $385.00 por facturar')
    expect(barra.querySelector('.over')?.classList.contains('excedente')).toBe(true)
  })

  it('sin contrato con bolsa no hay barra', async () => {
    await abrirHoras('/horas/nuevo', ['analista'])
    await escribir('#hor-cliente', '1')
    await escribir('#hor-referencia', 'PRY-1287')
    expect(document.querySelector('.app-prog')).toBeNull()
  })
})

describe('Bordes de horas en el formulario', () => {
  it('horas con coma decimal: calcula igual y viaja con punto', async () => {
    responderRpc('registrar_horas', 101)
    await abrirHoras('/horas/nuevo', ['analista'])
    await llenarValido()
    await escribir('#hor-horas', '5,25')
    expect(el('.app-big').textContent).toContain('5.25 h')
    expect(boton('Registrar horas')?.disabled).toBe(false)
    await clic('Registrar horas')
    const datos = (llamadas('registrar_horas')[0]![1] as { p_datos: Record<string, unknown> }).p_datos
    expect(datos.horas).toBe('5.25')
  })

  it.each(['0', '-2'])('%s horas deshabilita el registro y no llama a la RPC', async (h) => {
    await abrirHoras('/horas/nuevo', ['analista'])
    await llenarValido()
    await escribir('#hor-horas', h)
    expect(textoValidacion()).toContain('Las horas deben ser mayores que 0.')
    expect(boton('Registrar horas')?.disabled).toBe(true)
    expect(llamadas('registrar_horas')).toHaveLength(0)
  })

  it('un ajuste de 0 es válido y se cobra 0.00 h', async () => {
    await abrirHoras('/horas/nuevo', ['analista'])
    await llenarValido()
    await escribir('#hor-ajuste', '0')
    expect(el('.app-big').textContent).toContain('0.00 h')
    expect(boton('Registrar horas')?.disabled).toBe(false)
  })
})
