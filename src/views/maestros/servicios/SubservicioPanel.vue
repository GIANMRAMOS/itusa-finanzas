<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import Campo from '@/components/form/Campo.vue'
import PanelFormulario from '@/components/form/PanelFormulario.vue'
import type { OpcionCampo } from '@/components/datos/tipos'
import { usePermisos } from '@/composables/usePermisos'
import EtiquetaEstado from '@/components/datos/EtiquetaEstado.vue'
import { LINEAS, TIPOS_SERVICIO } from '@/dominio/catalogos'
import { traducirError } from '@/dominio/errores'
import { conResumen, type Hallazgo } from '@/dominio/validacion'
import { useAvisosStore } from '@/stores/avisos'
import { useServiciosStore } from '@/stores/maestros/servicios'

const props = defineProps<{ linea: string; codigo: string }>()

const router = useRouter()
const store = useServiciosStore()
const avisos = useAvisosStore()
const { puede } = usePermisos()

const soloLectura = computed(() => !puede('maestros.editar'))
const form = reactive({ nombre: '', estado: 'activo' })
const guardando = ref(false)
const errorServidor = ref<string | null>(null)
let poblado = false

const OPCIONES_ESTADO: OpcionCampo[] = [
  { valor: 'activo', texto: 'Activo' },
  { valor: 'inactivo', texto: 'Inactivo' },
]
const original = computed(() => store.subservicios.find((s) => s.linea === props.linea && s.codigo === props.codigo))
/** Servicios (nivel 3, un tipo cada uno) que cuelgan de este subservicio, en el orden LA · LI · HW. */
const ORDEN_TIPOS = Object.keys(TIPOS_SERVICIO)
const tipos = computed(() =>
  store.filas
    .filter((s) => s.linea === props.linea && s.subservicio === props.codigo)
    .sort((a, b) => ORDEN_TIPOS.indexOf(a.tipo) - ORDEN_TIPOS.indexOf(b.tipo)),
)
const usados = computed(() => tipos.value.length)

function poblarSiHaceFalta(): void {
  if (poblado || !original.value) return
  form.nombre = original.value.nombre
  form.estado = original.value.activo ? 'activo' : 'inactivo'
  poblado = true
}

const hallazgos = computed(() => {
  const sueltos: Hallazgo[] = []
  if (form.nombre.trim().length < 2) sueltos.push({ tipo: 'err', texto: 'Indica el nombre del subservicio.' })
  if (form.estado === 'inactivo' && usados.value > 0) {
    sueltos.push({ tipo: 'info', texto: `Sus ${usados.value} servicios siguen activos: desactívalos aparte si ya no se ofrecen.` })
  }
  return conResumen(sueltos)
})

function cerrar(): void {
  void router.push({ name: 'servicios' })
}

async function guardar(): Promise<void> {
  guardando.value = true
  errorServidor.value = null
  try {
    await store.actualizarSubservicioExistente(props.linea, props.codigo, {
      nombre: form.nombre.trim(),
      activo: form.estado === 'activo',
    })
    avisos.mostrar(`Subservicio ${props.codigo} guardado.`)
    cerrar()
  } catch (e) {
    errorServidor.value = traducirError(e)
  } finally {
    guardando.value = false
  }
}

watch(() => store.subservicios, poblarSiHaceFalta)
onMounted(async () => {
  await store.cargar()
  poblarSiHaceFalta()
})
</script>

<template>
  <PanelFormulario
    :titulo="original ? `Subservicio ${original.nombre}` : `Subservicio ${codigo}`"
    kicker="Servicios"
    :hallazgos="hallazgos"
    :solo-lectura="soloLectura"
    :guardando="guardando"
    :error-servidor="errorServidor"
    @guardar="guardar"
    @cerrar="cerrar"
  >
    <!-- Paso 1 · Línea de servicio (nivel 1) -->
    <section class="app-paso s2" aria-labelledby="paso-linea">
      <h3 id="paso-linea" class="app-paso__titulo"><span class="app-paso__num">1</span>Servicio</h3>
      <Campo id="sub-linea" :model-value="`${LINEAS[linea] ?? linea} · ${linea}`" etiqueta="Línea de servicio" tipo="lectura" ancho2 />
    </section>

    <!-- Paso 2 · Subservicio (nivel 2): lo único editable de este panel -->
    <section class="app-paso s2" aria-labelledby="paso-subservicio">
      <h3 id="paso-subservicio" class="app-paso__titulo"><span class="app-paso__num">2</span>Subservicio</h3>
      <!-- Mismo formato que la línea: «Nombre · CÓDIGO»; el nombre se edita y el código no. -->
      <Campo id="sub-nombre" v-model="form.nombre" etiqueta="Subservicio" requerido :sufijo="codigo" :deshabilitado="soloLectura" />
      <Campo id="sub-estado" v-model="form.estado" etiqueta="Estado" tipo="select" :opciones="OPCIONES_ESTADO" :deshabilitado="soloLectura" />
    </section>

    <!-- Paso 3 · Tipos (nivel 3): cada tipo es un servicio con su código completo -->
    <section class="app-paso s2" aria-labelledby="paso-tipos">
      <h3 id="paso-tipos" class="app-paso__titulo">
        <span class="app-paso__num">3</span>Tipos
        <small id="sub-servicios" class="app-paso__meta">{{ usados }} {{ usados === 1 ? 'servicio' : 'servicios' }}</small>
      </h3>
      <p v-if="usados === 0" class="itu-note s2"><span>Este subservicio aún no tiene servicios.</span></p>
      <ul v-else class="app-lista-conceptos s2">
        <li v-for="s in tipos" :key="s.codigo" :class="{ inactivo: !s.activo }">
          <span class="app-lista-conceptos__nombre">{{ TIPOS_SERVICIO[s.tipo] ?? s.tipo }} <small>· {{ s.tipo }}</small></span>
          <span class="app-lista-conceptos__nombre"><small>{{ s.codigo }}</small> {{ s.nombre }}</span>
          <EtiquetaEstado :texto="s.activo ? 'activo' : 'inactivo'" />
          <RouterLink class="itu-btn itu-btn--secondary itu-btn--s" :to="{ name: 'servicios-detalle', params: { codigo: s.codigo } }">
            {{ soloLectura ? 'Ver' : 'Editar' }}
          </RouterLink>
        </li>
      </ul>
    </section>
  </PanelFormulario>
</template>
