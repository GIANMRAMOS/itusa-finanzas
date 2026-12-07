/**
 * Flujos de las pantallas de maestros con las vistas reales, el router y la guardia reales y Supabase falso.
 * Cubre CP-05.1.1, 05.1.3, 05.1.5, 05.2.1, 05.2.2 (+ HU-05.2 esc. 3), 05.3.1, 05.4.1, 05.4.2, 05.5.4,
 * 06.1.1, 06.2.1, 06.2.4 (aviso D6), 06.3.1, 06.3.2, 06.3.5 y los errores de la BD traducidos.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import {
  reiniciarSupabaseFalso,
  responderRpc,
  responderTabla,
  supabaseFalso,
  ultimaEscritura,
} from '@/__tests__/apoyo/supabaseFalso'
import { abrirMaestro, CLIENTES, datosDeMaestros, desmontarMaestro, PARAMETROS } from '@/__tests__/apoyo/montarMaestros'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeMaestros()
})
afterEach(desmontarMaestro)

const el = <T extends Element = HTMLElement>(selector: string): T => {
  const e = document.body.querySelector<T>(selector)
  if (!e) throw new Error(`No se encontró ${selector}`)
  return e
}
const escribir = async (selector: string, valor: string) => {
  await new DOMWrapper(el(selector)).setValue(valor)
}
const boton = (texto: string): HTMLButtonElement | undefined =>
  Array.from(document.body.querySelectorAll('button')).find((b) => (b.textContent ?? '').trim() === texto)
const clic = async (texto: string) => {
  const b = boton(texto)
  if (!b) throw new Error(`No hay botón "${texto}"`)
  await new DOMWrapper(b).trigger('click')
  await flushPromises()
}
const textoValidacion = () => document.body.querySelector('.app-valid')?.textContent ?? ''
const avisoActual = () => document.body.querySelector('.app-toast')?.textContent?.trim() ?? ''

describe('Clientes: listado', () => {
  it('el subtítulo cuenta clientes y pares duplicados; el chip "Posibles duplicados" los filtra (CP-05.2.1)', async () => {
    const { w } = await abrirMaestro('/maestros/clientes', ['analista'])
    expect(w.text()).toContain('3 clientes · 1 pares posiblemente duplicados')
    const chip = w.findAll('.itu-chip').find((c) => c.text() === 'Posibles duplicados')!
    await chip.trigger('click')
    const filas = w.findAll('tbody tr').map((f) => f.text())
    expect(filas).toHaveLength(2)
    expect(filas.join(' ')).toContain('Reardon Yacht')
    expect(filas.join(' ')).toContain('Reardon Yatch')
    expect(filas.join(' ')).not.toContain('Wynwood')
  })

  it('la búsqueda encuentra por alias (CP-05.2.3)', async () => {
    const { w } = await abrirMaestro('/maestros/clientes', ['analista'])
    await w.find('input[type=search]').setValue('wynwood')
    expect(w.findAll('tbody tr')).toHaveLength(1)
  })

  it('un error de lectura de la BD se muestra traducido', async () => {
    responderTabla('v_clientes_listado', null, { code: '42501' })
    const { w } = await abrirMaestro('/maestros/clientes', ['analista'])
    expect(w.find('.itu-note--error').text()).toBe('No tienes permiso para esta acción.')
  })
})

describe('Clientes: alta y edición (CP-05.1.1, 05.1.3, 05.1.5)', () => {
  it('alta: llama a guardar_cliente con alias, avisa y vuelve al listado', async () => {
    responderRpc('guardar_cliente', 99)
    const { router } = await abrirMaestro('/maestros/clientes/nuevo', ['maestros'])
    expect(boton('Crear cliente')?.disabled).toBe(true)
    await escribir('#cli-nombre', 'Little Havana Bakery')
    await escribir('#cli-tipo', 'nuevo')
    await escribir('#cli-correo', 'ana@lhb.com')
    await escribir('#cli-alias', 'LHB, Little Havana ,,')
    expect(textoValidacion()).toContain('Listo para guardar.')
    expect(boton('Crear cliente')?.disabled).toBe(false)

    await clic('Crear cliente')
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('guardar_cliente', {
      p_id: null,
      p_datos: { nombre: 'Little Havana Bakery', tipo: 'nuevo', estado: 'activo', industria: '', contacto: '', correo: 'ana@lhb.com', notas: '' },
      p_alias: ['LHB', 'Little Havana'],
      p_parecidos: [],
    })
    expect(avisoActual()).toBe('Cliente Little Havana Bakery creado.')
    expect(router.currentRoute.value.name).toBe('clientes')
  })

  it('duplicado exacto bloquea el botón con el texto exacto y no llama a la RPC', async () => {
    await abrirMaestro('/maestros/clientes/nuevo', ['maestros'])
    await escribir('#cli-nombre', 'reardon   YACHT')
    expect(textoValidacion()).toContain('Ya existe «Reardon Yacht» (sin distinguir mayúsculas, espacios ni tildes).')
    expect(boton('Crear cliente')?.disabled).toBe(true)
    expect(supabaseFalso.rpc).not.toHaveBeenCalled()
  })

  it('un parecido exige marcar la casilla y envía el nombre en p_parecidos (CP-05.1.3)', async () => {
    responderRpc('guardar_cliente', 100)
    await abrirMaestro('/maestros/clientes/nuevo', ['maestros'])
    await escribir('#cli-nombre', 'Reardon Yacht Club')
    expect(textoValidacion()).toContain('Se parece a «Reardon Yacht». ¿Es el mismo cliente?')
    expect(boton('Crear cliente')?.disabled).toBe(true)
    await new DOMWrapper(el('.itu-check input')).setValue(true)
    expect(boton('Crear cliente')?.disabled).toBe(false)
    await clic('Crear cliente')
    expect(supabaseFalso.rpc).toHaveBeenCalledWith(
      'guardar_cliente',
      expect.objectContaining({ p_parecidos: expect.arrayContaining(['Reardon Yacht']) }),
    )
  })

  it('un correo inválido es error y el botón sigue deshabilitado aun confirmando', async () => {
    await abrirMaestro('/maestros/clientes/nuevo', ['maestros'])
    await escribir('#cli-nombre', 'Reardon Yacht Club')
    await escribir('#cli-correo', 'mark@reardonyacht')
    expect(textoValidacion()).toContain('El correo «mark@reardonyacht» no es válido.')
    expect(el('.itu-check input')).toBeTruthy()
    expect(boton('Crear cliente')?.disabled).toBe(true)
  })

  it('error del servidor CLIENTE_DUPLICADO se muestra dentro del panel sin cerrarlo', async () => {
    responderRpc('guardar_cliente', null, { code: 'P0001', message: 'CLIENTE_DUPLICADO' })
    const { router } = await abrirMaestro('/maestros/clientes/nuevo', ['maestros'])
    await escribir('#cli-nombre', 'Little Havana Bakery')
    await clic('Crear cliente')
    expect(el('.itu-note--error').textContent).toContain('Ya existe un cliente con ese nombre')
    expect(router.currentRoute.value.name).toBe('clientes-nuevo')
    expect(avisoActual()).toBe('')
    expect(boton('Crear cliente')?.disabled).toBe(false)
  })

  it('edición: precarga los datos y manda p_id; aviso "Cliente actualizado."', async () => {
    responderRpc('guardar_cliente', 3)
    await abrirMaestro('/maestros/clientes/3/editar', ['maestros'])
    expect((el('#cli-nombre') as HTMLInputElement).value).toBe('Wynwood Design Co')
    expect((el('#cli-alias') as HTMLInputElement).value).toBe('Wynwood')
    await escribir('#cli-industria', 'Diseño')
    await clic('Guardar cambios')
    expect(supabaseFalso.rpc).toHaveBeenCalledWith(
      'guardar_cliente',
      expect.objectContaining({ p_id: 3, p_alias: ['Wynwood'], p_datos: expect.objectContaining({ industria: 'Diseño' }) }),
    )
    expect(avisoActual()).toBe('Cliente actualizado.')
  })
})

describe('Clientes: unificar (CP-05.2.2, HU-05.2 esc. 3)', () => {
  const unificado = CLIENTES.map((c) =>
    c.id === 2 ? { ...c, estado: 'inactivo', unificado_en: 1, unificado_en_nombre: 'Reardon Yacht' } : c,
  )

  it('"Unificar en Reardon Yacht" llama a unificar_clientes, avisa, vuelve y el origen ya no es opción activa', async () => {
    responderRpc('unificar_clientes', { facturas: 1, monto: 1200 })
    const { w, router } = await abrirMaestro('/maestros/clientes/2', ['maestros'])
    expect(document.body.textContent).toContain('Unificar suma el historial de «Reardon Yatch» al destino y guarda su nombre como alias. Queda en la bitácora.')
    expect(document.body.textContent).toContain('1 facturas y $1,200.00 pasan al destino; «Reardon Yatch» queda como alias')

    responderTabla('v_clientes_listado', unificado) // lo que devolverá la recarga
    await clic('Unificar en Reardon Yacht')

    expect(supabaseFalso.rpc).toHaveBeenCalledWith('unificar_clientes', { p_origen: 2, p_destino: 1 })
    expect(avisoActual()).toBe('Reardon Yatch unificado en Reardon Yacht.')
    expect(router.currentRoute.value.name).toBe('clientes')
    // Tras recargar: sin pares, y el unificado figura como "Unificado", no como activo.
    expect(w.text()).toContain('3 clientes · 0 pares posiblemente duplicados')
    const fila = w.findAll('tbody tr').find((f) => f.text().includes('Reardon Yatch'))!
    expect(fila.text()).toContain('Unificado en Reardon Yacht')
    await w.findAll('.itu-chip').find((c) => c.text() === 'Activos')!.trigger('click')
    const filasActivas = w.findAll('tbody tr').map((f) => f.text())
    expect(filasActivas).toHaveLength(2)
    expect(filasActivas.join(' ')).not.toContain('Reardon Yatch')
  })

  it('el cliente unificado no se ofrece en el selector de un contrato nuevo', async () => {
    responderTabla('v_clientes_listado', unificado)
    await abrirMaestro('/maestros/contratos/nuevo', ['maestros'])
    const opciones = Array.from(el('#ctr-cliente').querySelectorAll('option')).map((o) => o.textContent)
    expect(opciones).toEqual(['Elige un cliente', 'Reardon Yacht', 'Wynwood Design Co'])
  })

  it('un error al unificar (CLIENTE_YA_UNIFICADO) se muestra y el panel sigue abierto', async () => {
    responderRpc('unificar_clientes', null, { code: 'P0001', message: 'CLIENTE_YA_UNIFICADO' })
    const { router } = await abrirMaestro('/maestros/clientes/2', ['maestros'])
    await clic('Unificar en Reardon Yacht')
    expect(el('.itu-note--error').textContent).toContain('Ese cliente ya fue unificado en otro.')
    expect(router.currentRoute.value.name).toBe('clientes-detalle')
  })

  it('la ficha de un cliente ya unificado no ofrece editar ni unificar', async () => {
    responderTabla('v_clientes_listado', unificado)
    await abrirMaestro('/maestros/clientes/2', ['maestros'])
    const panel = el('.app-drawer')
    expect(panel.textContent).toContain('Unificado en Reardon Yacht')
    expect(boton('Editar cliente')).toBeUndefined()
    expect(panel.textContent).not.toContain('Posibles duplicados')
    expect(Array.from(panel.querySelectorAll('button')).some((b) => b.textContent?.includes('Unificar en'))).toBe(false)
  })
})

describe('Servicios (CP-05.3.1, 05.3.5)', () => {
  it('alta de CI:BK:LA: deduce la línea, inserta y avisa', async () => {
    responderTabla('servicios', [])
    responderTabla('servicios', [])
    await abrirMaestro('/maestros/servicios/nuevo', ['maestros'])
    await escribir('#srv-codigo', 'ci:bk:la')
    await escribir('#srv-nombre', 'Restauración de respaldo')
    await escribir('#srv-precio', '350')
    expect(document.body.textContent).toContain('Cloud IT Services for Business · Mano de obra')
    await clic('Guardar')
    expect(ultimaEscritura('servicios')).toMatchObject({
      tipo: 'insert',
      payload: { codigo: 'CI:BK:LA', nombre: 'Restauración de respaldo', unidad: 'Servicio', precio_ref: 350, notas: null },
    })
    expect(avisoActual()).toBe('Servicio CI:BK:LA guardado.')
  })

  it('un código repetido bloquea Guardar con el texto exacto', async () => {
    await abrirMaestro('/maestros/servicios/nuevo', ['maestros'])
    await escribir('#srv-codigo', 'MI:HD:LA')
    await escribir('#srv-nombre', 'Otro servicio')
    await escribir('#srv-precio', '10')
    expect(textoValidacion()).toContain('El código MI:HD:LA ya existe.')
    expect(boton('Guardar')?.disabled).toBe(true)
  })

  it('el chip de línea NC filtra el catálogo (CP-05.3.6)', async () => {
    const { w } = await abrirMaestro('/maestros/servicios', ['analista'])
    expect(w.findAll('tbody tr')).toHaveLength(2)
    await w.findAll('.itu-chip').find((c) => c.text() === 'Network Cabling (NC)')!.trigger('click')
    expect(w.findAll('tbody tr')).toHaveLength(1)
    expect(w.find('tbody').text()).toContain('NC:CB:LA')
  })
})

describe('Contratos (CP-05.4.1, 05.4.2)', () => {
  const llenar = async () => {
    await escribir('#ctr-cliente', '3')
    await escribir('#ctr-servicio', 'MI:HD:LA')
    await escribir('#ctr-inicio', '2026-12-01')
    await escribir('#ctr-fin', '2027-11-30')
    await escribir('#ctr-fee', '1200')
  }

  it('el listado cuenta incompletos en el título y suma el pie', async () => {
    const { w } = await abrirMaestro('/maestros/contratos', ['analista'])
    expect(w.text()).toContain('1 de 1 contratos tienen datos incompletos')
    expect(w.find('tfoot').text()).toContain('$14,400.00')
  })

  it('alta: vista previa Vigente, valor anual, inserta con nulos y avisa "Contrato guardado."', async () => {
    await abrirMaestro('/maestros/contratos/nuevo', ['maestros'])
    await llenar()
    await escribir('#ctr-horas', '10')
    await escribir('#ctr-extra', '70')
    expect(document.body.textContent).toContain('Valor anual: $14,400.00')
    expect(el('.app-drawer').textContent).toContain('Vigente')
    // Wynwood ya tiene CTR-001 sin fecha fin: se superpone, así que exige confirmar.
    expect(textoValidacion()).toContain('Se superpone con CTR-001 (2026-01-01 a sin fin) del mismo cliente.')
    expect(boton('Guardar')?.disabled).toBe(true)
    await new DOMWrapper(el('.itu-check input')).setValue(true)
    await clic('Guardar')
    expect(ultimaEscritura('contratos')).toMatchObject({
      tipo: 'insert',
      payload: { cliente_id: 3, servicio_codigo: 'MI:HD:LA', inicio: '2026-12-01', fin: '2027-11-30', fee: 1200, horas_incluidas: 10, tarifa_extra: 70, notas: null },
    })
    expect(avisoActual()).toBe('Contrato guardado.')
  })

  it('CP-10.1.5: el detalle de un contrato migrado trae la nota del fee derivado y sin fecha fin', async () => {
    await abrirMaestro('/maestros/contratos/1', ['analista'])
    const panel = el('.app-drawer').textContent ?? ''
    expect(panel).toContain('Contrato migrado: el fee se derivó de la facturación recurrente de QuickBooks, sin fecha fin ni bolsa de horas.')
    expect(panel).toContain('Sin fecha fin')
  })

  it('un contrato nuevo no trae la nota de migrado', async () => {
    await abrirMaestro('/maestros/contratos/nuevo', ['maestros'])
    expect(el('.app-drawer').textContent).not.toContain('Contrato migrado')
  })

  it('horas incluidas sin tarifa extra: error y Guardar deshabilitado', async () => {
    await abrirMaestro('/maestros/contratos/nuevo', ['maestros'])
    await llenar()
    await escribir('#ctr-horas', '10')
    expect(textoValidacion()).toContain('Con horas incluidas, indica la tarifa por hora extra.')
    expect(boton('Guardar')?.disabled).toBe(true)
  })

  it('contrato sin fecha fin: advertencia que exige confirmar', async () => {
    await abrirMaestro('/maestros/contratos/nuevo', ['maestros'])
    await llenar()
    await escribir('#ctr-fin', '')
    expect(textoValidacion()).toContain('Sin fecha fin: el contrato no podrá marcarse como vencido.')
    expect(boton('Guardar')?.disabled).toBe(true)
    await new DOMWrapper(el('.itu-check input')).setValue(true)
    expect(boton('Guardar')?.disabled).toBe(false)
  })
})

describe('Proyectos (CP-05.5.4)', () => {
  it('cerrar con egresos pendientes: el error de la BD se traduce con el monto y el panel sigue abierto', async () => {
    responderTabla('proyectos', null, { code: 'P0001', message: 'PROYECTO_CON_PENDIENTES', details: '1250.5' })
    const { router } = await abrirMaestro('/maestros/proyectos/1/editar', ['maestros'])
    await escribir('#pry-estado', 'cerrado')
    await clic('Guardar')
    expect(el('.itu-note--error').textContent).toContain('No se puede cerrar: tiene $1,250.50 en egresos pendientes de aprobación.')
    expect(router.currentRoute.value.name).toBe('proyectos-editar')
    expect(ultimaEscritura('proyectos')).toMatchObject({ tipo: 'update', payload: { estado: 'cerrado' }, filtros: [['id', 1]] })
  })

  it('la ficha muestra la alerta de sobrecosto y el enlace a "Nueva factura del proyecto" según permiso (CP-05.6.2, 05.6.4)', async () => {
    await abrirMaestro('/maestros/proyectos/1', ['analista'])
    expect(document.body.textContent).toContain('Sobrecosto: el costo real supera el presupuesto en $500.00 (7.1%).')
    const enlace = Array.from(document.body.querySelectorAll('a')).find((a) => a.textContent?.trim() === 'Nueva factura del proyecto')
    expect(enlace?.getAttribute('href')).toContain('/facturacion/nueva')
    expect(enlace?.getAttribute('href')).toContain('cliente=3')
    expect(enlace?.getAttribute('href')).toContain('proyecto=1')
  })
})

describe('Personal (CP-06.1.1)', () => {
  it('el listado muestra "vía egresos" del subcontratado y el pie de planilla sin él (CP-06.1.4, 06.1.5)', async () => {
    const { w } = await abrirMaestro('/maestros/personal', ['analista'])
    const filaSub = w.findAll('tbody tr').find((f) => f.text().includes('Lucía Gómez'))!
    expect(filaSub.text()).toContain('vía egresos')
    const pie = w.find('tfoot').text()
    expect(pie).toContain('Planilla')
    expect(pie).toContain('$4,000.00')
    expect(pie).toContain('$4,900.00')
    expect(pie).not.toContain('$6,000.00')
  })

  it('alta 4000/20/100/160: muestra $4,900.00 y $30.63 y guarda el payload', async () => {
    await abrirMaestro('/maestros/personal/nuevo', ['maestros'])
    await escribir('#tec-nombre', 'Marta Díaz')
    await escribir('#tec-pago', '4000')
    await escribir('#tec-cargas', '20')
    await escribir('#tec-otros', '100')
    await escribir('#tec-horas', '160')
    expect(el('#tec-mensual, .app-ro')).toBeTruthy()
    expect(document.body.textContent).toContain('$4,900.00')
    expect(document.body.textContent).toContain('$30.63')
    await clic('Guardar')
    expect(ultimaEscritura('tecnicos')).toMatchObject({
      tipo: 'insert',
      payload: { nombre: 'Marta Díaz', puesto: null, tipo: 'planilla', pago: 4000, cargas_pct: 20, otros: 100, horas_productivas: 160, notas: null },
    })
    expect(avisoActual()).toBe('Técnico guardado.')
  })

  it('cargas de 120 bloquea Guardar (CP-06.1.2)', async () => {
    await abrirMaestro('/maestros/personal/nuevo', ['maestros'])
    await escribir('#tec-nombre', 'Marta Díaz')
    await escribir('#tec-pago', '4000')
    await escribir('#tec-cargas', '120')
    await escribir('#tec-horas', '160')
    expect(textoValidacion()).toContain('Las cargas deben estar entre 0% y 100%.')
    expect(boton('Guardar')?.disabled).toBe(true)
  })

  it('subcontratado sin horas se guarda con horas_productivas null (CP-06.1.4)', async () => {
    await abrirMaestro('/maestros/personal/nuevo', ['maestros'])
    await escribir('#tec-nombre', 'Pedro Soto')
    await escribir('#tec-tipo', 'subcontratado')
    await escribir('#tec-pago', '1500')
    expect(textoValidacion()).toContain('Subcontratado: su costo hora no aplica; se costea por sus pagos en egresos.')
    await clic('Guardar')
    expect(ultimaEscritura('tecnicos')).toMatchObject({ payload: { tipo: 'subcontratado', horas_productivas: null } })
  })
})

describe('Categorías de gasto (CP-06.2.1, 06.2.4 aviso D6)', () => {
  it('reclasificar directo → general avisa del impacto, exige confirmar y guarda grupo null', async () => {
    await abrirMaestro('/maestros/categorias/1', ['maestros'])
    expect(boton('Guardar')?.disabled).toBe(false)
    await escribir('#cat-naturaleza', 'general')
    const v = textoValidacion()
    expect(v).toContain('2 egresos de meses abiertos, $1,500.00, cambian de naturaleza; los meses cerrados no se modifican.')
    expect(v).toContain('Deja de ser directo y tiene 1 egresos vinculados: el vínculo dejará de contar en márgenes.')
    expect(v).toContain('Reclasificar entre directos y generales mueve $1,500.00 sin cambiar la utilidad operativa.')
    expect(boton('Guardar')?.disabled).toBe(true)
    await new DOMWrapper(el('.itu-check input')).setValue(true)
    await clic('Guardar')
    expect(ultimaEscritura('categorias_gasto')).toMatchObject({
      tipo: 'update',
      payload: { categoria: 'Compras', subcategoria: 'Hardware', naturaleza: 'general', grupo: null },
      filtros: [['id', 1]],
    })
    expect(avisoActual()).toBe('Subcategoría guardada.')
  })

  it('nueva subcategoría directa sin grupo bloquea Guardar (CP-06.2.2)', async () => {
    await abrirMaestro('/maestros/categorias/nueva', ['maestros'])
    await escribir('#cat-categoria', 'Compras')
    await escribir('#cat-sub', 'Viáticos de proyecto')
    expect(textoValidacion()).toContain('Una subcategoría directa necesita grupo.')
    expect(boton('Guardar')?.disabled).toBe(true)
    await escribir('#cat-grupo', 'otros_directos')
    expect(boton('Guardar')?.disabled).toBe(false)
  })

  it('subcategoría repetida (CP-06.2.3)', async () => {
    await abrirMaestro('/maestros/categorias/nueva', ['maestros'])
    await escribir('#cat-categoria', 'Compras')
    await escribir('#cat-sub', 'hardware')
    expect(textoValidacion()).toContain('La subcategoría «hardware» ya existe.')
  })
})

describe('Parámetros (CP-06.3.1, 06.3.2, 06.3.5)', () => {
  it('cambiar el umbral a 1500 habilita Guardar, actualiza la fila y avisa', async () => {
    await abrirMaestro('/maestros/parametros', ['maestros'])
    expect(boton('Guardar parámetros')?.disabled).toBe(true)
    expect(boton('Descartar cambios')).toBeUndefined()
    await escribir('#par-umbral', '1500')
    expect(boton('Guardar parámetros')?.disabled).toBe(false)
    await clic('Guardar parámetros')
    expect(ultimaEscritura('parametros')).toMatchObject({
      tipo: 'update',
      payload: { fraccion: 0.25, minimo: 0.5, tarifa: 85, umbral: 1500, alerta_dias: 30 },
      filtros: [['id', 1]],
    })
    expect(avisoActual()).toBe('Parámetros guardados.')
  })

  it('fracción 0 muestra el error y deja Guardar deshabilitado', async () => {
    await abrirMaestro('/maestros/parametros', ['maestros'])
    await escribir('#par-fraccion', '0')
    expect(textoValidacion()).toContain('La fracción facturable debe estar entre 0.01 y 1 h.')
    expect(boton('Guardar parámetros')?.disabled).toBe(true)
  })

  it('un mínimo no múltiplo es solo advertencia: no bloquea', async () => {
    await abrirMaestro('/maestros/parametros', ['maestros'])
    await escribir('#par-minimo', '0.6')
    expect(textoValidacion()).toContain('El mínimo no es múltiplo de la fracción: habrá redondeos irregulares.')
    expect(boton('Guardar parámetros')?.disabled).toBe(false)
    expect(document.body.querySelector('.itu-check')).toBeNull()
  })

  it('descartar cambios restaura los valores; escribir y volver al original deja sin cambios', async () => {
    await abrirMaestro('/maestros/parametros', ['maestros'])
    await escribir('#par-umbral', '1500')
    expect(boton('Descartar cambios')).toBeDefined()
    await clic('Descartar cambios')
    expect((el('#par-umbral') as HTMLInputElement).value).toBe(String(PARAMETROS.umbral))
    expect(boton('Guardar parámetros')?.disabled).toBe(true)
    await escribir('#par-umbral', '2000')
    await escribir('#par-umbral', '1000')
    expect(boton('Guardar parámetros')?.disabled).toBe(true)
    expect(boton('Descartar cambios')).toBeUndefined()
  })

  it('muestra "Meses migrados cerrados hasta" en lectura y las tablas de equivalencias', async () => {
    const { w } = await abrirMaestro('/maestros/parametros', ['maestros'])
    expect(w.text()).toContain('Ago 2026')
    expect(w.text()).toContain('Recurrente (anual)')
    expect(w.text()).toContain('Managed IT Services for Business')
  })

  it('un 42501 al guardar se muestra traducido', async () => {
    responderTabla('parametros', PARAMETROS)
    const { w } = await abrirMaestro('/maestros/parametros', ['maestros'])
    await escribir('#par-umbral', '1500')
    responderTabla('parametros', null, { code: '42501' })
    await clic('Guardar parámetros')
    expect(w.find('.itu-note--error').text()).toBe('No tienes permiso para esta acción.')
    expect(avisoActual()).toBe('')
  })
})
