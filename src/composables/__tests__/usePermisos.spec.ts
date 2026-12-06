import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick, withDirectives } from 'vue'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { configurarUsuario, loginCorrecto, reiniciarSupabaseFalso } from '@/__tests__/apoyo/supabaseFalso'
import type { Accion } from '@/dominio/permisos'
import { useSesionStore } from '@/stores/sesion'
import { usePermisos, vPermiso } from '../usePermisos'

vi.mock('@/servicios/supabase', async () => ({
  supabase: (await import('@/__tests__/apoyo/supabaseFalso')).supabaseFalso,
}))

async function conRoles(roles: string[]): Promise<void> {
  loginCorrecto()
  configurarUsuario({ roles })
  await useSesionStore().ingresar('a@b.c', 'x')
}

beforeEach(() => {
  setActivePinia(createPinia())
  reiniciarSupabaseFalso()
})

describe('usePermisos', () => {
  it('puede, tieneRol y roles reflejan la sesión', async () => {
    await conRoles(['analista', 'aprobador'])
    const { puede, tieneRol, roles } = usePermisos()
    expect(puede('egreso.aprobar')).toBe(true)
    expect(puede('mes.reabrir')).toBe(false)
    expect(tieneRol('analista')).toBe(true)
    expect(tieneRol('admin')).toBe(false)
    expect(roles.value).toEqual(['analista', 'aprobador'])
  })

  it('sin sesión no puede nada', () => {
    const { puede, roles } = usePermisos()
    expect(puede('consultar')).toBe(false)
    expect(roles.value).toEqual([])
  })

  it('es reactivo: al salir, la acción deja de estar permitida', async () => {
    await conRoles(['cierre'])
    const { puede } = usePermisos()
    expect(puede('mes.reabrir')).toBe(true)
    await useSesionStore().salir()
    expect(puede('mes.reabrir')).toBe(false)
  })
})

describe('directiva v-permiso', () => {
  function montarConDirectiva(accion: Accion) {
    const Comp = defineComponent({
      render: () => withDirectives(h('button', 'Reabrir'), [[vPermiso, accion]]),
    })
    return mount(Comp)
  }

  it('oculta el elemento sin el permiso', async () => {
    await conRoles(['analista'])
    expect(montarConDirectiva('mes.reabrir').get('button').element.hidden).toBe(true)
  })

  it('muestra el elemento con el permiso', async () => {
    await conRoles(['cierre'])
    expect(montarConDirectiva('mes.reabrir').get('button').element.hidden).toBe(false)
  })

  it('se actualiza al cambiar el valor de la directiva', async () => {
    await conRoles(['analista'])
    const accion = { valor: 'mes.reabrir' as Accion }
    const Comp = defineComponent({
      props: { a: { type: String, required: true } },
      render() {
        return withDirectives(h('button', 'x'), [[vPermiso, this.a as Accion]])
      },
    })
    const w = mount(Comp, { props: { a: accion.valor } })
    expect(w.get('button').element.hidden).toBe(true)
    await w.setProps({ a: 'factura.registrar' })
    await nextTick()
    expect(w.get('button').element.hidden).toBe(false)
  })
})
