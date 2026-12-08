/**
 * Maestro de proveedores (HU-06.4): listado, alta, edición, permisos por rol y errores del servidor,
 * con las vistas reales, el router y la guardia reales y el Supabase falso.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { avisoActual, boton, clic, el, escribir, textoValidacion } from '@/__tests__/apoyo/interaccion'
import { abrirProveedores, datosDeProveedores, desmontarProveedores } from '@/__tests__/apoyo/montarProveedores'
import { reiniciarSupabaseFalso, responderTabla, ultimaEscritura } from '@/__tests__/apoyo/supabaseFalso'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeProveedores()
})
afterEach(desmontarProveedores)

const acciones = (): string[] => Array.from(document.body.querySelectorAll('a, button')).map((e) => (e.textContent ?? '').trim())

describe('Proveedores: listado', () => {
  it('el subtítulo cuenta proveedores y activos y la tabla trae código, estado, egresos y origen', async () => {
    const { w } = await abrirProveedores('/maestros/proveedores', ['maestros'])
    expect(w.text()).toContain('5 proveedores · 4 activos')
    const filas = w.findAll('tbody tr').map((f) => f.text())
    expect(filas).toHaveLength(5)
    const linea = filas.find((f) => f.includes('Línea Técnica'))
    expect(linea).toContain('PRV-0004')
    expect(linea).toContain('Migrado')
    expect(linea).toContain('2026-10-08')
  })

  it('los chips filtran por estado y la búsqueda por nombre o código', async () => {
    const { w } = await abrirProveedores('/maestros/proveedores', ['analista'])
    await w.findAll('.itu-chip').find((c) => c.text() === 'Inactivos')!.trigger('click')
    expect(w.findAll('tbody tr').map((f) => f.text()).join(' ')).toContain('Old Vendor Inc')
    expect(w.findAll('tbody tr')).toHaveLength(1)
    await w.findAll('.itu-chip').find((c) => c.text() === 'Todos')!.trigger('click')
    await w.find('input[type=search]').setValue('prv-0002')
    expect(w.findAll('tbody tr')).toHaveLength(1)
    expect(w.find('tbody').text()).toContain('Amazon Business')
  })

  it('un error de lectura se muestra traducido', async () => {
    responderTabla('v_proveedores', null, { code: 'PGRST301', message: 'jwt expired' })
    const { w } = await abrirProveedores('/maestros/proveedores', ['maestros'])
    expect(w.find('[role="alert"]').text()).toBe('Tu sesión expiró. Vuelve a ingresar.')
  })
})

describe('Proveedores: alta (CP-06.4.1)', () => {
  it('muestra el código «Se asigna al guardar», inserta solo el nombre, avisa y vuelve al listado', async () => {
    const { router } = await abrirProveedores('/maestros/proveedores/nuevo', ['maestros'])
    expect(document.body.textContent).toContain('Se asigna al guardar')
    expect(document.querySelector('#prv-estado')).toBeNull()
    expect(boton('Guardar proveedor')?.disabled).toBe(true)
    await escribir('#prv-nombre', 'Softchoice')
    expect(textoValidacion()).toContain('Listo para guardar.')
    await clic('Guardar proveedor')
    expect(ultimaEscritura('proveedores')).toMatchObject({ tipo: 'insert', payload: { nombre: 'Softchoice' } })
    expect(avisoActual()).toBe('Proveedor guardado.')
    expect(router.currentRoute.value.name).toBe('proveedores')
  })

  it('?nombre= precarga el nombre', async () => {
    await abrirProveedores('/maestros/proveedores/nuevo?nombre=Softchoice%20Inc', ['maestros'])
    expect(el<HTMLInputElement>('#prv-nombre').value).toBe('Softchoice Inc')
  })

  it('CP-06.4.2: un nombre de 1 o de 101 caracteres bloquea Guardar', async () => {
    await abrirProveedores('/maestros/proveedores/nuevo', ['maestros'])
    await escribir('#prv-nombre', 'A')
    expect(textoValidacion()).toContain('El nombre debe tener entre 2 y 100 caracteres.')
    expect(boton('Guardar proveedor')?.disabled).toBe(true)
    await escribir('#prv-nombre', 'x'.repeat(101))
    expect(boton('Guardar proveedor')?.disabled).toBe(true)
  })

  it('CP-06.4.5: un nombre repetido bloquea Guardar con el texto exacto', async () => {
    await abrirProveedores('/maestros/proveedores/nuevo', ['maestros'])
    await escribir('#prv-nombre', 'cdw  corporation')
    expect(textoValidacion()).toContain('Ya existe un proveedor con ese nombre.')
    expect(boton('Guardar proveedor')?.disabled).toBe(true)
  })

  it('una carrera con el mismo nombre se traduce y el panel sigue abierto', async () => {
    responderTabla('proveedores', null, { code: '23505', message: 'duplicate key value violates unique constraint "proveedores_nombre_unico"' })
    const { router } = await abrirProveedores('/maestros/proveedores/nuevo', ['maestros'])
    await escribir('#prv-nombre', 'Softchoice')
    await clic('Guardar proveedor')
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('Ya existe un proveedor con ese nombre.')
    expect(router.currentRoute.value.name).toBe('proveedores-nuevo')
  })
})

describe('Proveedores: edición (CP-06.4.6)', () => {
  it('el código está en lectura y se ven los egresos registrados', async () => {
    await abrirProveedores('/maestros/proveedores/1', ['maestros'])
    expect(document.querySelector('#prv-codigo')).toBeNull()
    const lectura = Array.from(document.querySelectorAll('.app-ro')).map((e) => e.textContent ?? '')
    expect(lectura.some((t) => t.includes('Código') && t.includes('PRV-0001'))).toBe(true)
    expect(lectura.some((t) => t.includes('Egresos registrados') && t.includes('3'))).toBe(true)
    expect(el<HTMLInputElement>('#prv-nombre').value).toBe('CDW Corporation')
  })

  it('el botón de eliminar solo lo ve quien administra maestros (HU-05.7)', async () => {
    await abrirProveedores('/maestros/proveedores/1', ['analista'])
    expect(acciones().some((t) => /eliminar|borrar/i.test(t))).toBe(false)
  })

  it('renombrar y desactivar actualiza solo nombre y estado del proveedor elegido', async () => {
    const { router } = await abrirProveedores('/maestros/proveedores/1', ['maestros'])
    await escribir('#prv-nombre', 'CDW Corp')
    await escribir('#prv-estado', 'inactivo')
    await clic('Guardar proveedor')
    expect(ultimaEscritura('proveedores')).toMatchObject({
      tipo: 'update',
      payload: { nombre: 'CDW Corp', activo: false },
      filtros: [['id', 1]],
    })
    expect(avisoActual()).toBe('Proveedor guardado.')
    expect(router.currentRoute.value.name).toBe('proveedores')
  })

  it('al editar, conservar el nombre propio no cuenta como repetido', async () => {
    await abrirProveedores('/maestros/proveedores/1', ['maestros'])
    expect(textoValidacion()).toContain('Listo para guardar.')
    expect(boton('Guardar proveedor')?.disabled).toBe(false)
  })

  it('el proveedor reactivado queda activo', async () => {
    await abrirProveedores('/maestros/proveedores/5', ['maestros'])
    expect(el<HTMLSelectElement>('#prv-estado').value).toBe('inactivo')
    await escribir('#prv-estado', 'activo')
    await clic('Guardar proveedor')
    expect(ultimaEscritura('proveedores')).toMatchObject({ payload: { activo: true } })
  })
})

describe('Proveedores: permisos por rol (D37)', () => {
  it('maestros ve «Nuevo proveedor»', async () => {
    const { w } = await abrirProveedores('/maestros/proveedores', ['maestros'])
    const enlace = w.findAll('a').find((a) => a.text() === 'Nuevo proveedor')
    expect(enlace?.attributes('href')).toMatch(/\/nuevo$/)
  })

  it.each(['analista', 'gerencia'])('con rol %s: sin «Nuevo proveedor»', async (rol) => {
    const { w } = await abrirProveedores('/maestros/proveedores', [rol])
    expect(w.findAll('a, button').some((e) => e.text() === 'Nuevo proveedor')).toBe(false)
    expect(w.find('table').exists()).toBe(true)
  })

  it.each(['analista', 'gerencia'])('con rol %s la ruta de alta lo manda fuera del panel', async (rol) => {
    const { router } = await abrirProveedores('/maestros/proveedores/nuevo', [rol])
    expect(router.currentRoute.value.name).not.toBe('proveedores-nuevo')
  })

  it.each(['analista', 'gerencia'])('con rol %s el detalle abre en solo lectura', async (rol) => {
    await abrirProveedores('/maestros/proveedores/1', [rol])
    await flushPromises()
    expect(acciones()).not.toContain('Guardar proveedor')
    expect(acciones()).toContain('Cerrar')
    expect(document.querySelector('.app-valid')).toBeNull()
    expect(el<HTMLInputElement>('#prv-nombre').disabled).toBe(true)
  })
})

describe('Proveedores: ?nombre= y bordes del formulario', () => {
  it.each([['Softchoice & Co'], ['A#1 Redes'], ['Línea Ñandú 100%'], ['x=1?y=2/z']])('precarga «%s» tal como lo codifica el enlace del egreso', async (nombre) => {
    await abrirProveedores(`/maestros/proveedores/nuevo?nombre=${encodeURIComponent(nombre)}`, ['maestros'])
    expect(el<HTMLInputElement>('#prv-nombre').value).toBe(nombre)
  })

  it('con ?nombre= precargado el botón queda habilitado y guarda exactamente ese nombre', async () => {
    await abrirProveedores(`/maestros/proveedores/nuevo?nombre=${encodeURIComponent('Softchoice & Co')}`, ['maestros'])
    expect(boton('Guardar proveedor')?.disabled).toBe(false)
    await clic('Guardar proveedor')
    expect(ultimaEscritura('proveedores')).toMatchObject({ tipo: 'insert', payload: { nombre: 'Softchoice & Co' } })
  })

  it('un ?nombre= repetido de un proveedor existente bloquea Guardar desde el inicio', async () => {
    await abrirProveedores(`/maestros/proveedores/nuevo?nombre=${encodeURIComponent('cdw  corporation')}`, ['maestros'])
    expect(textoValidacion()).toContain('Ya existe un proveedor con ese nombre.')
    expect(boton('Guardar proveedor')?.disabled).toBe(true)
  })

  it('al editar se ignora ?nombre= y se muestra el nombre del proveedor', async () => {
    await abrirProveedores('/maestros/proveedores/1?nombre=Otro', ['maestros'])
    await flushPromises()
    expect(el<HTMLInputElement>('#prv-nombre').value).toBe('CDW Corporation')
  })

  it('un nombre de 100 caracteres se puede guardar y uno de 101 no; con espacios alrededor se recorta al guardar', async () => {
    await abrirProveedores('/maestros/proveedores/nuevo', ['maestros'])
    await escribir('#prv-nombre', 'x'.repeat(101))
    expect(boton('Guardar proveedor')?.disabled).toBe(true)
    await escribir('#prv-nombre', `  ${'x'.repeat(100)}  `)
    expect(boton('Guardar proveedor')?.disabled).toBe(false)
    await clic('Guardar proveedor')
    expect(ultimaEscritura('proveedores')).toMatchObject({ payload: { nombre: 'x'.repeat(100) } })
  })

  it('un nombre de 1 carácter bloquea y uno de 2 permite guardar', async () => {
    await abrirProveedores('/maestros/proveedores/nuevo', ['maestros'])
    await escribir('#prv-nombre', 'A')
    expect(boton('Guardar proveedor')?.disabled).toBe(true)
    await escribir('#prv-nombre', 'AB')
    expect(boton('Guardar proveedor')?.disabled).toBe(false)
  })

  it('un nombre que solo cambia por tildes o signos: las tildes repiten, los signos no', async () => {
    await abrirProveedores('/maestros/proveedores/nuevo', ['maestros'])
    await escribir('#prv-nombre', 'LINEA TECNICA')
    expect(textoValidacion()).toContain('Ya existe un proveedor con ese nombre.')
    await escribir('#prv-nombre', 'Línea Técnica.')
    expect(textoValidacion()).not.toContain('Ya existe un proveedor con ese nombre.')
  })

  it('renombrar a un nombre que ya tiene otro proveedor (incluso inactivo) se bloquea', async () => {
    await abrirProveedores('/maestros/proveedores/1', ['maestros'])
    await flushPromises()
    await escribir('#prv-nombre', 'old vendor  inc')
    expect(textoValidacion()).toContain('Ya existe un proveedor con ese nombre.')
    expect(boton('Guardar proveedor')?.disabled).toBe(true)
  })

  it('un error genérico del servidor al guardar se muestra y el panel no se cierra', async () => {
    responderTabla('proveedores', null, { code: '42501', message: 'denied' })
    const { router } = await abrirProveedores('/maestros/proveedores/nuevo', ['maestros'])
    await escribir('#prv-nombre', 'Nuevo SA')
    await clic('Guardar proveedor')
    expect(router.currentRoute.value.name).toBe('proveedores-nuevo')
    expect(avisoActual()).toBe('')
  })
})
