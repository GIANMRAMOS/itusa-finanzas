# Micro-plan — Eliminar maestros sin uso, desactivar y eliminar/anular egresos

> Autor: dev-planner · 2026-12-07
>
> Pedido (aprobado por Gianmarco): hoy solo se puede borrar un borrador de factura. Se agrega:
> 1. **Maestros** (clientes, contratos, proyectos, servicios, subcategorías, técnicos, proveedores): «Eliminar» solo si el registro no está referenciado en ninguna parte; si lo está, se ofrece «Desactivar». Desactivar también en servicios, subcategorías y técnicos. Objetivo práctico: borrar los registros de prueba que provocan `CHOQUE_DE_MAESTROS` (`scripts/migracion/sql.ts`).
> 2. **Egresos:** «Eliminar» un egreso pendiente de un mes abierto; «Anular con motivo» un egreso aprobado de un mes abierto (como `anular_factura`). Un anulado no cuenta en ningún cálculo.
> 3. **Facturación:** no cambia.
>
> Leído: `00-onepage.md` (D1–D37), `02-arquitectura.md`, `03-modelo-datos.md` completo, `planes/HU-06.4-micro-plan.md` (formato), migraciones 001 (tablas, checks, trigger de mes cerrado, `bitacora_maestro`, grants y RLS), 002 (líneas 230–399: `validar_cierre_proyecto`, `v_proyectos`, `v_categorias`), 003 (`eliminar_borrador`, `anular_factura`, `v_facturas_listado`), 004 completa, 006 (líneas 100–436), 007 (`v_pendientes_inicio`, `v_bitacora`), 008 (búsqueda de `estado` y un tramo), 009 (`cuadre_migracion`, `v_movimientos_origen`), 010 completa, `scripts/migracion/sql.ts` (paso 0) y `revertir.sql`, cabecera de `humo_proveedores.sql`. Front: `dominio/egreso.ts`, `errores.ts`, `permisos.ts`, `roles.ts`, `catalogos.ts` (estados), `servicios/egresos.ts`, `proveedores.ts`, `servicios.ts`, `tecnicos.ts`, `categorias.ts`, `components/form/PanelFormulario.vue`, primeras 120 líneas de `EgresoDetallePanel.vue`.
>
> **No leído en detalle** (el builder debe revisarlo antes de tocarlo): el cuerpo de los paneles de maestros (`ClienteDetallePanel`, `ContratoPanel`, `ProyectoDetallePanel`, `ServicioPanel`, `TecnicoPanel`, `SubcategoriaPanel`, `ProveedorPanel`) y sus formularios en `dominio/` (`servicio.ts`, `tecnico.ts`, `categoria.ts`); `EgresosView.vue` (chips, KPI, CSV); `EtiquetaEstado.vue` (colores por estado); los cuerpos completos de las vistas de 008; los humos existentes salvo la cabecera de `humo_proveedores.sql`; `EP-05`, `EP-06` y `EP-11` (solo los títulos de las HU).

---

## Patrón arquitectónico detectado

Monolito modular SPA (Vue 3 + Pinia + TS) sobre Supabase/Postgres, igual que EP-01 a HU-06.4.

| Pieza | Patrón establecido (verificado) | Cómo se aplica aquí |
|---|---|---|
| Movimientos | Solo por RPC `security definer`, `set search_path = ''`, `interno.tiene_rol()` al inicio, `select … for update`, validaciones con códigos `P0001` en mayúsculas, escritura, `interno.registrar(...)`; `revoke all … from public, anon` + `grant execute … to authenticated`. Trigger `exigir_mes_abierto` como segunda defensa | `eliminar_egreso(p_id)` (copia el esqueleto de `eliminar_borrador`) y `anular_egreso(p_id, p_motivo)` (copia `anular_factura`) |
| Maestros | Escritura **directa** bajo RLS (`<tabla>_crear`/`_modificar` con `tiene_rol('maestros')`), **sin grant ni política de `delete`** (salvo `cliente_alias`); bitácora automática con `interno.bitacora_maestro('<entidad>', '<columna>')`, que **ya** está declarado `after insert or update or delete` en los 8 maestros y produce «Eliminar <entidad>» | El borrado **no** abre `delete` a `authenticated`: va por una RPC `security definer` (`eliminar_maestro`) que comprueba las referencias. La bitácora la deja el trigger existente («Eliminar cliente», «Eliminar servicio», «Eliminar subcategoría», «Eliminar técnico», «Eliminar proveedor», «Eliminar contrato», «Eliminar proyecto»; el cliente arrastra «Eliminar alias» por la cascada) |
| Desactivar | `activo boolean` ya existe en `servicios`, `categorias_gasto`, `tecnicos` y `proveedores` (001 y 010); `clientes.estado` activo/inactivo; `proyectos.estado` en_curso/suspendido/cerrado; **`contratos` no tiene columna de estado** (se deriva de `fin` en `v_contratos`) | **Sin cambios de esquema para desactivar:** el grant de tabla `update` ya cubre `activo` en servicios, subcategorías y técnicos. Solo falta la UI |
| Estados de movimientos | Texto con `check` (no `enum`); motivo obligatorio con `check ((estado = 'X') = (motivo no vacío))` | `egresos.estado` suma `'anulado'` con `motivo_anulacion`, `anulado_por`, `anulado_en` y sus checks, como `facturas` (`anulada`, `motivo_anulacion`, `anulada_en`) |
| Vistas | `security_invoker = true`, `create or replace` con las columnas nuevas **al final**; `v_egresos` no se toca (H-P3: usa `e.*` y arrastra 2, 6, 7 y 8) | `v_egresos` **no se toca**; se reemplazan `v_egresos_listado`, `v_estado_cierre` y `v_pendientes_inicio` con las mismas columnas (+ nuevas al final en la primera) |
| Errores | Código en `message`, `detail` opcional; `dominio/errores.ts` los mapea en `MENSAJES_NEGOCIO` y `enriquecerMensaje` | Códigos nuevos en la tabla de «Contrato» |
| Permisos front | `MATRIZ_PERMISOS` en `dominio/permisos.ts` + `usePermisos().puede(...)`; las acciones posibles las decide una función pura del dominio (`situacionEgreso`) y la vista las cruza con `puede` | Acciones nuevas `egreso.eliminar`, `egreso.anular`, `maestros.eliminar`; `situacionEgreso` suma `'eliminar'` y `'anular'` |
| Humos | `supabase/tests/humo_*.sql`, cada uno sobre **su propia base** (stub + migraciones hasta la suya), `pg_temp.probar/afirmar/detalle`, usuarios por uuid; los humos 001–009 **no** corren sobre la 010 (semillas sin `proveedor_id`) | `humo_eliminar_anular.sql` sobre stub + 001…011, con semillas que ya llevan `proveedor_id` (como `humo_proveedores.sql`) |
| Migraciones | Una por cambio, cabecera con GATE 1, reversible/destructiva/dependencias; rollback en `supabase/rollback/` que restaura las definiciones previas **idénticas** | `20261207130000_eliminar_anular.sql` + `.down.sql` |

### Inventario: dónde se suman o cuentan egresos (revisado en 001–010)

