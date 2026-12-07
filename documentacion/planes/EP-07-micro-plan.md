# Micro-plan — EP-07 · Cierre de periodo (HU-07.1 a HU-07.3)

> Autor: dev-planner · 2026-12-07
>
> Entradas:
> - Historias: [historias/EP-07-cierre.md](../historias/EP-07-cierre.md).
> - Documentos: [00-onepage.md](../00-onepage.md) (reglas 1, 6, 7 y 9; fórmulas de utilidad; D2, D6, D7, D10, D11, D12, D14 y D15), [02-arquitectura.md](../02-arquitectura.md) (A8, ruta `/cierre` con `:ym`, `stores/cierre`), [03-modelo-datos.md](../03-modelo-datos.md) (tabla `periodos`, valores `_cierre`, trigger `exigir_mes_abierto`, trigger `validar_periodo`, contrato de `cerrar_mes` y `reabrir_mes`, hallazgos H-H1 y "D6 depende de EP-07").
> - Migraciones 001 a 005 y sus humos (`humo_horas.sql` como modelo de estructura).
> - Planes y código de EP-01, EP-02 y EP-03 (`EgresosView` ya acepta `?chip=`, `FacturacionView` todavía no; `TablaDatos` no tiene clase por fila; `CierreView` es un placeholder).
> - Prototipo: `mstat` (líneas 1559-1573), `pg_cierre` (1574-1579), `dr_mes` (2053-2068), `agg` (1109-1131), `bolsas()` (1159-1164), `pcls` (1011-1015), datos `per` (975) y bitácora de la migración (997).
>
> Fecha de referencia de las HU: "hoy" es 2026-12-05. Sep 2026 cerrado (migración); Oct, Nov y Dic 2026 abiertos.

---

## Patrón arquitectónico detectado

**Monolito modular SPA (Vue 3 + Pinia + TypeScript) sobre Supabase/Postgres**, el mismo de EP-01 a EP-03, sin cambios:
- Toda escritura pasa por una RPC `security definer` con `set search_path = ''` e `interno.tiene_rol()`. La RPC revalida, escribe y llama a `interno.registrar()`, todo en una transacción.
- El front calcula el estado de los botones con `dominio/` usando los textos exactos del prototipo; la BD es la autoridad y recalcula bloqueos y observaciones al cerrar.

| Capa | Patrón establecido | Cómo se aplica a EP-07 |
|---|---|---|
| `supabase/migrations/` | Una migración por épica en `begin … commit`, cabecera con reversible/destructiva/dependencias/GATE 1. Helpers en `interno` con `revoke all … from public, anon, authenticated`. Errores `raise exception 'CODIGO' using errcode = 'P0001', detail = …`. Vistas con `security_invoker = true`, `revoke all … from anon, authenticated; grant select … to authenticated` | Migración 006 `20261206170000_cierre.sql`: 2 helpers, 2 RPC (`cerrar_mes`, `reabrir_mes`), 3 vistas (`v_periodos`, `v_resultado_mes`, `v_estado_cierre`). **No toca tablas, checks ni triggers** |
| `supabase/rollback/*.down.sql` | Fuera de `migrations/`, no borra datos | Quita vistas y funciones de la 006 |
| `supabase/tests/humo_*.sql` | Semilla con `sifi.migracion = on`, `resultados`, `pg_temp.probar/afirmar/detalle`, usuarios por uuid, resumen "N de N ✅" | `humo_cierre.sql` sobre stub + 001…006, con **meses relativos a `interno.hoy()`** (la serie de meses termina en el mes en curso real) |
| `src/dominio/*.ts` | TS puro, textos del prototipo, interfaces estructurales mínimas | `dominio/cierre.ts` |
| `src/dominio/errores.ts` | `CodigoNegocio` + `MENSAJES_NEGOCIO` + `enriquecerMensaje` | Códigos nuevos del cierre |
| `src/servicios/*.ts` | Funciones finas sobre vista o `rpc`, `if (error) throw error`; listados grandes con `leerTodasLasFilas` | `servicios/cierre.ts` (≈24 filas: sin paginar). `servicios/periodos.ts` pasa a leer `v_periodos` |
| `src/stores/` | Setup-store con `filas`, `estado`, `error`, `cargar(forzar)`; las acciones recargan; recarga cruzada de otros stores solo si `estado === 'lista'` (se piden dentro de la función, como `facturacion.recargarTrasCambio`) | `stores/cierre.ts` (nombre fijado en 02-arquitectura) |
| `src/views/<modulo>/` | Listado con `EncabezadoPantalla` + `TablaDatos` + `<RouterView />`; panel como ruta hija con `meta.panel` y `props: true`; avisos con `useAvisosStore().mostrar()`; errores con `traducirError()` | `CierreView` real + hija `:ym` → `CierreMesPanel` (patrón ya anotado en el comentario de `router/rutas.ts`) |
| Permisos | `usePermisos().puede(...)`; matriz en `dominio/permisos.ts` | Ya existen `mes.cerrar` y `mes.reabrir` → `cierre` (D2). **Sin cambios** en la matriz ni en `roles.ts` |
| Pruebas | Vitest + `supabaseFalso` + `enrutadorFalso` + `montarX.ts` + `interaccion.ts` | Nuevo `__tests__/apoyo/montarCierre.ts` |

**Qué ya existe y se reutiliza:**
- `periodos (mes, estado, cerrado_en, cerrado_por, justificacion)` con `check (estado = 'abierto' or cerrado_en is not null)`. **Un mes sin fila está abierto** (`interno.mes_cerrado`).
- Trigger `validar_periodo`: `MES_ANTERIOR_ABIERTO` y `MES_POSTERIOR_CERRADO`, pero **solo mira filas existentes** (ver H-C1).
- Trigger `exigir_mes_abierto` en las 5 tablas de movimientos, con excepciones de vínculo D10, D11 y D15. Como dice la 001, `cerrar_mes` no necesita excepción si **congela antes de marcar cerrado**, y `reabrir_mes` tampoco si **marca abierto antes de vaciar**.
- Columnas `_cierre`: `tickets (horas_cobrar_cierre, tarifa_cierre, costo_hora_cierre)` con `check num_nulls in (0,3)`; `egresos (naturaleza_cierre, grupo_cierre)`. `v_tickets` y `v_egresos` ya usan `coalesce(_cierre, vivo)`.
- `v_facturas` (total), `v_egresos.directo_sin_vinculo`, `v_tickets.estado_facturacion`, `v_bolsas_mes (excedente, monto, facturado)`.
- `MES_CERRADO` ya se traduce a `'{Mes} está cerrado: no admite registros, cambios, anulaciones ni reversiones.'` (HU-07.2 Esc. 6).
- `EgresosView` aplica `?chip=` (chips `Por aprobar` y `Directos sin vínculo en meses abiertos`).
- `TarjetasKpi`, `EtiquetaEstado`, `PanelLateral`, `Campo`, `formatoMoneda`, `formatoPorcentaje`, `nombreMes`, `mesDeFecha`. Clases CSS `tr.hl`, `tr.rerr`, `tr.rwarn` y `td.warnt` ya están en `app.css`, pero **ningún componente las aplica a una fila**.

---

## Desviación de arquitectura

- **¿Se necesita desviarse? NO.** La 006 solo crea funciones y vistas. No cambia tablas, `check`, triggers ni el modelo de datos, y no introduce un patrón nuevo. **No dispara GATE 1** salvo que Gianmarco elija la opción C de la pregunta 2 (congelar las bolsas en una tabla nueva).

Decisiones de diseño que encajan en el patrón, pero conviene ver:

