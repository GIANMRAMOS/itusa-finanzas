# Micro-plan — Limpieza de alcance X1–X10 (fase 0 del análisis de cobertura)

> Planner · 2026-12-11 · Insumos: `documentacion/analisis-cobertura-especificacion.md` (Parte 2, X1–X10, aprobada por el usuario), `02-arquitectura.md`, `03-modelo-datos.md`, las 12 migraciones, los 14 humos y `src/`.
> Alcance: **solo quitar** lo de X1–X10 y dejar el sistema coherente. No se construye F11, NinjaOne, A4 (historial de costo), G2 ni nada nuevo. Fuera de alcance: cualquier refactor no exigido por X1–X10.

---

## Patrón arquitectónico detectado

- **Monolito modular** Vue 3 + TS + Pinia sobre Supabase. Capas (`02-arquitectura.md`): `views/` → `stores/` → `servicios/` (único lugar con supabase-js) → `dominio/` (TS puro, sin Vue ni Supabase). Una vista lazy por menú; los paneles son rutas hijas con `meta.panel`; `meta.roles` solo oculta navegación (`router/guardia.ts`, `AppSidebar.vue` filtra el menú con el `meta.roles` de la ruta).
- **Escrituras** solo por RPC `security definer` + `set search_path = ''` que (1) validan rol con `interno.tiene_rol()`, (2) revalidan invariantes, (3) escriben, (4) llaman `interno.registrar()`. Maestros: insert/update directos bajo RLS + trigger `interno.bitacora_maestro`. Borrado de maestros solo por `eliminar_maestro`.
- **Lecturas** por vistas `security_invoker = true`, casi todas con `where interno.usuario_activo()`, con `revoke all … from anon, authenticated; grant select … to authenticated`.
- **Mes cerrado**: trigger `interno.exigir_mes_abierto` (última versión en la 005) en facturas, líneas, egresos, tickets y excedentes (+ notas de crédito en la 012) con **excepción D11** para el vínculo de egresos (`cliente_id`, `contrato_id`, `proyecto_id`, `factura_linea_id`) y **D10** para `tickets.factura_linea_id`. Valores `_cierre` congelados por `cerrar_mes`.
- **Migraciones**: una por cambio, `begin…commit`, cabecera con Reversible / Destructiva / Dependencias, rollback en `supabase/rollback/*.down.sql`. Precedentes que se reutilizan aquí: relleno de datos con `set local sifi.migracion = 'on'` (bitácora con origen «Migración», 010) y deshabilitar un trigger **solo dentro de la transacción** (H-P4, 010); reemplazo de checks sin nombre leyendo `pg_constraint` (011).
- **Humos**: SQL plano con `pg_temp.probar` / `pg_temp.afirmar` y tabla `resultados`; cada humo declara en su cabecera sobre qué migraciones corre. Precedente para probar una migración de datos: `humo_proveedores_relleno.sql` corre sobre 001–009, siembra y luego hace `\i` de la 010 (y prueba el aborto con un `psql` hijo).
- **Front**: errores de la base con código → `dominio/errores.ts`; permisos de UI en `dominio/permisos.ts` (`MATRIZ_PERMISOS`, `puede`, `cumpleRoles`); pruebas Vitest con ayudas `src/__tests__/apoyo/montar*.ts` y `supabaseFalso.ts`.

**Hallazgo clave para el diseño:** `v_egresos` (`e.*`), `v_costo_hora` (`t.*`), `v_contratos` (`k.*`), `v_clientes` (`c.*`) y `v_facturas` (`f.*`) arrastran por dependencia **casi todas las vistas** (proyectos, categorías, cierre, inicio, reportes, listados). Cualquier `drop column` de X2/X3/X5/X8/X10 obliga a soltar y recrear ese árbol de vistas. Además, los cuerpos PL/pgSQL **no** registran dependencia: una función que lea una columna borrada no falla al migrar, falla al ejecutarse. Por eso la 013 recrea explícitamente cada función afectada (y aprovecha para cambiar los roles de X9).

## Desviación de arquitectura

- **¿Se necesita desviarse? SÍ — estructural. DISPARA GATE 1.**
- Qué cambia (no cambia la arquitectura de capas, sí el **modelo de datos** y más de un módulo):
  1. Borrado de columnas y tablas con datos de producción: `egresos.factura_linea_id` (2004 filas con valor, se migran), `tickets.factura_linea_id/ajuste/horas_cobrar_cierre/tarifa_cierre`, `contratos.tarifa_extra`, `parametros.fraccion/minimo/tarifa`, `tecnicos.pago/cargas_pct/otros`, `clientes.unificado_en`, `facturas.motivo_anulacion/anulada_en`, tablas `excedentes_facturados` y `migracion_controles`.
  2. Cambio del modelo de roles (`usuario_roles.rol`) y reescritura de **todas** las RPC y políticas que llaman `tiene_rol`.
  3. Patrón nuevo menor: esquema **`respaldo_013`** (no expuesto por la API) con copia de todo lo que se borra, para que el rollback pueda reponer datos sin depender solo del respaldo externo. Y una función nueva `interno.tiene_algun_rol(text[])`.
- Por qué el patrón actual no basta: las vistas con `*` impiden `drop column` sin recrear el árbol; no hay forma no destructiva de quitar estas columnas.

---

## Decisiones de diseño tomadas por el planner (no requieren GATE)

| # | Decisión | Justificación |
|---|---|---|
| P1 | **X7: se conserva `v_resultado_mes`.** La usan `v_estado_cierre` (columnas `ingresos`, `utilidad_operativa`), `cerrar_mes` (bitácora) e Inicio (`servicios/inicio.ts:43`). Solo se quita la pestaña Resumen. `v_reporte_segmentos_mes` y `listarResultadoRango` solo alimentaban el Resumen → se eliminan. | No romper Cierre ni Inicio |
| P2 | **X8: se elimina `clientes.unificado_en`** (0 unificados en producción), su trigger `clientes_validar_unificacion`, `interno.validar_unificacion()`, los checks `clientes_no_unificado_consigo` y `clientes_unificado_inactivo`, la vista `v_clientes` y la RPC. **Las vistas conservan los nombres de columna `cliente_efectivo_id` / `cliente_efectivo_nombre`**, ahora iguales al cliente propio. | Como hay que recrear todas las vistas igual (por X5/X10), quitar la columna cuesta poco en SQL. Renombrar `cliente_efectivo_*` tocaría ~40 archivos del front y sus pruebas sin valor funcional: queda como deuda anotada en 03-modelo-datos |
| P3 | **X1: `facturas.estado` queda solo `'emitida'`** (check nuevo `facturas_estado_valido`, default `'emitida'`); se borran `motivo_anulacion` y `anulada_en` y el índice `facturas_borrador_idx`. Se conservan `estado`, `emitida_en`, `registrado_por`, `origen`, `lote_id`. La 013 **aborta** si hay alguna factura no emitida. | Los 1202 documentos son emitidos; deja el modelo coherente sin borradores ni anuladas. El estado de cobro de F11 irá en columnas propias más adelante |
| P4 | **X5: la migración del vínculo NO deshabilita triggers.** El `update` de egresos que pone `factura_linea_id = null` y llena `cliente_id/contrato_id/proyecto_id` cae exactamente en la **excepción D11** de `exigir_mes_abierto` (solo cambian columnas del vínculo), así que funciona en los 21 meses cerrados sin abrirlos y **no toca `naturaleza_cierre` / `grupo_cierre`**. Debe correr **antes** de reemplazar el trigger. | Usa el mecanismo ya probado (`humo_cierre` D11) en lugar de abrir una excepción nueva |
| P5 | **X10: `v_costo_hora` se elimina**; `tecnicos.costo_hora numeric(10,2) check (costo_hora >= 0)` nullable. `servicios/tecnicos.ts` lee la tabla `tecnicos`. Planilla sin horas productivas → `costo_hora` nulo (sigue saliendo en la tarjeta «técnicos sin costo» de Inicio). Subcontratados → 0. | Con estos valores, `v_tickets.costo` da exactamente lo mismo que antes (antes `coalesce(costo_hora, 0)`): el estado de resultados no cambia |
| P6 | **X9: helper `interno.tiene_algun_rol(p_roles text[])`** (`stable security definer`, `search_path = ''`, `grant execute` a `authenticated`). `interno.tiene_rol` se conserva sin cambios. | Evita repetir `tiene_rol(a) or tiene_rol(b)` en 20 lugares |
| P7 | **Matriz de roles nueva** (servidor y UI, ver X9). Técnicos: insert/update `admin` y `finanzas` (Finanzas registra `costo_hora`). Contratos y proyectos: `admin` y `operaciones`. Resto de maestros, alias y parámetros: `admin`. | Especificación + pedido del usuario |
| P8 | **Navegación de `consulta`**: Inicio, Horas (listado), Reportes (solo pestaña Productividad) y Ayuda. Inicio queda visible porque es la ruta de aterrizaje tras ingresar; ocultar montos es G2 (fase posterior). `operaciones` y `gerencia` navegan todo lo de lectura; las acciones se ocultan con `puede`. | Mínimo cambio en el guardia; G2 explícitamente diferido |
| P9 | **Pestañas de Reportes por rol**: Productividad para todos; «Por servicio» y «Contratos» para `admin`, `finanzas`, `gerencia`, `operaciones` (horas y rentabilidad). | Especificación de roles |
| P10 | **Esquema `respaldo_013`** con copia de lo que se borra (ver §Migración de datos). Se elimina en una migración posterior, cuando el usuario confirme que no hará rollback. | El rollback repone datos sin depender del `pg_dump` |
| P11 | **X6 y los humos de migración:** `humo_migracion.sql` y `humo_migracion_maestros.sql` hacen `\i scripts/migracion/revertir.sql` (líneas 504, 520 y 225, 269). Al borrar `scripts/migracion/` se rompen. Se **mueve** el archivo a `supabase/tests/fixtures/revertir_migracion.sql` y se cambia **solo la ruta** en esas 4 líneas (sin tocar sus casos). | Corrige el supuesto «no hay que tocar los humos viejos»: son los únicos dos que dependen de un archivo que X6 borra |
| P12 | Las etiquetas de bitácora de columnas borradas (`pago`, `horas_productivas`, `horas_incluidas`, …) **se conservan** en `dominio/bitacora.ts`: las entradas viejas siguen mostrándolas. Se agregan `costo_hora`, `horas_disponibles`, `horas_referenciales`. | La bitácora es inmutable (D18) |

