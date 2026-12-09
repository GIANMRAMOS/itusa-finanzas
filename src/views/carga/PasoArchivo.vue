<script setup lang="ts">
import { computed } from 'vue'
import TablaDatos from '@/components/datos/TablaDatos.vue'
import type { Columna } from '@/components/datos/tipos'
import PanelValidacion from '@/components/feedback/PanelValidacion.vue'
import { textoFaltantes } from '@/dominio/carga/quickbooks/textos'
import type { DocumentoImportado } from '@/dominio/carga/quickbooks/tipos'
import { formatoMoneda } from '@/dominio/dinero'
import { useCargaStore } from '@/stores/carga'

const store = useCargaStore()

const NOMBRE_TIPO = 'Facturas de QuickBooks (Sales by Customer Detail, CSV)'

const cargando = computed(() => store.leyendoArchivo || store.estadoContexto === 'cargando')

async function alElegirArchivo(evento: Event): Promise<void> {
  const entrada = evento.target as HTMLInputElement
  const archivo = entrada.files?.[0]
  if (!archivo) return
  await store.leerArchivo(archivo)
  entrada.value = ''
}

const faltantes = computed(() => store.validacion?.faltantes.documentos ?? [])

/** Los faltantes se muestran en su tabla: se omite el aviso de texto que repite la misma lista. */
const avisos = computed(() => {
  const textoRepetido = faltantes.value.length > 0 ? textoFaltantes(faltantes.value) : null
  return (store.validacion?.avisosArchivo ?? []).filter((a) => a.texto !== textoRepetido)
})

const columnasFaltantes: Columna<DocumentoImportado>[] = [
  { clave: 'num', etiqueta: 'Número', valor: (d) => d.num, orden: (d) => d.num },
  { clave: 'tipo', etiqueta: 'Tipo', valor: (d) => (d.tipo === 'factura' ? 'Factura' : 'Nota de crédito') },
  { clave: 'fecha', etiqueta: 'Fecha', valor: (d) => d.fecha },
  { clave: 'cliente', etiqueta: 'Cliente', valor: (d) => d.clienteNombre },
  { clave: 'total', etiqueta: 'Total', numerica: true, valor: (d) => formatoMoneda(d.total), orden: (d) => d.total },
  { clave: 'lote', etiqueta: 'Lote', valor: (d) => d.loteCodigo },
]
</script>

<template>
  <section class="itu-card itu-card--bordered app-sec w12">
    <div class="app-sec-head">
      <div>
        <h2 class="itu-section-title">1 · Archivo</h2>
        <p>El archivo se lee en tu navegador; no se sube a ningún almacenamiento.</p>
      </div>
    </div>
    <div class="app-form">
      <div class="itu-field app-ro">
        <span class="itu-field__box">
          <span class="itu-field__text">
            <span class="itu-field__label">Tipo de carga</span>
            <span class="itu-field__value">{{ NOMBRE_TIPO }}</span>
          </span>
        </span>
      </div>
      <label class="itu-field" for="carga-archivo">
        <span class="itu-field__box">
          <span class="itu-field__text">
            <span class="itu-field__label">Archivo CSV</span>
            <input
              id="carga-archivo"
              class="itu-field__value"
              type="file"
              accept=".csv,text/csv"
              :disabled="cargando"
              @change="alElegirArchivo"
            />
          </span>
        </span>
      </label>
    </div>

    <p v-if="cargando" class="app-txt" role="status">Leyendo el archivo y consultando SiFi…</p>

    <div v-if="store.errorArchivo" class="itu-note itu-note--error" role="alert">
      <div>{{ store.errorArchivo.mensaje }}</div>
    </div>
    <div v-if="store.error" class="itu-note itu-note--error" role="alert">
      <div>{{ store.error }}</div>
    </div>

    <template v-if="store.reporte && !store.errorArchivo">
      <div class="app-kpis">
        <div class="itu-kpi key">
          <span class="itu-kpi__label">archivo</span>
          <span class="itu-kpi__value" style="font-size: 18px; overflow-wrap: anywhere">{{ store.archivo?.nombre }}</span>
          <span class="itu-kpi__ref">{{ store.reporte.periodoTexto }}</span>
        </div>
        <div class="itu-kpi">
          <span class="itu-kpi__label">clientes</span>
          <span class="itu-kpi__value">{{ store.reporte.clientes.length }}</span>
        </div>
        <div class="itu-kpi">
          <span class="itu-kpi__label">documentos</span>
          <span class="itu-kpi__value">{{ store.documentosQbo.length }}</span>
        </div>
        <div class="itu-kpi">
          <span class="itu-kpi__label">total del reporte</span>
          <span class="itu-kpi__value">{{ formatoMoneda(store.reporte.totalGeneral) }}</span>
        </div>
      </div>
      <PanelValidacion v-if="avisos.length > 0" :hallazgos="avisos" :pedir-confirmacion="false" />
      <template v-if="faltantes.length > 0">
        <div class="itu-note itu-note--warning" role="status">
          <div>
            <b>Facturas faltantes:</b> estas {{ faltantes.length }} importadas de QuickBooks caen dentro del rango del
            reporte pero no vienen en el archivo (¿se borraron o cambiaron de fecha en QuickBooks?).
          </div>
        </div>
        <TablaDatos
          :columnas="columnasFaltantes"
          :filas="faltantes"
          :clave-fila="(d) => `${d.tipo}-${d.num}`"
          :tamano-pagina="10"
          :filas-abribles="false"
        />
      </template>
    </template>

    <div class="app-acts">
      <button type="button" class="itu-btn" :disabled="!store.puedeAvanzar" @click="store.avanzar()">Continuar</button>
    </div>
  </section>
</template>