1. **La lista de meses se genera, no se lee de filas.** Hoy los meses abiertos no tienen fila en `periodos` (la migración EP-10 inserta solo los cerrados). `v_periodos` arma la serie con `generate_series` desde el primer mes con datos hasta el mes en curso y le cruza `periodos`. Es una vista: no inserta filas.
2. **`cerrar_mes` hace *upsert* de la fila del mes** (`insert … on conflict (mes) do update`) y valida "mes anterior abierto" **contra la serie**, no contra las filas, porque el trigger `validar_periodo` no ve los meses sin fila (H-C1). El trigger sigue activo como segunda defensa.
3. **El motivo de reapertura se guarda en `periodos.justificacion`** (columna existente). Sin una columna nueva: la nota se deriva en la vista (`cerrado` → justificación o "Sin observaciones"; `abierto` con justificación → `'Reabierto: ' || justificacion`). La justificación del cierre anterior queda en la bitácora.
4. **El resultado del mes no se guarda en columnas.** Con los `_cierre` congelados y el trigger, ingresos y utilidad operativa de un mes cerrado ya no cambian (D10, D11 y D15 no mueven el estado de resultados del mes). Se calculan en `v_resultado_mes`; la foto del momento del cierre queda en `datos` de la bitácora.

---

## GATE 1 · Decisiones de Gianmarco

Respuestas a las dos preguntas abiertas del plan (2026-12-07). Quedan registradas como **D16** y **D17** en el OnePage, en `03-modelo-datos.md` y en el README de documentación (D1 a D17).

1. **Pregunta 1 · Mes en curso: opción A.** Cerrar el mes en curso queda **bloqueado** con el error nuevo `MES_EN_CURSO` (**D16**). Se cierra desde el día 1 del mes siguiente. En el front, el panel muestra la alerta `'{Mes} sigue en curso: se cierra cuando termine.'` y el botón queda deshabilitado (`alertaEnCurso` de `estadoCierre`, con `enCursoBloquea` verdadero).
2. **Pregunta 2 · Bolsas de meses cerrados: opción B.** `v_bolsas_mes` toma la tarifa y el monto del excedente de los valores congelados (`_cierre`) de los tickets del mes (**D17**). Mismas columnas, `create or replace`; las horas incluidas siguen en vivo. El rollback restaura la definición de la 005. No dispara GATE 1 de esquema.

Nota de construcción (chunk A): `create or replace view` exige el mismo tipo de columna, así que la tarifa se castea a `numeric(10,2)` (el tipo que tenía la 005).

---

## Alcance frente a otras épicas

| Tema | Épica dueña | Qué entra en EP-07 | Qué NO entra |
|---|---|---|---|
| Revertir un lote en mes cerrado (CP-07.2.7) | EP-04 | El trigger ya lo bloquea; el humo prueba un `delete` directo de una factura de carga de un mes cerrado | `revertir_lote` y su pantalla (la parte "revertir lote" de CP-07.2.7 queda **diferida**) |
| Estado de resultados | EP-08 | `v_resultado_mes` (ingresos, directos, mano de obra, generales, no operativos, utilidades) por mes, reutilizable por Reportes | Reportes por línea, segmento, cliente, CSV |
| Inicio y bitácora | EP-09 | `cerrar_mes` y `reabrir_mes` escriben en la bitácora | Insignia del menú con los meses abiertos (`c.openM` del prototipo), tarjetas de Inicio, pantalla de bitácora |
| Migración del histórico | EP-10 | La serie de meses arranca en el primer mes con datos; la nota de los meses migrados sale de `justificacion` ('Migración QuickBooks') | Cargar los `_cierre` y los periodos de la migración |
| Bolsas de meses cerrados (H-H1) | EP-03 / EP-07 | Según la pregunta 2 | — |

---

## Diseño SQL — Migración 006

Archivo: `supabase/migrations/20261206170000_cierre.sql`.
- **Reversible: SÍ**, con `supabase/rollback/20261206170000_cierre.down.sql`.
- **Destructiva: NO.** Crea funciones y vistas. Las RPC escriben `periodos`, los `_cierre` y la bitácora, como estaba previsto en 03-modelo-datos.
- **Dependencias:** 001 a 005. Usa `periodos`, `interno.registrar`, `interno.tiene_rol`, `interno.usuario_activo`, `public.fecha_hoy()` (002), `v_facturas`, `v_egresos`, `v_tickets` (001) y `v_bolsas_mes` (005).
- Cabecera: "GATE 1 sin desviación: no se tocan tablas, checks ni triggers" (o la opción elegida en la pregunta 2).

### 1. Helpers internos (`revoke all … from public, anon, authenticated`)

- **`interno.nombre_mes(m date) returns text`** (inmutable): `'Oct 2026'` con las abreviaturas del prototipo (`Ene … Dic`). Para la bitácora.
- **`interno.leer_mes(p_mes text) returns date`** (estable): `btrim`; no cumple `^\d{4}-(0[1-9]|1[0-2])$` → `MES_INVALIDO` (detail = texto recibido o `(vacío)`). Devuelve `YYYY-MM-01`.

### 2. Vistas (`security_invoker = true`; `revoke all … from anon, authenticated; grant select … to authenticated`)

**`v_periodos`** — una fila por mes de la serie.
- Límites: `actual = date_trunc('month', public.fecha_hoy())`; `desde = least(actual, min(periodos.mes), min(facturas.mes), min(egresos.mes), min(tickets.mes))` (`least` ignora nulos); `hasta = greatest(actual, max(periodos.mes))`.
- `generate_series(desde, hasta, '1 month')` `left join periodos` `left join perfiles` (quién cerró).
- Columnas: `mes`, `estado` (`coalesce(p.estado, 'abierto')`), `cerrado_en`, `cerrado_el` (`(cerrado_en at time zone 'America/New_York')::date`, A7), `cerrado_por_nombre`, `justificacion`, `nota` (regla de la Desviación, punto 3; `null` si abierto sin justificación), `en_curso` (`mes = actual`), `futuro` (`mes > actual`).
- `where interno.usuario_activo()`: la serie no pasa por RLS y, sin este filtro, un usuario desactivado vería todos los meses como abiertos.

**`v_resultado_mes`** — una fila por mes de `v_periodos` (fórmulas del OnePage, igual que `agg` del prototipo):
- `ingresos` = suma de `factura_lineas.subtotal` de facturas `emitida` del mes.
- `costo_directo`, `generales`, `no_operativo` = suma de `monto` de `v_egresos` `aprobado` del mes por `naturaleza` efectiva (devoluciones restan).
- `mano_obra` = suma de `v_tickets.costo` del mes (todos los tickets, facturados o no).
- `utilidad_bruta = ingresos − costo_directo − mano_obra`; `generales_netos = generales − mano_obra`; `utilidad_operativa = utilidad_bruta − generales_netos`; `resultado = utilidad_operativa − no_operativo`. Todo con `coalesce(…, 0)` y `round(…, 2)`.

**`v_estado_cierre`** — `v_periodos` + `v_resultado_mes` + la lista de cierre de `mstat`, en columnas (una sola consulta para la pantalla y para `cerrar_mes`):

| Columna | Cálculo (mes = el de la fila) |
|---|---|
| `ingresos`, `utilidad_operativa` | De `v_resultado_mes` |
| `borradores_n`, `borradores_monto` | `v_facturas` con `estado = 'borrador'`: cantidad y suma de `total` |
| `pendientes_n`, `pendientes_monto` | `egresos` con `estado = 'pendiente'`: cantidad y suma de `monto` |
| `anterior_abierto` | Existe en `v_periodos` un mes anterior con `estado = 'abierto'` |
| `primer_abierto` | El mes abierto más antiguo de la serie (destino de "ir a resolver") |
| `directos_sin_vinculo_n`, `…_monto` | `v_egresos` con `estado <> 'rechazado' and directo_sin_vinculo` (como el prototipo: incluye pendientes) |
| `horas_demanda_n`, `…_monto` | `v_tickets` con `contrato_id is null and proyecto_id is null and estado_facturacion = 'sin_facturar'`: cantidad y suma de `valor` (mismo criterio que `v_horas_a_demanda`) |
| `excedentes_n`, `excedentes_monto` | `v_bolsas_mes` con `excedente > 0 and not facturado`: cantidad y suma de `monto` |
| `bloqueos` | `borradores_n + pendientes_n + anterior_abierto::int`; **`null` si el mes está cerrado** ("—" en pantalla) |
| `observaciones` | `directos_sin_vinculo_n + horas_demanda_n + excedentes_n`; **`null` si cerrado** |
| `posterior_cerrado` | Existe un mes posterior con `estado = 'cerrado'` (HU-07.3 Esc. 2) |

