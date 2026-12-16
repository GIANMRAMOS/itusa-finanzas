<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { OpcionCampo } from '@/components/datos/tipos'
import PanelValidacion from '@/components/feedback/PanelValidacion.vue'
import Campo from '@/components/form/Campo.vue'
import CampoBusqueda from '@/components/form/CampoBusqueda.vue'
import VinculoEgreso, { type VinculoForm } from '@/components/form/VinculoEgreso.vue'
import PanelLateral from '@/components/layout/PanelLateral.vue'
import { usePermisos } from '@/composables/usePermisos'
import { GRUPO, NATURALEZA } from '@/dominio/catalogos'
import { formatoMoneda } from '@/dominio/dinero'
import { conceptosOfrecibles, formEgresoVacio, origenDeConsulta, validarEgreso, type FormEgreso, type OrigenEgreso } from '@/dominio/egreso'
import { traducirError } from '@/dominio/errores'
import {
  buscarProveedores,
  MENSAJE_BUSQUEDA_CORTA,
  MENSAJE_BUSQUEDA_VACIA,
} from '@/dominio/proveedor'
import { puedeGuardar } from '@/dominio/validacion'
import type { DatosEgresoRpc, VinculoEgresoRpc } from '@/servicios/egresos'
import type { FilaProveedor } from '@/servicios/proveedores'
import { useAvisosStore } from '@/stores/avisos'
import { useEgresosStore } from '@/stores/egresos'
import { useCategoriasStore } from '@/stores/maestros/categorias'
import { useContratosStore } from '@/stores/maestros/contratos'
import { useParametrosStore } from '@/stores/maestros/parametros'
import { useProveedoresStore } from '@/stores/maestros/proveedores'
import { useProyectosStore } from '@/stores/maestros/proyectos'

const router = useRouter()
const route = useRoute()
const store = useEgresosStore()
const categorias = useCategoriasStore()
const contratos = useContratosStore()
const proyectos = useProyectosStore()
const parametros = useParametrosStore()
const proveedores = useProveedoresStore()
const { puede } = usePermisos()
const avisos = useAvisosStore()

const form = reactive<FormEgreso>(formEgresoVacio(''))
const proveedorElegido = ref<FilaProveedor | null>(null)
const listo = ref(false)
const confirmado = ref(false)
const guardando = ref(false)
const errorServidor = ref<string | null>(null)
/** Proyecto o contrato desde el que se abrió el formulario: el vínculo queda fijo y solo se ofrecen costos directos. */
const origen = ref<OrigenEgreso | null>(null)
/** Código pedido en la consulta que no existe (el formulario se abre normal y avisa). */
const origenNoEncontrado = ref<string | null>(null)

/** El componente de vínculo lee y escribe los campos del vínculo directamente sobre el formulario. */
const vinculo = computed<VinculoForm>({
  get: () => form,
  set: (nuevo) => Object.assign(form, nuevo),
})

const resultado = computed(() => {
  const contexto = store.contextoValidacion()
  return listo.value && contexto ? validarEgreso(form, contexto) : null
})
const hallazgos = computed(() => resultado.value?.hallazgos ?? [])
const errores = computed(() => resultado.value?.errores ?? 0)
const advertencias = computed(() => resultado.value?.advertencias ?? 0)
const textosAdvertencia = computed(() => hallazgos.value.filter((h) => h.tipo === 'warn').map((h) => h.texto))
const subcategoria = computed(() => resultado.value?.subcategoria ?? null)
const esDirecto = computed(() => subcategoria.value?.naturaleza === 'directo')

// El formulario guarda solo el id del proveedor elegido; al editar el texto la elección se pierde.
watch(proveedorElegido, (elegido) => {
  form.proveedorId = elegido ? String(elegido.id) : ''
})

const buscarProveedor = (texto: string) => buscarProveedores(proveedores.filas, texto)
const textoProveedor = (p: FilaProveedor) => ({ principal: p.nombre, secundario: p.codigo })
const errorProveedor = computed(() =>
  form.proveedorTexto.trim() !== '' && form.proveedorId === '' ? 'Elige un proveedor de la lista.' : undefined,
)
const puedeCrearProveedor = computed(() => puede('maestros.editar'))
const anunciarProveedores = (n: number): string => (n === 1 ? '1 proveedor' : `${n} proveedores`)