### Cambios a reglas SoD y decisiones previas (para que el usuario los vea en GATE 1)

| Decisión | Antes | Después |
|---|---|---|
| D1 (sin SoD al aprobar) | analista registra, aprobador aprueba, una persona puede tener ambos | **Sin cambio de fondo**: `finanzas` registra y aprueba; sigue sin control por usuario, queda la trazabilidad |
| D2 (reabrir) | rol `cierre` cierra **y** reabre | **Cambia**: `finanzas` (y `admin`) cierran; **solo `admin` reabre** → aparece una segregación cerrar/reabrir |
| D37 (crear proveedores) | solo `maestros` | `admin`; el texto «Pide al administrador de maestros» pasa a «Pide a un administrador» |
| D38 (eliminar maestro) | `maestros` | `admin`; además `operaciones` para tipo `contrato` y `proyecto` |
| D40 (eliminar egreso pendiente) | `analista` | `finanzas`, `admin` |
| D42 (anular egreso aprobado) | solo `aprobador` (separado de quien registra) | **Cambia**: `finanzas`, `admin` → se pierde la separación por rol entre registrar y anular |
| D-QB7 (alias desde la carga) | `analista` vía RPC | `finanzas`, `admin` vía RPC |
| D10, D15 | facturar horas/excedentes de un mes cerrado | **Desaparecen** (no hay vínculo ticket→factura ni excedentes) |
| D11 | vínculo de egreso a línea o referencia en mes cerrado | Se mantiene **solo** para `cliente_id/contrato_id/proyecto_id` |
| D13, D17, D20 | borradores, bolsas, horas incluidas | Obsoletas |

---

## Archivos a crear/modificar

### Fuentes de la «última definición» de cada objeto SQL (para el builder)

El builder parte de estos textos para reescribir (subida) y los copia **tal cual** para el rollback (bajada). `001`=`20261206120000_esquema_inicial.sql`, `002`=`…130000_maestros`, `003`=`…140000_facturacion`, `004`=`…150000_egresos`, `005`=`…160000_horas`, `006`=`…170000_cierre`, `007`=`…180000_inicio`, `008`=`…190000_reportes`, `009`=`…200000_migracion`, `010`=`20261207120000_proveedores`, `011`=`…130000_eliminar_anular`, `012`=`20261208120000_carga_quickbooks`.

| Objeto | Última definición | En la 013 |
|---|---|---|
| `interno.exigir_mes_abierto()` | 005:41 | **Reemplazar** (ver X5) |
| `interno.validar_alias()` | 001:163 | Reemplazar sin `unificado_en` (`… and c.id <> new.cliente_id`) |
| `interno.validar_unificacion()` + trigger `clientes_validar_unificacion` | 001:184, 001:203 | **Borrar** |
| `interno.validar_cierre_proyecto()` | 002:240 | Reemplazar: `where e.estado = 'pendiente' and e.proyecto_id = new.id` (sin join a líneas) |
| `public.guardar_cliente` | 002:81 | Reemplazar: rol `admin`; quitar `CLIENTE_YA_UNIFICADO` y la lectura de `unificado_en` |
| `public.unificar_clientes` | 002:179 | **Borrar** |
| `interno.leer_factura_datos`, `interno.escribir_lineas`, `public.guardar_borrador`, `public.eliminar_borrador`, `public.anular_factura` | 003:52, 173, 233, 402, 442 | **Borrar** |
| `public.emitir_factura` | 005:432 | **Borrar** |
| `interno.a_numero`, `interno.a_fecha`, `interno.monto_texto` | 003:24, 003:35, 004:25 | Se conservan (las usan egresos y carga) |
| `interno.texto_vinculo_egreso(bigint,bigint,bigint)` | 004:33 | **Drop + create** con firma `(p_contrato bigint, p_proyecto bigint)`: `coalesce(contrato.codigo, proyecto.codigo, 'sin vínculo')` |
| `interno.leer_vinculo_egreso(jsonb,boolean)` | 004:49 | **Drop + create** (cambia el `returns table`): salida `(o_cliente_id, o_contrato_id, o_proyecto_id)`; modos `referencia` y `ninguno`; `factura` → `VINCULO_INVALIDO` |
| `public.registrar_egreso` | 010:108 | Reemplazar: rol `finanzas`/`admin`; insert sin `factura_linea_id`; usa los helpers nuevos |
| `public.aprobar_egreso`, `public.rechazar_egreso` | 004:257, 004:297 | Reemplazar: solo cambia el rol |
| `public.vincular_egreso` | 011:375 | Reemplazar: rol; compara y escribe solo `cliente/contrato/proyecto`; bitácora `antes/despues` sin `linea` |
| `public.eliminar_egreso`, `public.anular_egreso` | 011:264, 011:314 | Reemplazar: rol; `texto_vinculo_egreso(contrato, proyecto)`; anular sin `factura_linea_id = null`; `vinculo_anterior_ids` sin `linea` |
| `interno.texto_horas`, `interno.leer_ticket_datos`, `public.registrar_horas` | 005:89, 100, 250 | **Borrar** |
| `public.cerrar_mes` | 006:261 | Reemplazar: rol `finanzas`/`admin`; congela solo `costo_hora_cierre`; bloqueos = pendientes; observaciones solo `directos_sin_vinculo` (bitácora sin `horas_demanda` ni `excedentes`) |
| `public.reabrir_mes` | 006:365 | Reemplazar: rol **`admin`**; vacía solo `costo_hora_cierre` (`where … and costo_hora_cierre is not null`) |
| `interno.cuadre_migracion()`, `interno.verificar_cuadre()` | 009:72, 009:156 | **Borrar** |
| `interno.claves_uso_maestro`, `interno.uso_maestro` | 011:45, 011:64 | Reemplazar: `cliente` sin `clientes_unificados` ni `unificado_en_otro`; `contrato` sin `excedentes` |
| `interno.detalle_uso_maestro`, `public.uso_maestro` | 011:155, 011:169 | Sin cambios |
| `public.eliminar_maestro` | 011:189 | Reemplazar: permiso = `admin`, o `operaciones` si `p_tipo in ('contrato','proyecto')` |
| `interno.bloqueo_reversion_lote` | 012:251 | Reemplazar (misma firma): quitar los bloques `egresos` y `tickets` |
| `public.contabilizar_lote_facturas` | 012:362 | Reemplazar: rol `finanzas`/`admin`; quitar las ramas `unificado` (alias l. ~499 y documento l. ~632), `CARGA_DOC_ANULADO` (l. 741) y el bloque `CARGA_DOC_CON_VINCULOS` (l. 744–754) con sus variables |
| `public.revertir_lote` | 012:936 | Reemplazar: rol; quitar `LOTE_CON_EGRESOS`/`LOTE_CON_TICKETS`; el `update` de la foto sin `motivo_anulacion` ni `anulada_en` (l. 1015–1016) |
| `interno.escribir_lineas_carga`, `interno.exigir_mes_abierto_nota_linea`, `interno.bitacora_maestro`, `interno.registrar`, `interno.bitacora_inmutable` | 012:218, 012:111, 002:41, 001:465, 007:29 | Sin cambios |
| Vistas `v_tickets`, `v_egresos`, `v_facturas` | 001:657, 686, 699 | Drop + create (ver «Vistas nuevas») |
| `v_clientes`, `v_costo_hora` | 001:644, 649 | **Borrar** |
| `v_clientes_listado`, `v_contratos`, `v_proyectos`, `v_categorias` | 002:269, 291, 310, 374 | Drop + create |
| `v_facturas_listado`, `v_factura_lineas` | 003:512, 549 | Drop + create |
| `v_egresos_listado` | 011:444 | Drop + create |
| `v_tickets_listado` | 005:334 | Drop + create |
| `v_horas_a_demanda`, `v_bolsas_mes` | 005:376, 006:61 | **Borrar** |
| `v_periodos`, `v_bitacora`, `v_proveedores`, `v_lotes`, `v_lote_documentos` | 006:104, 007:80, 010:281, 012:1042, 012:1059 | **No se tocan** (no dependen de lo que se borra) |
| `v_resultado_mes` | 012:1120 | Drop + create con el **mismo texto** (depende de `v_egresos`/`v_tickets`) |
| `v_estado_cierre`, `v_pendientes_inicio` | 011:502, 011:578 | Drop + create |
| `v_reporte_servicios_mes`, `v_reporte_contratos_mes`, `v_reporte_clientes_mes` | 012:1169, 1257, 1324 | Drop + create |
| `v_reporte_segmentos_mes` | 012:1210 | **Borrar** (solo la usaba el Resumen) |
| `v_reporte_categorias_mes`, `v_reporte_tecnicos_mes` | 008:119, 008:204 | Drop + create (categorías con el mismo texto) |
| `v_cuadre_migracion`, `v_movimientos_origen` | 009:178, 009:185 | **Borrar** |
| `v_notas_credito`, `v_documentos_quickbooks` | 012:1075, 012:1093 | Drop + create con `ce` = el propio cliente |
| Políticas de maestros | 001:787–801 (bucle), 010:44–47, 012:204–209 | Drop + create con los roles nuevos |