| Objeto (migración) | Filtro actual | ¿Excluye un anulado sin tocarlo? | Acción |
|---|---|---|---|
| `v_facturas.costo_directo` (001) | `estado = 'aprobado'` | Sí | Ninguna |
| `interno.validar_cierre_proyecto` (002) | `estado = 'pendiente'` | Sí | Ninguna |
| `v_proyectos` licencias…otros, `pendientes` (002) | `aprobado` / `pendiente` | Sí | Ninguna |
| `v_categorias` (002) | `registros` cuenta **todos**; montos `aprobado` | Montos sí; `registros` incluye anulados y rechazados (correcto: siguen siendo referencias) | Ninguna |
| `anular_factura` → `FACTURA_CON_EGRESOS` (003) | `estado <> 'rechazado'` | **No**, pero el anulado **pierde el vínculo** (D40) y deja de contar | Ninguna (facturación no cambia) |
| `v_facturas_listado.egresos_vinculados` (003) | `<> 'rechazado'` | Igual que arriba | Ninguna |
| `v_factura_lineas` (003, líneas 567 y 575) | `aprobado` y `<> 'rechazado'` | Igual que arriba | Ninguna |
| `servicios/facturas.ts:151` (front) | `.neq('estado', 'rechazado')` sobre egresos vinculados | Igual que arriba | Ninguna |
| `aprobar_egreso`, `rechazar_egreso` (004) | exigen `pendiente` | Sí (`EGRESO_NO_PENDIENTE`) | Ninguna |
| `vincular_egreso` (004) | rechaza solo `rechazado` | **No**: un anulado se podría volver a vincular | **Reemplazar** (misma firma): `EGRESO_ANULADO` |
| `v_resultado_mes` (006) | `aprobado` | Sí | Ninguna |
| `v_estado_cierre.pend` (006) | `pendiente` | Sí | Ninguna |
| `v_estado_cierre.dsv` (006) | `<> 'rechazado' and directo_sin_vinculo` | **No**: un directo anulado queda sin vínculo y aparecería como observación del cierre | **Reemplazar** (mismas columnas): `estado not in ('rechazado', 'anulado')` |
| `cerrar_mes` (006) | congela `_cierre` de todos los egresos del mes | Inocuo (congela también el anulado) | Ninguna |
| `v_periodos` (006) | `min(e.mes)` | Inocuo | Ninguna |
| `v_pendientes_inicio` (007): `egresos_por_aprobar_n` / `directos_sin_vinculo_n` y `_monto` | `pendiente` / `<> 'rechazado'` | El primero sí; los otros dos **no** | **Reemplazar** (mismas columnas): `not in ('rechazado', 'anulado')` |
| 6 vistas `v_reporte_*_mes` (008) | `aprobado` en todas | Sí | Ninguna |
| `interno.cuadre_migracion` (009) | por `origen = 'historico'` | Inaplicable: un histórico no se anula (`EGRESO_HISTORICO`) | Ninguna |
| `v_movimientos_origen` (009) | `egresos_n` cuenta todos; monto `aprobado`; `rechazado_n` | Montos sí; `egresos_n` incluye anulados (informativo) | Ninguna (sugerencia: columna `egresos_anulado_n`) |
| `v_proveedores.egresos_n` (010) | cuenta todos | Correcto: siguen siendo referencias | Ninguna |
| `v_egresos_listado` (010) | — | — | **Reemplazar**: columnas nuevas al final |
| Front `dominio/egreso.ts` | `posibleDuplicado`, `esDirectoSinVinculoAbierto`, `situacionEgreso.puedeVincular` excluyen solo `rechazado`; `totalAprobado` usa `aprobado` | No | Modificar (chunk C2) |
| Front `dominio/reportes/cuadre.ts` | solo históricos | Inaplicable | Ninguna |

### Inventario de referencias de cada maestro (FK en 001 y 010)

| Maestro | Lo referencian |
|---|---|
| `clientes` | `contratos`, `proyectos`, `facturas`, `egresos.cliente_id`, `tickets`, `clientes.unificado_en` (otros unificados en él). `cliente_alias` cae en **cascada** (no bloquea). Además se considera «en uso» un cliente **unificado en otro** (`unificado_en is not null`): su borrado perdería el rastro de la unificación |
| `contratos` | `facturas`, `egresos`, `tickets`, `excedentes_facturados` |
| `proyectos` | `facturas`, `egresos`, `tickets` |
| `servicios` | `contratos.servicio_codigo`, `factura_lineas`, `tickets` |
| `categorias_gasto` | `egresos.subcategoria_id` |
| `tecnicos` | `tickets` |
| `proveedores` | `egresos.proveedor_id` |

Ninguna tabla referencia a `egresos`. `lotes` no referencia maestros (sus movimientos sí). La bitácora guarda el registro como texto: no bloquea. Todas las FK de negocio son `restrict`.

---

## Desviación de arquitectura

- **¿Se necesita desviarse? SÍ. Estructural → GATE 1.** Requiere la **migración 011 nueva** `supabase/migrations/20261207130000_eliminar_anular.sql` y su rollback `supabase/rollback/20261207130000_eliminar_anular.down.sql`.

| # | Desvío | Por qué el patrón actual no alcanza | ¿Estructural? |
|---|---|---|---|
| **D-1** | **Estado `anulado` en `egresos`** con columnas `motivo_anulacion text`, `anulado_por uuid references perfiles`, `anulado_en timestamptz` y checks `egresos_anulado_motivo` (`(estado = 'anulado') = (motivo_anulacion no vacío)`) y `egresos_anulado_en` (`estado <> 'anulado' or anulado_en is not null`). Se reemplaza el check de columna de `estado` (nombre esperado `egresos_estado_check`; **el builder lo confirma en `pg_constraint`**) por uno con nombre `egresos_estado_valido` que admite `'anulado'` | Hoy no hay forma de sacar del resultado un egreso aprobado. Reusar `rechazado` mezclaría dos decisiones distintas (rechazar un pendiente vs. revertir uno aprobado), dejaría `aprobado_por/aprobado_en` con un estado que dice lo contrario y ensuciaría `not_approved_rechazado_*` del cuadre y `egresos_rechazado_n` de `v_movimientos_origen` | **SÍ** (modelo de datos de un movimiento) |
| **D-2** | **Borrado de maestros por RPC.** Se rompe la regla documentada «Maestros: sin delete (se desactivan)» (03-modelo-datos, RLS; 02-arquitectura). No se da `delete` a `authenticated`: se agrega `public.eliminar_maestro(p_tipo text, p_clave text)` (`security definer`) y la lectura `public.uso_maestro(p_tipo text, p_clave text) returns jsonb`, con el núcleo en `interno.uso_maestro(...)` | Abrir `delete` por RLS dejaría el «en uso» solo a la FK (mensaje `23503` genérico, sin decir qué lo usa) y no permitiría bloquear los `migrado` ni los clientes unificados, que no tienen FK que los proteja. **Una sola RPC genérica** en lugar de siete: las siete harían lo mismo (comprobar, borrar, dejar que el trigger registre) y el front usa un único componente | **SÍ** (patrón nuevo para maestros, afecta 7 módulos) |
| **D-3** | **Reemplazo de 4 objetos existentes** (misma firma o mismas columnas): `vincular_egreso` (004), `v_egresos_listado` (010, columnas nuevas al final), `v_estado_cierre` (006) y `v_pendientes_inicio` (007) | Ver el inventario: son los únicos que no excluyen solos un anulado | **SÍ** (toca cierre e inicio) |
| D-4 | Componente `components/form/ZonaEliminar.vue` + composable `composables/useEliminarMaestro.ts`, insertados en el cuerpo de cada panel (no se toca `PanelFormulario.vue`, que solo tiene «Guardar» y «Cancelar» y lo usan muchas specs) | No hay acción secundaria en los paneles de maestros | NO |
| D-5 | Filtro «solo activos» en los selectores de servicio de `LineasFactura` (vía `FacturaFormPanel.vue`) y de `ContratoPanel.vue` (ver D43) | Hoy no filtran; `TicketFormPanel` y `EgresoFormPanel` ya filtran por `activo` | NO (si Gianmarco quiere facturación literalmente intacta, se omite el de `FacturaFormPanel` y se acepta el hallazgo) |

**Lo que NO cambia:** `v_egresos`, `registrar_egreso`, `aprobar_egreso`, `rechazar_egreso`, todas las RPC y vistas de facturación (003), `v_resultado_mes`, `cerrar_mes`, `reabrir_mes`, las vistas de reportes (008), la migración 009, `interno.exigir_mes_abierto` (ya cubre el borrado y el cambio de estado en un mes cerrado), `interno.bitacora_maestro`, `scripts/migracion/sql.ts` y `revertir.sql`.

