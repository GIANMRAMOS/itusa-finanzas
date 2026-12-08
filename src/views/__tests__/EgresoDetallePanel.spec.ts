/**
 * Detalle de un egreso: CP-02.3.1 a CP-02.3.6, CP-02.4.1, CP-02.4.2, "Quitar vínculo" y permisos por rol.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { avisoActual, boton, clic, el, escribir, llamadas, panel } from '@/__tests__/apoyo/interaccion'
import { abrirEgresos, datosDeEgresos, desmontar, EGRESOS, esperarBusqueda, textosDeAcciones } from '@/__tests__/apoyo/montarEgresos'
import { reiniciarSupabaseFalso, responderRpc, responderTabla } from '@/__tests__/apoyo/supabaseFalso'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeEgresos()
})
afterEach(desmontar)

const ACCIONES = ['Aprobar', 'Rechazar', 'Vincular a factura', 'Cambiar vínculo', 'Quitar vínculo']
const accionesVisibles = (): string[] => textosDeAcciones().filter((t) => ACCIONES.includes(t))

describe('Contenido del detalle', () => {
  it('muestra proveedor, código, etiquetas, KPI y atributos de un egreso vinculado', async () => {
    await abrirEgresos('/egresos/1', ['analista'])
    const cabecera = document.querySelector('.app-dhead')?.textContent ?? ''
    expect(cabecera).toContain('Egresos · E-00001')
    expect(cabecera).toContain('CDW')
    const etiquetas = Array.from(document.querySelectorAll('.app-drawer .itu-tag')).map((t) => t.textContent)
    expect(etiquetas).toEqual(['Aprobado', 'Directo', 'Abierto'])
    const kpis = Array.from(document.querySelectorAll('.itu-kpi')).map((k) => k.textContent ?? '')
    expect(kpis[0]).toContain('$186.50')
    expect(kpis[0]).toContain('2026-12-03')
    expect(kpis[1]).toContain('3884-1')
    expect(kpis[1]).toContain('MI:MS:HW · Switches')
    expect(kpis[2]).toContain('Brickell Dental Group')
    expect(kpis[2]).toContain('Recurrente')
    expect(panel()).toContain('Gastos de Proyectos / Hardware')
    expect(panel()).toContain('Directo · Hardware y materiales')
    expect(panel()).toContain('Sistema')
  })

  it('Esc. 9: un egreso de un proveedor desactivado muestra nombre, código y la etiqueta «inactivo»', async () => {
    responderTabla('v_egresos_listado', [
      { ...EGRESOS[0]!, proveedor: 'Old Vendor Inc', proveedor_id: 5, proveedor_codigo: 'PRV-0005', proveedor_activo: false, proveedor_original: 'Old Vendor Inc' },
    ])
    await abrirEgresos('/egresos/1', ['analista'])
    expect(document.querySelector('.app-dhead')?.textContent).toContain('Old Vendor Inc')
    expect(panel()).toContain('Old Vendor Inc · PRV-0005 (inactivo)')
    expect(panel()).not.toContain('Texto original')
  })

  it('un proveedor activo no lleva la etiqueta «inactivo» ni «Texto original» si coincide', async () => {
    await abrirEgresos('/egresos/1', ['analista'])
    expect(panel()).toContain('CDW · PRV-0001')
    expect(panel()).not.toContain('(inactivo)')
    expect(panel()).not.toContain('Texto original')
  })

  it('un migrado con texto original distinto del nombre vigente muestra «Texto original»', async () => {
    responderTabla('v_egresos_listado', [{ ...EGRESOS[0]!, proveedor: 'CDW Corporation', proveedor_original: 'CDW, Inc.' }])
    await abrirEgresos('/egresos/1', ['analista'])
    expect(panel()).toContain('CDW Corporation · PRV-0001')
    expect(panel()).toContain('Texto original')
    expect(panel()).toContain('CDW, Inc.')
  })

  it('un gasto general muestra "no aplica" en el vínculo', async () => {
    await abrirEgresos('/egresos/3', ['analista'])
    const kpis = Array.from(document.querySelectorAll('.itu-kpi')).map((k) => k.textContent ?? '')
    expect(kpis[1]).toContain('no aplica')
    expect(panel()).toContain('Rechazado · Duplicado de E-S004 · registrado por Ana Pérez')
  })

  it('un directo sin vínculo muestra "sin vínculo"', async () => {
    await abrirEgresos('/egresos/4', ['gerencia'])
    const kpis = Array.from(document.querySelectorAll('.itu-kpi')).map((k) => k.textContent ?? '')
    expect(kpis[1]).toContain('sin vínculo')
  })

  it('un histórico muestra los datos de QuickBooks y es de solo lectura (CP-02.3.4)', async () => {
    await abrirEgresos('/egresos/6', ['analista', 'aprobador'])
    expect(panel()).toContain('Registro migrado de QuickBooks: solo lectura.')
    expect(panel()).toContain('Para corregirlo, registra el ajuste en un mes abierto.')
    expect(panel()).toContain('QBO-77')
    expect(panel()).toContain('NOT approved en QuickBooks')
    expect(accionesVisibles()).toEqual([])
  })

  it('la validación nombra a quien registró y a quien aprobó (CP-02.3.5)', async () => {
    await abrirEgresos('/egresos/8', ['analista', 'aprobador'])
    expect(panel()).toContain('Aprobado · registrado por Ana Pérez · aprobado por Ana Pérez')
  })

  it('una aprobación automática lo dice', async () => {
    await abrirEgresos('/egresos/1', ['analista'])
    expect(panel()).toContain('Aprobado automáticamente (bajo el umbral) · registrado por Ana Pérez')
  })

  it('un id inexistente muestra "Egreso no encontrado"', async () => {
    await abrirEgresos('/egresos/999', ['analista'])
    expect(panel()).toContain('Egreso no encontrado')
  })
})

describe('Aprobar y rechazar', () => {
  it('aprobar llama a la RPC, avisa y cierra el panel (CP-02.3.1)', async () => {
    responderRpc('aprobar_egreso', null)
    const { router } = await abrirEgresos('/egresos/2', ['aprobador'])
    await clic('Aprobar')
    expect(llamadas('aprobar_egreso')[0]?.[1]).toEqual({ p_id: 2 })
    expect(avisoActual()).toBe('Egreso aprobado: ya afecta el resultado.')
    expect(router.currentRoute.value.name).toBe('egresos')
  })

  it('un aprobador que también es analista puede aprobar lo que registró (CP-02.3.5)', async () => {
    responderRpc('aprobar_egreso', null)
    await abrirEgresos('/egresos/2', ['analista', 'aprobador'])
    expect(accionesVisibles()).toEqual(['Aprobar', 'Rechazar', 'Cambiar vínculo', 'Quitar vínculo'])
    await clic('Aprobar')
    expect(llamadas('aprobar_egreso')).toHaveLength(1)
  })

  it('rechazar pide el motivo; con "no" el botón sigue deshabilitado y muestra el error (CP-02.3.3)', async () => {
    await abrirEgresos('/egresos/2', ['aprobador'])
    await clic('Rechazar')
    expect(panel()).toContain('Rechazar egreso')
    expect(boton('Confirmar rechazo')?.disabled).toBe(true)
    await escribir('#egr-motivo', 'no')
    expect(panel()).toContain('Mínimo 5 caracteres')
    expect(boton('Confirmar rechazo')?.disabled).toBe(true)
  })

  it('rechazar con motivo llama a la RPC y avisa (CP-02.3.2)', async () => {
    responderRpc('rechazar_egreso', null)
    const { router } = await abrirEgresos('/egresos/2', ['aprobador'])
    await clic('Rechazar')
    await escribir('#egr-motivo', 'Duplicado de E-S004')
    expect(boton('Confirmar rechazo')?.disabled).toBe(false)
    await clic('Confirmar rechazo')
    expect(llamadas('rechazar_egreso')[0]?.[1]).toEqual({ p_id: 2, p_motivo: 'Duplicado de E-S004' })
    expect(avisoActual()).toBe('Egreso rechazado.')
    expect(router.currentRoute.value.name).toBe('egresos')
  })

  it('eliminar un pendiente pide confirmación, llama a la RPC y avisa (HU-02.6 Esc. 1)', async () => {
    responderRpc('eliminar_egreso', null)
    const { router } = await abrirEgresos('/egresos/2', ['analista'])
    await clic('Eliminar egreso')
    expect(llamadas('eliminar_egreso')).toHaveLength(0)
    await clic('Sí, eliminar')
    expect(llamadas('eliminar_egreso')[0]?.[1]).toEqual({ p_id: 2 })
    expect(avisoActual()).toBe('Egreso E-00002 eliminado.')
    expect(router.currentRoute.value.name).toBe('egresos')
  })

  it('anular un aprobado exige motivo de 5 caracteres y avisa (HU-02.6 Esc. 2 y 3)', async () => {
    responderRpc('anular_egreso', null)
    const { router } = await abrirEgresos('/egresos/1', ['aprobador'])
    await clic('Anular egreso')
    expect(boton('Confirmar anulación')?.disabled).toBe(true)
    await escribir('#egr-motivo-anular', 'no')
    expect(boton('Confirmar anulación')?.disabled).toBe(true)
    await escribir('#egr-motivo-anular', 'Registrado dos veces')
    await clic('Confirmar anulación')
    expect(llamadas('anular_egreso')[0]?.[1]).toEqual({ p_id: 1, p_motivo: 'Registrado dos veces' })
    expect(avisoActual()).toBe('Egreso E-00001 anulado: ya no afecta el resultado.')
    expect(router.currentRoute.value.name).toBe('egresos')
  })

  it.each([
    ['/egresos/2', ['aprobador'], 'Eliminar egreso', false],
    ['/egresos/2', ['analista'], 'Eliminar egreso', true],
    ['/egresos/1', ['analista'], 'Anular egreso', false],
    ['/egresos/1', ['aprobador'], 'Anular egreso', true],
  ])('%s con roles %j: «%s» visible = %s (HU-02.6 Esc. 6)', async (ruta, roles, texto, visible) => {
    await abrirEgresos(ruta, roles)
    expect(textosDeAcciones().includes(texto)).toBe(visible)
  })

  it('rechazado, histórico, de carga, anulado y de mes cerrado no ofrecen eliminar ni anular (Esc. 4, 5 y 7)', async () => {
    for (const id of [3, 5, 6, 7, 9]) {
      setActivePinia(createPinia())
      await abrirEgresos(`/egresos/${id}`, ['analista', 'aprobador'])
      const acciones = textosDeAcciones()
      expect(acciones, `E-0000${id}`).not.toContain('Eliminar egreso')
      expect(acciones, `E-0000${id}`).not.toContain('Anular egreso')
      desmontar()
    }
  })

  it('un anulado muestra su motivo y quién lo anuló', async () => {
    await abrirEgresos('/egresos/9', ['analista'])
    expect(panel()).toContain('Anulado · Registrado dos veces · registrado por Ana Pérez · anulado por Rosa Díaz')
  })

  it('Cancelar cierra la sección de rechazo sin llamar a la RPC', async () => {
    await abrirEgresos('/egresos/2', ['aprobador'])
    await clic('Rechazar')
    await clic('Cancelar')
    expect(panel()).not.toContain('Confirmar rechazo')
    expect(llamadas('rechazar_egreso')).toHaveLength(0)
    expect(boton('Aprobar')).toBeDefined()
  })

  it('si otro usuario decidió primero, el panel muestra el error traducido y no cierra', async () => {
    responderRpc('aprobar_egreso', null, { code: 'P0001', message: 'EGRESO_NO_PENDIENTE' })
    const { router } = await abrirEgresos('/egresos/2', ['aprobador'])
    await clic('Aprobar')
    expect(el('.itu-note--error').textContent).toContain('El egreso ya no está pendiente. Recarga la lista.')
    expect(router.currentRoute.value.name).toBe('egresos-detalle')
    expect(avisoActual()).toBe('')
  })

  it('un egreso aprobado no ofrece aprobar ni rechazar', async () => {
    await abrirEgresos('/egresos/1', ['analista', 'aprobador'])
    expect(boton('Aprobar')).toBeUndefined()
    expect(boton('Rechazar')).toBeUndefined()
  })
})

describe('Mes cerrado y rechazados (CP-02.3.4 y D11)', () => {
  it('un egreso de Sep avisa que está cerrado, sin aprobar ni rechazar, pero con vincular', async () => {
    responderTabla('v_egresos_listado', EGRESOS.map((e) => (e.id === 5 ? { ...e, estado: 'pendiente' } : e)))
    await abrirEgresos('/egresos/5', ['analista', 'aprobador'])
    expect(panel()).toContain('Sep 2026 está cerrado: este egreso no se puede aprobar, rechazar, eliminar ni anular.')
    expect(panel()).toContain('Solo se puede corregir su vínculo (D11)')
    expect(accionesVisibles()).toEqual(['Vincular a factura'])
    expect(document.querySelector('.app-drawer .itu-tag')?.textContent).toBe('Pendiente')
  })

  it('un rechazado directo no ofrece vincular', async () => {
    responderTabla('v_egresos_listado', EGRESOS.map((e) => (e.id === 4 ? { ...e, estado: 'rechazado', motivo_rechazo: 'No corresponde' } : e)))
    await abrirEgresos('/egresos/4', ['analista', 'aprobador'])
    expect(accionesVisibles()).toEqual([])
  })
})

describe('Vincular a factura (CP-02.4.1 y CP-02.4.2)', () => {
  it('un directo sin vínculo ofrece "Vincular a factura" y no "Quitar vínculo"', async () => {
    await abrirEgresos('/egresos/4', ['analista'])
    expect(accionesVisibles()).toEqual(['Vincular a factura'])
  })

  it('con factura emitida y línea guarda el vínculo, avisa y cierra', async () => {
    responderRpc('vincular_egreso', null)
    const { router } = await abrirEgresos('/egresos/4', ['analista'])
    await clic('Vincular a factura')
    expect(panel()).toContain('Vínculo a factura')
    expect(panel()).toContain('Escribe el número')
    expect(boton('Guardar vínculo')?.disabled).toBe(true)
    await escribir('#egr-det-factura', '3884')
    await esperarBusqueda()
    expect(boton('Guardar vínculo')?.disabled).toBe(true)
    const opciones = Array.from(el<HTMLSelectElement>('#egr-det-linea').options).map((o) => o.text)
    expect(opciones).toEqual(['Elige la línea', '3884-1 · MI:MS:HW · $300.00', '3884-2 · MI:MS:LI · $1,000.00'])
    await escribir('#egr-det-linea', '2')
    expect(boton('Guardar vínculo')?.disabled).toBe(false)
    await clic('Guardar vínculo')
    expect(llamadas('vincular_egreso')[0]?.[1]).toEqual({ p_id: 4, p_vinculo: { modo: 'factura', factura_num: '3884', linea_n: 2 } })
    expect(avisoActual()).toBe('Vínculo actualizado.')
    expect(router.currentRoute.value.name).toBe('egresos')
  })

  it('una factura que no existe deja el texto de ayuda y no se puede guardar', async () => {
    responderTabla('v_facturas_listado', null)
    await abrirEgresos('/egresos/4', ['analista'])
    await clic('Vincular a factura')
    await escribir('#egr-det-factura', '99999')
    await esperarBusqueda()
    expect(panel()).toContain('La factura no existe o no está emitida')
    expect(boton('Guardar vínculo')?.disabled).toBe(true)
  })

  it('cambiar el número de factura limpia la línea elegida', async () => {
    await abrirEgresos('/egresos/4', ['analista'])
    await clic('Vincular a factura')
    await escribir('#egr-det-factura', '3884')
    await esperarBusqueda()
    await escribir('#egr-det-linea', '2')
    await escribir('#egr-det-factura', '3884 ')
    await esperarBusqueda()
    expect(el<HTMLSelectElement>('#egr-det-linea').value).toBe('')
    expect(boton('Guardar vínculo')?.disabled).toBe(true)
  })

  it('"Cambiar vínculo" no guarda si el vínculo elegido es el mismo', async () => {
    await abrirEgresos('/egresos/1', ['analista'])
    await clic('Cambiar vínculo')
    await escribir('#egr-det-factura', '3884')
    await esperarBusqueda()
    await escribir('#egr-det-linea', '1')
    expect(boton('Guardar vínculo')?.disabled).toBe(true)
    await escribir('#egr-det-linea', '2')
    expect(boton('Guardar vínculo')?.disabled).toBe(false)
  })

  it('un error del servidor se muestra traducido', async () => {
    responderRpc('vincular_egreso', null, { code: 'P0001', message: 'VINCULO_FACTURA_NO_EMITIDA', details: '3890' })
    await abrirEgresos('/egresos/4', ['analista'])
    await clic('Vincular a factura')
    await escribir('#egr-det-factura', '3884')
    await esperarBusqueda()
    await escribir('#egr-det-linea', '2')
    await clic('Guardar vínculo')
    expect(el('.itu-note--error').textContent).toContain('3890')
  })
})

describe('Quitar vínculo', () => {
  it('pide confirmación antes de llamar a la RPC y luego quita el vínculo', async () => {
    responderRpc('vincular_egreso', null)
    const { router } = await abrirEgresos('/egresos/1', ['analista'])
    expect(accionesVisibles()).toEqual(['Cambiar vínculo', 'Quitar vínculo'])
    await clic('Quitar vínculo')
    expect(panel()).toContain('El egreso quedará sin vínculo (3884-1)')
    expect(llamadas('vincular_egreso')).toHaveLength(0)
    await clic('Confirmar quitar vínculo')
    expect(llamadas('vincular_egreso')[0]?.[1]).toEqual({ p_id: 1, p_vinculo: { modo: 'ninguno' } })
    expect(avisoActual()).toBe('Vínculo quitado.')
    expect(router.currentRoute.value.name).toBe('egresos')
  })

  it('Cancelar no quita nada', async () => {
    await abrirEgresos('/egresos/1', ['analista'])
    await clic('Quitar vínculo')
    await clic('Cancelar')
    expect(llamadas('vincular_egreso')).toHaveLength(0)
    expect(boton('Quitar vínculo')).toBeDefined()
  })

  it('también se ofrece en un mes cerrado (D11)', async () => {
    responderTabla('v_egresos_listado', EGRESOS.map((e) => (e.id === 5 ? { ...e, vinculo: '3884-1', factura_num: 3884, linea_n: 1 } : e)))
    await abrirEgresos('/egresos/5', ['analista'])
    expect(accionesVisibles()).toEqual(['Cambiar vínculo', 'Quitar vínculo'])
  })
})

describe('Permisos por rol (CP-02.3.6)', () => {
  it('el analista no ve los botones de aprobación pero sí los de vínculo', async () => {
    await abrirEgresos('/egresos/2', ['analista'])
    expect(accionesVisibles()).toEqual(['Cambiar vínculo', 'Quitar vínculo'])
  })

  it('el aprobador no ve los botones de vínculo', async () => {
    await abrirEgresos('/egresos/2', ['aprobador'])
    expect(accionesVisibles()).toEqual(['Aprobar', 'Rechazar'])
  })

  it.each(['gerencia', 'cierre', 'maestros', 'admin'])('el rol %s ve el detalle sin acciones', async (rol) => {
    await abrirEgresos('/egresos/2', [rol])
    expect(panel()).toContain('Pax8')
    expect(accionesVisibles()).toEqual([])
  })
})

describe('Cierre del panel', () => {
  it('Escape cierra el panel y vuelve al listado', async () => {
    const { router } = await abrirEgresos('/egresos/2', ['aprobador'])
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('egresos'))
  })
})