### SQL

- `supabase/migrations/20261211120000_limpieza_alcance.sql` — **crear** — la migración 013 (estructura detallada abajo).
- `supabase/rollback/20261211120000_limpieza_alcance.down.sql` — **crear** — bajada (abajo).
- `supabase/tests/humo_limpieza_alcance.sql` — **crear** — humo nuevo (ver Plan de pruebas).
- `scripts/migracion/revertir.sql` → `supabase/tests/fixtures/revertir_migracion.sql` — **mover** (P11).
- `supabase/tests/humo_migracion.sql` (l. 504, 520) y `supabase/tests/humo_migracion_maestros.sql` (l. 16, 225, 269) — **modificar solo la ruta** a `supabase/tests/fixtures/revertir_migracion.sql`.
- Los demás 12 humos: **no se tocan** (corren sobre su propia base, sin la 013).

#### Estructura de la 013 (en este orden; el orden importa)

```
-- Cabecera: Reversible: SÍ, con …down.sql, mientras exista el esquema respaldo_013 (repone datos).
--           Destructiva: SÍ (drop de columnas y tablas con datos). BACKUP OBLIGATORIO antes de
--           `supabase db push --remote` (lo ejecuta el usuario). Sale junto con el front (un front viejo
--           contra la 013 falla, y uno nuevo contra la 012 también).
-- Dependencias: 001 a 012.
begin;
set local sifi.migracion = 'on';   -- bitácora sin sesión = origen «Migración» (H-P5)
```

1. **Precondiciones** (bloque `do $$`, `raise exception … errcode 'P0001'`, sin escribir nada antes):
   - `LIMPIEZA_FACTURAS_NO_EMITIDAS` (detail = números) si existe `facturas.estado <> 'emitida'`.
   - `LIMPIEZA_CLIENTES_UNIFICADOS` (detail = códigos) si existe `clientes.unificado_en is not null`.
   - `LIMPIEZA_ROL_DESCONOCIDO` si hay un `usuario_roles.rol` fuera de los 6 viejos (defensa).
2. **Respaldo en `respaldo_013`** (`create schema respaldo_013; revoke all on schema respaldo_013 from public, anon, authenticated;`): `create table … as select` de
   `egresos_vinculo (id, codigo, mes, factura_linea_id, cliente_id, contrato_id, proyecto_id)` para `factura_linea_id is not null`;
   `tickets_cobro (id, factura_linea_id, ajuste, horas_cobrar_cierre, tarifa_cierre)`;
   `excedentes_facturados (*)`; `contratos_cobro (id, horas_incluidas, tarifa_extra)`; `parametros_cobro (fraccion, minimo, tarifa)`;
   `tecnicos_costo (id, codigo, tipo, pago, cargas_pct, otros, horas_productivas)`; `usuario_roles (*)`;
   `migracion_controles (*)`; `facturas_anulacion (id, motivo_anulacion, anulada_en)`; `clientes_unificado (id, unificado_en)`.
3. **Migración de datos** (SQL concreto en la sección siguiente): X5 → X10 (agregar y llenar `costo_hora`) → X9.
4. **Drop de vistas, explícito y SIN `cascade`** (si falta una dependencia, que falle):
   `v_estado_cierre, v_pendientes_inicio, v_reporte_contratos_mes, v_reporte_servicios_mes, v_reporte_segmentos_mes, v_reporte_categorias_mes, v_reporte_tecnicos_mes, v_reporte_clientes_mes, v_resultado_mes, v_horas_a_demanda, v_bolsas_mes, v_tickets_listado, v_facturas_listado, v_factura_lineas, v_facturas, v_egresos_listado, v_proyectos, v_categorias, v_contratos, v_clientes_listado, v_movimientos_origen, v_cuadre_migracion, v_notas_credito, v_documentos_quickbooks, v_egresos, v_tickets, v_costo_hora, v_clientes`.
5. **Drop de funciones** de la tabla de fuentes marcadas «Borrar», y `drop function interno.texto_vinculo_egreso(bigint,bigint,bigint)`, `interno.leer_vinculo_egreso(jsonb,boolean)`; `drop trigger clientes_validar_unificacion`.
6. **Cambios de tablas:**
   - `drop table public.excedentes_facturados;` (su trigger y política caen con ella) · `drop table public.migracion_controles;`
   - `egresos drop column factura_linea_id` (caen `egresos_linea_idx` y el check de exclusión con línea).
   - `tickets drop column factura_linea_id, drop column ajuste, drop column horas_cobrar_cierre, drop column tarifa_cierre` (caen `tickets_linea_idx`, `tickets_sin_facturar_idx` y el check `num_nulls(…) in (0,3)`; con una sola columna `_cierre` no se reemplaza).
   - `contratos drop column tarifa_extra; rename column horas_incluidas to horas_referenciales` (el check `> 0` se conserva).
   - `parametros drop column fraccion, drop column minimo, drop column tarifa` (se conservan `umbral`, `alerta_dias`, `migrado_hasta`; los grants por columna de las borradas caen solos).
   - `tecnicos drop column pago, drop column cargas_pct, drop column otros; rename column horas_productivas to horas_disponibles` (el `add column costo_hora` va en el paso 3).
   - `clientes drop column unificado_en` (caen sus dos checks y la FK).
   - `facturas`: leer el nombre del check de `estado` en `pg_constraint` (como la 011; se espera `facturas_estado_check`), `drop constraint`, `drop column motivo_anulacion, drop column anulada_en` (cae el check que los liga), `add constraint facturas_estado_valido check (estado = 'emitida')`, `alter column estado set default 'emitida'`, `drop index if exists public.facturas_borrador_idx`.
   - `usuario_roles`: el check se cambia en el paso 3 (X9).
7. **Funciones nuevas o reemplazadas:** `interno.tiene_algun_rol` (con `grant execute … to authenticated`), `interno.exigir_mes_abierto` (versión nueva), `interno.validar_alias`, `interno.validar_cierre_proyecto`, `interno.texto_vinculo_egreso(bigint,bigint)`, `interno.leer_vinculo_egreso`, y todas las RPC «Reemplazar» de la tabla. Todas con `security definer` (las que lo eran) y `set search_path = ''`. Las creadas con `drop + create` llevan `revoke all … from public, anon[, authenticated]` y `grant execute … to authenticated` como su original.
8. **Vistas nuevas** en orden: `v_tickets, v_egresos, v_facturas, v_facturas_listado, v_factura_lineas, v_egresos_listado, v_tickets_listado, v_contratos, v_proyectos, v_categorias, v_clientes_listado, v_resultado_mes, v_estado_cierre, v_pendientes_inicio, v_reporte_servicios_mes, v_reporte_categorias_mes, v_reporte_contratos_mes, v_reporte_tecnicos_mes, v_reporte_clientes_mes, v_notas_credito, v_documentos_quickbooks`. Todas `security_invoker = true`, con el mismo `where interno.usuario_activo()` que tenía su original; después `revoke all … from anon, authenticated; grant select … to authenticated`.
9. **Políticas** (drop + create): `{lineas_servicio, servicios, clientes, cliente_alias, categorias_gasto}_{crear,modificar}`, `cliente_alias_eliminar`, `parametros_modificar`, `proveedores_{crear,modificar}`, `servicio_alias_{crear,modificar,eliminar}` → `interno.tiene_rol('admin')`; `{contratos, proyectos}_{crear,modificar}` → `interno.tiene_algun_rol(array['admin','operaciones'])`; `tecnicos_{crear,modificar}` → `interno.tiene_algun_rol(array['admin','finanzas'])`. `usuario_roles_leer` (admin) no cambia.
10. **Bitácora de la limpieza:** una entrada por ítem con `interno.registrar('Limpieza de alcance', 'esquema', '20261211120000', '<X5: n egresos …>', jsonb con conteos)` (X5 conteos totales y en meses cerrados; X9 pares viejo→nuevo; X10 técnicos con costo calculado / nulo / 0).
11. `commit;`

#### Vistas nuevas (columnas)