Los agregados se calculan con `group by mes` en CTE y se unen por `mes` (sin subconsultas por fila).

### 3. RPC públicas

| RPC | Firma | Rol | Comportamiento | Bitácora |
|---|---|---|---|---|
| `cerrar_mes` | `(p_mes text, p_justificacion text default null) returns void` | `cierre`, si no → `SIN_PERMISO` | Ver orden abajo | `('Cerrar mes', 'periodos', 'Oct 2026', detalle, datos)` |
| `reabrir_mes` | `(p_mes text, p_motivo text) returns void` | `cierre` (D2), si no → `SIN_PERMISO` | Ver orden abajo | `('Reabrir mes', 'periodos', 'Sep 2026', motivo, datos)` |

**`cerrar_mes`, en este orden:**
1. `tiene_rol('cierre')` → si no, `SIN_PERMISO`.
2. `v_mes := interno.leer_mes(p_mes)` → `MES_INVALIDO`.
3. **Bloqueos de tabla** para que nadie escriba en el mes mientras se valida y se congela: `lock table public.periodos in share row exclusive mode;` y `lock table public.facturas, public.factura_lineas, public.egresos, public.tickets in share row exclusive mode;` (bloquea inserciones y cambios concurrentes hasta el `commit`; con este volumen la espera es de milisegundos). Ver H-C2.
4. `v_mes` fuera de la serie de `v_periodos`: anterior a `desde` → `MES_INVALIDO` (detail `YYYY-MM`; evita que cerrar 2020-01 abra de golpe 2020-02…2024-12 en la serie); posterior al mes en curso → `MES_FUTURO` (detail `YYYY-MM`).
5. **Pregunta 1 (opción A recomendada):** `v_mes` = mes en curso → `MES_EN_CURSO` (detail `YYYY-MM`).
6. Ya cerrado → `MES_YA_CERRADO` (detail `YYYY-MM`).
7. `anterior_abierto` → `MES_ANTERIOR_ABIERTO` (detail = `YYYY-MM` del primer mes abierto).
8. `borradores_n + pendientes_n > 0` → `MES_CON_BLOQUEOS` (detail = la suma, ej. `'2'`).
9. `observaciones > 0` y `char_length(btrim(coalesce(p_justificacion, ''))) < 10` → `JUSTIFICACION_CORTA` (detail = caracteres que faltan). Sin observaciones, la justificación **se ignora** (como el prototipo: la nota es "Sin observaciones").
10. **Congelar** (con el mes todavía abierto, el trigger lo permite):
    - `update tickets t set horas_cobrar_cierre = v.horas_cobrar, tarifa_cierre = v.tarifa, costo_hora_cierre = v.costo_hora from v_tickets v where v.id = t.id and t.mes = v_mes;` — `v_tickets` da el valor vivo porque los `_cierre` del mes están nulos (o, si la migración los cargó, los conserva igual). `GET DIAGNOSTICS` → `tickets_congelados`.
    - `update egresos e set naturaleza_cierre = cg.naturaleza, grupo_cierre = cg.grupo from categorias_gasto cg where cg.id = e.subcategoria_id and e.mes = v_mes and e.naturaleza_cierre is null;` (todos los estados; los ya congelados por la migración no se tocan). → `egresos_congelados`.
11. **Marcar cerrado:** `insert into periodos (mes, estado, cerrado_en, cerrado_por, justificacion) values (v_mes, 'cerrado', now(), auth.uid(), <justificación con btrim o null>) on conflict (mes) do update set estado = 'cerrado', cerrado_en = excluded.cerrado_en, cerrado_por = excluded.cerrado_por, justificacion = excluded.justificacion;`. El trigger `validar_periodo` se ejecuta igual.
12. **Bitácora:** `registro = interno.nombre_mes(v_mes)` (como `logp` del prototipo); `detalle = 'Sin observaciones'` o `'Justificación: ' || justificación`; `datos = {mes: 'YYYY-MM', observaciones: {directos_sin_vinculo: {n, monto}, horas_demanda: {n, monto}, excedentes: {n, monto}}, justificacion, ingresos, utilidad_operativa, tickets_congelados, egresos_congelados}`. Ingresos y utilidad se leen de `v_resultado_mes` **después** de congelar.

**`reabrir_mes`, en este orden:**
1. `SIN_PERMISO`.
2. `interno.leer_mes` → `MES_INVALIDO`.
3. `char_length(btrim(coalesce(p_motivo, ''))) < 10` → `MOTIVO_REAPERTURA_CORTO`.
4. `lock table public.periodos in share row exclusive mode`.
5. Sin fila o `estado = 'abierto'` → `MES_NO_CERRADO` (detail `YYYY-MM`).
6. Existe un mes posterior cerrado → `MES_POSTERIOR_CERRADO` (detail = `YYYY-MM` del más reciente). El trigger lo haría igual; la RPC lo valida antes para dar el detalle.
7. Guarda en variables la justificación anterior y `cerrado_en`.
8. **Marcar abierto:** `update periodos set estado = 'abierto', cerrado_en = null, cerrado_por = null, justificacion = btrim(p_motivo) where mes = v_mes;`
9. **Vaciar `_cierre`** (con el mes ya abierto, el trigger lo permite; D12):
   - `update tickets set horas_cobrar_cierre = null, tarifa_cierre = null, costo_hora_cierre = null where mes = v_mes and horas_cobrar_cierre is not null;` → `tickets_liberados`.
   - `update egresos set naturaleza_cierre = null, grupo_cierre = null where mes = v_mes and naturaleza_cierre is not null;` → `egresos_liberados`.
10. **Bitácora:** `detalle = btrim(p_motivo)` (como el prototipo); `datos = {mes, motivo, justificacion_anterior, cerrado_en_anterior, tickets_liberados, egresos_liberados}`.

### 4. Permisos

- `revoke all on function public.cerrar_mes(text, text), public.reabrir_mes(text, text) from public, anon; grant execute … to authenticated`.
- `revoke all on function interno.nombre_mes(date), interno.leer_mes(text) from public, anon, authenticated`.
- Las 3 vistas: `revoke all … from anon, authenticated; grant select … to authenticated`.
- `periodos` sigue **sin** `insert/update/delete` para `authenticated`.

### 5. Pregunta 2, opción B (solo si Gianmarco la elige)

`create or replace view public.v_bolsas_mes` con **las mismas columnas en el mismo orden**: `tarifa` deja de leer el contrato y los parámetros en vivo y pasa a `max(t.tarifa)` de los tickets del contrato y mes en `v_tickets` (que ya usa `tarifa_cierre` en meses cerrados). En meses abiertos el valor es idéntico al actual (`coalesce(tarifa_extra, parametros.tarifa)`), así que `humo_horas.sql` no cambia. `incluidas` sigue en vivo (documentado). El rollback restaura la vista de la 005.

### 6. Rollback `supabase/rollback/20261206170000_cierre.down.sql`

En `begin … commit`:
- `drop view if exists public.v_estado_cierre, public.v_resultado_mes, public.v_periodos;` (en ese orden).
- `drop function if exists public.cerrar_mes(text, text), public.reabrir_mes(text, text), interno.leer_mes(text), interno.nombre_mes(date);`
- Con la opción B de la pregunta 2: `create or replace view public.v_bolsas_mes` con el cuerpo exacto de la 005 y sus `grant`.
- **No destructivo:** conserva `periodos`, los `_cierre` y la bitácora. Advertencia en la cabecera: tras el rollback, los meses cerrados por la app siguen cerrados y solo se reabren por SQL con la service role.
- Se prueba que la 006 se reaplica limpia sobre la base revertida.

### 7. Documentación