/** Al volver a esta pestaña tras crear un proveedor en otra, el selector lo encuentra sin recargar la página. */
function recargarProveedores(): void {
  if (document.visibilityState !== 'hidden') void proveedores.cargar(true)
}

// Si cambian las advertencias, la confirmación anterior ya no vale.
watch(
  () => textosAdvertencia.value.join('|'),
  () => {
    confirmado.value = false
  },
)

const registrarHabilitado = computed(
  () => resultado.value !== null && puedeGuardar(hallazgos.value, confirmado.value) && !guardando.value,
)

const textoAyuda = computed<string | null>(() => {
  if (!resultado.value) return null
  if (errores.value > 0) return `Registrar está deshabilitado: corrige ${errores.value} ${errores.value === 1 ? 'error' : 'errores'}.`
  if (advertencias.value > 0 && !confirmado.value) return 'Marca «Revisé las advertencias…» para habilitar el registro.'
  return null
})

/** Subcategorías activas que se ofrecen: con un origen solo las de costo directo (R9). */
const subcategoriasOfrecibles = computed(() =>
  categorias.filas.filter((c) => c.activo && (!origen.value || c.naturaleza === 'directo')),
)

const opcionesCategoria = computed<OpcionCampo[]>(() => {
  const nombres = [...new Set(subcategoriasOfrecibles.value.map((c) => c.categoria))].sort((a, b) => a.localeCompare(b))
  return [{ valor: '', texto: 'Elige una categoría' }, ...nombres.map((n) => ({ valor: n, texto: n }))]
})

/** Solo subcategorías activas de la categoría elegida. */
const opcionesSubcategoria = computed<OpcionCampo[]>(() => [
  { valor: '', texto: 'Elige una subcategoría' },
  ...subcategoriasOfrecibles.value
    .filter((c) => c.categoria === form.categoria)
    .sort((a, b) => a.subcategoria.localeCompare(b.subcategoria))
    .map((c) => ({ valor: String(c.id), texto: c.subcategoria })),
])

/** Al cambiar la categoría, la subcategoría y el concepto anteriores ya no aplican. */
function cambiarCategoria(categoria: string): void {
  form.categoria = categoria
  form.subcategoriaId = ''
  form.conceptoCodigo = ''
}

/** Conceptos activos de la subcategoría elegida (opcional, DC-4). */
const conceptos = computed(() => (subcategoria.value ? conceptosOfrecibles(categorias.conceptosCombinaciones, subcategoria.value.id) : []))
const opcionesConcepto = computed<OpcionCampo[]>(() => [
  { valor: '', texto: conceptos.value.length > 0 ? 'Sin concepto' : 'Sin conceptos' },
  ...conceptos.value.map((c) => ({ valor: c.concepto_codigo, texto: c.nombre })),
])

// Cambiar de subcategoría limpia el concepto.
watch(
  () => form.subcategoriaId,
  () => {
    form.conceptoCodigo = ''
  },
)

const naturalezaTexto = computed(() => (subcategoria.value ? (NATURALEZA[subcategoria.value.naturaleza] ?? subcategoria.value.naturaleza) : '—'))
const grupoTexto = computed(() => {
  const grupo = subcategoria.value?.grupo
  return grupo ? (GRUPO[grupo] ?? grupo) : '—'
})
const notaMonto = computed(() => (subcategoria.value ? `${naturalezaTexto.value} · ${subcategoria.value.subcategoria}` : 'Elige una subcategoría'))

/** Cierra el panel; si se abrió desde un proyecto o contrato, vuelve a su ficha. */
function cerrar(): void {
  if (origen.value) void router.push({ name: origen.value.tipo === 'proyecto' ? 'proyectos-detalle' : 'contratos-detalle', params: { id: origen.value.id } })
  else void router.push({ name: 'egresos' })
}