- `v_tickets`: `tk.id, codigo, fecha, mes, origen, tecnico_id, cliente_id, contrato_id, proyecto_id, servicio_codigo, horas, descripcion, lote_id, tec.tipo as tipo_tecnico, coalesce(tk.costo_hora_cierre, tec.costo_hora, 0) as costo_hora, round(tk.horas * coalesce(tk.costo_hora_cierre, tec.costo_hora, 0), 2) as costo` (`from tickets tk join tecnicos tec`). Sin parámetros, contratos ni facturas.
- `v_egresos`: `e.*`, `naturaleza`, `grupo`, `categoria`, `subcategoria` como antes; `directo_sin_vinculo = naturaleza efectiva = 'directo' and contrato_id is null and proyecto_id is null`. **Sin** `cliente_vinculo_id` (los dependientes usan `e.cliente_id`) y sin joins a líneas.
- `v_facturas`: `f.*, f.cliente_id as cliente_efectivo_id, coalesce(tot.total, 0) as total` (sin costo, mano de obra ni margen).
- `v_facturas_listado`: las columnas actuales **menos** `motivo_anulacion, anulada_en, costo_directo, mano_obra, costo_vinculado, margen, margen_pct, egresos_vinculados`; `cliente_efectivo_nombre = c.nombre`.
- `v_factura_lineas`: `id, factura_id, n, servicio_codigo, linea, tipo, linea_nombre_corto, descripcion, cantidad, precio, subtotal`.
- `v_egresos_listado` (011:444) **menos** `factura_linea_id, factura_id, factura_num, linea_n, servicio_codigo, linea_servicio, linea_nombre_corto, tipo_linea, linea_descripcion`; `vinculo = coalesce(k.codigo, p.codigo)`, `referencia = coalesce(k.codigo, p.codigo)`, `segmento` por contrato/proyecto; `cliente_efectivo_*` desde `v.cliente_id`. Mismo orden de las columnas restantes.
- `v_tickets_listado` (005:334) **menos** `ajuste, factura_linea_id, en_bolsa, horas_cobrar, tarifa, valor, estado_facturacion, margen, factura_id, factura_num, linea_n, linea_factura, factura_estado`; `cliente_efectivo_* = cliente propio`.
- `v_contratos`: `k.*` (ya con `horas_referenciales`), `c.id as cliente_efectivo_id, c.nombre as cliente_nombre, servicio_nombre, valor_anual, estado` (igual), `incompleto = (k.fin is null)`.
- `v_proyectos`: igual a 002:310 con `eg` agrupado por `e.proyecto_id` (sin joins a líneas) y `ce` = el propio cliente.
- `v_categorias`: igual a 002:374; `abiertos_vinculados` sin `factura_linea_id`.
- `v_clientes_listado`: sin `unificado_en` ni `unificado_en_nombre`; `facturas` = `count(*)`, `facturado` = suma de líneas, por `f.cliente_id = c.id`.
- `v_resultado_mes`: texto idéntico a 012:1120.
- `v_estado_cierre`: `mes, estado, en_curso, cerrado_en, cerrado_el, cerrado_por_nombre, justificacion, nota, ingresos, utilidad_operativa, pendientes_n, pendientes_monto, anterior_abierto, primer_abierto, directos_sin_vinculo_n, directos_sin_vinculo_monto, bloqueos (= pendientes_n + anterior_abierto::int si abierto), observaciones (= directos_sin_vinculo_n si abierto), posterior_cerrado`.
- `v_pendientes_inicio`: `hoy, umbral, egresos_por_aprobar_n, directos_sin_vinculo_n, directos_sin_vinculo_monto, contratos_atencion_n, proyectos_sin_presupuesto_n, tecnicos_sin_costo_n (tipo = 'planilla' and costo_hora is null), meses_abiertos`.
- `v_reporte_servicios_mes`: `mes, servicio_codigo, servicio_nombre, linea, ingresos, mano_obra, costo_directo, horas_invertidas, tickets` (los egresos directos van con `servicio_codigo` nulo).
- `v_reporte_categorias_mes`: texto idéntico a 008:119.
- `v_reporte_contratos_mes`: `mes, contrato_id, contrato_codigo, facturado, horas_invertidas, tickets, mano_obra, licencias, otros_directos, horas_referenciales, en_vigencia`; egresos por `e.contrato_id`; sin `v_bolsas_mes`.
- `v_reporte_tecnicos_mes`: `mes, tecnico_id, horas_invertidas, tickets, mano_obra`.
- `v_reporte_clientes_mes`: mismas columnas; cliente efectivo = `c.id`; egresos por `e.cliente_id`.
- `v_notas_credito`, `v_documentos_quickbooks`: mismas columnas; `ce` = el propio cliente.

#### `interno.exigir_mes_abierto` nuevo

Igual a 005:41 pero: sin la rama `excedentes_facturados`; **sin** la excepción de `tickets` (un ticket de un mes cerrado queda totalmente bloqueado); excepción de `egresos` con `array['cliente_id','contrato_id','proyecto_id','mes','codigo']`. La rama `factura_lineas` y la genérica por `fecha` (facturas, egresos, tickets, notas) quedan iguales.

#### Bajada `…down.sql`

Cabecera: «Repone el esquema de la 012 y los datos desde `respaldo_013`. Aborta con `ROLLBACK_SIN_RESPALDO` si no existe el esquema. Lo hecho después de la 013 se conserva con estas pérdidas: técnicos nuevos sin `pago` (costo hora nulo), usuarios nuevos se mapean `finanzas→analista+aprobador+cierre`, `operaciones→maestros`, `consulta→gerencia`. La vía preferida en producción sigue siendo restaurar el respaldo.»
Orden: precondición → `set local sifi.migracion='on'` → drop de las vistas de la 013 → reagregar columnas/tablas (con sus checks, índices, FK `on delete set null` de `tickets.factura_linea_id`, trigger `excedentes_mes_abierto`, RLS y política de lectura de `excedentes_facturados` y `migracion_controles`, check de `estado` de facturas con su nombre original y el check anular↔motivo, checks de unificación, renombres inversos) → **deshabilitar `egresos_mes_abierto` y `tickets_mes_abierto` solo dentro de la transacción** (H-P4) → reponer datos desde `respaldo_013` (egresos: solo los que conservan el vínculo que puso la 013; tickets `_cierre` y `ajuste`; contratos; parámetros; técnicos; roles) → rehabilitar triggers → recrear funciones, vistas y políticas **copiando textualmente** la «última definición» de la tabla de fuentes → `drop function interno.tiene_algun_rol` → `drop schema respaldo_013 cascade` → `commit`.

### Front — chunk B · Facturación (X1) y carga de QuickBooks (X5/X8)

Borrar:
- `src/views/facturacion/FacturaFormPanel.vue`, `src/components/form/LineasFactura.vue`, `src/components/form/BuscadorServicio.vue`, `src/components/layout/ModalDialogo.vue` (solo lo usa el buscador).
- Specs: `src/views/__tests__/FacturaFormPanel.spec.ts`, `FacturaFormPanelReglas.spec.ts`, `FacturaFormPanelHoras.spec.ts`, `FacturaFormPanelBuscador.spec.ts`, `FacturacionFlujos.spec.ts` (si algún caso es solo de listado/detalle, moverlo a `FacturacionView.spec.ts`), `src/components/form/__tests__/LineasFactura.spec.ts`, `BuscadorServicio.spec.ts`, `src/components/layout/__tests__/ModalDialogo.spec.ts`, `src/dominio/__tests__/servicio.buscador.spec.ts`.

Modificar:
- `src/dominio/servicio.ts` — quitar `ServicioBuscable`, `FiltroServicio`, `OpcionBuscador`, `filtroServicioVacio`, `cambiarFiltroServicio`, `opcionesBuscadorServicio`.
- `src/dominio/factura.ts` — dejar solo lo del listado y el detalle de lectura (`CHIPS_FACTURA` → `['Todas']` o quitar el chip de estado, `ANIO_TODOS`, `textoSegmento`, `segmentoCorto`, `opcionesAnio`, `filtrarFacturas`, `totalesListado` sin costo/margen, `vacioListado`, `textoOrigen`). Borrar formulario, validación, `posibleDuplicado`, `situacionDetalle`/`AccionFactura`, `validarMotivo`, prellenado de horas.
- `src/servicios/facturas.ts` — `FilaFactura` y `FilaLinea` con las columnas nuevas; dejar `listarFacturas`, `listarLineas`; borrar `listarEgresosVinculados`, RPC y tipos de RPC. **Ojo:** `numeroParaBd` y `textoONulo` los importa `servicios/tickets.ts` (chunk C los deja de usar); si otro archivo los usa, moverlos a `dominio/texto.ts`.
- `src/stores/facturacion.ts` — quitar `cargarApoyo`, `contextoValidacion`, `guardarComoBorrador`, `emitir`, `eliminar`, `anular`; `cargarDetalle` sin egresos.
- `src/views/facturacion/FacturacionView.vue` — sin botón «Nueva factura», sin columnas de costo/margen; listado de solo lectura.
- `src/views/facturacion/FacturaDetallePanel.vue` — solo lectura: cabecera, KPI de total y líneas (sin costo, margen, egresos vinculados, ni acciones editar/eliminar/anular). Dejar un comentario `<!-- F11: aquí irá «Marcar como cobrada» -->` es opcional; no construir nada.
- Carga: `src/servicios/carga.ts` (quitar `leerVinculosDeFacturas`, `SIN_VINCULOS`, `unificadoEn`), `src/dominio/carga/quickbooks/tipos.ts` (quitar `vinculos` y `unificadoEn`), `validacion.ts` (quitar el bloqueo por vínculos, l. ~156), `correspondencias.ts` (sin cliente unificado), `src/dominio/carga/detalleError.ts` (quitar `motivoVinculos`, rama `unificado:` de `motivoCliente`, `LOTE_CON_EGRESOS`, `LOTE_CON_TICKETS`, `CARGA_DOC_ANULADO`, `CARGA_DOC_CON_VINCULOS`), `src/views/carga/*.vue` que muestren `bloqueo_reversion` `egresos`/`tickets` o la advertencia de unificado.
- Specs a ajustar: `FacturacionView.spec.ts`, `FacturacionListadoReglas.spec.ts`, `FacturaDetallePanel.spec.ts`, `FacturaDetalleReglas.spec.ts`, `src/dominio/__tests__/factura.spec.ts` y `factura.reglas.spec.ts` (dejar listado/filtros/totales), `src/servicios/__tests__/facturas.spec.ts` (solo lecturas), `src/stores/__tests__/facturacion.spec.ts` (cargar, filtros, cargarDetalle), `src/__tests__/apoyo/montarFacturacion.ts`, `CargaFlujos.spec.ts`, `src/stores/__tests__/carga.spec.ts`, `src/servicios/__tests__/carga.spec.ts`, `src/dominio/carga/__tests__/{validacion,correspondencias,reporte}.spec.ts`, `fixtures.ts`.

### Front — chunk C · Horas (X2, X3, X4) y vínculo de egresos (X5)

Borrar:
- `src/views/horas/TicketFormPanel.vue`, `src/components/datos/BarraConsumo.vue`, `src/composables/useBusquedaFactura.ts`.
- Specs: `src/views/__tests__/TicketFormPanel.spec.ts`, `HorasFlujos.spec.ts`, `src/components/datos/__tests__/BarraConsumo.spec.ts`, `src/composables/__tests__/useBusquedaFactura.spec.ts`, `src/dominio/__tests__/ticket.bordes.spec.ts`.

