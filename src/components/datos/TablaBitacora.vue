<script setup lang="ts">
import EtiquetaEstado from '@/components/datos/EtiquetaEstado.vue'
import TablaDatos from '@/components/datos/TablaDatos.vue'
import type { Columna } from '@/components/datos/tipos'
import { detalleBitacora, usuarioBitacora } from '@/dominio/bitacora'
import type { FilaBitacora } from '@/servicios/bitacora'
import { useSesionStore } from '@/stores/sesion'

withDefaults(
  defineProps<{
    filas: FilaBitacora[]
    tamanoPagina?: number
    sinOrden?: boolean
    cargando?: boolean
    vacio?: { titulo: string; sub?: string }
  }>(),
  { tamanoPagina: 40, sinOrden: false, cargando: false, vacio: undefined },
)

const sesion = useSesionStore()

const usuarioDe = (f: FilaBitacora) => usuarioBitacora(f, sesion.usuarioId)

const columnas: Columna<FilaBitacora>[] = [
  { clave: 'fecha', etiqueta: 'Fecha y hora', valor: (f) => f.fecha_hora, orden: (f) => f.ts },
  { clave: 'usuario', etiqueta: 'Usuario', valor: (f) => usuarioDe(f).texto },
  { clave: 'accion', etiqueta: 'Acción', valor: (f) => f.accion },
  { clave: 'registro', etiqueta: 'Registro', valor: (f) => f.registro_texto },
  { clave: 'detalle', etiqueta: 'Detalle', valor: (f) => detalleBitacora(f) },
]
</script>

<template>
  <!-- Tabla solo de lectura: las entradas no se abren, editan ni borran. -->
  <TablaDatos
    :columnas="columnas"
    :filas="filas"
    :clave-fila="(f) => f.id"
    :tamano-pagina="tamanoPagina"
    :sin-orden="sinOrden"
    :cargando="cargando"
    :vacio="vacio"
    :filas-abribles="false"
  >
    <template #celda-usuario="{ fila }">
      <EtiquetaEstado :texto="usuarioDe(fila).texto" :tono="usuarioDe(fila).tono" />
    </template>
  </TablaDatos>
</template>
