/**
 * Pantalla Bitácora (HU-09.2): lista más reciente primero, usuario, detalle derivado, chips, búsqueda,
 * vacío, paginado de 40 y solo lectura (CP-09.2.3).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { abrirInicio, BITACORA, datosDeInicio, desmontar } from '@/__tests__/apoyo/montarInicio'
import { escribir } from '@/__tests__/apoyo/interaccion'
import { reiniciarSupabaseFalso, responderTabla, responderTablaPaginada } from '@/__tests__/apoyo/supabaseFalso'
import { SUBTITULO_BITACORA } from '@/dominio/bitacora'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  datosDeInicio()
})
afterEach(desmontar)

const filas = (w: Awaited<ReturnType<typeof abrirInicio>>['w']) => w.findAll('#bit-registro tbody tr')

describe('Bitácora: listado', () => {
  it('muestra el encabezado y las 5 columnas', async () => {
    const { w } = await abrirInicio('/bitacora', ['gerencia'])
    expect(w.find('h1').text()).toBe('Bitácora')
    expect(w.text()).toContain(SUBTITULO_BITACORA)
    expect(w.findAll('#bit-registro thead th').map((t) => t.text().replace(/[↑↓]/g, ''))).toEqual(['Fecha y hora', 'Usuario', 'Acción', 'Registro', 'Detalle'])
  })

  it('CP-09.2.1: la primera fila es "Emitir factura" con cliente y total, hecha por "Tú"', async () => {
    const { w } = await abrirInicio('/bitacora', ['gerencia'])
    expect(filas(w)).toHaveLength(10)
    const primera = filas(w)[0]!
    expect(primera.text()).toContain('2026-12-05 10:00')
    expect(primera.text()).toContain('Tú')
    expect(primera.text()).toContain('Emitir factura')
    expect(primera.text()).toContain('Factura 3886')
    expect(primera.text()).toContain('Brickell Dental Group · $1,300.00')
  })

  it('CP-09.2.2: el motivo de una anulación se ve en el detalle', async () => {
    const { w } = await abrirInicio('/bitacora', ['gerencia'])
    expect(filas(w)[1]!.text()).toContain('Cliente pidió nota de crédito')
  })

  it('CP-09.2.4: las entradas de maestros muestran su detalle derivado', async () => {
    const { w } = await abrirInicio('/bitacora', ['gerencia'])
    const texto = w.get('#bit-registro').text()
    expect(texto).toContain('Modificar técnico')
    expect(texto).toContain('Lucía Gómez')
    expect(texto).toContain('horas productivas: — → 152')
    expect(texto).toContain('Crear contrato')
    expect(texto).toContain('fee: 1850 · horas incluidas: 10')
    expect(texto).toContain('Parámetros')
  })

  it('la entrada de la migración aparece como "Migración"', async () => {
    const { w } = await abrirInicio('/bitacora', ['gerencia'])
    expect(filas(w)[9]!.text()).toContain('Migración')
  })

  it('CP-09.2.3: la tabla no tiene botones ni enlaces y las filas no se abren', async () => {
    const { w, router } = await abrirInicio('/bitacora', ['finanzas'])
    expect(w.find('#bit-registro tbody button').exists()).toBe(false)
    expect(w.find('#bit-registro tbody a').exists()).toBe(false)
    expect(w.find('#bit-registro tbody tr.click').exists()).toBe(false)
    await filas(w)[0]!.trigger('click')
    expect(router.currentRoute.value.name).toBe('bitacora')
    expect(w.find('.app-head a, .app-head button').exists()).toBe(false)
  })
})

describe('Bitácora: filtros', () => {
  it('el chip "Tú" deja solo lo hecho por la sesión', async () => {
    const { w } = await abrirInicio('/bitacora', ['gerencia'])
    await w.findAll('.itu-chip').find((c) => c.text() === 'Tú')!.trigger('click')
    expect(filas(w)).toHaveLength(1)
    expect(filas(w)[0]!.text()).toContain('Emitir factura')
  })

  it('el chip "Otro usuario" incluye la migración y excluye al usuario de la sesión', async () => {
    const { w } = await abrirInicio('/bitacora', ['gerencia'])
    await w.findAll('.itu-chip').find((c) => c.text() === 'Otro usuario')!.trigger('click')
    expect(filas(w)).toHaveLength(9)
    expect(w.get('#bit-registro').text()).toContain('Migración')
  })

  it('la búsqueda ignora tildes: "tecnico" encuentra "Modificar técnico"', async () => {
    const { w } = await abrirInicio('/bitacora', ['gerencia'])
    await escribir('#bit-registro input[type=search]', 'tecnico')
    expect(filas(w)).toHaveLength(1)
    expect(filas(w)[0]!.text()).toContain('Modificar técnico')
  })

  it('sin coincidencias muestra "Sin movimientos"', async () => {
    const { w } = await abrirInicio('/bitacora', ['gerencia'])
    await escribir('#bit-registro input[type=search]', 'zzzz')
    expect(w.get('#bit-registro').text()).toContain('Sin movimientos')
    expect(w.get('#bit-registro').text()).toContain('No hay registros que coincidan con la búsqueda.')
  })
})

describe('Bitácora: paginado y errores', () => {
  it('con 41 filas pagina de 40 en 40', async () => {
    const muchas = Array.from({ length: 41 }, (_, i) => ({ ...BITACORA[0]!, id: 100 + i, ts: `2026-11-${String(1 + (i % 28)).padStart(2, '0')}T12:00:00Z` }))
    responderTablaPaginada('v_bitacora', [muchas])
    const { w } = await abrirInicio('/bitacora', ['gerencia'])
    expect(filas(w)).toHaveLength(40)
    expect(w.get('.app-pager').text()).toContain('1–40 de 41')
  })

  it('con error de carga muestra el mensaje traducido', async () => {
    reiniciarSupabaseFalso()
    datosDeInicio(false)
    responderTabla('v_bitacora', null, { message: 'Failed to fetch' })
    const { w } = await abrirInicio('/bitacora', ['gerencia'])
    expect(w.find('.itu-note--error').exists()).toBe(true)
  })
})