Modificar:
- `src/dominio/ticket.ts` — dejar `textoCostoHoraTicket`, `filtrarTickets`, `totalesTickets` (sin cobro/valor), un `subtituloHoras()` sin parámetros de cobro («Las horas llegarán por la carga de NinjaOne.» o similar) y `formatoHoras` si se exporta desde aquí. Borrar formulario, validación, `horasACobrar`, `tarifaTicket`, `calcularTicket`, bolsa, a demanda, prellenado de factura.
- `src/servicios/tickets.ts` — `FilaTicket` con las columnas nuevas de `v_tickets_listado`; solo `listarTickets` (y `ticketsPorId` si algo lo usa). Borrar `FilaADemanda`, `FilaBolsa`, `DatosTicketRpc`, `registrarHoras`, lecturas de `v_horas_a_demanda` y `v_bolsas_mes`.
- `src/stores/horas.ts` — solo `cargar` y derivados del listado.
- `src/views/horas/HorasView.vue` — solo el registro de tickets en lectura: sin botón «Registrar horas», sin secciones «A demanda sin facturar» y «Bolsas de horas», sin columnas a cobrar/tarifa/valor/facturado/margen/línea de factura.
- Egresos: `src/dominio/egreso.ts` (`ModoVinculo = 'referencia' | 'ninguno'`; quitar `facturaNum`, `lineaN`, `FacturaBuscada`, `lineaPropuesta`, `resumenFactura`, `validarVinculoDetalle` y la validación del modo factura), `src/components/form/VinculoEgreso.vue` (solo «A un contrato o proyecto» y «Sin vínculo»; clientes activos sin filtro de unificado), `src/views/egresos/EgresoFormPanel.vue`, `EgresoDetallePanel.vue` (sin búsqueda de factura), `EgresosView.vue` (sin columnas de línea), `src/servicios/egresos.ts` (`FilaEgreso` sin columnas de línea; borrar `buscarFactura`; `prepararVinculo` sin modo factura), `src/stores/egresos.ts` (borrar `buscarFactura`).
- Specs a ajustar: `HorasView.spec.ts` (solo «registro de tickets»), `src/dominio/__tests__/ticket.spec.ts` (solo «registro: filtros y totales»), `src/servicios/__tests__/tickets.spec.ts` (lecturas), `src/stores/__tests__/horas.spec.ts` (cargar, derivados), `src/__tests__/apoyo/montarHoras.ts`, `VinculoEgreso.spec.ts`, `EgresoFormPanel.spec.ts`, `EgresoFormBordes.spec.ts`, `EgresoDetallePanel.spec.ts`, `EgresoDetalleD11.spec.ts` (D11 con referencia), `EgresosView.spec.ts`, `EgresosFlujos.spec.ts`, `EgresoEliminarAnularBordes.spec.ts`, `src/dominio/__tests__/egreso.spec.ts`, `egreso.bordes.spec.ts`, `egreso.eliminarAnular.spec.ts`, `src/servicios/__tests__/egresos.spec.ts`, `src/stores/__tests__/egresos.spec.ts`, `src/__tests__/apoyo/montarEgresos.ts`, `CierreInmutabilidad.spec.ts` (borrar los `describe` de factura y horas en mes cerrado; dejar egreso y el reflejo del cierre).

### Front — chunk D1 · Maestros (X2, X3, X8, X10) y dominio transversal

- `src/dominio/tecnico.ts` — `FormTecnico { nombre, puesto, tipo, costoHora, horasDisponibles, notas, estado }`; quitar `costoMensual`, `costoHora`, `costoMensualDeFila`, `totalPlanilla`; validación: planilla exige costo hora ≥ 0 (vacío = error «Indica el costo hora.») y horas disponibles 1–220; subcontratado: costo 0 fijo e info «vía egresos». `textoCostoHora` lee el campo.
- `src/servicios/tecnicos.ts` — leer `from('tecnicos')`; `FilaTecnico { id, codigo, nombre, puesto, tipo, costo_hora, horas_disponibles, notas, activo, migrado }`; `DatosTecnico` igual sin `pago/cargas_pct/otros`. **Este contrato de tipos lo consume D2** (no cambiarlo sin avisar).
- `src/views/maestros/PersonalView.vue`, `src/views/maestros/personal/TecnicoPanel.vue`, `src/stores/maestros/tecnicos.ts` — columnas y formulario nuevos; sin pie de planilla.
- Contratos: `src/servicios/contratos.ts` (`horas_referenciales`, sin `tarifa_extra`), `src/dominio/contrato.ts` (sin validación de tarifa extra; texto migrado sin «bolsa de horas»; `incompleto` = sin fecha fin), `src/stores/maestros/contratos.ts`, `src/views/maestros/ContratosView.vue` (columna «Horas referenciales/mes», sin «falta» ni tarifa), `src/views/maestros/contratos/ContratoPanel.vue` (campo «Horas referenciales al mes (informativo)», sin tarifa extra).
- Parámetros: `src/dominio/parametros.ts`, `src/servicios/parametros.ts`, `src/stores/maestros/parametros.ts`, `src/views/maestros/ParametrosView.vue` — solo `umbral` y `alerta_dias`.
- Clientes (X8): `src/dominio/cliente.ts`, `src/servicios/clientes.ts` (borrar `unificarClientes`; tipos sin `unificado_en*`), `src/stores/maestros/clientes.ts`, `src/views/maestros/ClientesView.vue`, `src/views/maestros/clientes/ClienteDetallePanel.vue` (sin acción ni avisos de unificar), `src/components/datos/EtiquetaEstado.vue` (sin «unificado»).
- `src/dominio/usoMaestro.ts` — sin `excedentes`, `clientes_unificados`, `unificado_en_otro`.
- `src/dominio/catalogos.ts` — quitar estados `borrador`/`anulada` de `ESTADO_FACTURA` y `FACTURADO_TICKET` (bolsa) si quedan sin uso.
- `src/dominio/errores.ts` — quitar los códigos que ya no emite ninguna función: `FACTURA_*` de RPC (`FACTURA_NUM_INVALIDO`, `FACTURA_DUPLICADA`, `FACTURA_NO_BORRADOR`, `FACTURA_HISTORICA`, `FACTURA_DE_LOTE`, `FACTURA_NO_EMITIDA`, `FACTURA_CON_EGRESOS`, `FACTURA_SIN_LINEAS`, `FACTURA_NO_EXISTE`), `LINEA_INVALIDA`, `TOTAL_CERO`, `PERIODO_INCOMPLETO`, `PERIODO_INVERTIDO`, `CONTRATO_NO_INICIA`, `CONTRATO_VENCIDO`, `TICKET_*`, `EXCEDENTE_*`, `HORAS_INVALIDAS`, `HORAS_MAXIMO`, `AJUSTE_INVALIDO`, `LINEA_FACTURA_*`, `LINEA_OTRO_CLIENTE`, `TECNICO_SIN_COSTO_HORA`, `PROYECTO_NO_EN_CURSO`, `CLIENTE_UNIFICADO`, `CLIENTE_YA_UNIFICADO`, `UNIFICAR_MISMO_CLIENTE`, `UNIFICACION_EN_CADENA`, `VINCULO_FACTURA_NO_EXISTE`, `VINCULO_FACTURA_NO_EMITIDA`, `VINCULO_LINEA_NO_EXISTE`, `CARGA_DOC_ANULADO`, `CARGA_DOC_CON_VINCULOS`, `LOTE_CON_EGRESOS`, `LOTE_CON_TICKETS`, `CUADRE_FALLIDO`. **Antes de borrar cada uno, verificar con grep que no aparece en la 013 nueva** (p. ej. `PROYECTO_CERRADO`, `REFERENCIA_*`, `FECHA_*`, `MES_CERRADO` se quedan).
- `src/dominio/bitacora.ts` — agregar etiquetas `costo_hora`, `horas_disponibles`, `horas_referenciales` (P12).
- Specs a ajustar: `tecnico.spec.ts`, `parametros.spec.ts`, `contrato.spec.ts`, `cliente.spec.ts`, `usoMaestro.spec.ts`, `errores.spec.ts`, `bitacora.spec.ts`, `categoria.spec.ts` (si toca `otros`), `EtiquetaEstado.spec.ts`, `src/servicios/__tests__/{maestros,clientes}.spec.ts`, `MaestrosFlujos.spec.ts`, `MaestrosEliminarMatriz.spec.ts`, `MaestrosCostosEliminar.spec.ts`, `MaestrosEliminar.spec.ts`, `src/__tests__/apoyo/montarMaestros.ts`.

### Front — chunk D2 · Reportes (X6, X7, X2, X3), Cierre e Inicio

Borrar:
- `src/views/reportes/pestanas/PestanaResumen.vue`, `PestanaCuadre.vue`, `src/dominio/reportes/resumen.ts` (**antes**, mover los tipos `CategoriaMes` y `ServicioMes` que importa `servicio.ts` a `servicio.ts`), `src/dominio/reportes/cuadre.ts`, `src/servicios/migracion.ts`.
- Specs: `src/views/__tests__/ReportesResumen.spec.ts`, `ReportesCuadre.spec.ts`, `src/dominio/reportes/__tests__/resumen.spec.ts`, `cuadre.spec.ts`, `pestanas.cuadre.spec.ts`, `src/stores/__tests__/reportes.cuadre.spec.ts`, `src/servicios/__tests__/migracion.spec.ts`.