---

## Decisiones propuestas (D38+) y preguntas para Gianmarco (GATE 1)

| # | Decisión propuesta | Por qué |
|---|---|---|
| **D38** | **Eliminar un maestro solo si no tiene ninguna referencia** (tabla de referencias de arriba). Si tiene, el botón «Eliminar» aparece **deshabilitado** con la explicación «No se puede eliminar: tiene 3 facturas y 2 tickets.» y la acción equivalente: clientes → «Márcalo Inactivo»; servicios, subcategorías, técnicos y proveedores → «Desactívalo»; proyectos → «Ciérralo o suspéndelo»; contratos → «Fija su fecha de fin» (D43). Rol: **maestros** (es quien crea y edita; D37). Sin motivo obligatorio (un registro sin uso no tiene efecto); la bitácora guarda la fila completa en `datos` | Deshabilitado con explicación es más claro que ocultarlo (el usuario sabe por qué y qué hacer). Las referencias incluyen movimientos **rechazados, anulados y borradores**: la FK no distingue y borrar el maestro rompería su detalle |
| **D39** ❓ | **Pregunta 1.** Maestros con `migrado = true`: **no se eliminan desde la app** (`MAESTRO_MIGRADO`), aunque no tengan referencias | Son la base de los controles `clientes_n`, `servicios_n`, `categorias_n`, `tecnicos_n`, `contratos_n` y `proyectos_n` de `v_cuadre_migracion`: borrar uno deja el cuadre en «diferencia» para siempre. El histórico se deshace entero con `revertir.sql`, no pieza a pieza. Se pueden desactivar |
| **D40** | **Egresos.** (a) **Eliminar** = borrado físico de un egreso **pendiente**, de origen `sistema`, en un mes abierto; rol **analista** (quien registra; cualquier analista, como `eliminar_borrador`; no se exige que sea quien lo registró). Bitácora «Eliminar egreso» con la fila en `datos`. (b) **Anular con motivo** (≥ 5 caracteres, como `anular_factura`) = `estado = 'anulado'` de un egreso **aprobado**, de origen `sistema`, en un mes abierto; rol **aprobador** (D42). (c) **El anulado pierde su vínculo** (las 4 columnas a `null`); el vínculo anterior queda en la bitácora «Anular egreso» (`datos.vinculo_anterior` en texto y en ids). (d) Un anulado no se vuelve a vincular (`EGRESO_ANULADO`), no se aprueba ni se rechaza (`EGRESO_NO_PENDIENTE`, ya existe) y no se «desanula» | (c) evita tocar facturación: `anular_factura`, `v_facturas_listado` y `v_factura_lineas` cuentan los vinculados «no rechazados»; liberando el vínculo, un anulado deja de bloquear la anulación de su factura sin cambiar esas piezas. Es lo mismo que hace `anular_factura` con los tickets (D10). Eliminar un pendiente es el camino para errores de captura (incluido desbloquear un cierre), sin pasar por un aprobador |
| **D41** | **Rechazados, históricos y de lote no se eliminan ni se anulan.** Rechazado → `EGRESO_NO_PENDIENTE` / `EGRESO_NO_APROBADO`: ya no cuenta en nada y es el rastro de una decisión del aprobador. Histórico → `EGRESO_HISTORICO` (solo lectura; se corrige con un ajuste, regla 8). De lote → `EGRESO_DE_LOTE` (se corrige revirtiendo el lote, regla 8, como `FACTURA_DE_LOTE`). Mes cerrado → `MES_CERRADO` (RPC y trigger) | Coherente con la regla 8 del OnePage y con facturación |
| **D42** ❓ | **Pregunta 2.** Quién anula un egreso aprobado: **solo el aprobador, también los aprobados automáticamente bajo el umbral** (`aprobado_por` nulo) | Anular cambia el resultado del mes igual que aprobar: es una decisión del aprobador, y así la segregación es una sola regla. Si el analista y el aprobador son la misma persona, tiene ambos roles (HU-11.3). Alternativa B: el analista también anula los aprobados bajo el umbral; más ágil para errores chicos, pero agrega una regla que depende del monto y del umbral vigente |
| **D43** | **Desactivar.** Servicios, subcategorías y técnicos ya tienen `activo` en la base: se agrega el campo «Estado» (Activo/Inactivo) en sus paneles, el chip Activos/Inactivos y la columna Estado en sus listados. Efecto: subcategoría inactiva → `SUBCATEGORIA_INACTIVA` (ya existe); técnico inactivo → `TECNICO_INACTIVO` (ya existe); **servicio inactivo → solo sale de los selectores** (línea de factura, contrato y ticket; ya filtra el de tickets): la base no lo valida en `emitir_factura`, `guardar_borrador` ni contratos, para no tocar facturación (hallazgo H-EA1). **Contratos: sin columna nueva**; «desactivar» un contrato es fijarle fecha de fin (ya bloquea con `CONTRATO_VENCIDO`). Proyectos: estado cerrado o suspendido (ya existe). Clientes y proveedores: ya tienen estado | Cero cambios de esquema para desactivar; reutiliza reglas que ya existen |
| **D44** ❓ | **Pregunta 3.** Datos de prueba **con movimientos** (facturas emitidas, egresos aprobados o rechazados, tickets): la app **no** los puede borrar (D38, D41 y facturación sin cambios), así que sus maestros quedan «en uso» y siguen chocando con la carga (`CHOQUE_DE_MAESTROS`, y `CHOQUE_DE_IDS` si chocan números de factura emitidas). **Recomendación:** este plan resuelve los maestros sin uso y los egresos pendientes; para un ambiente con movimientos de prueba, la limpieza se hace **fuera de la app** con un script operativo aparte (`psql` como dueño, una transacción, bitácora «Limpiar datos de prueba»), o restaurando un respaldo limpio, antes de la carga. Queda como tarea separada, no en este plan | Abrir en la app el borrado de facturas emitidas o egresos decididos contradice «facturación no cambia» y la trazabilidad (regla 7). Alternativas: (B) permitir eliminar rechazados en mes abierto (libera proveedores y subcategorías, pero no clientes con facturas); (C) renombrar los maestros de prueba (sirve para clientes y subcategorías, no para servicios: su código es la PK) |

Decisiones menores que toma el plan (avisar si no):
- Desactivar un servicio, subcategoría o técnico **no** afecta lo ya registrado (como los proveedores en HU-06.4).
- Tras eliminar, el panel se cierra, vuelve al listado y muestra «<Entidad> eliminado.»; tras anular, «Egreso E-00012 anulado: ya no afecta el resultado.».
- En la bitácora, un cliente o técnico eliminado se muestra con su código (`v_bitacora` hace `coalesce(nombre actual, registro)`); los identity no se reutilizan, así que el código no se repite. El nombre queda en `datos`.
- Un egreso anulado se ve en el listado con la etiqueta «Anulado», chip nuevo «Anulados» y fila «Validación: Anulado · <motivo> · anulado por <nombre>».

---

## Contrato front ↔ BD (para que los chunks avancen en paralelo)