- `documentacion/03-modelo-datos.md`:
  - Cabecera: entregable 006 y conteo de `humo_cierre.sql`.
  - Sección "Migración 006 · Cierre (EP-07)": SQL, reversible, destructiva, dependencias, GATE 1 sin desviación (o la opción elegida).
  - Tabla de RPC: `cerrar_mes` y `reabrir_mes` **Implementadas (006)**, con firma, orden de validación y errores.
  - Vistas de la 006 (y cambio en la línea 150: `v_estado_cierre` ya existe, sin parámetro).
  - Hallazgos: H-C1 resuelto con `v_periodos`; H-C2 (bloqueo de tablas); H-H1 según la pregunta 2; "D6 depende de EP-07" (hallazgo abierto 3) **resuelto**.
  - Pruebas: `humo_cierre.sql` y la indicación de correr los cinco humos anteriores sobre una base con la 006.
- `documentacion/02-arquitectura.md`: línea 187, `v_estado_cierre(ym)` → `v_periodos`, `v_resultado_mes`, `v_estado_cierre` (vistas sin parámetro).

### Códigos de error nuevos y su traducción (`src/dominio/errores.ts`)

| Código | Mensaje (sin `details`) | Enriquecido con `details` |
|---|---|---|
| `MES_INVALIDO` | El mes no es válido. | — |
| `MES_FUTURO` | No se puede cerrar un mes futuro. | — |
| `MES_EN_CURSO` (si pregunta 1 = A) | El mes sigue en curso: se cierra cuando termine. | `'{Mes} sigue en curso: se cierra cuando termine.'` (detail `YYYY-MM`) |
| `MES_YA_CERRADO` | El mes ya está cerrado. Recarga la lista. | `'{Mes} ya está cerrado.'` |
| `MES_NO_CERRADO` | El mes no está cerrado. Recarga la lista. | `'{Mes} no está cerrado.'` |
| `MES_CON_BLOQUEOS` | No se puede cerrar: hay bloqueos. | `'No se puede cerrar: hay {N} bloqueos.'` (texto de HU-07.2 Esc. 4) |
| `JUSTIFICACION_CORTA` | La justificación de las observaciones debe tener al menos 10 caracteres. | `'Faltan {N} caracteres en la justificación.'` |
| `MOTIVO_REAPERTURA_CORTO` | El motivo debe tener al menos 10 caracteres. | — |

**Cambio de texto existente (deliberado):** `MES_POSTERIOR_CERRADO` pasa de `'Hay un mes posterior cerrado: reábrelo primero.'` a **`'Hay meses posteriores cerrados: reabre primero el más reciente.'`** (texto exacto de HU-07.3 Esc. 2). Hay que actualizar la expectativa en `errores.spec.ts` si existe; es el único spec previo que cambia.

Se reutilizan: `SIN_PERMISO`, `MES_CERRADO` (ya da `'{Mes} está cerrado: …'`) y `MES_ANTERIOR_ABIERTO` (`'Hay un mes anterior abierto: ciérralo primero.'`, igual a HU-07.2 Esc. 5).

---

## Contrato front ↔ BD (para que B, C y D avancen en paralelo)

```ts
// servicios/cierre.ts
interface FilaMesCierre {
  mes: string                    // 'YYYY-MM-01'
  estado: 'abierto' | 'cerrado'
  en_curso: boolean
  cerrado_en: string | null
  cerrado_el: string | null      // 'YYYY-MM-DD' en America/New_York
  cerrado_por_nombre: string | null
  justificacion: string | null
  nota: string | null            // 'Sin observaciones' | justificación | 'Reabierto: …' | null
  ingresos: number
  utilidad_operativa: number
  borradores_n: number; borradores_monto: number
  pendientes_n: number; pendientes_monto: number
  anterior_abierto: boolean
  primer_abierto: string | null  // 'YYYY-MM-01'
  directos_sin_vinculo_n: number; directos_sin_vinculo_monto: number
  horas_demanda_n: number; horas_demanda_monto: number
  excedentes_n: number; excedentes_monto: number
  bloqueos: number | null        // null si cerrado
  observaciones: number | null   // null si cerrado
  posterior_cerrado: boolean
}
listarMesesCierre(): Promise<FilaMesCierre[]>              // v_estado_cierre, order mes desc
cerrarMes(ym: string, justificacion: string): Promise<void> // rpc cerrar_mes { p_mes: 'YYYY-MM', p_justificacion }
reabrirMes(ym: string, motivo: string): Promise<void>       // rpc reabrir_mes { p_mes, p_motivo }

// servicios/periodos.ts (cambio compatible)
listarPeriodos(): Promise<PeriodoMes[]>  // ahora from('v_periodos').select('mes, estado').order('mes')
```

---

## Archivos a crear/modificar

### Chunk A — Base de datos y documentación (independiente del front)
- `supabase/migrations/20261206170000_cierre.sql` — **crear** — secciones 1 a 4 (y la 5 solo si la pregunta 2 = B).
- `supabase/rollback/20261206170000_cierre.down.sql` — **crear** — sección 6. **Nunca** en `migrations/`.
- `supabase/tests/humo_cierre.sql` — **crear** — casos del plan de pruebas, con la estructura de `humo_horas.sql`.
- `documentacion/03-modelo-datos.md` y `documentacion/02-arquitectura.md` — **modificar** — sección 7.
- **No toca** los humos existentes. Si alguno falla con la 006, se corrige la 006.

### Chunk B — Dominio puro (TS sin Vue ni Supabase)

**`src/dominio/cierre.ts`** — **crear**:
- Tipos estructurales mínimos (`MesCierre`, el subconjunto de `FilaMesCierre` que usa el dominio) e `ItemCierre { clave, texto, tipo: 'Bloqueo' | 'Observación', etiqueta: 'Bloqueo' | 'Observación' | 'Al día', conteo, monto: number | null, claseFila: 'rerr' | 'rwarn' | '' }`.
- Constantes con los textos del prototipo:
  - `SUBTITULO_CIERRE = 'Un mes cerrado no admite registros, cambios, anulaciones ni reversiones. Para cerrar no puede haber borradores ni egresos por aprobar; las observaciones se cierran con una justificación.'`
  - `TEXTO_INMUTABLE = 'Un mes cerrado no admite registros, cambios, anulaciones ni reversiones.'`
  - `AYUDA_BLOQUEOS = 'Resuelve los borradores, los egresos por aprobar y los meses anteriores abiertos.'`
  - `AYUDA_REAPERTURA = 'Mínimo 10 caracteres. Queda en la bitácora.'`
  - `MINIMO_TEXTO_CIERRE = 10`.
- `ymDe(mes)` → `'2026-10'`; `etiquetaMes(mes)` → `'Oct 2026'` (reutiliza `nombreMes`/`mesDeFecha`).
- `itemsCierre(fila)` → los 6 ítems en el orden de `mstat`: `'Facturas en borrador'` (Bloqueo), `'Egresos pendientes de aprobación'` (Bloqueo), `'Hay un mes anterior abierto: ciérralo primero'` (Bloqueo, conteo 1/0, monto `null`), `'Costos directos sin vínculo'`, `'Horas a demanda sin facturar'`, `'Contratos con horas excedentes sin facturar'` (Observación). `etiqueta = conteo > 0 ? tipo : 'Al día'`; `claseFila` `rerr`/`rwarn` solo con conteo.
- `destinoItem(clave, fila)` → objeto plano de ruta (sin importar tipos de `vue-router`):
  - borradores → `{ name: 'facturacion', query: { chip: 'Borrador', anio: 'Todos' } }`;
  - pendientes → `{ name: 'egresos', query: { chip: 'Por aprobar' } }` (HU-07.1 Esc. 3);
  - mes anterior → `{ name: 'cierre-mes', params: { ym: ymDe(fila.primer_abierto) } }`;
  - directos sin vínculo → `{ name: 'egresos', query: { chip: 'Directos sin vínculo en meses abiertos' } }`;
  - horas a demanda y excedentes → `{ name: 'horas' }`.
