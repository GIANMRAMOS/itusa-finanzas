<script setup lang="ts">
import TablaDatos from '@/components/datos/TablaDatos.vue'
import type { TablaCualquiera } from '@/dominio/reportes/tabla'

/** Muestra una tabla armada por el dominio de Reportes; las ranuras `celda-<clave>` se pasan a la tabla. */
defineProps<{ tabla: TablaCualquiera; cargando: boolean }>()
</script>

<template>
  <p v-if="tabla.nota" class="app-txt mut">{{ tabla.nota }}</p>
  <TablaDatos
    :columnas="tabla.columnas"
    :filas="tabla.filas"
    :clave-fila="tabla.clave"
    :pie="tabla.pie?.pantalla"
    :tamano-pagina="tabla.tamanoPagina"
    :vacio="tabla.vacio"
    :cargando="cargando"
    :clase="tabla.clase"
    :sin-orden="tabla.sinOrden"
    :clase-fila="tabla.claseFila"
    :filas-abribles="false"
  >
    <template v-for="(_, nombre) in $slots" #[nombre]="datos" :key="nombre">
      <slot :name="nombre" v-bind="datos" />
    </template>
  </TablaDatos>
</template>