### Migración 011 — contenido (`begin … commit`)
1. **`egresos`:** columnas `motivo_anulacion`, `anulado_por`, `anulado_en`; checks `egresos_estado_valido` (`estado in ('pendiente','aprobado','rechazado','anulado')`, en lugar del check de columna original), `egresos_anulado_motivo`, `egresos_anulado_en`. Sin relleno (no hay anulados).
2. **`interno.uso_maestro(p_tipo text, p_clave text) returns jsonb`** (`stable`, `security definer`, `search_path = ''`; `revoke all … from public, anon, authenticated`). Tipos: `cliente`, `contrato`, `proyecto`, `servicio`, `subcategoria`, `tecnico`, `proveedor`. Clave: el `id` en texto, salvo `servicio` (el `codigo`). Devuelve `null` si no existe. Forma:
   ```json
   { "tipo": "cliente", "clave": "12", "codigo": "C012", "nombre": "Cliente Prueba", "migrado": false,
     "referencias": { "facturas": 0, "egresos": 0, "tickets": 0, "contratos": 0, "proyectos": 0, "clientes_unificados": 0, "unificado_en_otro": 0 },
     "total": 0, "eliminable": true, "motivo": null }
   ```
   `referencias` lleva solo las claves de ese tipo (servicio: `contratos`, `lineas_factura`, `tickets`; subcategoria y proveedor: `egresos`; tecnico: `tickets`; contrato: `facturas`, `egresos`, `tickets`, `excedentes`; proyecto: `facturas`, `egresos`, `tickets`). `motivo` ∈ `null | 'MAESTRO_MIGRADO' | 'MAESTRO_EN_USO'`. `nombre`: subcategoría → `subcategoria`; contrato → `codigo`.
3. **`public.uso_maestro(p_tipo, p_clave) returns jsonb`** (`security definer`): `SIN_PERMISO` si no `interno.usuario_activo()`; `MAESTRO_TIPO_INVALIDO`; `MAESTRO_NO_EXISTE`; si no, devuelve `interno.uso_maestro`. Cualquier usuario activo (todos consultan).
4. **`public.eliminar_maestro(p_tipo text, p_clave text) returns void`** (`security definer`). Orden: `SIN_PERMISO` (no `tiene_rol('maestros')`), `MAESTRO_TIPO_INVALIDO` (detail = tipo), `select … for update` de la fila → `MAESTRO_NO_EXISTE`, `MAESTRO_MIGRADO`, `MAESTRO_EN_USO` (detail = `facturas=2,tickets=1`, solo las claves > 0, en ese orden; `unificado_en_otro=1` para un cliente unificado), `delete`. Bloque `exception when foreign_key_violation` → `MAESTRO_EN_USO` con detail `referencia_nueva` (carrera). La bitácora la deja el trigger `bitacora_maestro` («Eliminar <entidad>»); **no** se llama a `interno.registrar` aparte (evita entradas dobles).
5. **`public.eliminar_egreso(p_id bigint) returns void`** (rol `analista`). Orden: `SIN_PERMISO`, `select … for update` → `EGRESO_NO_EXISTE`, `EGRESO_HISTORICO`, `EGRESO_DE_LOTE`, `EGRESO_NO_PENDIENTE`, `MES_CERRADO` (detail `egresos: el mes YYYY-MM está cerrado.`). `delete`. Bitácora `interno.registrar('Eliminar egreso', 'egresos', codigo, '<proveedor> <monto> · pendiente sin efecto en el resultado', datos)` con `id, codigo, fecha, monto, proveedor_codigo, subcategoria, vinculo (texto_vinculo_egreso), registrado_por`.
6. **`public.anular_egreso(p_id bigint, p_motivo text) returns void`** (rol `aprobador`). Orden: `SIN_PERMISO`, `MOTIVO_CORTO` (`btrim` < 5), `EGRESO_NO_EXISTE`, `EGRESO_HISTORICO`, `EGRESO_DE_LOTE`, `EGRESO_NO_APROBADO`, `MES_CERRADO`. `update … set estado = 'anulado', motivo_anulacion, anulado_por = auth.uid(), anulado_en = now(), factura_linea_id = null, cliente_id = null, contrato_id = null, proyecto_id = null`. Bitácora «Anular egreso» (detalle = motivo; `datos`: `id, codigo, monto, motivo, vinculo_anterior` (texto), `vinculo_anterior_ids` (`linea, cliente, contrato, proyecto`), `aprobado_por`, `autoaprobado`, `bajo_umbral` (`aprobado_por is null`)).
7. **`vincular_egreso`** (`create or replace`, misma firma y cuerpo de la 004) + `if v_e.estado = 'anulado' then raise 'EGRESO_ANULADO'` justo después de `EGRESO_RECHAZADO`.
8. **`v_egresos_listado`** = la de la 010 + al final `eg.motivo_anulacion, eg.anulado_en, eg.anulado_por, pan.nombre as anulado_por_nombre` (`left join perfiles pan on pan.id = eg.anulado_por`).
9. **`v_estado_cierre`** = la de la 006 con `dsv: e.estado not in ('rechazado', 'anulado')`. **`v_pendientes_inicio`** = la de la 007 con el mismo cambio en las dos subconsultas de directos sin vínculo.
10. Permisos: `revoke all … from public, anon` + `grant execute … to authenticated` en las 4 RPC públicas; `revoke` + `grant select` de nuevo en las 3 vistas reemplazadas.

### Rollback `20261207130000_eliminar_anular.down.sql`
1. **Aborta** con `EGRESOS_ANULADOS_EXISTEN` (detail = cantidad) si hay egresos `anulado` (precedente: el rollback de la 009). Para revertir con anulados, primero hay que decidir qué hacer con ellos a mano.
2. Restaurar `v_estado_cierre` (006), `v_pendientes_inicio` (007) y `v_egresos_listado` (010) **idénticas** (`pg_get_viewdef`) con sus grants; `vincular_egreso` de la 004 (`pg_get_functiondef`).
3. `drop function` de `eliminar_egreso`, `anular_egreso`, `eliminar_maestro`, `uso_maestro` e `interno.uso_maestro`.
4. Quitar los 3 checks nuevos y las 3 columnas; restaurar el check original de `estado` **con su nombre original**.
- **Destructiva:** la migración **NO**. El rollback tampoco borra filas, pero **lo eliminado con la feature no vuelve** (maestros y egresos pendientes borrados): solo queda su fila en `datos` de la bitácora.
- **Dependencias:** 001 a 010. **Despliegue:** 011 → front en la misma ventana, **antes de la carga del histórico** (es lo que permite limpiar los maestros de prueba). Un front viejo contra la 011 sigue funcionando (verá `anulado` sin traducir); un front nuevo contra la 010 falla al llamar las RPC nuevas.

### Errores nuevos (`dominio/errores.ts`)
| Código | Texto | Enriquecido con `detail` |
|---|---|---|
| `EGRESO_NO_APROBADO` | «Solo se puede anular un egreso aprobado. Recarga la lista.» | — |
| `EGRESO_ANULADO` | «Un egreso anulado no se vincula.» | — |
| `EGRESO_DE_LOTE` | «Egreso de una carga: se corrige revirtiendo el lote.» | — |
| `MAESTRO_TIPO_INVALIDO` | «No se pudo completar la acción. Intenta de nuevo.» | — |
| `MAESTRO_NO_EXISTE` | «El registro ya no existe. Recarga la lista.» | — |
| `MAESTRO_MIGRADO` | «Registro migrado de QuickBooks: no se elimina. Puedes desactivarlo.» | — |
| `MAESTRO_EN_USO` | «No se puede eliminar: está en uso. Desactívalo.» | `facturas=2,tickets=1` → «No se puede eliminar: tiene 2 facturas y 1 ticket.»; `referencia_nueva` → «No se puede eliminar: acaba de usarse en otro registro. Recarga.» (reusar `textoUso` de `dominio/usoMaestro.ts`) |
| `EGRESOS_ANULADOS_EXISTEN` | (solo operador; no se mapea) | — |

### Servicios front (firmas)
```ts
// src/servicios/egresos.ts
export async function eliminarEgreso(id: number): Promise<void>                 // rpc('eliminar_egreso', { p_id })
export async function anularEgreso(id: number, motivo: string): Promise<void>   // rpc('anular_egreso', { p_id, p_motivo })
// FilaEgreso suma: motivo_anulacion: string | null; anulado_en: string | null; anulado_por: string | null; anulado_por_nombre: string | null

// src/servicios/eliminarMaestro.ts (nuevo)
export type TipoMaestro = 'cliente' | 'contrato' | 'proyecto' | 'servicio' | 'subcategoria' | 'tecnico' | 'proveedor'
export async function usoMaestro(tipo: TipoMaestro, clave: string | number): Promise<UsoMaestro>   // rpc('uso_maestro')
export async function eliminarMaestro(tipo: TipoMaestro, clave: string | number): Promise<void>  // rpc('eliminar_maestro')
// UsoMaestro se declara en src/dominio/usoMaestro.ts (dominio puro) y el servicio lo importa.
```