- `celdaConteo(valor)` → `'—'` si `null` (mes cerrado), si no el número como texto; `claseConteo` → `'neg'` (bloqueos > 0) o `'warnt'` (observaciones > 0).
- `subtituloMeses(filas)` → `'3 meses abiertos: Oct 2026, Nov 2026, Dic 2026'` (cronológico; con 1 → `'1 mes abierto: Dic 2026'`; con 0 → `'Todos los meses están cerrados'`).
- `largoTexto(s)` → `Array.from(s.trim()).length` (cuenta caracteres como `char_length` de Postgres).
- `estadoCierre(fila, justificacion, { enCursoBloquea })` → `{ bloqueos, observaciones, exigeJustificacion, etiquetaJustificacion ('Justificación de observaciones' + ' (mínimo 10 caracteres)' si se exige), faltan, mensajeFaltan ('Faltan N caracteres' si se exige y faltan; también con el campo vacío), campoConError (solo si hay texto y faltan), alertaBloqueos ('No se puede cerrar: hay N bloqueos.' o null), alertaEnCurso (pregunta 1), puedeCerrar }`.
- `estadoReapertura(fila, motivo)` → `{ alertaPosterior: 'Hay meses posteriores cerrados: reabre primero el más reciente.' | null, puedeReabrir: largo ≥ 10 && !posterior_cerrado }`.
- `alertaCerrado(fila)` → `'{Mes} está cerrado desde {cerrado_el}.'` (segunda línea: `nota`).
- `kpisMes(fila)` → `[{ etiqueta: 'ingresos', valor }, { etiqueta: 'utilidad operativa', valor, nota: 'margen X%' }, { etiqueta: 'bloqueos', valor, nota: 'impiden cerrar' | 'ninguno' }, { etiqueta: 'observaciones', valor, nota: 'requieren justificación' | 'ninguna' }]`; en un mes cerrado solo las dos primeras (sin nota de margen, como `dr_mes`).
- `pildorasMes(fila)` → `['Cerrado']` o `['Abierto', 'Bloqueo' | 'Sin bloqueos']`.
- `avisoCierre(fila)` → `'Oct 2026 cerrado.'`; `avisoReapertura(fila)` → `'Sep 2026 reabierto.'`.

**Otros archivos del chunk B:**
- `src/dominio/errores.ts` — **modificar** — códigos de la tabla, enriquecimientos y el texto de `MES_POSTERIOR_CERRADO`.
- Pruebas: `src/dominio/__tests__/cierre.spec.ts` — **crear**; `src/dominio/__tests__/errores.spec.ts` — **modificar** (casos nuevos; actualizar solo la expectativa de `MES_POSTERIOR_CERRADO`).

### Chunk C — Servicios y stores
- `src/servicios/cierre.ts` — **crear** — el contrato de arriba.
- `src/servicios/periodos.ts` — **modificar** — `from('v_periodos')` (resuelve H-C1 también en el mensaje de factura `'… debe caer en un mes abierto (Oct 2026, Nov 2026, Dic 2026)'`).
- `src/stores/cierre.ts` — **crear** — `useCierreStore`:
  - Estado: `filas`, `estado`, `error`. Computados: `abiertos`, `porYm` (mapa `'YYYY-MM'` → fila).
  - `cargar(forzar)`.
  - `cerrar(ym, justificacion)` y `reabrir(ym, motivo)`: RPC → `cargar(true)` + `usePeriodosStore().cargar(true)` + recarga de `useFacturacionStore`, `useEgresosStore` y `useHorasStore` **solo si ya estaban en `'lista'`** (cambia `mes_cerrado` y los valores congelados). Los stores se piden dentro de la función. Los errores los muestra quien llama.
- Pruebas: `src/servicios/__tests__/cierre.spec.ts` y `src/stores/__tests__/cierre.spec.ts` — **crear**; `src/stores/__tests__/periodos.spec.ts` (y el de servicio, si existe) — **modificar** solo el nombre de la tabla falsa (`v_periodos`).
- `src/__tests__/apoyo/supabaseFalso.ts` — **sin cambios esperados**. Si hiciera falta, cambio compatible; es el único archivo compartido con riesgo.

### Chunk D2 — Componentes compartidos y Facturación (independiente de B y C)
- `src/components/datos/TablaDatos.vue` — **modificar (compatible)** — prop opcional `claseFila?: (fila: T) => string` que se suma a la clase del `<tr>` (`click` sigue igual). Sin la prop, el HTML queda idéntico.
- `src/components/datos/EtiquetaEstado.vue` — **modificar** — `'Al día'` verde; `'Abierto'` y `'Observación'` amarillos; `'Bloqueo'` rojo (mapa `pcls` del prototipo). `'Cerrado'` y `'Sin bloqueos'` quedan neutrales.
- `src/views/facturacion/FacturacionView.vue` — **modificar** — en `onMounted`, aplicar `?chip=` (si está en `CHIPS_FACTURA`) y `?anio=` (`'Todos'` o un año de 4 dígitos), como ya hace `EgresosView`.
- Pruebas: `src/components/datos/__tests__/TablaDatos.spec.ts` (caso nuevo de `claseFila`), `src/views/__tests__/FacturacionView.spec.ts` o el spec de facturación existente (caso nuevo de `?chip=Borrador&anio=Todos`).

### Chunk D1 — Vistas del cierre (depende de B, C y D2)
- `src/router/rutas.ts` — **modificar** — hija de `cierre`: `path: ':ym'`, `name: 'cierre-mes'`, `CierreMesPanel.vue`, `props: true`, `meta: { titulo: 'Mes', seccion: 'Control', panel: true }`. **Sin `meta.roles`**: todos ven el resumen (HU-07.3 Esc. 4); las acciones se ocultan con `puede`.
- `src/views/cierre/CierreView.vue` — **reescribir**:
  - `EncabezadoPantalla` kicker "Control", título "Cierre de periodo", subtítulo `SUBTITULO_CIERRE`.
  - Sección "Meses" con `subtituloMeses(filas)`; `TablaDatos` sin paginar (`tamanoPagina: 0`), orden mes descendente, `claseFila = abierto ? 'hl' : ''`. Columnas: Mes (enlace, `etiquetaMes`, orden por `mes`), Estado (`EtiquetaEstado` Abierto/Cerrado), Bloqueos (`celdaConteo`, clase `neg`), Observaciones (`celdaConteo`, clase `warnt`), Ingresos, Utilidad operativa (`formatoMoneda`), Nota.
  - Clic en una fila → `cierre-mes`. Error de carga en `itu-note--error`. `<RouterView />`. Al montar: `store.cargar(true)`.
- `src/views/cierre/CierreMesPanel.vue` — **crear** — `PanelLateral` (kicker "Cierre de periodo", título `etiquetaMes`), píldoras arriba del cuerpo como en `FacturaDetallePanel`:
  - **Mes abierto:** `TarjetasKpi` con `kpisMes`; sección "Lista de cierre" con `TablaDatos` (`sinOrden`, `filasAbribles: false`, `claseFila` del ítem): Ítem, Tipo (`EtiquetaEstado`), Conteo, Monto (`'—'` si `null`), y en la última columna el enlace `'ir a resolver'` (`RouterLink` a `destinoItem`) solo si conteo > 0. Sección `'Cerrar {Mes}'` **solo con `puede('mes.cerrar')`**: alerta de bloqueos con `AYUDA_BLOQUEOS`, `Campo` de texto largo con `etiquetaJustificacion` y `mensajeFaltan`, botón primario `'Cerrar {Mes}'` deshabilitado si `!puedeCerrar` y el texto `TEXTO_INMUTABLE`. Al cerrar: `store.cerrar`, aviso `avisoCierre`, vuelve a `cierre`; error del servidor con `traducirError` en una nota de error.
  - **Mes cerrado:** nota de éxito `alertaCerrado` con la `nota`; `TarjetasKpi` (ingresos y utilidad operativa). Sección "Reabrir mes" **solo con `puede('mes.reabrir')`** (HU-07.3 Esc. 4): alerta `alertaPosterior`, `Campo` "Motivo (obligatorio)", botón de peligro "Reabrir mes" deshabilitado si `!puedeReabrir`, texto `AYUDA_REAPERTURA`. Al reabrir: `store.reabrir`, aviso `avisoReapertura`, vuelve a `cierre`.
  - `ym` inválido o fuera de la lista → nota `'No se encontró el mes {ym}.'` sin acciones.
  - Al montar: `store.cargar()` (si se entra directo por URL).