Modificar:
- `src/dominio/reportes/periodo.ts` — `PESTANAS = servicio, contratos, productividad`; borrar `usaPeriodo`/rama cuadre, `aviso2025` (solo Resumen); `nombreArchivoCsv` siempre con rango; agregar `pestanasVisibles(roles)` según P9 (o en `permisos.ts`, coordinado con E: **la función vive en `dominio/reportes/periodo.ts` y recibe `puedeFinancieros: boolean`** para no depender de roles).
- `src/dominio/reportes/pestanas.ts` — sin `armarResumen`, `armarCuadre`, `cuadre` en `DatosReporte`, sin `kpis`/`capacidad`.
- `src/stores/reportes.ts` — sin `resultados`, `segmentos`, cuadre; pestaña inicial = primera visible.
- `src/servicios/reportes.ts` — borrar `FilaResultadoRango`, `listarResultadoRango`, `FilaSegmentoMes`, `listarSegmentosMes`; `FilaServicioMes` sin `horas_cobrar/valor_tarifa`; `FilaContratoMes` con `horas_referenciales`, sin bolsa/excedentes; `FilaTecnicoMes` sin `horas_cobrar/valor_tarifa`.
- `src/dominio/reportes/contratos.ts` — sin consumo, excedentes, por facturar, % uso ni `NOTA_EXCEDENTES`; columna «Horas referenciales» (horas × meses en vigencia, informativa, sin colores) junto a «Invertidas».
- `src/dominio/reportes/productividad.ts` — `TecnicoMaestro` con `horas_disponibles` y `costo_hora`; quitar «A cobrar», «% facturabilidad», «Valor a tarifa»; utilización y capacidad siguen.
- `src/views/reportes/ReportesView.vue` y `src/views/reportes/pestanas/PestanaContratos.vue` (y las otras pestañas si muestran columnas quitadas).
- Cierre: `src/dominio/cierre.ts` (sin ítems `borradores`, `horas_demanda`, `excedentes`; textos de reglas y `AYUDA_BLOQUEOS` = «Resuelve los egresos por aprobar y los meses anteriores abiertos.»), `src/servicios/cierre.ts`, `src/stores/cierre.ts`, `src/views/cierre/CierreView.vue`, `CierreMesPanel.vue`.
- Inicio: `src/dominio/inicio.ts` (sin tarjetas `borradores` y `horas_demanda`; insignias: `inicio = egresos_por_aprobar_n`, sin `facturacion` ni `horas`; nota de contratos «Completa fechas de fin»), `src/servicios/inicio.ts`, `src/stores/inicio.ts`, `src/stores/pendientes.ts`, `src/views/InicioView.vue`, `src/components/layout/AppSidebar.vue` (insignias).
- Specs a ajustar: `ReportesPestanas.spec.ts`, `ReportesCsv.spec.ts`, `ReportesView.spec.ts`, `src/stores/__tests__/reportes.spec.ts`, `src/servicios/__tests__/reportes.spec.ts`, `src/dominio/reportes/__tests__/{contratos,productividad,bordes,periodo,servicio,csv}.spec.ts` (en `bordes.spec.ts` borrar los dos `describe` D20), `src/__tests__/apoyo/montarReportes.ts`; `src/dominio/__tests__/cierre.spec.ts`, `CierreView.spec.ts`, `CierreMesPanel.spec.ts`, `CierreBordes.spec.ts`, `CierreFlujos.spec.ts`, `src/servicios/__tests__/cierre.spec.ts`, `src/stores/__tests__/cierre.spec.ts`, `src/__tests__/apoyo/montarCierre.ts`; `inicio.spec.ts`, `inicioBordes.spec.ts`, `InicioView.spec.ts`, `InicioFlujos.spec.ts`, `InicioBordes.spec.ts`, `src/stores/__tests__/{inicio,pendientes}.spec.ts`, `src/servicios/__tests__/inicio.spec.ts`, `AppSidebarInsignias.spec.ts`, `src/__tests__/apoyo/montarInicio.ts`.

### Front — chunk E · Roles (X9), rutas y limpieza de X6 (va ÚLTIMO)

- `src/dominio/roles.ts` — `ROLES = ['admin','finanzas','operaciones','gerencia','consulta']`; `ETIQUETA_ROL`: Administrador, Finanzas, Operaciones / Jefe de soporte, Gerencia, Consulta; constante `ROLES_SIN_CONSULTA`.
- `src/dominio/permisos.ts` — `Accion` y `MATRIZ_PERMISOS`:
  `consultar`/`reportes.ver`/`reportes.descargar`: todos · `bitacora.ver`: todos menos `consulta` · `egreso.registrar|vincular|aprobar|eliminar|anular`, `carga.contabilizar`, `lote.revertir`, `mes.cerrar`: `finanzas`, `admin` · `mes.reabrir`: `admin` · `maestros.editar`, `maestros.eliminar`: `admin` · **nuevas** `referencias.editar` (contratos y proyectos: crear, editar, eliminar): `admin`, `operaciones`; `personal.editar`: `admin`, `finanzas`; `reportes.financieros` (pestañas Servicio y Contratos): `admin`, `finanzas`, `gerencia`, `operaciones` · `usuarios.administrar`: `admin` · **borrar** `factura.registrar`, `factura.anular`, `horas.registrar`.
- `src/router/rutas.ts` — borrar hijos `facturacion/nueva`, `facturacion/:num/editar`, `horas/nuevo` (y el comentario de patrón de la l. 7); `meta.roles: ROLES_SIN_CONSULTA` en facturacion, egresos, carga, las 8 de maestros, cierre, bitacora; paneles de acción: egresos-nuevo `['finanzas','admin']`; clientes/servicios/categorías/proveedores nuevo/editar `['admin']`; contratos/proyectos nuevo/editar `['admin','operaciones']`; personal-nuevo `['admin','finanzas']`; usuarios `['admin']`.
- Vistas que usan `puede(...)`: cambiar a las acciones nuevas en `ContratosView`, `ContratoPanel`, `ProyectosView`, `ProyectoDetallePanel`, `ProyectoFormPanel`, `PersonalView`, `TecnicoPanel` (y donde `useEliminarMaestro` decide por tipo: contrato/proyecto con `referencias.editar`), `ReportesView` (`pestanasVisibles(puede('reportes.financieros'))`), y el texto D37 de `EgresoFormPanel` («Pide a un administrador que lo cree.»).
- Borrar `scripts/` completo (tras el `git mv` de `revertir.sql` del chunk A), el script `"migracion"` de `package.json`, `tsconfig.scripts.json` y su referencia en `tsconfig.json`; en `vite.config.ts` dejar `include: ['src/**/*.spec.ts']`.
- Specs: `permisos.spec.ts`, `usePermisos.spec.ts`, `guardia.spec.ts`, `menu.spec.ts`, `sesion.spec.ts`, `AppShell.spec.ts`, `MaestrosPermisos.spec.ts`, `ZonaEliminar.spec.ts`, `IngresarView.spec.ts`, `usuario.spec.ts`, `src/__tests__/apoyo/supabaseFalso.ts` (rol por defecto `'finanzas'`) y **reemplazo de literales de rol en todas las specs y ayudas restantes**: `'analista'`→`'finanzas'`, `'aprobador'`→`'finanzas'`, `'cierre'` (solo cuando es rol)→`'finanzas'` salvo casos de reabrir→`'admin'`, `'maestros'`→`'admin'` (o `'operaciones'` en casos de contratos/proyectos). Los casos «el rol X NO puede Y» que pierdan sentido se reescriben con `'gerencia'` o `'consulta'`. Ojo: `'cierre'` y `'maestros'` también son nombres de ruta, de store o de grupo; reemplazar a mano, no con sed global.

### Documentación — chunk F

- `documentacion/03-modelo-datos.md` — lista de entregables (+013), sección **«Migración 013 · Limpieza de alcance (X1–X10)»** con la tabla SQL/Reversible/Destructiva/Dependencias/GATE 1, objetos borrados/recreados, decisiones P1–P12, cambios SoD, y hallazgos (riesgos de abajo). Marcar como obsoletas (sin borrar el texto histórico) las filas del contrato de RPC eliminadas, `excedentes_facturados`, `v_costo_hora`, `v_bolsas_mes`, D10/D13/D15/D17/D20, H1 (unificación) y la regla `num_nulls` de tickets; actualizar la tabla «RLS y permisos» con los roles nuevos y anotar la deuda de `cliente_efectivo_*`.
- `documentacion/00-onepage.md` — en «Fuera de alcance» agregar X1–X10 con una línea cada uno y la fecha; en «Usuarios y roles», los 5 roles nuevos.
- `documentacion/01-epicas.md` — al inicio de EP-01, EP-03, EP-10 y EP-11 (y en EP-05/EP-06/EP-08 lo que corresponda) una nota «Reducido / retirado por la limpieza de alcance 2026-12-11 (X…)».
- `scripts/migracion/README.md` se borra con la carpeta.

### Chunks y paralelismo

| Chunk | Contenido | Puede ir en paralelo con |
|---|---|---|
| **A** | SQL: 013, bajada, humo nuevo, mover `revertir.sql` y 2 rutas en humos viejos | B, C, D1, D2, F |
| **B** | Front facturación + carga QBO | A, C, D1, D2, F (archivos disjuntos) |
| **C** | Front horas + vínculo de egresos | A, B, D1, D2, F |
| **D1** | Front maestros + dominio transversal (`errores.ts`, `catalogos.ts`, `bitacora.ts`, `usoMaestro.ts`) | A, B, C, D2, F. Publica el tipo `FilaTecnico` acordado arriba |
| **D2** | Front reportes + cierre + inicio | A, B, C, D1, F (usa `FilaTecnico` del plan) |
| **E** | Roles, rutas, menú, permisos, borrar `scripts/`, reemplazo de roles en todas las specs | **Después** de B, C, D1, D2 (toca `rutas.ts`, que importa vistas borradas, y specs que ellos ajustan) |
| **F** | Documentación | Cualquiera; cerrar al final con los números reales de humo y Vitest |