---

## HU nuevas o ampliadas (dónde se documentan)

### HU-02.6 (nueva) en `documentacion/historias/EP-02-egresos.md`: Eliminar un egreso pendiente o anular uno aprobado
Como **analista** quiero eliminar un egreso pendiente mal registrado, y como **aprobador** anular con motivo uno aprobado, para que el resultado del mes solo tenga gastos válidos.

```gherkin
Escenario 1: Eliminar un egreso pendiente
  Dado un egreso "Pendiente" del sistema en un mes abierto y un usuario analista
  Cuando pulsa "Eliminar egreso" y confirma
  Entonces el egreso desaparece del listado y de "Por aprobar"
  Y aparece el aviso "Egreso E-00012 eliminado."
  Y la bitácora registra "Eliminar egreso" con sus datos

Escenario 2: Anular un egreso aprobado con motivo
  Dado un egreso "Aprobado" del sistema en un mes abierto, vinculado a la línea 3884-1, y un usuario aprobador
  Cuando pulsa "Anular egreso", escribe un motivo de al menos 5 caracteres y confirma
  Entonces el egreso queda "Anulado" con su motivo, quién lo anuló y sin vínculo
  Y deja de contar en el estado de resultados, el margen de la factura 3884, los reportes, el cierre y el Inicio
  Y la bitácora registra "Anular egreso" con el motivo y el vínculo anterior "3884-1"

Escenario 3: Motivo corto
  Dado que estoy anulando
  Cuando el motivo tiene menos de 5 caracteres
  Entonces "Confirmar anulación" está deshabilitado

Escenario 4: Mes cerrado
  Dado un egreso pendiente o aprobado de un mes cerrado
  Cuando abro su detalle
  Entonces no veo "Eliminar egreso" ni "Anular egreso" y la alerta del mes cerrado lo explica

Escenario 5: Rechazado, histórico o de lote
  Dado un egreso rechazado, migrado de QuickBooks o de una carga masiva
  Cuando abro su detalle
  Entonces no veo "Eliminar egreso" ni "Anular egreso"

Escenario 6: Permisos
  Dado un usuario sin rol de analista
  Entonces no ve "Eliminar egreso" en un pendiente
  Dado un usuario sin rol de aprobador
  Entonces no ve "Anular egreso" en un aprobado

Escenario 7: Un anulado no se vuelve a tocar
  Dado un egreso "Anulado"
  Cuando abro su detalle
  Entonces no hay acciones de aprobación, vínculo, eliminación ni anulación

Escenario 8: Anular libera la factura
  Dado una factura emitida cuyo único egreso vinculado está aprobado
  Cuando anulo ese egreso
  Entonces la factura se puede anular sin el error "tiene egresos vinculados"
```

| ID | Caso | Resultado esperado | Criterio |
|---|---|---|---|
| CP-02.6.1 | Eliminar pendiente | Sale del listado; «Por aprobar» baja en 1; bloqueos del cierre del mes bajan en 1; bitácora | Esc. 1 |
| CP-02.6.2 | Anular aprobado vinculado | Estado Anulado; vínculo «sin vínculo»; costo de 3884-1 y `v_resultado_mes` bajan en el monto; no aparece en «Directos sin vínculo» | Esc. 2 |
| CP-02.6.3 | Motivo «no» | Confirmar deshabilitado; la base responde `MOTIVO_CORTO` | Esc. 3 |
| CP-02.6.4 | Mes cerrado | Sin acciones; la RPC responde `MES_CERRADO` | Esc. 4 |
| CP-02.6.5 | Rechazado / histórico / lote | Sin acciones; RPC `EGRESO_NO_PENDIENTE`/`EGRESO_NO_APROBADO`, `EGRESO_HISTORICO`, `EGRESO_DE_LOTE` | Esc. 5 |
| CP-02.6.6 | Solo analista / solo aprobador | Botones según rol; RPC `SIN_PERMISO` | Esc. 6 |
| CP-02.6.7 | Anulado | Sin acciones; `vincular_egreso` → `EGRESO_ANULADO` | Esc. 7 |
| CP-02.6.8 | Anular libera la factura | `anular_factura` funciona | Esc. 8 |
| CP-02.6.9 | Duplicado | Un anulado no dispara «Posible duplicado» al registrar otro igual | Esc. 2 |

Además: ampliar HU-02.3 (nota: «un aprobado se anula en HU-02.6»), HU-02.5 (chip «Anulados», estado «Anulado» en la tabla y el CSV) y HU-02.4 (un anulado no se vincula).

### HU-05.7 (nueva) en `documentacion/historias/EP-05-maestros-comerciales.md`: Eliminar un maestro sin uso o desactivarlo
Transversal a los 7 maestros (clientes, contratos, proyectos y servicios de EP-05; técnicos, subcategorías y proveedores de EP-06). EP-06 la enlaza desde HU-06.1, HU-06.2 y HU-06.4.

```gherkin
Escenario 1: Eliminar un registro sin uso
  Dado un servicio "ZZ:PR:LA" creado en el sistema que no usa ningún contrato, línea de factura ni ticket
  Y un usuario administrador de maestros
  Cuando abro su ficha, pulso "Eliminar" y confirmo
  Entonces el servicio desaparece del listado
  Y aparece el aviso "Servicio eliminado."
  Y la bitácora registra "Eliminar servicio" con sus datos

Escenario 2: Registro en uso
  Dado un cliente con 2 facturas y 1 ticket
  Cuando abro su ficha
  Entonces "Eliminar" está deshabilitado
  Y veo "No se puede eliminar: tiene 2 facturas y 1 ticket. Márcalo Inactivo para que no se use más."

Escenario 3: Registro migrado
  Dado un proveedor migrado de QuickBooks sin egresos
  Cuando abro su ficha
  Entonces "Eliminar" está deshabilitado con "Registro migrado de QuickBooks: no se elimina. Puedes desactivarlo."

Escenario 4: Cliente unificado
  Dado un cliente unificado en otro, o en el que se unificó otro
  Entonces "Eliminar" está deshabilitado y se explica la unificación

Escenario 5: Desactivar servicios, subcategorías y técnicos
  Dado un servicio, subcategoría o técnico activo
  Cuando cambio su Estado a "Inactivo" y guardo
  Entonces deja de ofrecerse al registrar facturas, contratos, egresos u horas
  Y lo ya registrado no cambia
  Y la bitácora registra "Modificar …" con activo: true → false

Escenario 6: Sin permiso
  Dado un usuario sin rol de administrador de maestros
  Entonces no ve "Eliminar" ni puede cambiar el Estado

Escenario 7: Alguien lo usa mientras tanto
  Dado que abrí la ficha de un registro sin uso
  Y otro usuario lo usa antes de que confirme
  Cuando confirmo "Eliminar"
  Entonces veo "No se puede eliminar: …" y el registro sigue existiendo
```