- `src/__tests__/apoyo/montarCierre.ts` — **crear** — filas de `v_estado_cierre` tomadas de las HU: Ago y Sep 2026 cerrados (Sep con `nota 'Migración QuickBooks'`, `cerrado_el '2026-10-31'`); Oct abierto sin bloqueos ni observaciones; Nov abierto con 1 borrador, 3 egresos por aprobar, mes anterior abierto y 4 observaciones; Dic abierto en curso. `fecha_hoy = 2026-12-05`. Respuestas de las RPC `cerrar_mes` y `reabrir_mes` (OK y con error). `abrirCierre(ruta, roles)` y `desmontar()`.
- Pruebas de vista — **crear**: `src/views/__tests__/CierreView.spec.ts`, `CierreMesPanel.spec.ts`, `CierreFlujos.spec.ts`.

### Paralelización
- **A** es totalmente independiente: SQL y documentación.
- **B**, **C** y **D2** van **en paralelo**: no comparten archivos. C importa de B solo `traducirError` y tipos; si B no terminó, C usa los tipos del contrato de arriba.
- **D1** va **después** de B, C y D2.
- **Archivos compartidos y su único dueño:**
  - B: `errores.ts`.
  - C: `servicios/periodos.ts`, sus specs y `supabaseFalso.ts`.
  - D2: `TablaDatos.vue`, `EtiquetaEstado.vue` y `FacturacionView.vue`.
  - D1: `rutas.ts`.

---

## Plan de pruebas

### Camino feliz
- **CP-07.2.1:** el responsable de cierre abre Oct 2026 (sin bloqueos ni observaciones) y pulsa "Cerrar Oct 2026". Se llama a `cerrar_mes('2026-10', '')`; aviso `'Oct 2026 cerrado.'`; la lista muestra Oct "Cerrado" con nota "Sin observaciones", "—" en bloqueos y observaciones y sin resaltado; bitácora "Cerrar mes".
- **CP-07.2.2:** mes con 4 observaciones; justificación `'Costos de Pax8 sin factura aún, se vinculan en Dic'` → cerrado con esa nota.
- **CP-07.3.1:** Sep cerrado (el más reciente) y Oct abierto; motivo de 10 o más caracteres → "Abierto" con nota `'Reabierto: …'`; bitácora "Reabrir mes".

### Bordes y errores (además de los CP)
- Justificación de exactamente 10 caracteres → habilitado; 9 → `'Faltan 1 caracteres'`; 10 espacios → `'Faltan 10 caracteres'` (se recorta).
- Sin observaciones, la justificación no se exige ni se guarda (nota "Sin observaciones").
- Mes en curso (Dic): según la pregunta 1, botón deshabilitado con la alerta, y `MES_EN_CURSO` en la BD.
- Cerrar un mes que otro usuario ya cerró (carrera) → `MES_YA_CERRADO` traducido en el panel; la lista se recarga.
- Cerrar cuando apareció un borrador después de abrir el panel → `MES_CON_BLOQUEOS` (`'No se puede cerrar: hay 1 bloqueos.'`).
- `/cierre/2026-13` o `/cierre/2019-01` → `'No se encontró el mes …'`.
- Analista, aprobador, gerencia, maestros y admin ven la lista y el resumen del mes, pero **no** las secciones "Cerrar …" ni "Reabrir mes".
- Error de red al cargar → "No se pudo conectar con el servidor…".
- Tras cerrar, si Facturación ya estaba cargada, se recarga (el formulario de factura muestra el mes cerrado sin recargar la página).

### Criterios de aceptación → casos de prueba

**Unitarias de dominio (`cierre.spec.ts`)**

| CP / Esc. | Afirmación |
|---|---|
| CP-07.1.1 | `subtituloMeses` con Oct, Nov y Dic abiertos → `'3 meses abiertos: Oct 2026, Nov 2026, Dic 2026'`; `celdaConteo(null)` → `'—'` |
| CP-07.1.2 | `itemsCierre` de Nov → 6 ítems en el orden de `mstat`; borradores 1 (Bloqueo, `rerr`), pendientes 3, mes anterior 1 con monto `null`, observaciones con `rwarn`; un ítem con conteo 0 → `'Al día'` sin clase |
| CP-07.1.3 | `destinoItem` de cada clave → la ruta y el query de la tabla (pendientes → `egresos` con `chip: 'Por aprobar'`; mes anterior → `cierre-mes` con el `primer_abierto`) |
| CP-07.2.1 | `estadoCierre(Oct, '')` → `puedeCerrar` verdadero, `exigeJustificacion` falso, etiqueta sin "(mínimo…)" |
| CP-07.2.2 | `estadoCierre(mes con 4 obs., 'Costos de Pax8…')` → `puedeCerrar` verdadero |
| CP-07.2.3 | `estadoCierre(mes con obs., 'ok')` → `puedeCerrar` falso y `mensajeFaltan = 'Faltan 8 caracteres'`; con `''` → `'Faltan 10 caracteres'` y `campoConError` falso |
| CP-07.2.4 | Mes con un borrador → `alertaBloqueos = 'No se puede cerrar: hay 1 bloqueos.'`, `puedeCerrar` falso aunque haya justificación |
| CP-07.2.5 | Nov con Oct abierto → el ítem `'Hay un mes anterior abierto: ciérralo primero'` con conteo 1 y `puedeCerrar` falso |
| CP-07.3.2 | `estadoReapertura(Ago con posterior_cerrado, motivo válido)` → `alertaPosterior` con el texto de la HU y `puedeReabrir` falso |
| CP-07.3.3 | `estadoReapertura(Sep, 'error')` → `puedeReabrir` falso |
| Otros | `kpisMes` (notas "impiden cerrar"/"ninguno", margen), `alertaCerrado` (`'Sep 2026 está cerrado desde 2026-10-31.'`), `pildorasMes`, `avisoCierre`, `largoTexto` con tildes |

**`errores.spec.ts`:** cada código nuevo traduce a su mensaje; enriquecimientos de `MES_CON_BLOQUEOS` (`'2'` → `'No se puede cerrar: hay 2 bloqueos.'`), `MES_EN_CURSO`, `MES_YA_CERRADO` y `MES_NO_CERRADO` con `YYYY-MM`; el texto nuevo de `MES_POSTERIOR_CERRADO`; `MES_CERRADO` con detail `facturas: el mes 2026-10 está cerrado.` → `'Oct 2026 está cerrado: …'` (HU-07.2 Esc. 6).

**Servicios y stores:**
- `listarMesesCierre` lee `v_estado_cierre` ordenado por mes descendente; `cerrarMes('2026-10', 'x')` envía `{ p_mes: '2026-10', p_justificacion: 'x' }`; `reabrirMes` envía `{ p_mes, p_motivo }`.
- `listarPeriodos` lee `v_periodos`.
- `cierre.cerrar` y `reabrir` recargan el cierre y los periodos, y facturación, egresos y horas solo si estaban en `'lista'`; un error de la RPC se propaga y no recarga.

**Permisos por rol (vistas):**

| Rol | Lista y resumen del mes | Sección "Cerrar …" | Sección "Reabrir mes" |
|---|---|---|---|
| cierre | ✅ | ✅ | ✅ |
| analista, aprobador, gerencia, maestros, admin | ✅ | ❌ | ❌ (CP-07.3.4) |