Regla para B/C/D1/D2: **no tocar** `rutas.ts`, `menu.ts`, `roles.ts`, `permisos.ts`; si una vista necesita una acción nueva de permisos, dejar el `puede('…')` viejo y E lo cambia. `npm run typecheck` solo se exige verde al terminar E (antes falla por `rutas.ts`).

---

## Migración de datos — SQL concreto

### X5 · vínculo egreso → línea pasa a cliente + contrato/proyecto de la factura

Debe ir **antes** de reemplazar `interno.exigir_mes_abierto` y antes del `drop column`. Funciona en meses cerrados por la excepción D11 vigente (solo cambian columnas del vínculo; `naturaleza_cierre`/`grupo_cierre` no se tocan). Un solo `update` por fila, que cumple a la vez el check «línea **o** cliente/referencia» y las FK compuestas `(contrato_id, cliente_id)` / `(proyecto_id, cliente_id)` (la factura ya las cumple).

```sql
-- Conteo esperado (se registra en la bitácora y se verifica al final)
create temp table _x5 on commit drop as
select e.id, f.cliente_id, f.contrato_id, f.proyecto_id,
       exists (select 1 from public.periodos p where p.mes = e.mes and p.estado = 'cerrado') as en_mes_cerrado
  from public.egresos e
  join public.factura_lineas fl on fl.id = e.factura_linea_id
  join public.facturas f on f.id = fl.factura_id;

update public.egresos e
   set factura_linea_id = null,
       cliente_id  = x.cliente_id,
       contrato_id = x.contrato_id,
       proyecto_id = x.proyecto_id
  from _x5 x
 where x.id = e.id;

do $$
begin
  if exists (select 1 from public.egresos where factura_linea_id is not null) then
    raise exception 'LIMPIEZA_X5_INCOMPLETA' using errcode = 'P0001';
  end if;
end $$;
-- Bitácora: interno.registrar('Limpieza de alcance', 'esquema', '20261211120000',
--   format('X5: %s egresos pasan del vínculo a línea al cliente y referencia de su factura (%s en meses cerrados)', …),
--   jsonb_build_object('item','X5','egresos', (select count(*) from _x5), 'en_meses_cerrados', (select count(*) from _x5 where en_mes_cerrado)));
```

Notas: incluye egresos rechazados con vínculo (la RPC de rechazo lo conservaba); los anulados ya no tienen vínculo. Los de facturas sin contrato ni proyecto quedan solo con cliente (ver riesgos). `respaldo_013.egresos_vinculo` conserva el vínculo original.

### X10 · costo hora registrado

```sql
alter table public.tecnicos add column costo_hora numeric(10,2) check (costo_hora >= 0);

-- Planilla con horas productivas: el valor que hoy calcula v_costo_hora (mismo redondeo).
update public.tecnicos t
   set costo_hora = round((t.pago * (1 + t.cargas_pct / 100) + t.otros) / t.horas_productivas, 2)
 where t.tipo = 'planilla' and t.horas_productivas > 0;
-- Externos / subcontratados: costo 0 (su costo entra por egresos).
update public.tecnicos set costo_hora = 0 where tipo = 'subcontratado';
-- Planilla sin horas productivas: queda null (tarjeta «técnicos sin costo» de Inicio).
-- El trigger tecnicos_bitacora deja «Modificar técnico» con costo_hora antes/después (origen Migración).
-- Después (paso 6): drop column pago, cargas_pct, otros; rename horas_productivas → horas_disponibles.
```

Comprobación: para cada técnico, `costo_hora` = el `costo_hora` de `v_costo_hora` antes de la migración (o 0 si era nulo y subcontratado). Ejemplo de `03-modelo-datos.md`: (4,200 × 1.22 + 150) / 152 = **34.70**.

### X9 · roles

```sql
-- El check de columna original se llama usuario_roles_rol_check (verificarlo en pg_constraint, como la 011).
alter table public.usuario_roles drop constraint usuario_roles_rol_check;

insert into public.usuario_roles (usuario_id, rol, asignado_en, asignado_por)
select distinct on (ur.usuario_id, m.nuevo) ur.usuario_id, m.nuevo, now(), null
  from public.usuario_roles ur
  join (values ('analista','finanzas'), ('aprobador','finanzas'), ('cierre','finanzas'),
               ('maestros','admin'), ('gerencia','gerencia'), ('admin','admin')) m(viejo, nuevo)
    on m.viejo = ur.rol
 order by ur.usuario_id, m.nuevo
on conflict (usuario_id, rol) do nothing;

delete from public.usuario_roles where rol in ('analista', 'aprobador', 'cierre', 'maestros');

alter table public.usuario_roles add constraint usuario_roles_rol_valido
  check (rol in ('admin', 'finanzas', 'operaciones', 'gerencia', 'consulta'));
-- usuario_roles_bitacora deja «Crear/Eliminar rol de usuario» (origen Migración).
-- usuario_roles_un_admin (diferido) se evalúa al commit: el admin existente se conserva.
```

---

## Riesgos

| # | Riesgo | Mitigación |
|---|---|---|
| R1 | 🔴 **Destructiva en producción** (columnas y 2 tablas con datos) | Backup verificado antes de `supabase db push --remote` (lo corre el usuario); `respaldo_013` dentro de la base; bajada probada en el humo |
| R2 | 🔴 **Front y 013 deben salir juntos**: el front viejo lee columnas/vistas borradas y el nuevo llama RPC que la 012 no tiene en esa forma | Ventana de despliegue: push de la 013 e inmediatamente deploy del front; sin usuarios conectados |
| R3 | 🟠 Una función que lea una columna borrada **no falla al migrar**, solo al ejecutarse | El humo ejecuta **cada** RPC conservada al menos una vez después de la 013 y hace un barrido `pg_proc.prosrc` contra los nombres de columnas borradas |
| R4 | 🟠 Egresos de facturas sin contrato ni proyecto (a demanda) quedan solo con cliente y pasan a contar como «directo sin vínculo» en los **meses abiertos** (tarjeta de Inicio y observaciones del cierre). Los meses cerrados no muestran observaciones | Informar el número en la bitácora de X5; el usuario los reasigna con «Corregir vínculo» o los justifica al cerrar |
| R5 | 🟠 Tickets de meses cerrados quedan **totalmente** bloqueados (desaparece D10) | Correcto con la especificación (las horas llegarán por NinjaOne); documentado |
| R6 | 🟠 Reportes por servicio: todos los costos directos pasan a «sin código» (ya no hay egreso→línea) | Esperado por X5; la nota «sin código» de la pestaña ya lo explica; revisar el texto |
| R7 | 🟡 El usuario con rol `maestros` pasa a `admin` y gana administración de usuarios y reapertura de meses | GATE 1 (G1-2) |
| R8 | 🟡 `humo_migracion*.sql` dependen de `scripts/migracion/revertir.sql` | P11 (mover a fixtures) |
| R9 | 🟡 Mapeo de roles con varios roles viejos en un usuario (p. ej. analista + aprobador) | `distinct on` + `on conflict do nothing`; caso del humo |
| R10 | 🟡 Volumen de cambios en Vitest (≈60 specs tocadas por roles, ~25 borradas) | Chunk E al final; reemplazo manual de `'cierre'`/`'maestros'` |
| R11 | 🟢 `cliente_efectivo_*` ya no es «efectivo» | Deuda anotada (P2) |

---

## Plan de pruebas

### Humo nuevo `supabase/tests/humo_limpieza_alcance.sql`

**Cabecera:** «Prueba de la migración 013 (limpieza de alcance). Se ejecuta sobre una BASE NUEVA con `stub_supabase.sql` + **001 a 012** aplicadas (SIN la 013), desde la RAÍZ del repositorio: `psql -d <base> -f supabase/tests/humo_limpieza_alcance.sql`. Siembra datos representativos, prueba los abortos de la 013 con un `psql` hijo, aplica la 013 con `\i` y comprueba datos, esquema, permisos y RPC. Todos los casos deben dar ✅.» Mismo esqueleto que `humo_proveedores_relleno.sql` (`pg_temp.probar`, `pg_temp.afirmar`, `\setenv HUMO_BASE :DBNAME`).

**Semilla** (con `set sifi.migracion = 'on'`, insertando primero los movimientos y **al final** los `periodos` cerrados, como hace la carga del histórico): 7 usuarios en `auth.users`/`perfiles` (uno por rol viejo y uno con `analista`+`aprobador`); 3 clientes (con contrato, con proyecto, a demanda); servicios; 1 contrato con `horas_incluidas` y `tarifa_extra`; 1 proyecto; categorías directa y general; proveedores; técnicos: planilla con horas (Carlos Medina 4200/22/150/152), planilla sin horas, subcontratado; facturas emitidas (contrato, proyecto, a demanda) en un mes que se cerrará (M-2) y en un mes abierto (M-1); egresos directos vinculados a líneas de cada factura en M-2 (aprobados, uno rechazado) y en M-1; un egreso anulado; tickets con `factura_linea_id` y `ajuste` en M-2 con `_cierre` cargados y en M-1 sin congelar; una fila de `excedentes_facturados`; una fila de `migracion_controles`; `periodos` M-2 cerrado. Después de la semilla: **foto** de `v_resultado_mes` (como owner con `request.jwt.claim.sub` de un usuario activo; limpiar el claim antes del `\i`).