| ID | Caso | Resultado esperado | Criterio |
|---|---|---|---|
| CP-05.7.1 | Eliminar sin uso (uno por cada uno de los 7 tipos) | Desaparece; bitácora «Eliminar <entidad>» | Esc. 1 |
| CP-05.7.2 | Cliente con alias y sin uso | Se elimina con sus alias («Eliminar alias») | Esc. 1 |
| CP-05.7.3 | En uso (cada tipo con su referencia, incluidos un egreso rechazado, uno anulado y un borrador) | Deshabilitado con el texto de conteo; RPC `MAESTRO_EN_USO` | Esc. 2 |
| CP-05.7.4 | Migrado | `MAESTRO_MIGRADO` | Esc. 3 |
| CP-05.7.5 | Unificado / destino de unificación | `MAESTRO_EN_USO` (`unificado_en_otro`, `clientes_unificados`) | Esc. 4 |
| CP-05.7.6 | Desactivar servicio / subcategoría / técnico | Sale de los selectores; `SUBCATEGORIA_INACTIVA` / `TECNICO_INACTIVO` en la base | Esc. 5 |
| CP-05.7.7 | Analista o aprobador | Sin botón; RPC `SIN_PERMISO`; `delete` directo rechazado por permisos | Esc. 6 |
| CP-05.7.8 | Limpieza antes de la carga | Tras eliminar el egreso pendiente que usaba un proveedor de prueba, el proveedor se puede eliminar y la carga ya no da `CHOQUE_DE_MAESTROS` por él | Esc. 1 |

Además: ampliar HU-05.3 (Estado del servicio), HU-06.1 (Estado del técnico), HU-06.2 (Estado de la subcategoría) y HU-11.3 en `EP-11-acceso-roles.md` (matriz: `egreso.eliminar` analista, `egreso.anular` aprobador, `maestros.eliminar` maestros).

---

## Archivos a crear/modificar

### Chunk A — Base de datos 011 y humo (independiente)
- `supabase/migrations/20261207130000_eliminar_anular.sql` — crear — puntos 1 a 10 del contrato, con la cabecera de siempre (GATE 1: D38–D44 y D-1 a D-3; reversible SÍ con condición; destructiva NO; dependencias 001–010).
- `supabase/rollback/20261207130000_eliminar_anular.down.sql` — crear — ver «Rollback».
- `supabase/tests/humo_eliminar_anular.sql` — crear — stub + 001…011, desde la raíz; casos del plan de pruebas.

### Chunk B — Documentación (independiente; no comparte archivos con nadie)
- `documentacion/00-onepage.md` — D38 a D44 (con las respuestas de Gianmarco a P1–P3), regla 8 (rechazados, históricos y lote) y alcance («anular con motivo» también en egresos).
- `documentacion/03-modelo-datos.md` — sección «Migración 011», RLS de maestros (borrado solo por `eliminar_maestro`), check y columnas nuevas de `egresos`, contrato de las 4 RPC, tabla de decisiones, criterios verificables y nota de pruebas.
- `documentacion/02-arquitectura.md` — lista de RPC (Egresos: `eliminar_egreso`, `anular_egreso`; Maestros: `eliminar_maestro`, `uso_maestro`), fila de `egresos` (estado `anulado`), frase «Los maestros simples usan insert y update directos…» con la excepción del borrado.
- `documentacion/historias/EP-02-egresos.md` — HU-02.6 y ajustes a HU-02.3/02.4/02.5.
- `documentacion/historias/EP-05-maestros-comerciales.md` — HU-05.7 y ajuste a HU-05.3.
- `documentacion/historias/EP-06-maestros-costos.md` — ajustes a HU-06.1, HU-06.2 y HU-06.4 (enlace a HU-05.7).
- `documentacion/historias/EP-11-acceso-roles.md` — matriz de HU-11.3.
- `documentacion/historias/EP-07-cierre.md` y `EP-09-inicio-bitacora.md` — nota: los anulados no cuentan en bloqueos, observaciones ni tarjetas; eliminar un pendiente quita un bloqueo.
- `scripts/migracion/README.md` — fila `CHOQUE_DE_MAESTROS`: «Elimina esos registros desde Maestros (acción Eliminar) si no tienen uso; si tienen movimientos, ver D44.»; orden de despliegue 009 → 010 → 011 → front → carga.

### Chunk C1 — Front común (independiente; publica el contrato que usan C2, C3 y C4)
- `src/dominio/errores.ts` — modificar — códigos y textos de la tabla; caso `MAESTRO_EN_USO` en `enriquecerMensaje` (usa `textoUso`).
- `src/dominio/permisos.ts` — modificar — `egreso.eliminar: ['analista']`, `egreso.anular: ['aprobador']`, `maestros.eliminar: ['maestros']`.
- `src/dominio/catalogos.ts` — modificar — `ESTADO_EGRESO.anulado = 'Anulado'`.
- `src/dominio/usoMaestro.ts` — crear — tipos `TipoMaestro`, `UsoMaestro`; `ETIQUETA_REFERENCIA` (singular/plural: factura/facturas, línea de factura, egreso, ticket, contrato, proyecto, excedente facturado, cliente unificado); `textoUso(uso)` → «tiene 2 facturas y 1 ticket»; `parsearDetalleUso('facturas=2,tickets=1')`; `explicacionNoEliminable(tipo, uso)` con la acción equivalente de D38/D43; `ENTIDAD_MAESTRO` para el aviso («Servicio eliminado.»).
- `src/servicios/eliminarMaestro.ts` — crear — `usoMaestro`, `eliminarMaestro`.
- `src/composables/useEliminarMaestro.ts` — crear — `({ tipo, clave, alEliminar })` → `uso`, `cargando`, `error`, `confirmando`, `eliminar()`; carga el uso al montar y cuando cambia la clave; al eliminar llama `alEliminar` (la vista recarga su store y navega al listado) y muestra el aviso.
- `src/components/form/ZonaEliminar.vue` — crear — sección «Eliminar registro» (solo si `puede('maestros.eliminar')` y el registro existe): botón «Eliminar» (`itu-btn` de peligro si existe en el DS; si no, `itu-btn--secondary`; **no inventar clases `itu-*`**), confirmación en dos pasos («¿Eliminar <nombre>? No se puede deshacer.» → «Sí, eliminar»), y si no es eliminable, el botón deshabilitado con `aria-describedby` hacia la explicación (`itu-note`).
- Specs: `src/dominio/__tests__/usoMaestro.spec.ts` (crear), `errores.spec.ts`, `permisos.spec.ts` (modificar), `src/servicios/__tests__/eliminarMaestro.spec.ts` (crear), `src/components/form/__tests__/ZonaEliminar.spec.ts` (crear), `src/composables/__tests__/useEliminarMaestro.spec.ts` (crear).

### Chunk C2 — Front egresos (usa el contrato de C1; no toca archivos de C1)
- `src/dominio/egreso.ts` — modificar — `posibleDuplicado` y `esDirectoSinVinculoAbierto` ignoran también `anulado`; `CHIPS_EGRESO` suma «Anulados»; `filtrarEgresos` lo atiende; `textoValidacion` con la rama «Anulado · <motivo> · anulado por <nombre>» (`EgresoListado` suma `motivo_anulacion`, `anulado_por_nombre`); `AccionEgreso` suma `'eliminar' | 'anular'`; `situacionEgreso`: origen `sistema`, mes abierto: `pendiente` → `['aprobar','rechazar','eliminar', …vínculo]`, `aprobado` → `['anular', …vínculo]`; origen `carga` sin eliminar/anular; `puedeVincular` excluye `anulado`; un anulado no tiene acciones; el texto de la alerta de mes cerrado menciona que tampoco se elimina ni anula.
- `src/servicios/egresos.ts` — modificar — `eliminarEgreso`, `anularEgreso`, columnas nuevas en `FilaEgreso`.
- `src/stores/egresos.ts` — modificar — `eliminar(id)` y `anular(id, motivo)` (llaman al servicio y recargan, como `aprobar`/`rechazar`).
- `src/views/egresos/EgresoDetallePanel.vue` — modificar — `Seccion` suma `'eliminar' | 'anular'`; botones «Eliminar egreso» (`puede('egreso.eliminar')`) y «Anular egreso» (`puede('egreso.anular')`); sección de anulación con motivo y `validarMotivo` (de `dominio/factura.ts`, ya importado) y «Confirmar anulación»; confirmación de eliminación; al eliminar, cierra el panel y vuelve a `/egresos`.
- `src/views/egresos/EgresosView.vue` — modificar — chip «Anulados»; el estado se muestra con `ESTADO_EGRESO`; columna «Motivo» del CSV toma `motivo_anulacion` si existe (el builder verifica cómo está armado el CSV).
- `src/__tests__/apoyo/montarEgresos.ts` — modificar — columnas nuevas en `egresoBase`, un egreso anulado y respuestas de las RPC nuevas.
- Specs: `src/dominio/__tests__/egreso.spec.ts`, `egreso.bordes.spec.ts`, `src/servicios/__tests__/egresos.spec.ts`, `src/stores/__tests__/egresos.spec.ts`, `src/views/__tests__/EgresoDetallePanel.spec.ts`, `EgresosView.spec.ts`, `EgresosFlujos.spec.ts` (modificar).