/** Fija el vínculo del formulario al proyecto o contrato de la consulta (si existe). */
function aplicarOrigen(): void {
  const resuelto = origenDeConsulta(route.query, contratos.filas, proyectos.filas)
  origen.value = resuelto.origen
  origenNoEncontrado.value = resuelto.origen ? null : resuelto.solicitado
  if (resuelto.origen) Object.assign(form, { modo: 'referencia', clienteId: String(resuelto.origen.clienteId), referencia: resuelto.origen.codigo })
}

function armarDatos(): DatosEgresoRpc {
  return {
    fecha: form.fecha,
    proveedor_id: form.proveedorId ? Number(form.proveedorId) : null,
    descripcion: form.descripcion,
    monto: form.monto,
    devolucion: form.devolucion,
    subcategoria_id: form.subcategoriaId ? Number(form.subcategoriaId) : null,
    categoria: form.categoria,
    concepto_codigo: form.conceptoCodigo || null,
  }
}

/** Un gasto que no es directo no se vincula: viaja como «ninguno». */
function armarVinculo(): VinculoEgresoRpc {
  if (!esDirecto.value || form.modo === 'ninguno') return { modo: 'ninguno' }
  const contrato = form.referencia.startsWith('CTR') ? contratos.filas.find((k) => k.codigo === form.referencia) : undefined
  const proyecto = form.referencia.startsWith('PRY') ? proyectos.filas.find((p) => p.codigo === form.referencia) : undefined
  return {
    modo: 'referencia',
    cliente_id: form.clienteId ? Number(form.clienteId) : null,
    contrato_id: contrato?.id ?? null,
    proyecto_id: proyecto?.id ?? null,
  }
}

async function registrar(): Promise<void> {
  guardando.value = true
  errorServidor.value = null
  try {
    const pendiente = resultado.value?.pendiente === true
    const revisadas = confirmado.value ? textosAdvertencia.value : []
    await store.registrar(armarDatos(), armarVinculo(), revisadas)
    avisos.mostrar(pendiente ? 'Egreso registrado: pendiente de aprobación.' : 'Egreso registrado y aprobado.')
    cerrar()
  } catch (e) {
    errorServidor.value = traducirError(e)
  } finally {
    guardando.value = false
  }
}

onMounted(async () => {
  // El listado se recarga en segundo plano para que el aviso de posible duplicado use datos al día:
  // es la carga más lenta y la validación en vivo se actualiza sola cuando llega.
  void store.cargar(true)
  // La fecha de hoy (del servidor) se propone apenas se conoce, salvo que el usuario ya haya elegido una.
  await parametros.cargar()
  if (!form.fecha) form.fecha = parametros.hoy ?? ''
  await store.cargarApoyo()
  aplicarOrigen()
  listo.value = true
  window.addEventListener('focus', recargarProveedores)
  document.addEventListener('visibilitychange', recargarProveedores)
})

onUnmounted(() => {
  window.removeEventListener('focus', recargarProveedores)
  document.removeEventListener('visibilitychange', recargarProveedores)
})
</script>