**Casos (todos con id `L…`):**
- **Abortos (psql hijo, exit ≠ 0 y nada a medias):** L1 con una factura en borrador → `LIMPIEZA_FACTURAS_NO_EMITIDAS`; L2 con un cliente unificado → `LIMPIEZA_CLIENTES_UNIFICADOS`; tras cada uno: columnas intactas, sin esquema `respaldo_013`. Luego se corrige la semilla y se hace `\i supabase/migrations/20261211120000_limpieza_alcance.sql`.
- **X5:** L10 ningún egreso con línea (la columna no existe); L11 cada egreso sembrado tiene `cliente/contrato/proyecto` = los de su factura (también los de M-2 cerrado y el rechazado); L12 `naturaleza_cierre`/`grupo_cierre` de M-2 sin cambios; L13 `egresos_mes_abierto` habilitado (`tgenabled = 'O'`); L14 `respaldo_013.egresos_vinculo` tiene las filas sembradas; L15 bitácora «Limpieza de alcance» X5 con los conteos.
- **Invariante:** L20 `v_resultado_mes` después = foto de antes, mes por mes (ingresos, costo directo, mano de obra, generales, no operativo).
- **X10:** L21 costo hora de Carlos = 34.70, subcontratado = 0, planilla sin horas = null; L22 `horas_disponibles` = antiguas `horas_productivas`; L23 `pago/cargas_pct/otros` y `v_costo_hora` no existen; L24 `cerrar_mes` de M-1 (como finanzas) congela `costo_hora_cierre` y `reabrir_mes` (como admin) lo vacía.
- **X9:** L30 mapeo exacto por usuario (analista/aprobador/cierre→finanzas, maestros→admin, gerencia→gerencia, admin→admin; el de dos roles queda con un solo `finanzas`); L31 insertar un rol viejo falla con el check nuevo; L32 barrido: ninguna función en `public`/`interno` contiene `tiene_rol('analista'|'aprobador'|'cierre'|'maestros')` y ninguna política en `pg_policies` tampoco; L33 permisos de RPC: finanzas `registrar_egreso`, `aprobar_egreso`, `anular_egreso`, `cerrar_mes`, `contabilizar_lote_facturas`, `revertir_lote` OK; finanzas `reabrir_mes` → `SIN_PERMISO`; admin `reabrir_mes` OK; gerencia y consulta → `SIN_PERMISO` en todas; L34 RLS: operaciones crea/edita proyecto y contrato, no cliente ni servicio; finanzas actualiza `tecnicos.costo_hora`; admin edita parámetros; L35 `eliminar_maestro`: operaciones con `proyecto` sin uso OK, con `cliente` → `SIN_PERMISO`.
- **X1:** L40 las RPC de facturación no existen; L41 insertar una factura `borrador` falla (`facturas_estado_valido`); L42 `motivo_anulacion`, `anulada_en` no existen; `v_facturas_listado` y `v_factura_lineas` leen como usuario activo.
- **X2/X3:** L50 `excedentes_facturados`, `v_bolsas_mes`, `v_horas_a_demanda`, `tarifa_extra`, `fraccion/minimo/tarifa`, `ajuste`, `horas_cobrar_cierre`, `tarifa_cierre`, `tickets.factura_linea_id` no existen; L51 `contratos.horas_referenciales` conserva el valor de `horas_incluidas`; L52 `v_reporte_contratos_mes` trae `horas_referenciales`.
- **X4:** L55 `registrar_horas` no existe; `v_tickets_listado` lee.
- **X6:** L60 `migracion_controles`, `v_cuadre_migracion`, `v_movimientos_origen`, `cuadre_migracion`, `verificar_cuadre` no existen; columnas `migrado` intactas; `interno.registrar` sin sesión sigue funcionando con `sifi.migracion = 'on'`.
- **X7:** L65 `v_resultado_mes` y `v_estado_cierre` existen y `v_reporte_segmentos_mes` no.
- **X8:** L70 `unificado_en`, `unificar_clientes`, `v_clientes` no existen; `guardar_cliente` (admin) crea y edita; un alias igual al nombre de otro cliente sigue igual que antes (H-QB2 no se corrige).
- **Mes cerrado:** L75 en M-2, `vincular_egreso` a otro contrato del mismo cliente OK (D11); cambiar el monto → `MES_CERRADO`; actualizar un ticket de M-2 → `MES_CERRADO` (sin excepción D10).
- **Carga QBO:** L80 contabilizar un lote que **actualiza** una factura que tenía egresos vinculados (antes `CARGA_DOC_CON_VINCULOS`) → OK; L81 `revertir_lote` OK; `v_lotes.bloqueo_reversion` nunca `egresos` ni `tickets`.
- **Vistas y seguridad:** L85 cada vista recreada responde como usuario activo, 0 filas como inactivo, `anon` sin `select`; `security_invoker = true` en todas; L86 todas las funciones `security definer` de `public`/`interno` con `search_path` fijado; L87 `respaldo_013` sin `usage` para `anon`/`authenticated`.
- **Bajada (bloque final o humo aparte declarado en la cabecera):** L90 aplicar `supabase/rollback/20261211120000_limpieza_alcance.down.sql` → columnas, tablas y vínculos repuestos (egresos con su `factura_linea_id`, roles viejos, `pago` de técnicos, excedentes); L91 `pg_get_viewdef` de las vistas y `pg_get_functiondef` de las funciones repuestas = las de una base 001–012 limpia (mismo método de la 012); L92 `respaldo_013` ya no existe; L93 reaplicar la 013 sin errores.

### Humos existentes

- No se modifican sus casos. Siguen corriendo sobre su propia base (cabecera). Único cambio: la ruta de `revertir.sql` en `humo_migracion.sql` y `humo_migracion_maestros.sql` (P11). Criterio: los 14 humos siguen en 100 % ✅ y el nuevo también.

### Vitest (≈2951 hoy)

- **Borrar** (de funciones eliminadas): las specs listadas en «Borrar» de B, C y D2, más las 15 de `scripts/migracion/__tests__/`. Aprox. 27 archivos.
- **Ajustar**: las listadas en «Specs a ajustar» de B, C, D1, D2 y E.
- **Agregar** (mínimo):
  - `permisos.spec.ts`: matriz nueva completa (cada acción × 5 roles), incluido `mes.reabrir` solo admin y `referencias.editar` para operaciones.
  - `guardia.spec.ts` / `menu.spec.ts`: `consulta` ve Inicio, Horas, Reportes, Ayuda y es enviado a `sin-permiso` en Facturación, Egresos, Carga, Maestros, Cierre, Bitácora; `operaciones` entra a `contratos/nuevo` y no a `clientes/nuevo`.
  - `periodo.spec.ts`: `pestanasVisibles(false)` = `['productividad']`; `(true)` = las 3.
  - `tecnico.spec.ts`: costo hora vacío en planilla = error; subcontratado sin error y costo 0; horas disponibles 1–220.
  - `contratos.spec.ts` (reportes): horas referenciales = horas × meses en vigencia, sin columnas de bolsa.
- **Camino feliz:** listado y detalle de una factura emitida (solo lectura); registrar un egreso vinculado a un proyecto; listado de horas; cerrar un mes como finanzas; reabrir como admin.
- **Borde/error:** finanzas no ve «Reabrir»; consulta navega a `/egresos` → sin permiso; egreso con modo `factura` (payload viejo) → `VINCULO_INVALIDO` traducido; técnico planilla sin costo hora.
- **Criterio de salida:** `npm run typecheck` y `npm test` en verde al cerrar el chunk E; reportar el nuevo total de pruebas.

### Criterios de aceptación (sin HU Gherkin; derivados del pedido)

- Dado un usuario con rol viejo `cierre`, cuando se aplica la 013, entonces tiene el rol `finanzas`, puede cerrar un mes y no puede reabrirlo.
- Dado un egreso de un mes cerrado vinculado a la línea 3874-1, cuando se aplica la 013, entonces queda vinculado al cliente y al contrato/proyecto de la factura 3874, el mes sigue cerrado y su naturaleza congelada no cambia.
- Dado un técnico de planilla con costo calculado $34.70, cuando se aplica la 013, entonces su `costo_hora` registrado es $34.70 y la mano de obra de todos los meses no cambia.
- Dado un usuario `consulta`, cuando abre `/facturacion`, entonces ve «Sin permiso»; en Reportes solo ve Productividad.
- Dada una factura importada, cuando se abre su detalle, entonces se ve en solo lectura sin acciones.

---

## GATE 1 · decisiones para el usuario

1. **G1-1 · Aprobar la desviación estructural** descrita (borrado de columnas y tablas con datos, recreación de todas las vistas y RPC, esquema `respaldo_013` dentro de la base hasta que confirmes que no harás rollback) y el despliegue conjunto 013 + front en una ventana sin usuarios, con backup previo que corres tú.
2. **G1-2 · Confirmar el mapeo `maestros → admin`.** El usuario que hoy solo administra maestros pasaría a administrar usuarios y a poder **reabrir meses**. Alternativa: `maestros → operaciones` (solo contratos y proyectos) y que un admin existente asuma el resto de catálogos. Recomendación: confirmar `admin` solo si esa persona debe tener esos poderes.
3. **G1-3 · Enterarte de los cambios de SoD** (tabla «Cambios a reglas SoD»): con los roles de la especificación, Finanzas registra, aprueba, elimina y **anula** egresos (se pierde la separación de D42), y la reapertura pasa a ser solo de Administrador (nueva separación respecto de D2). Si quieres conservar «quien registra no anula», hay que decirlo ahora (cambia la matriz).

No hay otras decisiones abiertas: lo demás está resuelto en P1–P12.

---

## Sugerencias fuera de alcance (no van en este plan)

- Renombrar `cliente_efectivo_*` a `cliente_*` en vistas y front (deuda de P2).
- H-QB2 (`validar_alias` no detecta nada en un trigger BEFORE) y H-P2 (`lpad` de `tecnicos.codigo`): migraciones aparte.
- Una migración posterior que borre `respaldo_013` cuando la limpieza esté validada en producción.
- Marcar en `analisis-cobertura-especificacion.md` la fase 0 como ejecutada.
