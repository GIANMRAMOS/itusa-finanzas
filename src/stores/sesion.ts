import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { Router } from 'vue-router'
import type { Rol } from '@/dominio/roles'
import { puede as puedeAccion, type Accion } from '@/dominio/permisos'
import { iniciales as inicialesDe } from '@/dominio/usuario'
import { MENSAJE_NO_HABILITADO, mensajeErrorIngreso, traducirError } from '@/dominio/errores'
import {
  cerrarSesion,
  escucharAuth,
  iniciarSesion,
  leerPerfil,
  leerRoles,
  obtenerUsuarioActual,
} from '@/servicios/auth'

type EstadoSesion = 'inicial' | 'cargando' | 'lista'

export const useSesionStore = defineStore('sesion', () => {
  const usuarioId = ref<string | null>(null)
  const nombre = ref('')
  const roles = ref<Rol[]>([])
  const estado = ref<EstadoSesion>('inicial')
  /** Mensaje que muestra /ingresar tras un cierre forzado de sesión. */
  const aviso = ref<string | null>(null)

  let inicializacion: Promise<void> | null = null
  /** Mientras se ingresa, el evento SIGNED_IN no dispara una segunda verificación. */
  let ingresando = false

  const autenticado = computed(() => usuarioId.value !== null && roles.value.length > 0)
  const iniciales = computed(() => inicialesDe(nombre.value))

  function tieneRol(rol: Rol): boolean {
    return roles.value.includes(rol)
  }

  function puede(accion: Accion): boolean {
    return puedeAccion(roles.value, accion)
  }

  /** Resetea la sesión local; el aviso se conserva para mostrarlo en /ingresar. */
  function limpiar(): void {
    usuarioId.value = null
    nombre.value = ''
    roles.value = []
  }

  function consumirAviso(): string | null {
    const mensaje = aviso.value
    aviso.value = null
    return mensaje
  }

  async function forzarCierre(mensaje: string): Promise<false> {
    await cerrarSesion()
    limpiar()
    aviso.value = mensaje
    return false
  }

  /**
   * Comprueba que el usuario esté habilitado (perfil activo y al menos un rol).
   * Si no, cierra la sesión y deja el aviso. Devuelve true si todo está en orden.
   */
  async function verificarUsuario(id: string): Promise<boolean> {
    try {
      const [perfil, rolesLeidos] = await Promise.all([leerPerfil(id), leerRoles(id)])
      if (perfil === null || !perfil.activo || rolesLeidos.length === 0) {
        return await forzarCierre(MENSAJE_NO_HABILITADO)
      }
      usuarioId.value = id
      nombre.value = perfil.nombre
      roles.value = rolesLeidos
      return true
    } catch (e) {
      return await forzarCierre(traducirError(e))
    }
  }

  function inicializar(): Promise<void> {
    if (inicializacion) return inicializacion
    inicializacion = (async () => {
      estado.value = 'cargando'
      try {
        const id = await obtenerUsuarioActual()
        if (id) await verificarUsuario(id)
      } catch (e) {
        await forzarCierre(traducirError(e))
      } finally {
        estado.value = 'lista'
      }
    })()
    return inicializacion
  }

  /** Devuelve null si el ingreso fue correcto, o el mensaje de error en español. */
  async function ingresar(correo: string, clave: string): Promise<string | null> {
    if (!correo.trim() || !clave) return 'Escribe tu correo y tu contraseña.'
    ingresando = true
    try {
      const resultado = await iniciarSesion(correo.trim(), clave)
      if ('error' in resultado) return mensajeErrorIngreso(resultado.error)
      const habilitado = await verificarUsuario(resultado.usuarioId)
      return habilitado ? null : consumirAviso()
    } finally {
      ingresando = false
    }
  }

  async function salir(): Promise<void> {
    await cerrarSesion()
    limpiar()
  }

  /**
   * Reacciona a cambios de sesión hechos fuera de esta pestaña o por expiración.
   * No se hace await de llamadas a Supabase dentro del callback (puede bloquearse):
   * el trabajo se difiere con setTimeout.
   */
  function escucharCambios(router: Router): void {
    escucharAuth((evento, id) => {
      if (evento === 'SIGNED_OUT') {
        limpiar()
        if (!router.currentRoute.value.meta.publica) void router.replace({ name: 'ingresar' })
        return
      }
      if (id === null) return
      if (ingresando) return
      const requiereVerificar = evento === 'TOKEN_REFRESHED' || (evento === 'SIGNED_IN' && id !== usuarioId.value)
      if (!requiereVerificar) return
      setTimeout(() => {
        void verificarUsuario(id).then((habilitado) => {
          if (!habilitado) void router.replace({ name: 'ingresar' })
        })
      }, 0)
    })
  }

  return {
    usuarioId,
    nombre,
    roles,
    estado,
    aviso,
    autenticado,
    iniciales,
    tieneRol,
    puede,
    inicializar,
    verificarUsuario,
    ingresar,
    salir,
    limpiar,
    consumirAviso,
    escucharCambios,
  }
})

export type SesionStore = ReturnType<typeof useSesionStore>