<template>
  <PanelLateral kicker="Egresos" titulo="Registrar egreso" dos-columnas @cerrar="cerrar">
    <div v-if="origenNoEncontrado" class="itu-note itu-note--warning s2" role="status">
      <div>No se encontró {{ origenNoEncontrado }}: elige el vínculo manualmente.</div>
    </div>
    <div v-if="origen" class="itu-note s2" role="note">
      <div>Desde un {{ origen.tipo }} solo se registran costos directos: el egreso queda vinculado a {{ origen.codigo }}.</div>
    </div>
    <section class="itu-card itu-card--bordered app-sec w12">
      <div class="app-sec-head"><div><h2 class="itu-section-title">Datos del egreso</h2></div></div>
      <div class="app-form">
        <Campo id="egr-fecha" v-model="form.fecha" etiqueta="Fecha de pago" tipo="fecha" requerido ayuda="Debe caer en un mes abierto" />
        <Campo id="egr-monto" v-model="form.monto" etiqueta="Monto (USD)" requerido placeholder="0.00" />
        <div class="s2">
          <label class="itu-check" :class="{ 'itu-check--on': form.devolucion }">
            <input id="egr-devolucion" v-model="form.devolucion" type="checkbox" />
            <span class="itu-check__box"></span>
            <span>Es una devolución</span>
          </label>
        </div>
        <CampoBusqueda
          id="egr-proveedor"
          v-model="proveedorElegido"
          v-model:texto="form.proveedorTexto"
          etiqueta="Proveedor"
          requerido
          ancho2
          placeholder="Escribe al menos 3 letras del nombre o el código"
          :buscar="buscarProveedor"
          :texto-opcion="textoProveedor"
          :clave-opcion="(p) => p.id"
          :mensaje-corto="MENSAJE_BUSQUEDA_CORTA"
          :mensaje-vacio="MENSAJE_BUSQUEDA_VACIA"
          :anunciar-resultados="anunciarProveedores"
          :error="errorProveedor"
        >
          <template #vacio="{ texto }">
            <RouterLink
              v-if="puedeCrearProveedor"
              :to="{ name: 'proveedores-nuevo', query: { nombre: texto.trim() } }"
              target="_blank"
              class="itu-link"
            >
              Crear proveedor
            </RouterLink>
            <span v-else class="itu-field__help">Pide a un administrador que lo cree.</span>
          </template>
        </CampoBusqueda>
        <Campo id="egr-descripcion" v-model="form.descripcion" etiqueta="Descripción" tipo="area" ancho2 />
        <Campo
          id="egr-categoria"
          :model-value="form.categoria"
          etiqueta="Categoría"
          tipo="select"
          :opciones="opcionesCategoria"
          requerido
          @update:model-value="cambiarCategoria"
        />
        <Campo
          id="egr-subcategoria"
          v-model="form.subcategoriaId"
          etiqueta="Subcategoría"
          tipo="select"
          :opciones="opcionesSubcategoria"
          requerido
        />
        <Campo
          id="egr-concepto"
          v-model="form.conceptoCodigo"
          etiqueta="Concepto (opcional)"
          tipo="select"
          :opciones="opcionesConcepto"
          :deshabilitado="conceptos.length === 0"
        />
        <Campo id="egr-naturaleza" :model-value="naturalezaTexto" etiqueta="Naturaleza" tipo="lectura" ayuda="Se deduce de la subcategoría" />
        <Campo id="egr-grupo" :model-value="grupoTexto" etiqueta="Grupo" tipo="lectura" />
      </div>
    </section>
    <section v-if="esDirecto" class="itu-card itu-card--bordered app-sec w12">
      <div class="app-sec-head"><div><h2 class="itu-section-title">Vínculo del costo directo</h2></div></div>
      <div v-if="origen" class="app-form">
        <Campo id="egr-vinculo-origen" :model-value="origen.codigo" etiqueta="Contrato o proyecto" tipo="lectura" ayuda="Fijo: viene de la ficha desde la que abriste el formulario" />
      </div>
      <VinculoEgreso v-else v-model="vinculo" />
    </section>

    <template #lateral>
      <section class="itu-card itu-card--bordered app-sec sticky">
        <div class="app-big">
          <span class="lbl">monto del egreso</span>
          <span class="itu-kpi__value">{{ formatoMoneda(resultado?.monto ?? 0) }}</span>
          <span class="note">{{ notaMonto }}</span>
        </div>
        <PanelValidacion v-model:confirmado="confirmado" :hallazgos="hallazgos" />
        <div v-if="errorServidor" class="itu-note itu-note--error" role="alert">
          <div>{{ errorServidor }}</div>
        </div>
        <div class="app-acts">
          <button type="button" class="itu-btn" :disabled="!registrarHabilitado" @click="registrar">Registrar egreso</button>
          <button type="button" class="itu-btn itu-btn--secondary" @click="cerrar">Cancelar</button>
        </div>
        <p v-if="textoAyuda" class="app-txt mut">{{ textoAyuda }}</p>
      </section>
    </template>
  </PanelLateral>
</template>