### Chunk C3 — Front maestros comerciales (usa C1)
- `src/views/maestros/clientes/ClienteDetallePanel.vue` — `<ZonaEliminar tipo="cliente" :clave="id">`; `alEliminar` → `clientes.cargar(true)` + volver al listado.
- `src/views/maestros/contratos/ContratoPanel.vue` — `ZonaEliminar` en edición; selector de servicio solo con activos (+ el actual si está inactivo, con «(inactivo)»).
- `src/views/maestros/proyectos/ProyectoDetallePanel.vue` — `ZonaEliminar`.
- `src/views/maestros/servicios/ServicioPanel.vue` — campo «Estado» (Activo/Inactivo) en edición + `ZonaEliminar`.
- `src/views/maestros/ServiciosView.vue` — columna Estado (`EtiquetaEstado`) y chip Activos/Inactivos (si la vista no tiene chips, solo la columna).
- `src/servicios/servicios.ts` — `DatosServicio.activo` (y `dominio/servicio.ts` si el formulario vive ahí).
- `src/views/facturacion/FacturaFormPanel.vue` — **una línea**: `:servicios="servicios.filas.filter(s => s.activo || <ya usado en el borrador>)"` (D-5; omitir si Gianmarco pide facturación intacta).
- Specs: `src/views/__tests__/MaestrosEliminar.spec.ts` (crear: cliente en uso → deshabilitado con texto; servicio sin uso → elimina y navega; contrato migrado), `src/views/__tests__/MaestrosPermisos.spec.ts` (modificar), specs de servicio (`src/dominio/__tests__/servicio.spec.ts` si cambia el form).

### Chunk C4 — Front maestros de costos (usa C1)
- `src/views/maestros/personal/TecnicoPanel.vue` — «Estado» + `ZonaEliminar`; `src/views/maestros/PersonalView.vue` — columna/chip Estado; `src/servicios/tecnicos.ts` — `DatosTecnico.activo` (y `dominio/tecnico.ts`).
- `src/views/maestros/categorias/SubcategoriaPanel.vue` — «Estado» + `ZonaEliminar`; `src/views/maestros/CategoriasView.vue` — columna/chip Estado; `src/servicios/categorias.ts` — `DatosSubcategoria.activo` (y `dominio/categoria.ts`).
- `src/views/maestros/proveedores/ProveedorPanel.vue` — `ZonaEliminar` (el Estado ya existe).
- Specs: `src/views/__tests__/MaestrosCostosEliminar.spec.ts` (crear), `src/views/__tests__/Proveedores.spec.ts`, `src/dominio/__tests__/tecnico.spec.ts`, `categoria.spec.ts` (modificar si cambia el form).

### Paralelización
- **A ∥ B ∥ C1** (sin archivos en común; C1 trabaja contra el contrato).
- **C2 ∥ C3 ∥ C4** después de que C1 publique `dominio/usoMaestro.ts`, `servicios/eliminarMaestro.ts`, `ZonaEliminar.vue`, `useEliminarMaestro.ts`, `permisos.ts`, `errores.ts` y `catalogos.ts`. Ninguno de los tres toca archivos de los otros: C2 solo egresos; C3 clientes/contratos/proyectos/servicios + `FacturaFormPanel`; C4 técnicos/subcategorías/proveedores.
- El humo de A solo se ejecuta con la 011 terminada; los specs de C* no dependen de la base.

---

## Plan de pruebas

### Humo SQL nuevo `supabase/tests/humo_eliminar_anular.sql` (stub + 001…011, base limpia, meses relativos a hoy como `humo_cierre.sql`)
Usuarios: admin, analista, aprobador, maestros, analista+aprobador, inactivo. Semilla con `sifi.migracion = 'on'`: clientes, contrato, proyecto, servicios, subcategorías (directa y general), técnico, proveedores, una factura emitida con líneas, un lote y egresos de origen `carga` e `historico` (como dueño), un mes anterior cerrado.

**Objetos y seguridad**
- EA-0.1 Existen las columnas, los 3 checks y las 4 RPC; todas `security definer` con `search_path=''`; `anon` sin `execute`; `interno.uso_maestro` sin `execute` para `authenticated`.
- EA-0.2 `v_egresos_listado` conserva las columnas de la 010 en el mismo orden y suma 4 al final; `v_estado_cierre` y `v_pendientes_inicio` conservan sus columnas.

**Eliminar egreso**
- EA-E1 (feliz) analista elimina un pendiente del mes en curso: no existe; bitácora «Eliminar egreso» con `datos.codigo`; `v_estado_cierre.pendientes_n` y `v_pendientes_inicio.egresos_por_aprobar_n` bajan en 1.
- EA-E2 aprobado → `EGRESO_NO_PENDIENTE`; rechazado → `EGRESO_NO_PENDIENTE`; anulado → `EGRESO_NO_PENDIENTE`.
- EA-E3 pendiente de un mes cerrado → `MES_CERRADO` (y `delete` directo como dueño → `MES_CERRADO` del trigger).
- EA-E4 histórico → `EGRESO_HISTORICO`; de lote → `EGRESO_DE_LOTE`; id inexistente → `EGRESO_NO_EXISTE`.
- EA-E5 aprobador sin analista, maestros, inactivo → `SIN_PERMISO`; `delete from egresos` como `authenticated` → permiso denegado.

**Anular egreso**
- EA-A1 (feliz) aprobador anula un aprobado directo vinculado a una línea: `estado='anulado'`, motivo, `anulado_por`, `anulado_en`, 4 columnas de vínculo nulas; bitácora con `vinculo_anterior = '<num>-1'`. Antes/después: baja en el monto `v_resultado_mes.costo_directo`, `v_facturas.costo_directo`, `v_factura_lineas` (costo de la línea), `v_proyectos` (si aplica) y las 6 `v_reporte_*_mes`; los totales de reportes siguen cuadrando con `v_resultado_mes`.
- EA-A2 el anulado (directo, sin vínculo) **no** cuenta en `v_estado_cierre.directos_sin_vinculo_n` ni en `v_pendientes_inicio.directos_sin_vinculo_n/_monto`; un rechazado tampoco; un aprobado directo sin vínculo sí (control).
- EA-A3 tras anular, `anular_factura` de esa factura funciona (sin `FACTURA_CON_EGRESOS`) → facturación intacta.
- EA-A4 motivo `'no'` y `'    '` → `MOTIVO_CORTO`; pendiente, rechazado y anulado → `EGRESO_NO_APROBADO`.
- EA-A5 aprobado de mes cerrado → `MES_CERRADO`; histórico → `EGRESO_HISTORICO`; lote → `EGRESO_DE_LOTE`; inexistente → `EGRESO_NO_EXISTE`.
- EA-A6 analista sin aprobador, maestros, inactivo → `SIN_PERMISO`; usuario analista+aprobador anula uno que él aprobó → OK, `autoaprobado = true`.
- EA-A7 aprobado automáticamente (bajo el umbral, `aprobado_por` nulo) → el aprobador lo anula (D42 opción A); `datos.bajo_umbral = true`.
- EA-A8 sobre un anulado: `vincular_egreso` → `EGRESO_ANULADO`; `aprobar_egreso`/`rechazar_egreso` → `EGRESO_NO_PENDIENTE`.
- EA-A9 checks como dueño: `update … set estado='anulado'` sin motivo → violación de `egresos_anulado_motivo`; con motivo y sin `anulado_en` → `egresos_anulado_en`; `estado='otro'` → `egresos_estado_valido`.
- EA-A10 cerrar el mes con un anulado: no bloquea, se congela; `v_resultado_mes` del mes cerrado no lo cuenta; reabrir y volver a cerrar: sigue anulado.