**Vistas:**
- `CierreView.spec.ts`: CP-07.1.1 (filas en orden descendente, abiertas con `hl`, cerradas con "—", subtítulo); clic en un mes abre el panel; error de carga.
- `CierreMesPanel.spec.ts`: CP-07.1.2 (KPI y lista con conteos y montos), CP-07.1.3 ("ir a resolver" de pendientes navega a `/egresos?chip=Por aprobar`), CP-07.2.1 (RPC con `p_mes`, aviso, vuelve a `cierre`), CP-07.2.3 (botón deshabilitado y "Faltan 8 caracteres"), CP-07.2.4 (alerta y botón deshabilitado), CP-07.2.5 (ítem del mes anterior), CP-07.3.1, CP-07.3.2, CP-07.3.3, CP-07.3.4 (analista sin "Reabrir mes"), error del servidor visible (`MES_CON_BLOQUEOS`), mes inexistente.
- `CierreFlujos.spec.ts`: "ir a resolver" de borradores → Facturación con el chip "Borrador" y año "Todos" ya aplicados; de pendientes → Egresos con "Por aprobar" aplicado (HU-07.1 Esc. 3, CP-07.1.3); cerrar Oct → la lista lo muestra cerrado; reabrir → vuelve a abierto con la nota.
- **CP-07.2.6 y CP-07.2.7 (inmutabilidad):** se cubren en el humo SQL (todas las RPC) y con un caso de vista: con Oct cerrado en `periodos`, el formulario de factura muestra el error de mes cerrado y la RPC rechazada muestra `'Oct 2026 está cerrado: …'`. La parte "revertir lote" queda diferida a EP-04.

**Humo SQL (`supabase/tests/humo_cierre.sql`)**

Meses **relativos al mes en curso** con `pg_temp.mes(k)` = `date_trunc('month', pg_temp.hoy()) - k meses`: M0 (en curso), M1, M2, M3, M4. Así el humo no depende de la fecha en que se corre.

Semilla con `sifi.migracion = on`:
- **Usuarios:** admin `:A`, analista `:B`, aprobador `:P`, cierre `:K`, gerencia `:G`, cierre inactivo `:I`.
- **Parámetros:** fracción 0.25, mínimo 0.5, tarifa 65, umbral 1000.
- **Maestros:** cliente 1 y 2; CTR-001 del cliente 1 con bolsa 10 h y extra $70; PRY-1001 en curso; servicio `MI:HD:LA`; técnico T01 planilla $34.70; subcategorías directa (Licencias), general (Renta) y no operativa (Intereses).
- **M4 y M3 cerrados** (como la migración, `justificacion = 'Migración QuickBooks'`); un ticket de M3 con `_cierre` cargados. **M2, M1 y M0 sin fila** en `periodos`.
- **M2 (limpio):** factura 2001 emitida por $1,000 (cliente 1); egreso directo aprobado de $200 vinculado a 2001-1; general aprobado $300; no operativo aprobado $50; ticket de PRY-1001 de 2 h con T01 (costo $69.40).
- **M1 (con bloqueos y 4 observaciones):** factura 2010 en borrador ($150); egreso pendiente de $1,500; 2 egresos directos aprobados sin vínculo; 1 ticket a demanda sin facturar; tickets de CTR-001 por 13.5 h (excedente 3.5 h × $70 = $245).
- **M0:** un ticket y una factura emitida.

| # | Caso | Espera |
|---|---|---|
| 1 | `v_periodos` | 5 filas de M4 a M0; M4 y M3 `cerrado` con nota `'Migración QuickBooks'`; M2, M1 y M0 `abierto` sin fila en `periodos`; `en_curso` solo en M0 |
| 2 | `v_periodos` como `:I` (inactivo) y como `anon` | 0 filas / sin permiso |
| 3 | `v_resultado_mes` de M2 | ingresos 1000, directos 200, mano de obra 69.40, generales 300, no operativo 50, UB 730.60, GN 230.60, **UO 500.00**, resultado 450.00 |
| 4 | `v_estado_cierre` de M2 | bloqueos 0 (M3 está cerrado), observaciones 0 |
| 5 | `v_estado_cierre` de M1 | borradores 1/$150, pendientes 1/$1,500, `anterior_abierto` (M2), bloqueos 3; directos sin vínculo 2, horas a demanda 1, excedentes 1/$245, **observaciones 4**; `primer_abierto` = M2 |
| 6 | **CP-07.1.2:** conteos de M1 contra `v_facturas_listado` (borradores del mes) y `v_egresos_listado` (pendientes y directos sin vínculo del mes) | Coinciden |
| 7 | `v_estado_cierre` de M3 | `bloqueos` y `observaciones` nulos; `posterior_cerrado` falso; M4 con `posterior_cerrado` verdadero |
| 8 | `:B`, `:G` e `:I` llaman a `cerrar_mes` y `reabrir_mes` | `SIN_PERMISO` ×6 |
| 9 | `cerrar_mes('2026-13')` / `('oct')` / `('')` / un mes anterior a M4 | `MES_INVALIDO` ×4 |
| 10 | `cerrar_mes(M0 + 1)` / `cerrar_mes(M0)` | `MES_FUTURO` / `MES_EN_CURSO` (detail `YYYY-MM`; si la pregunta 1 = B, el segundo pasa a probarse al final) |
| 11 | `cerrar_mes(M3)` | `MES_YA_CERRADO` |
| 12 | **CP-07.2.5:** `cerrar_mes(M1)` con M2 abierto (M2 **sin fila**) | `MES_ANTERIOR_ABIERTO` (detail = M2). Prueba H-C1: el trigger solo no lo habría detectado |
| 13 | **CP-07.2.1:** `:K` cierra M2 sin justificación | OK; fila `cerrado`, `cerrado_por = :K`, `cerrado_en` no nulo, `justificacion` nula; `v_periodos.nota = 'Sin observaciones'` |
| 14 | Bitácora del caso 13 | `accion = 'Cerrar mes'`, `entidad = 'periodos'`, `registro` = nombre de M2 (`'Oct 2026'` si M2 es oct), `detalle = 'Sin observaciones'`, `datos.utilidad_operativa = 500`, `datos.tickets_congelados = 1` |
| 15 | Congelamiento de M2 | Los tickets de M2 tienen los 3 `_cierre` iguales a los valores vivos de antes; los egresos de M2, `naturaleza_cierre`/`grupo_cierre` de su subcategoría; los tickets y egresos de M1, nulos |
| 16 | **D7:** cambiar `parametros.tarifa` a 80 y `fraccion` a 0.5 | `v_tickets` de M2 sin cambios; los de M1 sí cambian |
| 17 | **D6:** reclasificar "Renta" de general a directo | `v_egresos` de M2 sigue general; `v_resultado_mes` de M2 sigue con UO 500.00. (Resuelve el hallazgo "D6 depende de EP-07") |
| 18 | **CP-07.2.4:** `cerrar_mes(M1, justificación válida)` | `MES_CON_BLOQUEOS` (detail `'2'`) |
| 19 | Resolver: `:B` elimina el borrador 2010 y `:P` aprueba el egreso pendiente | `v_estado_cierre` de M1: bloqueos 0, observaciones 4 |
| 20 | **CP-07.2.3:** `cerrar_mes(M1, 'ok')` / `('   corta   ')` / `(null)` | `JUSTIFICACION_CORTA` ×3 (detail `'8'` en el primero) |
| 21 | Atomicidad del caso 20 | M1 sin fila en `periodos`, sus tickets y egresos con `_cierre` nulos, sin bitácora "Cerrar mes" de M1 |
| 22 | **CP-07.2.2:** `cerrar_mes(M1, 'Costos de Pax8 sin factura aún, se vinculan en Dic')` | OK; `justificacion` guardada; `v_periodos.nota` = la justificación; bitácora `detalle = 'Justificación: Costos de Pax8…'` y `datos.observaciones.directos_sin_vinculo.n = 2` |
| 23 | **CP-07.2.6 y 2.7 (inmutabilidad), con M1 cerrado:** `emitir_factura` y `guardar_borrador` con fecha de M1; `registrar_egreso` de M1; `registrar_horas` de M1; `anular_factura` de una emitida de M1; `eliminar_borrador` de un borrador de M1 insertado antes como migración; `update` directo del estado de un egreso de M1; `delete` directo de una factura de carga de M1 (lo que hará `revertir_lote`) | `MES_CERRADO` en todos, con detail `…: el mes YYYY-MM está cerrado.` |
| 24 | **D11 con M1 cerrado:** `vincular_egreso` de un directo sin vínculo de M1 a la factura de M0 | OK; monto, estado y `_cierre` sin cambios; `v_resultado_mes` de M1 con la misma UO |
| 25 | **D10 y D15 con M1 cerrado:** emitir en M0 una factura con el ticket a demanda de M1, y otra con el excedente de CTR-001 de M1 | OK ×2; los `_cierre` del ticket no cambian |
| 26 | **CP-07.3.3:** `reabrir_mes(M1, 'error')` | `MOTIVO_REAPERTURA_CORTO` |
| 27 | `reabrir_mes(M0, motivo válido)` | `MES_NO_CERRADO` |
| 28 | **CP-07.3.2:** `reabrir_mes(M2, motivo válido)` con M1 cerrado | `MES_POSTERIOR_CERRADO` (detail = M1) |
| 29 | **CP-07.3.1:** `:K` reabre M1 con `'Corrección de egreso mal clasificado'` | OK; `estado = 'abierto'`, `cerrado_en` y `cerrado_por` nulos; `v_periodos.nota = 'Reabierto: Corrección de egreso mal clasificado'`; bitácora `'Reabrir mes'` con el motivo y `datos.justificacion_anterior` |
| 30 | **D12:** después del caso 29 | Los `_cierre` de M1 quedan nulos y `v_tickets` de M1 usa la tarifa 80 del caso 16; los de M2 siguen congelados |
| 31 | Volver a cerrar M1 | OK; congela con los parámetros vigentes (tarifa 80) |
| 32 | Reabrir en cadena M1, M2 y M3 (migrado) | OK; los `_cierre` cargados por la migración en M3 se vacían (D12) |
| 33 | Permisos | `anon` no ejecuta las RPC ni lee las 3 vistas; `authenticated` sigue sin `insert/update/delete` en `periodos`; no ejecuta `interno.nombre_mes` ni `interno.leer_mes` |
| 34 | `search_path` | Las 4 funciones nuevas tienen `proconfig` con `search_path=""` |
| 35 | Bloqueo de tablas | El cuerpo de `cerrar_mes` contiene los `lock table` (consulta a `pg_get_functiondef`); la concurrencia real se prueba a mano en staging con dos sesiones (H-C2) |
| 36 | Rollback (aparte) | El `.down.sql` quita vistas y funciones; `periodos`, `_cierre` y bitácora conservan sus filas; la 006 se reaplica sin errores |

