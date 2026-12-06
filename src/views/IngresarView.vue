<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import logo from '@/assets/logo-itusa-blanco.svg'
import { rutaRedireccionSegura } from '@/dominio/usuario'
import { useSesionStore } from '@/stores/sesion'
import Icono from '@/components/layout/Icono.vue'

const route = useRoute()
const router = useRouter()
const sesion = useSesionStore()

const correo = ref('')
const clave = ref('')
const enviando = ref(false)
const error = ref<string | null>(null)
const aviso = ref<string | null>(null)
const campoCorreo = ref<HTMLInputElement | null>(null)

onMounted(() => {
  aviso.value = sesion.consumirAviso()
})

async function enviar(): Promise<void> {
  if (enviando.value) return
  enviando.value = true
  error.value = null
  aviso.value = null
  try {
    const mensaje = await sesion.ingresar(correo.value, clave.value)
    if (mensaje === null) {
      await router.replace(rutaRedireccionSegura(route.query.redirect))
      return
    }
    error.value = mensaje
    clave.value = ''
    await nextTick()
    campoCorreo.value?.focus()
  } finally {
    enviando.value = false
  }
}
</script>

<template>
  <!-- El id "app" lo exigen los selectores de app.css; nunca coexiste con el del shell. -->
  <div id="app" class="itu-ui app-ingreso">
    <div class="itu-card app-ingreso__tarjeta">
      <div class="app-ingreso__marca">
        <img :src="logo" alt="IT USA Services" />
      </div>
      <div class="app-ingreso__cuerpo">
        <div>
          <h1 class="itu-page-title">Ingresar</h1>
          <p class="itu-page-sub">Sistema financiero</p>
        </div>

        <div v-if="aviso" class="itu-note itu-note--warning" role="status">
          <Icono nombre="warning" class="itu-note__icon" />
          <div>{{ aviso }}</div>
        </div>
        <div v-if="error" class="itu-note itu-note--error" role="alert">
          <Icono nombre="xcircle" class="itu-note__icon" />
          <div>{{ error }}</div>
        </div>

        <form novalidate @submit.prevent="enviar">
          <label class="itu-field" for="ingreso-correo">
            <span class="itu-field__box">
              <span class="itu-field__text">
                <span class="itu-field__label">Correo</span>
                <input
                  id="ingreso-correo"
                  ref="campoCorreo"
                  v-model="correo"
                  class="itu-field__value"
                  type="email"
                  autocomplete="username"
                />
              </span>
            </span>
          </label>
          <label class="itu-field" for="ingreso-clave">
            <span class="itu-field__box">
              <span class="itu-field__text">
                <span class="itu-field__label">Contraseña</span>
                <input
                  id="ingreso-clave"
                  v-model="clave"
                  class="itu-field__value"
                  type="password"
                  autocomplete="current-password"
                />
              </span>
            </span>
          </label>
          <button
            type="submit"
            class="itu-btn itu-btn--block"
            :class="{ 'itu-btn--loading': enviando }"
            :disabled="enviando"
          >
            Ingresar
          </button>
        </form>
      </div>
    </div>
  </div>
</template>
