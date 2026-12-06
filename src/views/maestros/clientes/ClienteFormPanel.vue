<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import Campo from '@/components/form/Campo.vue'
import PanelFormulario from '@/components/form/PanelFormulario.vue'
import type { OpcionCampo } from '@/components/datos/tipos'
import { formClienteVacio, parecidosDe, parsearAlias, validarCliente } from '@/dominio/cliente'
import { traducirError } from '@/dominio/errores'
import { conResumen } from '@/dominio/validacion'
import { useAvisosStore } from '@/stores/avisos'
import { useClientesStore } from '@/stores/maestros/clientes'

const props = defineProps<{ id?: string }>()

const router = useRouter()
const store = useClientesStore()
const avisos = useAvisosStore()

const idActual = computed(() => (props.id ? Number(props.id) : null))
const esEdicion = computed(() => idActual.value !== null)
const form = reactive(formClienteVacio())
const guardando = ref(false)
const errorServidor = ref<string | null>(null)
let poblado = false

const OPCIONES_TIPO: OpcionCampo[] = [
  { valor: '', texto: 'Sin tipo' },
  { valor: 'recurrente', texto: 'Recurrente' },
  { valor: 'golondrino', texto: 'Golondrino' },
  { valor: 'nuevo', texto: 'Nuevo' },
]
const OPCIONES_ESTADO: OpcionCampo[] = [
  { valor: 'activo', texto: 'Activo' },
  { valor: 'inactivo', texto: 'Inactivo' },
]

/** Al editar, el formulario se llena una sola vez con la fila ya cargada. */
function poblarSiHaceFalta(): void {
  if (poblado || idActual.value === null) return
  const cliente = store.filas.find((c) => c.id === idActual.value)
  if (!cliente) return
  Object.assign(form, {
    nombre: cliente.nombre,
    tipo: cliente.tipo ?? '',
    estado: cliente.estado,
    industria: cliente.industria ?? '',
    contacto: cliente.contacto ?? '',
    correo: cliente.correo ?? '',
    alias: cliente.alias.join(', '),
    notas: cliente.notas ?? '',
  })
  poblado = true
}

const hallazgos = computed(() => conResumen(validarCliente(form, store.filas, idActual.value)))

function cerrar(): void {
  void router.push({ name: 'clientes' })
}

async function guardar(): Promise<void> {
  guardando.value = true
  errorServidor.value = null
  try {
    const nombre = form.nombre.trim()
    const parecidos = parecidosDe(nombre, store.filas, idActual.value).map((c) => c.nombre)
    await store.guardar(
      idActual.value,
      {
        nombre,
        tipo: form.tipo,
        estado: form.estado,
        industria: form.industria.trim(),
        contacto: form.contacto.trim(),
        correo: form.correo.trim(),
        notas: form.notas.trim(),
      },
      parsearAlias(form.alias),
      parecidos,
    )
    avisos.mostrar(esEdicion.value ? 'Cliente actualizado.' : `Cliente ${nombre} creado.`)
    cerrar()
  } catch (e) {
    errorServidor.value = traducirError(e)
  } finally {
    guardando.value = false
  }
}

watch(() => store.filas, poblarSiHaceFalta)
onMounted(async () => {
  await store.cargar()
  poblarSiHaceFalta()
})
</script>

<template>
  <PanelFormulario
    :titulo="esEdicion ? 'Editar cliente' : 'Nuevo cliente'"
    kicker="Clientes"
    :hallazgos="hallazgos"
    :texto-guardar="esEdicion ? 'Guardar cambios' : 'Crear cliente'"
    :guardando="guardando"
    :error-servidor="errorServidor"
    @guardar="guardar"
    @cerrar="cerrar"
  >
    <Campo id="cli-nombre" v-model="form.nombre" etiqueta="Nombre" requerido ancho2 />
    <Campo id="cli-tipo" v-model="form.tipo" etiqueta="Tipo de relación" tipo="select" :opciones="OPCIONES_TIPO" />
    <Campo id="cli-estado" v-model="form.estado" etiqueta="Estado" tipo="select" :opciones="OPCIONES_ESTADO" />
    <Campo id="cli-industria" v-model="form.industria" etiqueta="Industria" />
    <Campo id="cli-contacto" v-model="form.contacto" etiqueta="Contacto" />
    <Campo id="cli-correo" v-model="form.correo" etiqueta="Correo" tipo="correo" />
    <Campo id="cli-alias" v-model="form.alias" etiqueta="Alias (separados por coma)" />
    <Campo id="cli-notas" v-model="form.notas" etiqueta="Notas" tipo="area" ancho2 />
  </PanelFormulario>
</template>
