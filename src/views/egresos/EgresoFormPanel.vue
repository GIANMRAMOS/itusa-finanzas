<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import type { OpcionCampo } from '@/components/datos/tipos'
import PanelValidacion from '@/components/feedback/PanelValidacion.vue'
import Campo from '@/components/form/Campo.vue'
import VinculoEgreso, { type VinculoForm } from '@/components/form/VinculoEgreso.vue'
import PanelLateral from '@/components/layout/PanelLateral.vue'
import { GRUPO, NATURALEZA } from '@/dominio/catalogos'
import { formatoMoneda } from '@/dominio/dinero'
import { formEgresoVacio, validarEgreso, type FacturaBuscada, type FormEgreso } from '@/dominio/egreso'
import { traducirError } from '@/dominio/errores'
import { puedeGuardar } from '@/dominio/validacion'
import type { DatosEgresoRpc, VinculoEgresoRpc } from '@/servicios/egresos'
import { useAvisosStore } from '@/stores/avisos'
import { useEgresosStore } from '@/stores/egresos'
import { useCategoriasStore } from '@/stores/maestros/categorias'
import { useContratosStore } from '@/stores/maestros/contratos'
import { useParametrosStore } from '@/stores/maestros/parametros'
import { useProyectosStore } from '@/stores/maestros/proyectos'

const router = useRouter()
const store = useEgresosStore()
const categorias = useCategoriasStore()
const contratos = useContratosStore()
const proyectos = useProyectosStore()
const parametros = useParametrosStore()
const avisos = useAvisosStore()

const form = reactive<FormEgreso>(formEgresoVacio(''))
const factura = ref<FacturaBuscada | null>(null)
const listo = ref(false)
const confirmado = ref(false)
const guardando = ref(false)
const errorServidor = ref<string | null>(null)

/** El componente de vínculo lee y escribe los campos del vínculo directamente sobre el formulario. */
const vinculo = computed<VinculoForm>({
  get: () => form,
  set: (nuevo) => Object.assign(form, nuevo),
})

const resultado = computed(() => {
  const contexto = store.contextoValidacion(factura.value)
  return listo.value && contexto ? validarEgreso(form, contexto) : null
})
const hallazgos = computed(() => resultado.value?.hallazgos ?? [])
const errores = computed(() => resultado.value?.errores ?? 0)
const advertencias = computed(() => resultado.value?.advertencias ?? 0)
const textosAdvertencia = computed(() => hallazgos.value.filter((h) => h.tipo === 'warn').map((h) => h.texto))
const subcategoria = computed(() => resultado.value?.subcategoria ?? null)
const esDirecto = computed(() => subcategoria.value?.naturaleza === 'directo')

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

const opcionesCategoria = computed<OpcionCampo[]>(() => {
  const nombres = [...new Set(categorias.filas.filter((c) => c.activo).map((c) => c.categoria))].sort((a, b) => a.localeCompare(b))
  return [{ valor: '', texto: 'Elige una categoría' }, ...nombres.map((n) => ({ valor: n, texto: n }))]
})

/** Solo subcategorías activas de la categoría elegida. */
const opcionesSubcategoria = computed<OpcionCampo[]>(() => [
  { valor: '', texto: 'Elige una subcategoría' },
  ...categorias.filas
    .filter((c) => c.activo && c.categoria === form.categoria)
    .sort((a, b) => a.subcategoria.localeCompare(b.subcategoria))
    .map((c) => ({ valor: String(c.id), texto: c.subcategoria })),
])

/** Al cambiar la categoría, la subcategoría anterior ya no aplica. */
function cambiarCategoria(categoria: string): void {
  form.categoria = categoria
  form.subcategoriaId = ''
}

const naturalezaTexto = computed(() => (subcategoria.value ? (NATURALEZA[subcategoria.value.naturaleza] ?? subcategoria.value.naturaleza) : '—'))
const grupoTexto = computed(() => {
  const grupo = subcategoria.value?.grupo
  return grupo ? (GRUPO[grupo] ?? grupo) : '—'
})
const notaMonto = computed(() => (subcategoria.value ? `${naturalezaTexto.value} · ${subcategoria.value.subcategoria}` : 'Elige una subcategoría'))

function cerrar(): void {
  void router.push({ name: 'egresos' })
}

function armarDatos(): DatosEgresoRpc {
  return {
    fecha: form.fecha,
    proveedor: form.proveedor,
    descripcion: form.descripcion,
    monto: form.monto,
    devolucion: form.devolucion,
    subcategoria_id: form.subcategoriaId ? Number(form.subcategoriaId) : null,
    categoria: form.categoria,
  }
}

/** Un gasto que no es directo no se vincula: viaja como «ninguno». */
function armarVinculo(): VinculoEgresoRpc {
  if (!esDirecto.value || form.modo === 'ninguno') return { modo: 'ninguno' }
  if (form.modo === 'factura') {
    const linea = resultado.value?.lineaElegida
    return { modo: 'factura', factura_num: form.facturaNum, linea_n: linea ? linea.n : null }
  }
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
  // El listado se recarga para que el aviso de posible duplicado use datos al día.
  await Promise.all([store.cargar(true), store.cargarApoyo()])
  Object.assign(form, formEgresoVacio(parametros.hoy ?? ''))
  listo.value = true
})
</script>

<template>
  <PanelLateral kicker="Egresos" titulo="Registrar egreso" dos-columnas @cerrar="cerrar">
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
        <Campo id="egr-proveedor" v-model="form.proveedor" etiqueta="Proveedor" requerido ancho2 />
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
        <Campo id="egr-naturaleza" :model-value="naturalezaTexto" etiqueta="Naturaleza" tipo="lectura" ayuda="Se deduce de la subcategoría" />
        <Campo id="egr-grupo" :model-value="grupoTexto" etiqueta="Grupo" tipo="lectura" />
      </div>
    </section>
    <section v-if="esDirecto" class="itu-card itu-card--bordered app-sec w12">
      <div class="app-sec-head"><div><h2 class="itu-section-title">Vínculo del costo directo</h2></div></div>
      <VinculoEgreso v-model="vinculo" v-model:factura="factura" :grupo="subcategoria?.grupo ?? null" />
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
