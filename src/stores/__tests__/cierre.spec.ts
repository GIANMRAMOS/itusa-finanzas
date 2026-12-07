import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { reiniciarSupabaseFalso, responderRpc, responderTabla, supabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import type { FilaMesCierre } from '@/servicios/cierre'
import { useCierreStore } from '../cierre'
import { useEgresosStore } from '../egresos'
import { useFacturacionStore } from '../facturacion'
import { useHorasStore } from '../horas'
import { usePeriodosStore } from '../periodos'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

const fila = (extra: Partial<FilaMesCierre>): FilaMesCierre => ({ mes: '2026-10-01', estado: 'abierto', ...extra }) as FilaMesCierre

const meses = [
  fila({ mes: '2026-12-01', en_curso: true }),
  fila({ mes: '2026-11-01' }),
  fila({ mes: '2026-10-01', estado: 'cerrado' }),
]

/** Deja los tres stores de datos como "ya cargados" y espía su recarga (sin tocar la red). */
function espiarRecargas(cargados: { facturacion: boolean; egresos: boolean; horas: boolean }) {
  const facturacion = useFacturacionStore()
  const egresos = useEgresosStore()
  const horas = useHorasStore()
  facturacion.estado = cargados.facturacion ? 'lista' : 'inicial'
  egresos.estado = cargados.egresos ? 'lista' : 'inicial'
  horas.estado = cargados.horas ? 'lista' : 'inicial'
  return {
    facturacion: vi.spyOn(facturacion, 'cargar').mockResolvedValue(),
    egresos: vi.spyOn(egresos, 'cargar').mockResolvedValue(),
    horas: vi.spyOn(horas, 'cargar').mockResolvedValue(),
    periodos: vi.spyOn(usePeriodosStore(), 'cargar').mockResolvedValue(),
  }
}

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
  responderTabla('v_estado_cierre', meses)
})

describe('useCierreStore · carga', () => {
  it('carga una sola vez salvo que se fuerce', async () => {
    const store = useCierreStore()
    await store.cargar()
    await store.cargar()
    expect(store.estado).toBe('lista')
    expect(store.filas).toHaveLength(3)
    expect(supabaseFalso.from).toHaveBeenCalledTimes(1)
    await store.cargar(true)
    expect(supabaseFalso.from).toHaveBeenCalledTimes(2)
  })

  it('abiertos y porYm se derivan de las filas', async () => {
    const store = useCierreStore()
    await store.cargar()
    expect(store.abiertos.map((f) => f.mes)).toEqual(['2026-12-01', '2026-11-01'])
    expect(store.porYm.get('2026-10')?.estado).toBe('cerrado')
    expect(store.porYm.get('2026-01')).toBeUndefined()
  })

  it('un fallo de red deja el estado en error con el mensaje traducido', async () => {
    responderTabla('v_estado_cierre', null, new TypeError('Failed to fetch'))
    const store = useCierreStore()
    await store.cargar()
    expect(store.estado).toBe('error')
    expect(store.error).toBe('No se pudo conectar con el servidor. Revisa tu conexión.')
  })
})

describe('useCierreStore · acciones', () => {
  it('cerrar llama a la RPC y recarga cierre y periodos; los demás stores solo si estaban listos', async () => {
    responderRpc('cerrar_mes', null)
    const espias = espiarRecargas({ facturacion: true, egresos: false, horas: true })
    const store = useCierreStore()
    await store.cerrar('2026-11', 'Costos sin factura aún')
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('cerrar_mes', { p_mes: '2026-11', p_justificacion: 'Costos sin factura aún' })
    expect(supabaseFalso.from).toHaveBeenCalledWith('v_estado_cierre')
    expect(espias.periodos).toHaveBeenCalledWith(true)
    expect(espias.facturacion).toHaveBeenCalledWith(true)
    expect(espias.horas).toHaveBeenCalledWith(true)
    expect(espias.egresos).not.toHaveBeenCalled()
  })

  it('reabrir llama a la RPC y recarga, incluido egresos si estaba listo', async () => {
    responderRpc('reabrir_mes', null)
    const espias = espiarRecargas({ facturacion: false, egresos: true, horas: false })
    const store = useCierreStore()
    await store.reabrir('2026-10', 'Corrección de una factura')
    expect(supabaseFalso.rpc).toHaveBeenCalledWith('reabrir_mes', { p_mes: '2026-10', p_motivo: 'Corrección de una factura' })
    expect(espias.periodos).toHaveBeenCalledWith(true)
    expect(espias.egresos).toHaveBeenCalledWith(true)
    expect(espias.facturacion).not.toHaveBeenCalled()
    expect(espias.horas).not.toHaveBeenCalled()
  })

  it('un error de la RPC se propaga y no recarga nada', async () => {
    responderRpc('cerrar_mes', null, { code: 'P0001', message: 'MES_CON_BLOQUEOS', details: '1' })
    const espias = espiarRecargas({ facturacion: true, egresos: true, horas: true })
    const store = useCierreStore()
    await expect(store.cerrar('2026-11', '')).rejects.toMatchObject({ message: 'MES_CON_BLOQUEOS' })
    expect(supabaseFalso.from).not.toHaveBeenCalled()
    for (const espia of Object.values(espias)) expect(espia).not.toHaveBeenCalled()
  })
})