**Regresión obligatoria:** `humo_esquema_inicial.sql` (32), `humo_maestros.sql` (51), `humo_facturacion.sql` (126), `humo_egresos.sql` (151) y `humo_horas.sql` (141), cada uno en una base limpia con stub + 001…006. Todos ✅. Y la suite de Vitest completa sin cambios en sus expectativas, salvo `MES_POSTERIOR_CERRADO` y el nombre de la tabla de `listarPeriodos`.

---

## Riesgos, hallazgos y preguntas abiertas

### Preguntas para Gianmarco (decisiones de negocio no resueltas en la documentación)

1. **¿Se puede cerrar el mes en curso?** El prototipo permite cerrar Dic 2026 el 5 de diciembre, y con eso ya no se podría registrar nada del resto del mes sin reabrirlo. Ninguna HU lo dice.
   - **(A) Recomendada:** no se puede cerrar el mes en curso; se cierra desde el día 1 del mes siguiente. `MES_EN_CURSO` en la BD y una alerta en el panel: `'Dic 2026 sigue en curso: se cierra cuando termine.'`.
   - (B) Se permite, como el prototipo. Solo se bloquean los meses futuros.
2. **Bolsas de horas de meses cerrados (hallazgo H-H1 de EP-03).** `v_bolsas_mes` lee en vivo las horas incluidas y la tarifa extra del contrato, y la tarifa estándar de los parámetros. Si se cambian después de cerrar, cambia el excedente que se muestra de ese mes (no lo facturado ni el estado de resultados). D7 pide que lo cerrado quede fijo.
   - (A) Dejarlo como está y documentarlo.
   - **(B) Recomendada:** la tarifa del excedente sale de los tickets del mes, que ya se congelan al cerrar (`create or replace` de `v_bolsas_mes` con las mismas columnas). Las horas incluidas siguen en vivo. Sin cambios de esquema y sin GATE 1.
   - (C) Congelar también las horas incluidas en una tabla nueva `bolsas_cierre`. Es un cambio de modelo de datos: **dispara GATE 1**.

### Decisiones que toma el plan (avísame si no estás de acuerdo; no bloquean)
- **La lista de meses va desde el primer mes con datos hasta el mes en curso** (serie generada), aunque los meses abiertos no tengan fila en `periodos`.
- **El motivo de reapertura se guarda en `periodos.justificacion`** y la nota `'Reabierto: …'` se deriva. La justificación del cierre anterior queda en la bitácora (`datos.justificacion_anterior`).
- **Sin observaciones, la justificación no se exige ni se guarda** (nota "Sin observaciones"), como el prototipo.
- **"Costos directos sin vínculo" cuenta también los pendientes** (como `mstat`), aunque ya son un bloqueo.
- **Las secciones "Cerrar …" y "Reabrir mes" solo las ve el rol de cierre.** HU-07.3 Esc. 4 lo pide para reabrir; para cerrar se aplica lo mismo.
- **Sin diálogo de confirmación** al cerrar ni al reabrir (el prototipo no lo tiene; el botón ya exige texto o está deshabilitado).
- **La bitácora usa el nombre del mes** (`'Oct 2026'`) como registro, como el prototipo; `datos.mes` lleva `YYYY-MM`.
- **"ir a resolver" no filtra por mes**: lleva al listado con el chip (como el prototipo).
- **`'1 mes abierto'`** en singular (el prototipo dice siempre "meses").

### Hallazgos para Data/DBA (anotar en 03-modelo-datos.md)
- **H-C1 · Los meses abiertos no tienen fila en `periodos`.** El trigger `validar_periodo` solo mira filas, así que no detecta "mes anterior abierto" si ese mes no tiene fila. Además, `textoMesesAbiertos` del front muestra hoy una lista vacía en el error de factura `'… debe caer en un mes abierto ()'`. Se resuelve con `v_periodos` (serie), la validación de `cerrar_mes` contra la serie y `listarPeriodos` leyendo `v_periodos`.
- **H-C2 · Carrera entre cerrar y registrar.** Sin bloqueo, una factura en borrador o un ticket insertado mientras otra sesión cierra el mes podrían quedar en un mes cerrado (el trigger lee `periodos` antes del `commit` del cierre). `cerrar_mes` toma `share row exclusive` sobre `periodos`, `facturas`, `factura_lineas`, `egresos` y `tickets` durante la transacción. Probar a mano en staging con dos sesiones.
- **H-C3 · Reabrir un mes migrado descarta sus `_cierre` de la migración** (D12). Al volver a cerrarlo, se congelan con los parámetros vigentes, no con los de la época. Queda en la bitácora (conteos liberados). Si se quiere poder auditar los valores descartados, ver sugerencias.

### Riesgos técnicos
- **Rendimiento de `v_estado_cierre`:** agrega `v_bolsas_mes` y `v_tickets` completos (≈13,000 filas al migrar). Se esperan milisegundos; si en staging pasa de 1 s, filtrar los agregados a los meses abiertos.
- **`lock table` en `cerrar_mes`:** espera a que terminen las escrituras en curso (y las bloquea durante el cierre). Con este volumen, despreciable; mantener el orden de bloqueo (primero `periodos`, después movimientos) para evitar interbloqueos.
- **El humo depende de la fecha real** (la serie termina en el mes en curso). Mitigación: meses relativos con `pg_temp.mes(k)`.
- **`FacturacionView` con `?anio=`:** si el año del query no está en `aniosDisponibles`, se ignora.

### Sugerencias fuera de alcance (no van en este plan)
- Insignia en el menú "Cierre de periodo" con la cantidad de meses abiertos (`c.openM` del prototipo; EP-09).
- Filtrar el destino de "ir a resolver" por el mes (Facturación y Egresos por mes).
- Guardar en `datos` de la bitácora los `_cierre` descartados al reabrir (para auditar meses migrados).
- Observación nueva "excedente facturado antes de cerrar el mes con horas posteriores" (H-H2 de EP-03).
- Revocar `execute` de las funciones `interno.*` antiguas (H-F2).
