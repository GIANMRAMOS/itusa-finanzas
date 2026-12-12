/**
 * Flujos de las pantallas de maestros con las vistas reales, el router y la guardia reales y Supabase falso.
 * Cubre CP-05.1.1, 05.1.3, 05.1.5, 05.2.1, 05.3.1, 05.4.1, 05.4.2, 05.5.4,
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
import { abrirMaestro, CLIENTES, datosDeMaestros, desmontarMaestro, PARAMETROS, textosDeAcciones } from '@/__tests__/apoyo/montarMaestros'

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
    const { w } = await abrirMaestro('/maestros/clientes', ['finanzas'])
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
    const { w } = await abrirMaestro('/maestros/clientes', ['finanzas'])
    await w.find('input[type=search]').setValue('wynwood')
    expect(w.findAll('tbody tr')).toHaveLength(1)
  })

  it('un error de lectura de la BD se muestra traducido', async () => {
    responderTabla('v_clientes_listado', null, { code: '42501' })
    const { w } = await abrirMaestro('/maestros/clientes', ['finanzas'])
    expect(w.find('.itu-note--error').text()).toBe('No tienes permiso para esta acción.')
  })
})

describe('Clientes: alta y edición (CP-05.1.1, 05.1.3, 05.1.5)', () => {
  it('alta: llama a guardar_cliente con alias, avisa y vuelve al listado', async () => {
    responderRpc('guardar_cliente', 99)
    const { router } = await abrirMaestro('/maestros/clientes/nuevo', ['admin'])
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
    await abrirMaestro('/maestros/clientes/nuevo', ['admin'])
    await escribir('#cli-nombre', 'reardon   YACHT')
    expect(textoValidacion()).toContain('Ya existe «Reardon Yacht» (sin distinguir mayúsculas, espacios ni tildes).')
    expect(boton('Crear cliente')?.disabled).toBe(true)
    expect(supabaseFalso.rpc).not.toHaveBeenCalled()
  })

  it('un parecido exige marcar la casilla y envía el nombre en p_parecidos (CP-05.1.3)', async () => {
    responderRpc('guardar_cliente', 100)
    await abrirMaestro('/maestros/clientes/nuevo', ['admin'])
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
    await abrirMaestro('/maestros/clientes/nuevo', ['admin'])
    await escribir('#cli-nombre', 'Reardon Yacht Club')
    await escribir('#cli-correo', 'mark@reardonyacht')
    expect(textoValidacion()).toContain('El correo «mark@reardonyacht» no es válido.')
    expect(el('.itu-check input')).toBeTruthy()
    expect(boton('Crear cliente')?.disabled).toBe(true)
  })

  it('error del servidor CLIENTE_DUPLICADO se muestra dentro del panel sin cerrarlo', async () => {
    responderRpc('guardar_cliente', null, { code: 'P0001', message: 'CLIENTE_DUPLICADO' })
    const { router } = await abrirMaestro('/maestros/clientes/nuevo', ['admin'])
    await escribir('#cli-nombre', 'Little Havana Bakery')
    await clic('Crear cliente')
    expect(el('.itu-note--error').textContent).toContain('Ya existe un cliente con ese nombre')
    expect(router.currentRoute.value.name).toBe('clientes-nuevo')
    expect(avisoActual()).toBe('')
    expect(boton('Crear cliente')?.disabled).toBe(false)
  })

  it('edición: precarga los datos y manda p_id; aviso "Cliente actualizado."', async () => {
    responderRpc('guardar_cliente', 3)
    await abrirMaestro('/maestros/clientes/3/editar', ['admin'])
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

describe('Servicios (CP-05.3.1, 05.3.5)', () => {
  it('alta de CI:BK:LA: deduce la línea, inserta y avisa', async () => {
    responderTabla('servicios', [])
    responderTabla('subservicios', [])
    await abrirMaestro('/maestros/servicios/nuevo', ['admin'])
    await escribir('#srv-linea-sel', 'CI')
    await escribir('#srv-subservicio', '__nuevo__')
    await escribir('#srv-sub-codigo', 'BK')
    await escribir('#srv-sub-nombre', 'Backup')
    await escribir('#srv-tipo', 'LA')
    await escribir('#srv-nombre', 'Restauración de respaldo')
    await escribir('#srv-precio', '350')
    expect(document.body.textContent).toContain('Cloud IT Services for Business · Mano de obra')
    await clic('Guardar')
    expect(ultimaEscritura('subservicios')).toMatchObject({
      tipo: 'insert',
      payload: { linea: 'CI', codigo: 'BK', nombre: 'Backup' },
    })
    expect(ultimaEscritura('servicios')).toMatchObject({
      tipo: 'insert',
      payload: { codigo: 'CI:BK:LA', nombre: 'Restauración de respaldo', unidad: 'Servicio', precio_ref: 350, notas: null },
    })
    expect(avisoActual()).toBe('Servicio CI:BK:LA guardado.')
  })

  it('A1: el alta con un subservicio existente de 3 caracteres con minúscula compone IN:NSu:LA', async () => {
    await abrirMaestro('/maestros/servicios/nuevo', ['admin'])
    await escribir('#srv-linea-sel', 'IN')
    await escribir('#srv-subservicio', 'NSu')
    await escribir('#srv-tipo', 'LA')
    await escribir('#srv-nombre', 'Network Support · Mano de obra')
    await escribir('#srv-precio', '95')
    expect(document.body.textContent).toContain('IN:NSu:LA')
    await clic('Guardar')
    expect(ultimaEscritura('servicios')).toMatchObject({ tipo: 'insert', payload: { codigo: 'IN:NSu:LA' } })
    expect(ultimaEscritura('subservicios')).toBeUndefined()
  })

  it('un código repetido bloquea Guardar con el texto exacto', async () => {
    await abrirMaestro('/maestros/servicios/nuevo', ['admin'])
    await escribir('#srv-linea-sel', 'MI')
    await escribir('#srv-subservicio', 'HD')
    await escribir('#srv-tipo', 'LA')
    await escribir('#srv-nombre', 'Otro servicio')
    await escribir('#srv-precio', '10')
    expect(textoValidacion()).toContain('El código MI:HD:LA ya existe.')
    expect(boton('Guardar')?.disabled).toBe(true)
  })

  it('el chip de línea NC filtra el catálogo (CP-05.3.6)', async () => {
    const { w } = await abrirMaestro('/maestros/servicios', ['finanzas'])
    expect(w.findAll('tbody tr')).toHaveLength(2)
    await w.findAll('.itu-chip').find((c) => c.text() === 'Network Cabling (NC)')!.trigger('click')
    expect(w.findAll('tbody tr')).toHaveLength(1)
    expect(w.find('tbody').text()).toContain('NC:CB:LA')
  })

  it('el listado agrupa por línea (una sección por línea) y muestra el nombre del subservicio', async () => {
    const { w } = await abrirMaestro('/maestros/servicios', ['finanzas'])
    const titulos = w.findAll('.itu-section-title').map((t) => t.text())
    expect(titulos).toEqual(['Managed IT Services for Business (MI)', 'Network Cabling Services for Business (NC)'])
    expect(w.text()).toContain('Help Desk · HD')
    expect(w.text()).toContain('Cableado · CB')
  })

  it('el chip Inactivos oculta las secciones sin servicios', async () => {
    const { w } = await abrirMaestro('/maestros/servicios', ['finanzas'])
    await w.findAll('.itu-chip').find((c) => c.text() === 'Inactivos')!.trigger('click')
    expect(w.findAll('.itu-section-title')).toHaveLength(0)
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
    const { w } = await abrirMaestro('/maestros/contratos', ['finanzas'])
    expect(w.text()).toContain('1 de 1 contratos tienen datos incompletos')
    expect(w.find('tfoot').text()).toContain('$14,400.00')
  })

  it('alta: vista previa Vigente, valor anual, horas referenciales, inserta con nulos y avisa "Contrato guardado."', async () => {
    await abrirMaestro('/maestros/contratos/nuevo', ['admin'])
    await llenar()
    await escribir('#ctr-horas', '10')
    expect(document.body.textContent).toContain('Valor anual: $14,400.00')
    expect(el('.app-drawer').textContent).toContain('Vigente')
    // Wynwood ya tiene CTR-001 sin fecha fin: se superpone, así que exige confirmar.
    expect(textoValidacion()).toContain('Se superpone con CTR-001 (2026-01-01 a sin fin) del mismo cliente.')
    expect(boton('Guardar')?.disabled).toBe(true)
    await new DOMWrapper(el('.itu-check input')).setValue(true)
    await clic('Guardar')
    expect(ultimaEscritura('contratos')).toMatchObject({
      tipo: 'insert',
      payload: { cliente_id: 3, servicio_codigo: 'MI:HD:LA', inicio: '2026-12-01', fin: '2027-11-30', fee: 1200, horas_referenciales: 10, notas: null },
    })
    expect(avisoActual()).toBe('Contrato guardado.')
  })

  it('CP-10.1.5: el detalle de un contrato migrado trae la nota del fee derivado y sin fecha fin', async () => {
    await abrirMaestro('/maestros/contratos/1', ['finanzas'])
    const panel = el('.app-drawer').textContent ?? ''
    expect(panel).toContain('Contrato migrado: el fee se derivó de la facturación recurrente de QuickBooks, sin fecha fin.')
    expect(panel).toContain('Sin fecha fin')
  })

  it('un contrato nuevo no trae la nota de migrado', async () => {
    await abrirMaestro('/maestros/contratos/nuevo', ['admin'])
    expect(el('.app-drawer').textContent).not.toContain('Contrato migrado')
  })

  it('horas referenciales en 0: error y Guardar deshabilitado', async () => {
    await abrirMaestro('/maestros/contratos/nuevo', ['admin'])
    await llenar()
    await escribir('#ctr-horas', '0')
    expect(textoValidacion()).toContain('Las horas referenciales deben ser mayores que 0.')
    expect(boton('Guardar')?.disabled).toBe(true)
  })

  it('contrato sin fecha fin: advertencia que exige confirmar', async () => {
    await abrirMaestro('/maestros/contratos/nuevo', ['admin'])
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
    const { router } = await abrirMaestro('/maestros/proyectos/1/editar', ['admin'])
    await escribir('#pry-estado', 'cerrado')
    await clic('Guardar')
    expect(el('.itu-note--error').textContent).toContain('No se puede cerrar: tiene $1,250.50 en egresos pendientes de aprobación.')
    expect(router.currentRoute.value.name).toBe('proyectos-editar')
    expect(ultimaEscritura('proyectos')).toMatchObject({ tipo: 'update', payload: { estado: 'cerrado' }, filtros: [['id', 1]] })
  })

  it('la ficha muestra la alerta de sobrecosto y ya no ofrece "Nueva factura del proyecto" (CP-05.6.2)', async () => {
    await abrirMaestro('/maestros/proyectos/1', ['finanzas'])
    expect(document.body.textContent).toContain('Sobrecosto: el costo real supera el presupuesto en $500.00 (7.1%).')
    expect(textosDeAcciones()).not.toContain('Nueva factura del proyecto')
  })
})

describe('Personal (CP-06.1.1)', () => {
  it('el listado muestra el costo hora registrado, "vía egresos" del subcontratado y no tiene pie de planilla (CP-06.1.4)', async () => {
    const { w } = await abrirMaestro('/maestros/personal', ['finanzas'])
    const filaPlanilla = w.findAll('tbody tr').find((f) => f.text().includes('Carlos Ruiz'))!
    expect(filaPlanilla.text()).toContain('$30.63')
    expect(filaPlanilla.text()).toContain('160')
    const filaSub = w.findAll('tbody tr').find((f) => f.text().includes('Lucía Gómez'))!
    expect(filaSub.text()).toContain('vía egresos')
    expect(w.find('tfoot').exists()).toBe(false)
    expect(w.findAll('thead th').map((t) => t.text().replace(/[↑↓]/g, ''))).not.toContain('Pago')
  })

  it('alta con costo hora 30.63 y 160 horas disponibles: guarda el payload', async () => {
    await abrirMaestro('/maestros/personal/nuevo', ['admin'])
    await escribir('#tec-nombre', 'Marta Díaz')
    await escribir('#tec-costo-hora', '30.63')
    await escribir('#tec-horas', '160')
    expect(document.body.querySelector('#tec-pago')).toBeNull()
    expect(document.body.querySelector('#tec-cargas')).toBeNull()
    await clic('Guardar')
    expect(ultimaEscritura('tecnicos')).toMatchObject({
      tipo: 'insert',
      payload: { nombre: 'Marta Díaz', puesto: null, tipo: 'planilla', costo_hora: 30.63, horas_disponibles: 160, notas: null },
    })
    expect(avisoActual()).toBe('Técnico guardado.')
  })

  it('planilla sin costo hora bloquea Guardar', async () => {
    await abrirMaestro('/maestros/personal/nuevo', ['admin'])
    await escribir('#tec-nombre', 'Marta Díaz')
    await escribir('#tec-horas', '160')
    expect(textoValidacion()).toContain('Indica el costo hora.')
    expect(boton('Guardar')?.disabled).toBe(true)
  })

  it('horas disponibles de 300 bloquea Guardar (CP-06.1.2)', async () => {
    await abrirMaestro('/maestros/personal/nuevo', ['admin'])
    await escribir('#tec-nombre', 'Marta Díaz')
    await escribir('#tec-costo-hora', '30')
    await escribir('#tec-horas', '300')
    expect(textoValidacion()).toContain('Las horas disponibles deben estar entre 1 y 220.')
    expect(boton('Guardar')?.disabled).toBe(true)
  })

  it('subcontratado sin costo hora se guarda con costo_hora 0 y horas_disponibles null (CP-06.1.4)', async () => {
    await abrirMaestro('/maestros/personal/nuevo', ['admin'])
    await escribir('#tec-nombre', 'Pedro Soto')
    await escribir('#tec-tipo', 'subcontratado')
    expect(textoValidacion()).toContain('Subcontratado: su costo hora no aplica; se costea por sus pagos en egresos.')
    await clic('Guardar')
    expect(ultimaEscritura('tecnicos')).toMatchObject({ payload: { tipo: 'subcontratado', costo_hora: 0, horas_disponibles: null } })
  })
})

describe('Categorías de gasto (CP-06.2.1, 06.2.4 aviso D6)', () => {
  it('reclasificar directo → general avisa del impacto, exige confirmar y guarda grupo null', async () => {
    await abrirMaestro('/maestros/categorias/1', ['admin'])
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
      payload: { naturaleza: 'general', grupo: null, activo: true },
      filtros: [['id', 1]],
    })
    expect(avisoActual()).toBe('Subcategoría guardada.')
  })

  it('nueva subcategoría directa sin grupo bloquea Guardar (CP-06.2.2)', async () => {
    await abrirMaestro('/maestros/categorias/nueva', ['admin'])
    await escribir('#cat-categoria', 'GCO')
    await escribir('#cat-sub', 'SUB002')
    expect(textoValidacion()).toContain('Una subcategoría directa necesita grupo.')
    expect(boton('Guardar')?.disabled).toBe(true)
    await escribir('#cat-grupo', 'otros_directos')
    expect(boton('Guardar')?.disabled).toBe(false)
  })

  it('subcategoría repetida (CP-06.2.3)', async () => {
    await abrirMaestro('/maestros/categorias/nueva', ['admin'])
    await escribir('#cat-categoria', 'GCO')
    await escribir('#cat-sub', 'SUB001')
    expect(textoValidacion()).toContain('Esa subcategoría ya existe en esa categoría.')
  })

  it('la misma subcategoría bajo otra categoría es válida (SUB001 en Gastos Administrativos)', async () => {
    await abrirMaestro('/maestros/categorias/nueva', ['admin'])
    await escribir('#cat-categoria', 'GAD')
    await escribir('#cat-sub', 'SUB001')
    await escribir('#cat-grupo', 'hardware_materiales')
    expect(textoValidacion()).not.toContain('ya existe')
    expect(boton('Guardar')?.disabled).toBe(false)
    await clic('Guardar')
    expect(ultimaEscritura('categorias_gasto')).toMatchObject({
      tipo: 'insert',
      payload: { categoria_codigo: 'GAD', subcategoria_codigo: 'SUB001', naturaleza: 'directo', grupo: 'hardware_materiales' },
    })
  })

  it('el listado agrupa por categoría y muestra el número de conceptos', async () => {
    const { w } = await abrirMaestro('/maestros/categorias', ['finanzas'])
    expect(w.findAll('.itu-section-title').map((t) => t.text())).toEqual(['Compras · GCO'])
    expect(w.find('tbody').text()).toContain('SUB001')
  })

  it('el panel de edición lista los conceptos de la combinación y agrega uno existente', async () => {
    await abrirMaestro('/maestros/categorias/1', ['admin'])
    expect(document.body.textContent).toContain('Amazon · C001')
    await escribir('#cat-concepto-existente', 'C002')
    await clic('Agregar concepto')
    expect(ultimaEscritura('categoria_gasto_conceptos')).toMatchObject({
      tipo: 'insert',
      payload: { categoria_gasto_id: 1, concepto_codigo: 'C002' },
    })
  })
})

describe('Parámetros (CP-06.3.1, 06.3.5)', () => {
  it('cambiar el umbral a 1500 habilita Guardar, actualiza la fila y avisa', async () => {
    await abrirMaestro('/maestros/parametros', ['admin'])
    expect(boton('Guardar parámetros')?.disabled).toBe(true)
    expect(boton('Descartar cambios')).toBeUndefined()
    await escribir('#par-umbral', '1500')
    expect(boton('Guardar parámetros')?.disabled).toBe(false)
    await clic('Guardar parámetros')
    expect(ultimaEscritura('parametros')).toMatchObject({
      tipo: 'update',
      payload: { umbral: 1500, alerta_dias: 30 },
      filtros: [['id', 1]],
    })
    expect(avisoActual()).toBe('Parámetros guardados.')
  })

  it('un umbral inválido muestra el error y deja Guardar deshabilitado', async () => {
    await abrirMaestro('/maestros/parametros', ['admin'])
    await escribir('#par-umbral', '-5')
    expect(textoValidacion()).toContain('El umbral de aprobación debe ser un monto válido.')
    expect(boton('Guardar parámetros')?.disabled).toBe(true)
  })

  it('ya no hay campos de fracción, mínimo ni tarifa', async () => {
    await abrirMaestro('/maestros/parametros', ['admin'])
    for (const id of ['#par-fraccion', '#par-minimo', '#par-tarifa']) expect(document.body.querySelector(id)).toBeNull()
  })

  it('descartar cambios restaura los valores; escribir y volver al original deja sin cambios', async () => {
    await abrirMaestro('/maestros/parametros', ['admin'])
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
    const { w } = await abrirMaestro('/maestros/parametros', ['admin'])
    expect(w.text()).toContain('Ago 2026')
    expect(w.text()).toContain('Recurrente (anual)')
    expect(w.text()).toContain('Managed IT Services for Business')
  })

  it('un 42501 al guardar se muestra traducido', async () => {
    responderTabla('parametros', PARAMETROS)
    const { w } = await abrirMaestro('/maestros/parametros', ['admin'])
    await escribir('#par-umbral', '1500')
    responderTabla('parametros', null, { code: '42501' })
    await clic('Guardar parámetros')
    expect(w.find('.itu-note--error').text()).toBe('No tienes permiso para esta acción.')
    expect(avisoActual()).toBe('')
  })
})