**Maestros**
- EA-M1 (feliz, uno por tipo) maestros crea un registro sin uso → `uso_maestro` da `eliminable=true, total=0` → `eliminar_maestro` → no existe → bitácora «Eliminar <entidad>» (cliente con alias: también «Eliminar alias»).
- EA-M2 en uso, uno por cada referencia de la tabla (incluidos un egreso **rechazado**, uno **anulado** y una factura **borrador**): `uso_maestro` con los conteos exactos y `motivo='MAESTRO_EN_USO'`; `eliminar_maestro` → `MAESTRO_EN_USO` con el `detail` esperado (`pg_temp.detalle`).
- EA-M3 cliente unificado en otro → `MAESTRO_EN_USO` (`unificado_en_otro=1`); destino con unificados → `clientes_unificados=1`.
- EA-M4 `migrado = true` (cliente, servicio, proveedor) sin referencias → `MAESTRO_MIGRADO`.
- EA-M5 tipo `'factura'` → `MAESTRO_TIPO_INVALIDO`; clave inexistente o `'abc'` para un tipo numérico → `MAESTRO_NO_EXISTE`.
- EA-M6 analista, aprobador, admin sin maestros, inactivo → `SIN_PERMISO` en `eliminar_maestro`; `uso_maestro` sí responde a cualquier usuario activo y da `SIN_PERMISO` al inactivo; `delete from servicios` directo como maestros → permiso denegado.
- EA-M7 desactivar: maestros pone `activo=false` en servicio, subcategoría y técnico → OK y bitácora «Modificar …» con `activo`; analista → 0 filas (RLS); `registrar_egreso` con la subcategoría inactiva → `SUBCATEGORIA_INACTIVA`; `registrar_horas` con el técnico inactivo → `TECNICO_INACTIVO`.
- EA-M8 cadena de limpieza: proveedor de prueba usado solo por un egreso pendiente → `MAESTRO_EN_USO`; `eliminar_egreso` → `eliminar_maestro('proveedor', …)` → OK.
- EA-M9 la carrera (`foreign_key_violation` → `MAESTRO_EN_USO` `referencia_nueva`) no se puede provocar en un humo de una sola sesión: se comprueba que el cuerpo de la función contiene el `exception when foreign_key_violation` (como H-C2) y se prueba a mano en staging con dos sesiones.

**Rollback (aparte, documentado en la cabecera del humo)**
- Con un anulado → aborta con `EGRESOS_ANULADOS_EXISTEN` y no cambia nada.
- Sin anulados → `pg_get_viewdef` de las 3 vistas y `pg_get_functiondef` de `vincular_egreso` iguales a los de su migración de origen; no existen las columnas, checks ni funciones nuevas; el check original vuelve con su nombre; la 011 se reaplica sin errores; `humo_proveedores.sql` pasa sobre la base revertida.

### Humos existentes que deben seguir verdes
- Cada uno sobre **su propia base**, sin cambios (la 011 no edita archivos anteriores): `humo_esquema_inicial` (001), `humo_maestros` (001–002), `humo_facturacion` (001–003), `humo_egresos` (001–004), `humo_horas` (001–005), `humo_cierre` (001–006), `humo_inicio` (001–007), `humo_reportes` (001–008), `humo_proveedores_relleno` (001–009 + 010 dentro), `humo_migracion` (001–010), `humo_proveedores` (001–010).
- **Además, sobre stub + 001…011:** `humo_proveedores.sql` y `humo_migracion.sql` (incluye `revertir.sql` y la muestra). Si alguno compara la lista exacta de columnas de `v_egresos_listado`, el builder lo informa (no se edita el humo para «hacerlo pasar» sin acordarlo). Los humos 001–009 no se corren sobre la 011 por la misma razón que no corren sobre la 010 (semillas sin `proveedor_id`).

### Vitest
- `usoMaestro.spec.ts`: `textoUso` (singular/plural, «y» final, orden fijo), `parsearDetalleUso` (vacío, mal formado), `explicacionNoEliminable` para los 7 tipos y para migrado/unificado.
- `errores.spec.ts`: cada código nuevo y el enriquecido de `MAESTRO_EN_USO`.
- `permisos.spec.ts`: las 3 acciones nuevas y sus roles.
- `egreso.spec.ts` / `egreso.bordes.spec.ts`: `situacionEgreso` (pendiente abierto → incluye `eliminar`; aprobado abierto → `anular`; mes cerrado, rechazado, anulado, histórico, lote → sin eliminar/anular; anulado sin vínculo posible), `posibleDuplicado` ignora anulados, `esDirectoSinVinculoAbierto` falso para anulado, chip «Anulados», `textoValidacion` del anulado, `totalAprobado` sin anulados.
- `servicios/egresos.spec.ts`, `eliminarMaestro.spec.ts`: nombre de RPC y parámetros; propagan el error.
- `stores/egresos.spec.ts`: `eliminar` y `anular` recargan; el error queda traducible.
- Vistas: `EgresoDetallePanel.spec.ts` (botones por rol y estado; motivo corto deshabilita; confirmar llama a la RPC; aviso; navegación), `EgresosView.spec.ts` (chip y etiqueta), `ZonaEliminar.spec.ts` (eliminable / en uso con texto y `aria-describedby` / sin permiso no se muestra / confirmación en dos pasos / error del servidor traducido), `MaestrosEliminar.spec.ts` y `MaestrosCostosEliminar.spec.ts` (un caso por tipo de panel, campo Estado en servicio, técnico y subcategoría), `MaestrosPermisos.spec.ts`.
- `npm run test`, `npm run build` (tipos) y lint en verde; la suite completa, no solo los specs tocados.

---

## Riesgos y hallazgos
- **H-EA1 · Servicio inactivo sin validación en la base.** `emitir_factura`/`guardar_borrador` (003) y los contratos no miran `servicios.activo`; solo el front lo filtra. Cerrarlo exige tocar facturación (fuera de alcance). Sugerencia: un trigger en `factura_lineas` y `contratos` que rechace un servicio inactivo salvo en lo histórico, en una migración aparte.
- **H-EA2 · El nombre del check de `estado`** no está declarado en la 001 (check de columna sin nombre). El builder lo lee de `pg_constraint` antes de escribir la 011 y el rollback lo recrea con ese mismo nombre.
- **H-EA3 · Lo eliminado no se recupera con el rollback ni con la app;** solo queda la fila en `datos` de la bitácora (inmutable, D18). Es el comportamiento esperado de un borrado; el respaldo diario (A17) es la red.
- **H-EA4 · `v_movimientos_origen.egresos_n` cuenta los anulados** (informativo, como hoy cuenta los rechazados en `egresos_n`). Sugerencia fuera de alcance: columna `egresos_anulado_n` al final.
- **H-EA5 · D44 deja fuera los datos de prueba con movimientos.** Si el ambiente remoto tiene facturas emitidas o egresos decididos de prueba, la carga seguirá chocando hasta que se limpie por fuera de la app.
- **H-EA6 · Concurrencia** entre `eliminar_maestro` y un alta que lo referencia: cubierta por `for update` + la FK (`foreign_key_violation` → `MAESTRO_EN_USO`); se prueba a mano en staging.
- **Fuera de alcance (sugerencias):** M-H3 (trigger que impida cambiar `migrado` por la API) sigue abierto; H-P2 (`lpad` en `tecnicos.codigo` y `lotes.codigo`).
