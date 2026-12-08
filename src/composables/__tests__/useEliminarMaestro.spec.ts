import { beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import type { UsoMaestro } from '@/dominio/usoMaestro'
import { useAvisosStore } from '@/stores/avisos'
import { useEliminarMaestro } from '../useEliminarMaestro'

const servicio = vi.hoisted(() => ({ usoMaestro: vi.fn(), eliminarMaestro: vi.fn() }))
vi.mock('@/servicios/eliminarMaestro', () => servicio)

const libre: UsoMaestro = {
  tipo: 'servicio', clave: 'ZZ', codigo: 'ZZ', nombre: 'Zz', migrado: false,
  referencias: {}, total: 0, eliminable: true, motivo: null,
}
const enUso: UsoMaestro = { ...libre, referencias: { tickets: 2 }, total: 2, eliminable: false, motivo: 'MAESTRO_EN_USO' }

const esperar = async () => { await nextTick(); await Promise.resolve(); await Promise.resolve() }

function montar(clave: ReturnType<typeof ref<string | null>>, alEliminar = vi.fn()) {
  let r!: ReturnType<typeof useEliminarMaestro>
  effectScope().run(() => { r = useEliminarMaestro({ tipo: 'servicio', clave, alEliminar }) })
  return { r, alEliminar }
}

beforeEach(() => {
  setActivePinia(createPinia())
  servicio.usoMaestro.mockReset()
  servicio.eliminarMaestro.mockReset()
})

describe('useEliminarMaestro', () => {
  it('carga el uso al montar y expone la explicación si no es eliminable', async () => {
    servicio.usoMaestro.mockResolvedValue(enUso)
    const { r } = montar(ref('ZZ'))
    expect(r.cargando.value).toBe(true)
    await esperar()
    expect(r.cargando.value).toBe(false)
    expect(r.eliminable.value).toBe(false)
    expect(r.explicacion.value).toContain('No se puede eliminar: tiene 2 tickets.')
    r.pedirConfirmacion()
    expect(r.confirmando.value).toBe(false)
  })

  it('sin clave no consulta', async () => {
    const { r } = montar(ref(null))
    await esperar()
    expect(servicio.usoMaestro).not.toHaveBeenCalled()
    expect(r.uso.value).toBeNull()
  })

  it('recarga cuando cambia la clave', async () => {
    servicio.usoMaestro.mockResolvedValue(libre)
    const clave = ref<string | null>('A')
    montar(clave)
    await esperar()
    clave.value = 'B'
    await esperar()
    expect(servicio.usoMaestro).toHaveBeenLastCalledWith('servicio', 'B')
  })

  it('confirmar y eliminar: llama a la base, avisa y ejecuta alEliminar', async () => {
    servicio.usoMaestro.mockResolvedValue(libre)
    servicio.eliminarMaestro.mockResolvedValue(undefined)
    const { r, alEliminar } = montar(ref('ZZ'))
    await esperar()
    r.pedirConfirmacion()
    expect(r.confirmando.value).toBe(true)
    await r.eliminar()
    expect(servicio.eliminarMaestro).toHaveBeenCalledWith('servicio', 'ZZ')
    expect(useAvisosStore().texto).toBe('Servicio eliminado.')
    expect(alEliminar).toHaveBeenCalledTimes(1)
    expect(r.confirmando.value).toBe(false)
  })

  it('si falla (lo usaron mientras tanto) muestra el error traducido y no llama alEliminar', async () => {
    servicio.usoMaestro.mockResolvedValueOnce(libre).mockResolvedValueOnce(enUso)
    servicio.eliminarMaestro.mockRejectedValue({ code: 'P0001', message: 'MAESTRO_EN_USO', details: 'tickets=2' })
    const { r, alEliminar } = montar(ref('ZZ'))
    await esperar()
    r.pedirConfirmacion()
    await r.eliminar()
    expect(r.error.value).toBe('No se puede eliminar: tiene 2 tickets.')
    expect(alEliminar).not.toHaveBeenCalled()
    expect(r.confirmando.value).toBe(false)
    expect(r.eliminable.value).toBe(false)
  })

  it('un fallo al cargar el uso deja el error y nada eliminable', async () => {
    servicio.usoMaestro.mockRejectedValue(new TypeError('Failed to fetch'))
    const { r } = montar(ref('ZZ'))
    await esperar()
    expect(r.error.value).toBe('No se pudo conectar con el servidor. Revisa tu conexión.')
    expect(r.eliminable.value).toBe(false)
  })
})
