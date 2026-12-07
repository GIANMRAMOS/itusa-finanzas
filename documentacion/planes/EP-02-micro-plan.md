# Micro-plan — EP-02 · Egresos y aprobación (HU-02.1 a HU-02.5)

> Autor: dev-planner · 2026-12-06
>
> Entradas:
> - Historias: [historias/EP-02-egresos.md](../historias/EP-02-egresos.md).
> - Documentos: [00-onepage.md](../00-onepage.md) (reglas 1, 5, 6, 8 y 9; D1, D6, D7, D9, D11 y D13), [01-epicas.md](../01-epicas.md), [02-arquitectura.md](../02-arquitectura.md) y [03-modelo-datos.md](../03-modelo-datos.md).
> - Migraciones 001, 002 y 003.
> - Plan y código de EP-01 (commit 566a6a7).
> - Prototipo: `expCols` y `pg_egresos` (líneas 1254-1283), `vExp`, `dr_egreso`, `saveExp` y `dr_egresoDet` (1807-1881), los datos de ejemplo `E-S001…E-S014` (930-945) y el formulario prellenado (1692-1696).
>
> Fecha de referencia de las HU: "hoy" es 2026-12-05. Sep 2026 está cerrado; Oct, Nov y Dic 2026 están abiertos. Umbral: $1,000.

---

## Patrón arquitectónico detectado

**Monolito modular SPA (Vue 3 + Pinia + TypeScript) sobre Supabase/Postgres.** Es el mismo patrón de EP-01, sin cambios:
- Toda escritura de movimientos pasa por una RPC `security definer` con `set search_path = ''` e `interno.tiene_rol()`. La RPC revalida, escribe y llama a `interno.registrar()`, todo en una sola transacción.
- El front valida en vivo con `dominio/`, usando los textos exactos del prototipo.
- La base de datos es la autoridad (A2, A4 y A12).

| Capa | Patrón establecido (EP-01) | Cómo se aplica a EP-02 |
|---|---|---|
| `supabase/migrations/` | Una migración por épica, envuelta en `begin … commit`, con cabecera que dice si es reversible o destructiva. Helpers en `interno` revocados a `public, anon, authenticated`. Errores con `raise exception 'CODIGO' using errcode = 'P0001', detail = …`. Vistas de pantalla nuevas con `security_invoker = true`, sin tocar las vistas base | Migración 004 con 4 RPC, 3 helpers y 1 vista de pantalla (`v_egresos_listado`). **`v_egresos` no se toca**: la usan `servicios/facturas.ts` y `v_proyectos` |
| `supabase/rollback/*.down.sql` | Quita solo lo que agregó su migración y no borra datos. **Vive fuera de `migrations/`**: la CLI de Supabase aplica todo `.sql` que encuentre en `migrations/`, así que un `.down.sql` ahí se ejecutaría como migración (hallazgo ya conocido) | `supabase/rollback/20261206150000_egresos.down.sql` |
| `supabase/tests/humo_*.sql` | Semilla con `sifi.migracion = on`, tabla `resultados`, helpers `pg_temp.probar/afirmar/detalle/filas_afectadas`, usuarios por uuid y resumen "N de N ✅" | `humo_egresos.sql`, que corre sobre stub + 001 + 002 + 003 + 004 |
| `src/dominio/*.ts` | TypeScript puro. `validarX(form, ctx)` con los textos del prototipo; `filtrarX`, `situacionDetalle`, `validarMotivo`; interfaces estructurales mínimas | `dominio/egreso.ts`. Reutiliza `validarMotivo` y `textoOrigen` de `dominio/factura.ts`, `mesCerrado` de `dominio/periodos.ts` y `diasEntre`/`nombreMes` de `dominio/fechas.ts` |
| `src/dominio/errores.ts` | `CodigoNegocio` + `MENSAJES_NEGOCIO`, enriquecidos con `details` | Se agregan los códigos de egresos |
| `src/servicios/*.ts` | Funciones `async` finas sobre una vista o `rpc`, con `if (error) throw error` | `servicios/egresos.ts`. Reutiliza `listarLineas` de `servicios/facturas.ts` |
| `src/stores/` | Pinia setup-store con `filas`, `estado`, `error`, filtros, `visibles`, `cargar(forzar)`, `cargarApoyo()` y `contextoValidacion()`. Las acciones recargan y los errores los muestra quien llama | `stores/egresos.ts` (en la raíz de `stores/`, según 02-arquitectura) |
| `src/views/<modulo>/` | Listado con `EncabezadoPantalla`, `BarraFiltros`, `TablaDatos` y `<RouterView />`. Paneles como **rutas hijas** con `meta.panel`, `props: true` y `meta.roles` en las rutas de acción. Formularios con `PanelLateral` + `Campo` + `PanelValidacion`, avisos con `useAvisosStore().mostrar()` y errores con `traducirError()` | `EgresosView` real, `EgresoFormPanel` (`/egresos/nuevo`) y `EgresoDetallePanel` (`/egresos/:id`), como manda 02-arquitectura ("`nuevo`, `:id`") y como ya espera `FacturaDetallePanel` (`params: { id }`) |
| Permisos | `usePermisos().puede(...)`. La matriz HU-11.3 ya está en `dominio/permisos.ts`: `egreso.registrar` y `egreso.vincular` → `analista`; `egreso.aprobar` → `aprobador` (comentario: "incluye … los propios (D1)") | Sin cambios en la matriz ni en `roles.ts` |
| Pruebas | Vitest con `supabaseFalso`, `enrutadorFalso` con las rutas reales, `montarX.ts` e `interaccion.ts` | Nuevo `__tests__/apoyo/montarEgresos.ts` |

**Qué ya existe:**
- `views/egresos/EgresosView.vue` es un placeholder (`EnConstruccion`).
- La ruta `egresos` no tiene hijas ni `roles` (todos consultan).
- No hay `dominio/egreso.ts`, `servicios/egresos.ts` ni `stores/egresos.ts`.
- `FacturaDetallePanel.vue` ya pinta el proveedor como enlace a `{ name: 'egresos-detalle', params: { id } }` **solo si** `router.hasRoute('egresos-detalle')`.
- `FacturaDetallePanel.spec.ts` tiene la prueba "el proveedor es texto mientras no exista la ruta egresos-detalle (CP-01.4.2 diferido)", que **se invierte** en este plan.

**Lo que ya garantiza la base de datos de 001 (y no hay que repetir):**
- `check (monto <> 0)` y `check (monto > 0 or devolucion)`.
- Vínculo exclusivo: línea **o** cliente con contrato o proyecto. Una sola referencia.
- `check ((estado = 'rechazado') = motivo no vacío)` y `check (estado <> 'aprobado' or origen = 'historico' or aprobado_en is not null)`.
- FK compuestas `(contrato_id, cliente_id)` y `(proyecto_id, cliente_id)`.
- Trigger `exigir_mes_abierto` con la **excepción D11**: en un mes cerrado solo pueden cambiar `factura_linea_id`, `cliente_id`, `contrato_id` y `proyecto_id`.
- `egresos.codigo` generado como `'E-' || lpad(id, 5, '0')` (H8).
- Índices de duplicados `(normalizar(proveedor), monto, fecha)` y de pendientes.

---

## Desviación de arquitectura

- **¿Se necesita desviarse? NO.** No hay cambios de tablas, columnas, `check`, triggers ni patrones. La 004 solo **agrega** funciones y una vista. **No dispara GATE 1.**

Hay tres puntos donde el prototipo o el texto de las HU chocan con el modelo o con decisiones ya tomadas. El plan los resuelve **sin tocar el esquema**, siguiendo el documento de mayor rango. Si Gianmarco no está de acuerdo con alguno, el cambio es de texto, no de modelo:

1. **Formato del ID: `E-S###` (HU-02.1 Esc. 1 y prototipo) frente a `E-00001` (H8 en 03-modelo-datos, columna generada en 001).** Se sigue el modelo: todo egreso nuevo recibe `E-#####`. Usar `E-S###` exigiría reemplazar la columna generada y crear una secuencia aparte (eso sí sería GATE 1), sin beneficio funcional. **Ajuste de texto:** en HU-02.1 Esc. 1 y CP-02.1.1, "E-S###" pasa a "E-#####". Las pruebas del front usan códigos `E-0xxxx`.
2. **D11 frente al prototipo y a HU-02.4 Esc. 1.** El prototipo oculta "Cambiar vínculo" en un mes cerrado ("Aprobar, rechazar o cambiar el vínculo exige un mes abierto."), y HU-02.4 dice "en un mes abierto". Pero D11 (posterior, en el OnePage y en el contrato de la RPC) **permite** vincular un egreso de un mes cerrado, y el trigger de 001 ya lo admite. Se sigue D11:
   - `vincular_egreso` acepta egresos de meses cerrados.
   - El detalle muestra "Vincular a factura" o "Cambiar vínculo" también en un mes cerrado, pero nunca "Aprobar" ni "Rechazar".
   - El texto de la alerta se ajusta (ver `situacionEgreso`).
   - **Ajuste de texto:** en HU-02.4 Esc. 1, "en un mes abierto" pasa a "en un mes abierto o cerrado (D11)".
3. **D9 frente al prototipo.** El prototipo dice que los 197 egresos «NOT approved» "se migraron como aprobados". D9 dice que se migran como **Pendiente**, y la pregunta abierta 1 del OnePage sigue sin respuesta. EP-02 se construye fiel a HU-02.3 Esc. 4: un egreso histórico no se aprueba ni se rechaza. Ver la **pregunta 1**. Si Gianmarco elige la opción (b), hará falta una excepción en el trigger para `estado` en un mes cerrado: eso **sí sería estructural y dispararía GATE 1** en una migración aparte.

---

## Segregación de funciones

- **Quién registra:** rol `analista` (`registrar_egreso`; también `vincular_egreso`).
- **Quién aprueba o rechaza:** rol `aprobador` (`aprobar_egreso`, `rechazar_egreso`).
- **D1 (decidido): no hay control de segregación.** Quien registró puede aprobar su propio egreso si además tiene el rol `aprobador`. Las RPC **no comparan** `registrado_por` con `auth.uid()`; el contrato de 03-modelo-datos lo dice explícitamente. La trazabilidad queda en:
  - las columnas `registrado_por`, `aprobado_por` y `aprobado_en`;
  - la vista, que expone `registrado_por_nombre` y `aprobado_por_nombre`;
  - dos entradas de bitácora con el mismo usuario (HU-02.3 Esc. 5, CP-02.3.5).
- **Aprobación automática (bajo el umbral):** el egreso queda `aprobado` con `aprobado_en = now()` (lo exige el `check` de 001) y `aprobado_por = null`. El detalle muestra "Aprobado automáticamente (bajo el umbral)", de modo que "aprobado por" solo muestra un nombre cuando hubo una decisión humana.
- **Rechazo:** no hay columna `rechazado_por`, y **no** se reutiliza `aprobado_por` (sería engañoso). Quién rechazó queda en la bitácora ("Rechazar egreso"). El detalle muestra "Rechazado · {motivo}".
- Un usuario solo `analista` no ve "Aprobar" ni "Rechazar" (CP-02.3.6), y la RPC le devuelve `SIN_PERMISO` aunque la llame directo.

---

## Alcance frente a otras épicas

| Tema | Épica dueña | Qué entra en EP-02 | Qué NO entra |
|---|---|---|---|
| Egresos de lote `L-###` | EP-04 | Se muestran con origen `L-002`. Siguiendo el prototipo (E-S011 a E-S014, de origen L-002), **se pueden aprobar, rechazar y vincular** como los del sistema. A diferencia de las facturas de lote, el prototipo no los deja de solo lectura | Contabilizar o revertir lotes. `revertir_lote` ya choca con la FK `restrict` si hay egresos vinculados a sus líneas |
| Valores `_cierre` y bloqueos | EP-07 | **Solo lectura:** la vista usa la naturaleza y el grupo efectivos de `v_egresos` (`coalesce(_cierre, en vivo)`), y `vincular_egreso` decide si el egreso es directo con la naturaleza efectiva (D6). El chip "Directos sin vínculo en meses abiertos" y `esDirectoSinVinculoAbierto()` quedan listos para la lista de cierre | Congelar los `_cierre`, cerrar o reabrir el mes, y el bloqueo "egresos por aprobar" del cierre |
| Reportes | EP-08 | Las vistas existentes (`v_facturas`, `v_factura_lineas`, `v_proyectos`) ya cuentan solo los aprobados: un pendiente "no afecta el resultado" sin hacer nada más | Estado de resultados, CSV |
| Inicio y bitácora | EP-09 | Las RPC escriben en la bitácora. `EgresosView` acepta `?chip=Por aprobar` y `?chip=Directos sin vínculo en meses abiertos` para que las tarjetas de Inicio lleguen ya filtradas. **CP-02.5.2, segunda mitad** ("el conteo coincide con la tarjeta de Inicio"), queda **diferida**: Inicio es un placeholder. La función de dominio es la misma que usará EP-09 | Tarjetas de Inicio, pantalla de bitácora, insignia de pendientes en el menú |
| Migración histórica | EP-10 | La RPC rechaza aprobar, rechazar o vincular un egreso `origen = 'historico'` (`EGRESO_HISTORICO`), y el detalle muestra "Registro migrado de QuickBooks: solo lectura.". Los históricos pendientes (D9) **sí aparecen** en "Por aprobar (N)", sin acciones | Cargar el histórico. **Pregunta 1** |
| Facturación | EP-01 | Se activa el enlace del proveedor (CP-01.4.2). `anular_factura` sigue rechazando la anulación con egresos no rechazados, y ahora se puede **desvincular** con `vincular_egreso(modo 'ninguno')` (ver la pregunta 2) | — |
| Editar o eliminar un egreso | — | **No aplica.** Ninguna HU ni el prototipo lo piden. Un error se corrige rechazando el egreso (si está pendiente) o registrando una devolución. No se crean RPC de edición ni de borrado | — |

---

## Diseño SQL — Migración 004

Archivo: `supabase/migrations/20261206150000_egresos.sql`.
- **Reversible: SÍ.**
- **Destructiva: NO.** Solo crea funciones y una vista; no cambia tablas ni datos.
- **Dependencias:** 001, 002 y 003. Usa `interno.a_numero` e `interno.a_fecha` de la 003, y `v_egresos`, `interno.mes_cerrado`, `interno.normalizar`, `interno.registrar` e `interno.hoy` de la 001.

### 1. Helpers internos (`revoke all … from public, anon, authenticated`)

- **`interno.monto_texto(n numeric) returns text`** (inmutable): `case when n < 0 then '-' else '' end || to_char(abs(n), 'FM$999,999,990.00')`. Así una devolución sale como `-$50.00` y no como `$-50.00`. Para la bitácora.
- **`interno.texto_vinculo_egreso(p_linea bigint, p_contrato bigint, p_proyecto bigint) returns text`** (estable): devuelve `'3884-2'` (num-n de la línea), `'CTR-001'`, `'PRY-1001'` o `'sin vínculo'`. Para la bitácora "anterior → nuevo".
- **`interno.leer_vinculo_egreso(p_vinculo jsonb, p_directo boolean)`** devuelve `table (o_factura_linea_id bigint, o_cliente_id bigint, o_contrato_id bigint, o_proyecto_id bigint)`.
  - `modo` = `coalesce(p_vinculo->>'modo', 'ninguno')`. Si no está en (`factura`, `referencia`, `ninguno`), lanza `VINCULO_INVALIDO`.
  - Si `not p_directo` y `modo <> 'ninguno'`, lanza `EGRESO_NO_DIRECTO`.
  - **`factura`:** busca la factura por `factura_num` (texto `^\d{1,9}$`).
    - No existe → `VINCULO_FACTURA_NO_EXISTE` (detail = num, o `(vacía)`).
    - `estado <> 'emitida'` → `VINCULO_FACTURA_NO_EMITIDA` (detail = num).
    - `linea_n` no existe en esa factura → `VINCULO_LINEA_NO_EXISTE` (detail = `num-n`).
    - Devuelve solo `factura_linea_id`; las demás columnas quedan NULL, como exige el `check` de exclusión.
    - **No** importa si la factura es histórica o de un mes cerrado: no se modifica ninguna fila de facturas.
  - **`referencia`:**
    - `cliente_id` nulo o inexistente → `VINCULO_SIN_CLIENTE` / `CLIENTE_NO_EXISTE`.
    - Contrato y proyecto a la vez → `REFERENCIA_DOBLE`.
    - Ninguno de los dos → `VINCULO_SIN_REFERENCIA`.
    - Contrato o proyecto inexistente o de otro cliente → `REFERENCIA_OTRO_CLIENTE` (detail = código, igual que en la 003).
    - Proyecto `cerrado` → `PROYECTO_CERRADO`. El prototipo no ofrece proyectos cerrados, y además `validar_cierre_proyecto` impediría cerrarlo después si el egreso queda pendiente.
  - **`ninguno`:** cuatro NULL.

### 2. RPC públicas

Todas son `security definer`, con `set search_path = ''` y una sola transacción. Siempre bloquean la fila del egreso con `select … for update`.

| RPC | Firma | Rol | Comportamiento (errores en este orden) | Bitácora (`interno.registrar`) |
|---|---|---|---|---|
| `registrar_egreso` | `(p_datos jsonb, p_vinculo jsonb, p_advertencias text[] default '{}') returns bigint` | `analista`, si no → `SIN_PERMISO` | Lanza el **primer** error en el orden de `vExp`:<br>1. `fecha` inválida → `FECHA_INVALIDA`; mes cerrado → `MES_CERRADO` (detail `egresos: el mes YYYY-MM está cerrado.`, mismo formato que el trigger); `> interno.hoy()` → `FECHA_FUTURA`.<br>2. `btrim(proveedor)` con menos de 2 caracteres → `PROVEEDOR_INVALIDO`.<br>3. `monto` (texto, con `a_numero`) nulo o 0 → `MONTO_INVALIDO`; negativo sin `devolucion` → `MONTO_NEGATIVO_SIN_DEVOLUCION`. Monto guardado: con `devolucion` es `-abs(m)` (como el prototipo), si no `m`, redondeado a 2 decimales.<br>4. Subcategoría inexistente → `SUBCATEGORIA_NO_EXISTE`; `activo = false` → `SUBCATEGORIA_INACTIVA`; si viene `p_datos.categoria` y no coincide con la de la subcategoría → `SUBCATEGORIA_OTRA_CATEGORIA` (detail `subcategoria|categoria`).<br>5. Vínculo con `leer_vinculo_egreso(p_vinculo, naturaleza = 'directo')`.<br>Después:<br>• `estado` = `pendiente` si `abs(monto) >= parametros.umbral`; si no, `aprobado` con `aprobado_en = now()` y `aprobado_por = null`.<br>• `origen = 'sistema'`, `registrado_por = auth.uid()`, `descripcion = nullif(btrim, '')`.<br>• **No** se escriben `metodo_pago` ni `qbo_*`: son datos de origen de QuickBooks y del banco. El prototipo fijaba "Chase checking" a mano.<br>Devuelve `id` | `('Registrar egreso', 'egresos', codigo, 'CDW $186.50 · aprobado' \| '… · pendiente de aprobación' [+ ' · advertencias revisadas'], {id, codigo, monto, estado, vinculo, advertencias})`. El formato es el de `saveExp` |
| `aprobar_egreso` | `(p_id bigint) returns void` | `aprobador` | No existe → `EGRESO_NO_EXISTE`; `origen = 'historico'` → `EGRESO_HISTORICO` (ver la pregunta 1); `estado <> 'pendiente'` → `EGRESO_NO_PENDIENTE`; mes cerrado → `MES_CERRADO`. **No compara `registrado_por` (D1).** `update … set estado = 'aprobado', aprobado_por = auth.uid(), aprobado_en = now()` | `('Aprobar egreso', 'egresos', codigo, 'Graybar Electric $1,284.60', {id, codigo, monto, registrado_por, autoaprobado: registrado_por = auth.uid()})` |
| `rechazar_egreso` | `(p_id bigint, p_motivo text) returns void` | `aprobador` | `btrim(p_motivo)` con menos de 5 caracteres → `MOTIVO_CORTO`; luego los mismos errores que `aprobar_egreso`. `update … set estado = 'rechazado', motivo_rechazo = btrim(p_motivo)`. El vínculo **se conserva**: los rechazados no cuentan en ningún costo y no bloquean `anular_factura` | `('Rechazar egreso', 'egresos', codigo, 'Office Depot $742.15 · <motivo>', {id, codigo, monto, motivo})` |
| `vincular_egreso` | `(p_id bigint, p_vinculo jsonb) returns void` | `analista` | No existe → `EGRESO_NO_EXISTE`; histórico → `EGRESO_HISTORICO`; `rechazado` → `EGRESO_RECHAZADO`; la naturaleza **efectiva** (`coalesce(naturaleza_cierre, cg.naturaleza)`, D6) no es directo → `EGRESO_NO_DIRECTO`; luego `leer_vinculo_egreso(p_vinculo, true)`. **Se permite aunque el mes esté cerrado (D11).** El `update` toca **solo** las cuatro columnas del vínculo, que es lo que admite la excepción del trigger. Si el vínculo nuevo es igual al actual, termina sin escribir nada ni dejar bitácora. Sirve para vincular, cambiar y **desvincular** (`modo 'ninguno'`) | `('Corregir vínculo', 'egresos', codigo, '<anterior> → <nuevo>', {id, codigo, antes: {linea, cliente, contrato, proyecto}, despues: {…}, mes_cerrado})`, con el texto de `texto_vinculo_egreso`, p. ej. `'sin vínculo → 3884-2'` (CP-02.4.1) |

Formato de `p_datos` y `p_vinculo` (contrato con el front):
```jsonc
// p_datos
{ "fecha": "2026-12-05", "proveedor": "CDW", "descripcion": "…", "monto": "186.50",
  "devolucion": false, "subcategoria_id": 7, "categoria": "Gastos de Proyectos" }
// p_vinculo
{ "modo": "factura",    "factura_num": "3884", "linea_n": 2 }
{ "modo": "referencia", "cliente_id": 12, "contrato_id": 7, "proyecto_id": null }
{ "modo": "ninguno" }
```

Grants: `revoke all on function … from public, anon; grant execute … to authenticated` para las 4 RPC.

### 3. Vista de pantalla `v_egresos_listado`

Con `security_invoker = true`. Se construye sobre `v_egresos` para heredar la naturaleza efectiva.
- **Del egreso:** `id, codigo, fecha, mes, proveedor, descripcion, monto, devolucion, subcategoria_id, categoria, subcategoria, naturaleza, grupo` (efectivos) `, estado, motivo_rechazo, origen, lote_id, registrado_por, aprobado_por, aprobado_en, creado_en, metodo_pago, qbo_ref, qbo_clase, qbo_aprobacion, cliente_origen, observacion, directo_sin_vinculo`.
- **Vínculo a una línea:** `factura_linea_id, factura_id, factura_num, linea_n, servicio_codigo, linea_servicio` (`left(codigo, 2)`) `, linea_nombre_corto, tipo_linea` (`right(codigo, 2)`) `, linea_descripcion`.
- **Vínculo a una referencia:** `cliente_id, contrato_id, proyecto_id, contrato_codigo, proyecto_codigo`.
- **Derivados:**
  - `vinculo` = `factura_num || '-' || linea_n` si hay línea; si no, `coalesce(contrato_codigo, proyecto_codigo)`. Es la columna "Vínculo" del prototipo (`link || lref`).
  - `referencia` = la referencia del egreso o, si va a una línea, la de su factura (`dd.ref` del prototipo).
  - `segmento` = el de la factura de la línea; si no hay línea, `recurrente` con contrato, `proyecto` con proyecto, o NULL.
  - `cliente_efectivo_id, cliente_efectivo_nombre`: desde `v_egresos.cliente_vinculo_id`, resolviendo `unificado_en` (H1).
- **Otros:** `lote_codigo`; `registrado_por_nombre` y `aprobado_por_nombre` (left join `perfiles`); `mes_cerrado` (`coalesce(periodos.estado = 'cerrado', false)`).
- **Grants:** `revoke all … from anon, authenticated; grant select … to authenticated`.

No se agrega otra vista. Para el vínculo, el front lee:
- el resumen de la factura desde `v_facturas_listado` (`eq('num', n).maybeSingle()`: cliente, fecha, segmento, referencia, total y estado);
- sus líneas, con el margen, desde `v_factura_lineas` (ya existe).

### 4. Advertencias (no bloquean: solo en `dominio/`, A4)

Posible duplicado (±3 días), tipo de línea distinto del grupo del costo, margen negativo de la línea y "Quedará sin vínculo". La RPC solo recibe `p_advertencias` para dejarlas en la bitácora, como en EP-01.

### 5. Rollback `supabase/rollback/20261206150000_egresos.down.sql`

`drop view if exists public.v_egresos_listado`; `drop function if exists` de las 4 RPC y los 3 helpers, con su firma. Envuelto en `begin … commit`. **No destructivo:** no borra egresos ni la bitácora. Se prueba que la 004 se reaplica limpia después.

### 6. Documentación (`documentacion/03-modelo-datos.md`)

- Sección "Migración 004 · Egresos (EP-02)": SQL, reversible, destructiva y dependencias.
- En la tabla de RPC, las 4 filas marcadas **Implementada**, con sus errores. `vincular_egreso` documenta D11 y el desvínculo.
- La vista nueva.
- Hallazgos H-E1 y H-E2 (abajo).
- En la cabecera, el conteo de casos de `humo_egresos.sql`.

### Códigos de error nuevos y su traducción (`src/dominio/errores.ts`)

| Código | Mensaje (sin `details`) | Enriquecido con `details` |
|---|---|---|
| `PROVEEDOR_INVALIDO` | El proveedor debe tener al menos 2 caracteres. | — |
| `MONTO_INVALIDO` | El monto debe ser distinto de $0. | — |
| `MONTO_NEGATIVO_SIN_DEVOLUCION` | Un monto negativo solo es válido si marcas «Es una devolución». | — |
| `SUBCATEGORIA_NO_EXISTE` | La subcategoría ya no existe. Recarga la lista. | — |
| `SUBCATEGORIA_INACTIVA` | La subcategoría está inactiva. | — |
| `SUBCATEGORIA_OTRA_CATEGORIA` | La subcategoría no pertenece a la categoría elegida. | `La subcategoría {sub} no pertenece a {cat}.` (detail `sub\|cat`) |
| `VINCULO_INVALIDO` | Elige el tipo de vínculo. | — |
| `VINCULO_FACTURA_NO_EXISTE` | La factura no existe. | `La factura {n} no existe.` |
| `VINCULO_FACTURA_NO_EMITIDA` | La factura no está emitida. | `La factura {n} no está emitida.` |
| `VINCULO_LINEA_NO_EXISTE` | Elige una línea de la factura. | `La línea {n-x} no existe en la factura {n}.` |
| `VINCULO_SIN_CLIENTE` | Elige el cliente del vínculo. | — |
| `VINCULO_SIN_REFERENCIA` | Elige el contrato o proyecto. | — |
| `EGRESO_NO_EXISTE` | El egreso ya no existe. Recarga la lista. | — |
| `EGRESO_HISTORICO` | Registro migrado de QuickBooks: solo lectura. | — |
| `EGRESO_NO_PENDIENTE` | El egreso ya no está pendiente. Recarga la lista. | — |
| `EGRESO_RECHAZADO` | Un egreso rechazado no se vincula. | — |
| `EGRESO_NO_DIRECTO` | Gasto general o no operativo: no se vincula a facturas. | — |

Se reutilizan sin cambios: `SIN_PERMISO`, `MES_CERRADO` (ya se enriquece con `YYYY-MM`), `FECHA_INVALIDA`, `FECHA_FUTURA`, `MOTIVO_CORTO`, `REFERENCIA_DOBLE`, `REFERENCIA_OTRO_CLIENTE`, `PROYECTO_CERRADO` y `CLIENTE_NO_EXISTE`.

**No se reutilizan** `FACTURA_NO_EXISTE` ni `FACTURA_NO_EMITIDA`, porque sus textos son de EP-01 ("Recarga la lista.", "Solo se puede anular…"). Por eso existen los `VINCULO_*`.

---

## Contrato front ↔ BD (para que B, C y D avancen en paralelo)

```ts
// servicios/egresos.ts
interface DatosEgresoRpc {
  fecha: string; proveedor: string; descripcion: string | null
  monto: string              // texto tal cual ('186.50', '-50', '1,5' → '1.5'); la BD decide
  devolucion: boolean; subcategoria_id: number | null; categoria: string | null
}
type VinculoEgresoRpc =
  | { modo: 'factura'; factura_num: string; linea_n: number | null }
  | { modo: 'referencia'; cliente_id: number | null; contrato_id: number | null; proyecto_id: number | null }
  | { modo: 'ninguno' }

listarEgresos(): Promise<FilaEgreso[]>          // v_egresos_listado, paginado (ver riesgo max_rows), order fecha desc, id desc
registrarEgreso(datos, vinculo, advertencias: string[]): Promise<number>   // rpc registrar_egreso
aprobarEgreso(id: number): Promise<void>        // rpc aprobar_egreso { p_id }
rechazarEgreso(id: number, motivo: string): Promise<void>  // { p_id, p_motivo }
vincularEgreso(id: number, vinculo): Promise<void>         // { p_id, p_vinculo }
buscarFacturaParaVinculo(num: string): Promise<FilaFactura | null> // v_facturas_listado .eq('num').maybeSingle(); '' o no numérico → null sin consultar
// Se reutiliza listarLineas(facturaId) de servicios/facturas.ts para las líneas con su margen.
```
`FilaEgreso` refleja las columnas de `v_egresos_listado`. En `dominio/egreso.ts` se declaran las interfaces estructurales mínimas: `EgresoResumen`, `CategoriaEgreso`, `FacturaVinculable` y `LineaVinculable`.

Formulario (`dominio/egreso.ts`), todo como `string` salvo los booleanos:
```ts
FormEgreso {
  fecha, monto, devolucion: boolean, proveedor, descripcion,
  categoria, subcategoriaId,
  modo: 'factura' | 'referencia' | 'ninguno',
  facturaNum, lineaN, clienteId, referencia /* 'CTR-007' | 'PRY-1287' | '' */
}
```
El componente traduce `referencia` a `contrato_id`/`proyecto_id` con los stores de contratos y proyectos, como hace `FacturaFormPanel`.

---

## Archivos a crear/modificar

### Chunk A — Base de datos y documentación (independiente de todo el front)
- `supabase/migrations/20261206150000_egresos.sql` — **crear** — secciones 1 a 3 del diseño SQL. Cabecera con "Reversible: SÍ, con supabase/rollback/…" y "Destructiva: NO".
- `supabase/rollback/20261206150000_egresos.down.sql` — **crear** — sección 5. **Nunca** en `migrations/`.
- `supabase/tests/humo_egresos.sql` — **crear** — casos del plan de pruebas, con la estructura exacta de `humo_facturacion.sql`.
- `documentacion/03-modelo-datos.md` — **modificar** — sección 6.
- `documentacion/historias/EP-02-egresos.md` — **modificar solo si Gianmarco lo confirma** — ajustes de texto de la sección "Desviación" (E-##### y D11 en HU-02.4 Esc. 1). Si ProductOwner prefiere hacerlo, sale de este chunk.

### Chunk B — Dominio puro (TS sin Vue ni Supabase)

**`src/dominio/egreso.ts`** — **crear**:
- `formEgresoVacio(hoy)`: fecha = hoy, `modo: 'factura'` (por defecto en el prototipo) y el resto vacío. Los "datos sugeridos" de las HU (CDW $186.50…) son datos de prueba, no un prellenado.
- `montoEfectivo(form)`: con devolución, `-|m|`; en centavos (A6); NaN → null.
- `quedaPendiente(monto, umbral)`: `|monto| >= umbral`.
- `tipoDeGrupo(grupo)`: `licencias → 'LI'`, `hardware_materiales → 'HW'`, `tecnicos_subcontratistas → 'LA'`, `otros_directos → null`.
- `lineaPropuesta(lineas, grupo)`: entre las líneas del tipo del grupo, la de mayor `margen` (ya descuenta los costos aprobados y la mano de obra, como `rem` en el prototipo); si no hay ninguna, la primera.
- `posibleDuplicado(egresos, { proveedor, monto, fecha })`: excluye los rechazados; `normalizar(proveedor)` igual, |Δmonto| < 0.005 con el monto **con signo**, |Δdías| ≤ 3.
- `validarEgreso(form, ctx)` → `{ hallazgos, errores, advertencias, monto, subcategoria, lineaElegida, pendiente }`.
  - Contexto: `hoy, periodos, categorias, egresos, umbral, contratos, proyectos` y `factura: { buscada: string; fila: FacturaVinculable | null; lineas: LineaVinculable[] } | null`.
  - **Textos exactos de `vExp`**, en su orden:
    - `'Fecha de pago inválida.'`, `'{Mes} está cerrado: no admite registros.'` y `'La fecha de pago no puede ser futura.'`;
    - `'El proveedor debe tener al menos 2 caracteres.'`;
    - `'El monto debe ser distinto de $0.'` y `'Un monto negativo solo es válido si marcas «Es una devolución».'`;
    - `'Elige una subcategoría.'` y `'La subcategoría {sub} no pertenece a {cat}.'`;
    - vínculo a factura: `'La factura {n|(vacía)} no existe.'`, `'La factura {n} no está emitida.'`, `'La línea {lid} no existe en la factura {n}.'`, (warn) `'La línea {lid} es de tipo {Tipo} y el costo es de {Grupo}.'` (con `TIPOS_SERVICIO` y `GRUPO`) y (warn) `'La línea {lid} quedaría con margen negativo ({$X}).'`. El margen es `linea.margen − monto`; si el egreso ya está vinculado a esa misma línea y aprobado, no se resta dos veces.
    - vínculo a referencia: `'Elige el cliente del vínculo.'`, `'Elige el contrato o proyecto.'` y `'La referencia {ref} no es de ese cliente.'`;
    - (warn) `'Quedará sin vínculo: aparecerá como observación en el cierre del mes.'`;
    - (info) `'Gasto general: no se vincula a facturas.'` / `'Gasto no operativo: no se vincula a facturas.'`;
    - (warn) `'Posible duplicado: {codigo} ({prov}, {$}, {fecha}).'`;
    - (info) `'Quedará pendiente de aprobación (≥ {formatoMonedaEntera(umbral)}).'`.
  - Sin errores, se antepone `'Listo para registrar.'` o `'Sin errores. Revisa las advertencias.'` (`resumenEgreso`).
- `resumenFactura(fila)`: `'{cliente} · {fecha} · {segmentoCorto}[ {ref}] · {$total}'` (campo "Resumen de la factura").
- `CHIPS_EGRESO = ['Todos', 'Por aprobar', 'Rechazados', 'Directos sin vínculo en meses abiertos']` y `NATURALEZAS_FILTRO = ['Todas', 'Directo', 'General', 'No operativo']`.
- `esDirectoSinVinculoAbierto(fila)`: no rechazado, mes no cerrado, naturaleza directo y `vinculo` nulo. Lo reutilizarán EP-07 y EP-09.
- `filtrarEgresos(filas, chip, naturaleza, busqueda)`: la búsqueda normaliza proveedor, descripción y subcategoría, o busca el código en minúsculas; orden por fecha descendente.
- `pendientes(filas)` y `totalAprobado(filas)` (solo aprobados, con signo).
- `textoVinculo(fila)`: `vinculo`, `'sin vínculo'` (directo) o `''`/`'no aplica'` (no directo, según el lugar).
- `textoValidacion(fila)` (fila "Validación" del detalle):
  - `'Aprobado · registrado por {X} · aprobado por {Y}'`;
  - `'Aprobado automáticamente (bajo el umbral) · registrado por {X}'`;
  - `'Pendiente · registrado por {X}'`;
  - `'Rechazado · {motivo} · registrado por {X}'`;
  - sin "registrado por" en los históricos.
- `situacionEgreso(fila, naturaleza)` → `{ alerta, acciones: Array<'aprobar' | 'rechazar' | 'vincular'>, textoVincular }`. Orden del prototipo:
  1. **Mes cerrado:** alerta err `'{Mes} está cerrado: este egreso no se puede aprobar ni rechazar.'` con el detalle `'Solo se puede corregir su vínculo (D11); el cambio queda en la bitácora. Reabrir el mes queda en la bitácora con su motivo.'` (texto ajustado por D11). Si no es histórico, es directo y no está rechazado, acción `vincular`.
  2. **Histórico:** info `'Registro migrado de QuickBooks: solo lectura.'`, sin acciones.
  3. **Pendiente:** `aprobar` y `rechazar`.
  4. **Directo y no rechazado:** `vincular`, con `textoVincular` = `'Cambiar vínculo'` si ya tiene vínculo, o `'Vincular a factura'` si no.
- `validarVinculoDetalle(facturaNum, lineaN, factura)` → `{ valido, textoLinea: 'Escribe el número' | 'La factura no existe o no está emitida' | null }` (HU-02.4 Esc. 2).
- Se **reutilizan** `validarMotivo` (rechazo, "Mínimo 5 caracteres") y `textoOrigen` de `dominio/factura.ts`.

**Otros archivos del chunk B:**
- `src/dominio/errores.ts` — **modificar** — los códigos de la tabla y sus casos en `enriquecerMensaje`.
- `src/dominio/catalogos.ts` — **modificar** — `ESTADO_EGRESO` (`pendiente: 'Pendiente'`, `aprobado: 'Aprobado'`, `rechazado: 'Rechazado'`) y `TIPO_DE_GRUPO`. Confirmar que `EtiquetaEstado` ya colorea Pendiente, Aprobado y Rechazado; si no, se agrega en el chunk D.
- Pruebas: `src/dominio/__tests__/egreso.spec.ts` — **crear**; `src/dominio/__tests__/errores.spec.ts` — **modificar**.

### Chunk C — Servicios y stores
- `src/servicios/egresos.ts` — **crear** — el contrato de arriba. Mapea `''` → `null`, y la coma decimal a punto en `monto` (como `numeroParaBd`). `listarEgresos` pagina con `.range(desde, desde + 999)` hasta recibir menos de 1,000 filas, con orden estable `fecha desc, id desc`.
- `src/stores/egresos.ts` — **crear** — `useEgresosStore`:
  - Estado: `filas`, `estado`, `error`, `chip` (`'Todos'`), `naturaleza` (`'Todas'`) y `busqueda`.
  - Computados: `porAprobar`, `visibles` y `totalAprobado`.
  - `cargar(forzar)`.
  - `cargarApoyo()`: categorías (`useCategoriasStore`), clientes, contratos, proyectos, parámetros (hoy y umbral) y periodos.
  - `contextoValidacion(factura)`: devuelve null mientras no haya "hoy".
  - `registrar`, `aprobar`, `rechazar` y `vincular`: llaman al servicio y después a `cargar(true)`. Si ya estaban cargados (`estado === 'lista'`), también recargan `useFacturacionStore` y `useProyectosStore`, porque cambian el costo vinculado y los pendientes del proyecto.
  - `buscarFactura(num)` → `{ fila, lineas }`. Solo llama a `listarLineas` si la factura existe y está emitida.
- `src/__tests__/apoyo/supabaseFalso.ts` — **modificar (compatible)** — agrega `range: vi.fn(() => constructor)`. Es el único archivo compartido con riesgo de choque: avisar si otro chunk lo toca.
- Pruebas: `src/servicios/__tests__/egresos.spec.ts` y `src/stores/__tests__/egresos.spec.ts` — **crear**.

### Chunk D — Vistas, componentes y rutas (depende de B y C)

**`src/router/rutas.ts`** — **modificar** — hijas de `egresos`:
- `nuevo` → `egresos-nuevo`, con `EgresoFormPanel.vue`, `meta: { titulo: 'Registrar egreso', seccion: 'Operación', roles: ['analista'], panel: true }`.
- `:id` → `egresos-detalle`, con `EgresoDetallePanel.vue`, `props: true`, `meta.panel` y **sin roles**.
- Actualizar el comentario de cabecera (quitar "egresos/:id" de los pendientes).

**`src/views/egresos/EgresosView.vue`** — **reescribir**:
- `EncabezadoPantalla`: kicker "Operación", título "Egresos", subtítulo `'Desde {$umbral} requiere aprobación; solo los aprobados afectan el resultado.'` y botón "Registrar egreso" con `puede('egreso.registrar')`.
- Sección **"Por aprobar (N)"** con la clase `attn` si N > 0. Usa `TablaDatos` sin paginar. Vacío: `'No hay egresos por aprobar'` / `'Todo lo registrado sobre el umbral ya fue revisado.'`.
- Sección **"Registro"**:
  - subtítulo "N egresos";
  - `BarraFiltros` con placeholder `'Proveedor, descripción o ID'`, los chips y el select "Naturaleza" en el slot;
  - `TablaDatos` con las columnas Fecha, Proveedor, Categoría, Subcategoría, Naturaleza (etiqueta), Cliente, Línea de servicio, Vínculo (solo directos; etiqueta "sin vínculo"), Estado y Monto;
  - pie "Total aprobado"; vacío `'No hay egresos con estos filtros'`.
- Clic en una fila → `egresos-detalle`.
- Lee `route.query.chip` al montar (para las tarjetas de Inicio, EP-09).
- `<RouterView />`.

**`src/views/egresos/EgresoFormPanel.vue`** — **crear**:
- `PanelLateral` de dos columnas + `PanelValidacion`, igual que `FacturaFormPanel`. Título "Registrar egreso".
- Sección "Datos del egreso":
  - "Fecha de pago";
  - "Monto (USD)";
  - casilla "Devolución" / "Es una devolución" (markup en línea, porque `Campo` no tiene casilla);
  - "Proveedor";
  - "Descripción" (s2);
  - "Categoría" (al cambiarla se limpia la subcategoría);
  - "Subcategoría" ("Elige una subcategoría", solo activas);
  - "Naturaleza" y "Grupo" de solo lectura.
- Si la subcategoría es directa, la sección "Vínculo del costo directo" con `VinculoEgreso`.
- Lateral:
  - el monto grande, con la nota "Directo · Licencias";
  - la validación;
  - "Registrar egreso" (deshabilitado si hay errores, o si hay advertencias sin confirmar) y "Cancelar".
- Envía `p_advertencias` solo si hay advertencias confirmadas.
- Avisos: `'Egreso registrado y aprobado.'` / `'Egreso registrado: pendiente de aprobación.'`. Después navega a `egresos`.
- Los errores del servidor se muestran con `traducirError` en una nota de error.
- Al montar: `store.cargar(true)` (duplicados frescos) + `cargarApoyo()`.

**`src/components/form/VinculoEgreso.vue`** — **crear** (análogo a `LineasFactura.vue`):
- Chips "Tipo de vínculo": "A una factura emitida", "A un contrato o proyecto" y "Todavía no tiene factura".
- **Modo factura:**
  - "N° de factura": al cambiarlo se limpia la línea; búsqueda con un *debounce* corto vía `store.buscarFactura`.
  - "Línea (propuesta por el grupo)": opciones `'{n-x} · {codigo} · {$subtotal}'`, ayuda `'Licencias→LI · Hardware→HW · Técnicos→LA'` y preselección con `lineaPropuesta`.
  - "Resumen de la factura" de solo lectura.
- **Modo referencia:**
  - "Cliente": activos y no unificados; al cambiarlo se limpia la referencia.
  - "Contrato o proyecto": "Elige una referencia", contratos del cliente `'CTR-xxx · {estado}'` y proyectos no cerrados `'PRY-xxxx · {nombre}'`.
- Emite `v-model` con los campos del vínculo de `FormEgreso` y la factura buscada.

**`src/views/egresos/EgresoDetallePanel.vue`** — **crear**:
- `PanelLateral`: título = proveedor, kicker `'Egresos · {codigo}'`, etiquetas: estado, naturaleza y Abierto/Cerrado.
- KPI:
  - monto (nota: fecha);
  - vínculo (`textoVinculo`; nota `'{codigo} · {descripción de la línea}'`);
  - cliente (nota: segmento).
- Alerta de `situacionEgreso`.
- Acciones:
  - **"Aprobar"**, con `puede('egreso.aprobar')`: RPC, aviso `'Egreso aprobado: ya afecta el resultado.'` y cierre del panel.
  - **"Rechazar"**, con `puede('egreso.aprobar')`: abre la sección "Rechazar egreso" con el campo "Motivo del rechazo" (área, error "Mínimo 5 caracteres"), "Confirmar rechazo" (deshabilitado si el motivo no es válido) y "Cancelar". Aviso `'Egreso rechazado.'`.
  - **"Vincular a factura" / "Cambiar vínculo"**, con `puede('egreso.vincular')`: abre la sección "Vínculo a factura" con "N° de factura emitida" y "Línea" (`'Elige la línea'`, o el texto de solo lectura `'Escribe el número'` / `'La factura no existe o no está emitida'`), y los botones "Guardar vínculo" (deshabilitado según `validarVinculoDetalle`, o si no hay cambio) y "Cancelar". Aviso `'Vínculo actualizado.'`.
  - *(Según la pregunta 2)* **"Quitar vínculo"**: llama a `vincular_egreso` con `modo 'ninguno'`. Aviso `'Vínculo quitado.'`.
- Tabla "Atributos" (`clase="kv"`), con las filas del prototipo:
  - Categoría / subcategoría;
  - Naturaleza · grupo;
  - Cliente;
  - Referencia;
  - Línea de factura;
  - Código;
  - Línea de servicio;
  - Segmento;
  - Validación (`textoValidacion`, HU-02.3 Esc. 5);
  - Descripción;
  - Factura QBO;
  - Clase;
  - Aprobación (origen);
  - Método;
  - Cliente de origen;
  - Observación;
  - Origen (`textoOrigen`).
- Si no se encuentra: "Egreso no encontrado".

**Otros archivos del chunk D:**
- `src/components/datos/EtiquetaEstado.vue` — **modificar solo si hace falta** — colores de Pendiente, Aprobado y Rechazado.
- `src/views/__tests__/FacturaDetallePanel.spec.ts` — **modificar** — la prueba de CP-01.4.2 se invierte: ahora el proveedor **es** un enlace a `/egresos/21`. `FacturaDetallePanel.vue` **no cambia**: `hasRoute` lo activa solo.
- `src/__tests__/apoyo/montarEgresos.ts` — **crear** — datos de ejemplo tomados del prototipo:
  - Categorías: Hardware, Licencias y Subcontratistas (directos), Telefonía e internet (general), una no operativa y una inactiva.
  - Factura 3884 emitida, con líneas HW de $300 y LI; 3890 borrador.
  - Egresos (con códigos `E-0xxxx`):
    - E-00001: CDW aprobado, vinculado a 3884-1, de hace 2 días (para el duplicado);
    - Pax8: $2,310, pendiente;
    - Office Depot: rechazado;
    - Graybar: directo sin vínculo, en Nov;
    - uno de Sep: cerrado, directo;
    - uno histórico pendiente;
    - uno de lote L-002;
    - uno registrado y aprobado por el mismo usuario.
  - Periodos: Sep cerrado; Oct, Nov y Dic abiertos.
  - `parametros.umbral = 1000` y `fecha_hoy = 2026-12-05`.
  - Funciones `abrirEgresos(ruta, roles)` y `desmontar()`.
- Pruebas de vista — **crear**: `src/views/__tests__/EgresosView.spec.ts`, `EgresoFormPanel.spec.ts`, `EgresoDetallePanel.spec.ts`, `EgresosFlujos.spec.ts` y `src/components/form/__tests__/VinculoEgreso.spec.ts`.

### Paralelización
- **A** es totalmente independiente: solo SQL y documentación.
- **B** y **C** van **en paralelo** si respetan el contrato de arriba: no comparten archivos. C importa de B solo funciones puras (`filtrarEgresos`, `pendientes`, `totalAprobado` y `traducirError`).
- **D** va **después** de B y C. Dentro de D, `VinculoEgreso.vue` + su spec puede ir en paralelo con `EgresosView`; `EgresoFormPanel` depende de `VinculoEgreso`.
- **Archivos compartidos y su único dueño:**
  - B: `errores.ts` y `catalogos.ts`.
  - C: `supabaseFalso.ts`.
  - D: `rutas.ts`, `EtiquetaEstado.vue` y `FacturaDetallePanel.spec.ts`.
- Ningún chunk toca archivos de EP-01 fuera de los mencionados.

---

## Plan de pruebas

### Camino feliz
- **CP-02.1.1:** el analista registra CDW $186.50, Hardware, vinculado a 3884 (línea propuesta HW). Se llama a `registrar_egreso` con `p_vinculo.modo = 'factura'`. Aviso "Egreso registrado y aprobado.", la fila aparece como Aprobado con código `E-#####` y la bitácora registra "Registrar egreso".
- **CP-02.1.2 → CP-02.3.1:** se registra Pax8 por $2,310 → Pendiente y aparece en "Por aprobar (N+1)". El aprobador lo aprueba → "Egreso aprobado: ya afecta el resultado.", sale de "Por aprobar" y el costo de la línea sube en `v_factura_lineas`.
- **CP-02.4.1:** un directo sin vínculo → "Vincular a factura" → 3884, línea 2 → "Guardar vínculo". Bitácora "Corregir vínculo" con "sin vínculo → 3884-2".

### Bordes y errores (además de los CP)
- Umbral: $999.99 → aprobado; $1,000 → pendiente; devolución de −$2,000 → pendiente (se usa el valor absoluto).
- Devolución marcada con un monto escrito positivo (50) → se guarda −50 y el monto grande muestra −$50.00.
- Duplicado justo en el borde: 3 días → advertencia; 4 días → nada. No compara con rechazados. Distingue el signo (una devolución de −186.50 no es duplicado de 186.50).
- Cambiar una advertencia después de marcar la casilla la desmarca (igual que en `FacturaFormPanel`).
- Cambiar la categoría limpia la subcategoría; cambiar el N° de factura limpia la línea; cambiar el cliente limpia la referencia.
- Una subcategoría inactiva no aparece en el select. Si llega igual (forzada), la BD devuelve `SUBCATEGORIA_INACTIVA`.
- Carrera: otro usuario aprueba primero → `EGRESO_NO_PENDIENTE` → "El egreso ya no está pendiente. Recarga la lista." en el panel.
- Egreso de Sep (cerrado), directo, del sistema → alerta de mes cerrado, sin "Aprobar"/"Rechazar", **con** "Cambiar vínculo" (D11).
- Mes sin fila en `periodos` = abierto (igual que la BD).
- `listarEgresos` con más de 1,000 filas pide la segunda página y las junta.
- Gerencia, cierre, maestros y admin ven el listado y el detalle **sin** acciones, y `/egresos/nuevo` los manda a sin-permiso.
- Error de red al cargar → "No se pudo conectar con el servidor…".

### Criterios de aceptación → casos de prueba

**Unitarias de dominio (`egreso.spec.ts`)**, un `it` por CP con el texto exacto:

| CP | Afirmación |
|---|---|
| CP-02.1.1 | Form CDW / 186.50 / Hardware / factura 3884 con su línea HW → 0 errores, primer hallazgo `'Listo para registrar.'`, `pendiente` falso |
| CP-02.1.2 | Monto 2310 → info `'Quedará pendiente de aprobación (≥ $1,000).'`, `pendiente` verdadero |
| CP-02.1.3 | Monto 1000 → `pendiente` verdadero (la regla es ≥); 999.99 → falso |
| CP-02.1.4 | Fecha 2026-09-10 → `'Sep 2026 está cerrado: no admite registros.'`; fecha futura → `'La fecha de pago no puede ser futura.'`; proveedor "A" → texto del proveedor; monto 0 → `'El monto debe ser distinto de $0.'` (Esc. 3) |
| CP-02.1.5 | Categoría "Gastos Administrativos" con la subcategoría Hardware forzada → `'La subcategoría Hardware no pertenece a Gastos Administrativos.'` |
| CP-02.1.6 | −50 sin devolución → error exacto; con devolución → sin ese error y `monto = -50` |
| CP-02.1.7 | Mismo proveedor (normalizado: "cdw " = "CDW") y mismo monto hace 2 días → `'Posible duplicado: E-00001 (CDW, $186.50, 2026-12-03).'`; `puedeGuardar` es falso sin confirmar y verdadero al confirmar |
| CP-02.1.8 | "Telefonía e internet" → info `'Gasto general: no se vincula a facturas.'` y ningún hallazgo de vínculo, aunque el form traiga un modo factura |
| CP-02.2.1 | `lineaPropuesta`: Hardware → la línea HW; Licencias → la LI de mayor margen; sin línea del tipo → la primera. `resumenFactura` → `'Brickell Dental Group · 2026-11-20 · Recurrente CTR-007 · $1,300.00'` |
| CP-02.2.2 | N° 99999 (sin fila) → `'La factura 99999 no existe.'`; vacío → `'La factura (vacía) no existe.'` |
| CP-02.2.3 | Fila en borrador → `'La factura 3890 no está emitida.'` |
| CP-02.2.4 | Costo de Licencias vinculado a una línea HW → warn `'La línea 3884-1 es de tipo Hardware y el costo es de Licencias.'` |
| CP-02.2.5 | Línea con margen 300 y costo 2310 → warn `'La línea 3884-1 quedaría con margen negativo (-$2,010.00).'` |
| CP-02.2.6 | Modo ninguno → warn `'Quedará sin vínculo: aparecerá como observación en el cierre del mes.'` |
| CP-02.2.7 | Modo referencia sin cliente / sin referencia / CTR de otro cliente → los tres textos del prototipo |
| CP-02.3.3 | `validarMotivo('no')` → inválido con "Mínimo 5 caracteres" (reutilizado) |
| CP-02.3.4 | `situacionEgreso` de Sep → alerta err con "Sep 2026 está cerrado", sin `aprobar` ni `rechazar`, con `vincular` si es directo del sistema; histórico de Oct → info "Registro migrado de QuickBooks: solo lectura." y sin acciones |
| CP-02.3.5 | `textoValidacion` con `registrado_por_nombre = aprobado_por_nombre = 'Ana Pérez'` → `'Aprobado · registrado por Ana Pérez · aprobado por Ana Pérez'`. Con aprobación automática → `'Aprobado automáticamente (bajo el umbral) · …'` |
| CP-02.4.2 | `validarVinculoDetalle('3884', '', fila)` → inválido; `('', …)` → `'Escribe el número'`; borrador → `'La factura no existe o no está emitida'`; con línea → válido |
| CP-02.5.1 / 5.4 | `pendientes(filas)` cuenta solo los pendientes (incluidos los históricos) |
| CP-02.5.2 | Chip "Directos sin vínculo en meses abiertos" + naturaleza Directo → solo directos no rechazados, de mes abierto y sin vínculo (excluye el de Sep, el rechazado y el vinculado a CTR); `totalAprobado` solo de esos |
| CP-02.5.3 | Búsqueda "E-00001" y "e-00001" → solo ese; también busca por proveedor, descripción y subcategoría sin tildes |
| Otros | `montoEfectivo` en centavos (0.1 + 0.2), `tipoDeGrupo`, `textoVinculo` ("sin vínculo" / "no aplica") y la confirmación de que `situacionEgreso` de un rechazado directo no ofrece `vincular` |

**`errores.spec.ts`:** cada código nuevo traduce a su mensaje. Los enriquecimientos: `SUBCATEGORIA_OTRA_CATEGORIA` con `'Hardware|Gastos Administrativos'`, `VINCULO_FACTURA_NO_EXISTE` con 99999, `VINCULO_FACTURA_NO_EMITIDA` con 3890 y `VINCULO_LINEA_NO_EXISTE` con `'3884-9'`. `MES_CERRADO` con el detail `egresos: el mes 2026-09 está cerrado.` → "Sep 2026 está cerrado…".

**Servicios (`egresos.spec.ts`):**
- `listarEgresos` lee `v_egresos_listado` y pagina (llama a `range` dos veces cuando la primera página trae 1,000 filas).
- `registrarEgreso` envía `{ p_datos, p_vinculo, p_advertencias }`, con `''` → `null` y la coma decimal convertida a punto.
- `aprobarEgreso` → `{ p_id }`; `rechazarEgreso` → `{ p_id, p_motivo }`; `vincularEgreso` → `{ p_id, p_vinculo }`.
- `buscarFacturaParaVinculo('')` no consulta; con un número usa `eq('num')`.
- Los errores P0001 se propagan.

**Store (`egresos.spec.ts`):**
- `cargar` pasa a lista o a error (traducido).
- `visibles` reacciona al chip, la naturaleza y la búsqueda.
- `porAprobar` y `totalAprobado`.
- Las acciones recargan, y recargan facturación y proyectos solo si ya estaban cargados.
- Un error de la RPC se propaga sin recargar.
- `buscarFactura` no pide líneas de una factura en borrador.

**Permisos por rol (vistas):**

| Rol | Listado y detalle | "Registrar egreso" y `/egresos/nuevo` | "Aprobar"/"Rechazar" | "Vincular"/"Cambiar vínculo" |
|---|---|---|---|---|
| analista | ✅ | ✅ | ❌ (CP-02.3.6) | ✅ |
| aprobador | ✅ | ❌ → sin-permiso | ✅ | ❌ |
| analista + aprobador | ✅ | ✅ | ✅ (CP-02.3.5) | ✅ |
| gerencia, cierre, maestros, admin | ✅ | ❌ → sin-permiso | ❌ | ❌ |

**Vistas:**
- `EgresosView.spec.ts`:
  - el botón según el rol;
  - "Por aprobar (2)" con la clase `attn` (CP-02.5.1) y su estado vacío (CP-02.5.4);
  - las columnas, la etiqueta "sin vínculo" y el pie "Total aprobado";
  - chips y naturaleza (CP-02.5.2);
  - búsqueda (CP-02.5.3);
  - `?chip=Por aprobar` preselecciona el chip;
  - clic en una fila → `/egresos/:id`.
- `EgresoFormPanel.spec.ts`:
  - CP-02.1.1: llama a `registrar_egreso`, muestra el aviso y vuelve a `egresos`.
  - CP-02.1.2: info de pendiente y aviso "…pendiente de aprobación.".
  - CP-02.1.4 y 1.5: "Registrar egreso" deshabilitado.
  - CP-02.1.6: el error aparece y desaparece al marcar la casilla.
  - CP-02.1.7: deshabilitado hasta confirmar; después `p_advertencias` no viene vacío.
  - CP-02.1.8: sin la sección de vínculo.
  - El select de Naturaleza y Grupo es de solo lectura.
  - Error del servidor visible (`MES_CERRADO`).
  - Gerencia en `/egresos/nuevo` → sin-permiso.
- `VinculoEgreso.spec.ts`:
  - CP-02.2.1: propone la línea y muestra el resumen.
  - CP-02.2.2 y 2.3: textos de factura inexistente o no emitida.
  - CP-02.2.6: modo sin vínculo.
  - CP-02.2.7: cambiar el cliente limpia la referencia; los proyectos cerrados no aparecen.
- `EgresoDetallePanel.spec.ts`:
  - CP-02.3.1: aprobar → RPC y aviso.
  - CP-02.3.2: rechazar con "Duplicado de E-S004" → `rechazar_egreso` con ese motivo y aviso.
  - CP-02.3.3: "Confirmar rechazo" deshabilitado con "no".
  - CP-02.3.4: Sep → alerta, sin aprobar ni rechazar, con "Cambiar vínculo"; histórico → solo lectura.
  - CP-02.3.5: atributo "Validación" con los dos nombres.
  - CP-02.3.6: un analista no ve los botones de aprobación.
  - CP-02.4.1: guardar vínculo → `vincular_egreso` con `{ modo: 'factura', factura_num: '3884', linea_n: 2 }`.
  - CP-02.4.2: "Guardar vínculo" deshabilitado sin línea.
  - Un id inexistente → "Egreso no encontrado".
- `FacturaDetallePanel.spec.ts`: **CP-01.4.2 activado**: el proveedor "Cisco Systems" es un enlace a `/egresos/21`.
- `EgresosFlujos.spec.ts` (con `montarEgresos`):
  - registrar sobre el umbral → aparece en "Por aprobar" → aprobar con el mismo usuario (analista + aprobador) → sale de la sección;
  - directo sin vínculo → vincular → desaparece del chip "Directos sin vínculo…".

**Humo SQL (`supabase/tests/humo_egresos.sql`)**

La semilla se carga con `sifi.migracion = on`:
- **Usuarios:** admin `:A`, analista `:B`, maestros `:C`, inactivo `:I` (con analista), gerencia `:G`, aprobador `:P` y analista + aprobador `:D`.
- **Categorías:** Hardware (`directo`, `hardware_materiales`, "Gastos de Proyectos"), Licencias (`directo`, `licencias`), Telefonía e internet (`general`, "Gastos Administrativos"), Intereses (`no_operativo`) y una directa inactiva.
- **Servicios:** `MI:MS:HW`, `CI:MS:LI` y `BI:OS:LA`.
- **Clientes:** 1 (Brickell) y 2 (otro cliente).
- **Contratos:** CTR-001 del cliente 1 y CTR-002 del cliente 2.
- **Proyectos:** PRY-1001 en curso y PRY-1002 cerrado, ambos del cliente 1.
- **Facturas:** 3884 histórica emitida de Nov, con línea 1 HW de $300 y línea 2 LI de $1,000; 3886 del sistema emitida de Dic (para la interacción con `anular_factura`); 3890 borrador de Dic; 3880 anulada; 3870 emitida de Sep.
- **Egresos (insertados antes de cerrar Sep):**
  - uno de Sep, del sistema, directo, aprobado y sin vínculo;
  - uno de Sep, del sistema, pendiente;
  - uno de Sep con `naturaleza_cierre = 'directo'` en una subcategoría que después se reclasifica a general (D6);
  - uno histórico pendiente de Oct;
  - CDW $186.50 del 2026-12-03;
  - uno de carga con lote.
- **Periodos:** Sep cerrado; Oct y Nov abiertos.

| # | Caso | Espera |
|---|---|---|
| 1 | `:B` registra CDW 186.50 Hardware → 3884-1 | id devuelto; `estado = aprobado`, `aprobado_en` no nulo, `aprobado_por` nulo, `registrado_por = :B`, `origen = sistema`, `factura_linea_id` de 3884-1, `codigo ~ '^E-\d{5}$'` |
| 2 | Bitácora del caso 1 | `accion = 'Registrar egreso'`, `entidad = 'egresos'`, `registro = codigo`, `detalle = 'CDW $186.50 · aprobado'` |
| 3 | Monto `'1000'` / `'2310'` | `pendiente` ×2; detalle con `· pendiente de aprobación`; `v_factura_lineas.costo_directo` de la línea no cambia |
| 4 | `'-50'` sin devolución / `'50'` con devolución / `'-2000'` con devolución | `MONTO_NEGATIVO_SIN_DEVOLUCION` / `monto = -50`, aprobado, detalle con `-$50.00` / `pendiente` |
| 5 | Monto `'0'` / `'abc'` / `''` | `MONTO_INVALIDO` ×3 |
| 6 | Proveedor `' a '` | `PROVEEDOR_INVALIDO` |
| 7 | Fecha `'2026-13-01'` / Sep / `interno.hoy() + 1` | `FECHA_INVALIDA` / `MES_CERRADO` (detail `egresos: el mes 2026-09 está cerrado.`) / `FECHA_FUTURA` |
| 8 | Subcategoría inexistente / inactiva / categoría que no coincide | `SUBCATEGORIA_NO_EXISTE` / `SUBCATEGORIA_INACTIVA` / `SUBCATEGORIA_OTRA_CATEGORIA` (detail `Hardware\|Gastos Administrativos`) |
| 9 | Vínculo a factura 99999 / 3890 (borrador) / 3880 (anulada) / 3884-9 | `VINCULO_FACTURA_NO_EXISTE` (detail 99999) / `VINCULO_FACTURA_NO_EMITIDA` ×2 / `VINCULO_LINEA_NO_EXISTE` (detail `3884-9`) |
| 10 | Egreso de Dic vinculado a una línea de 3870 (factura de Sep, cerrada) | OK: solo cuenta el mes del egreso |
| 11 | Referencia sin cliente / sin referencia / CTR-002 con cliente 1 / contrato y proyecto / PRY-1002 cerrado / CTR-001 válido | `VINCULO_SIN_CLIENTE` / `VINCULO_SIN_REFERENCIA` / `REFERENCIA_OTRO_CLIENTE` (detail `CTR-002`) / `REFERENCIA_DOBLE` / `PROYECTO_CERRADO` / OK con `cliente_id` y `contrato_id`, sin `factura_linea_id` |
| 12 | Directo con `modo 'ninguno'` | OK; `v_egresos.directo_sin_vinculo` verdadero |
| 13 | General con vínculo a factura / general sin vínculo / `modo 'xyz'` | `EGRESO_NO_DIRECTO` / OK con `directo_sin_vinculo` falso / `VINCULO_INVALIDO` |
| 14 | `p_advertencias` no vacío | El detalle termina en `· advertencias revisadas` |
| 15 | `:G`, `:C`, `:I` y `:P` (solo aprobador) llaman a `registrar_egreso` y a `vincular_egreso` | `SIN_PERMISO` |
| 16 | `:P` aprueba un pendiente | `aprobado`, `aprobado_por = :P`, `aprobado_en`; bitácora "Aprobar egreso"; `costo_directo` de la línea sube |
| 17 | **D1:** `:D` registra 2310 y lo aprueba | OK; `registrado_por = aprobado_por = :D`; dos entradas de bitácora con `usuario_id = :D` |
| 18 | `:B` aprueba o rechaza / aprobar un aprobado / id inexistente | `SIN_PERMISO` ×2 / `EGRESO_NO_PENDIENTE` / `EGRESO_NO_EXISTE` |
| 19 | Aprobar o rechazar el pendiente de Sep / el histórico pendiente de Oct | `MES_CERRADO` ×2 / `EGRESO_HISTORICO` ×2 |
| 20 | Rechazar con `'no'` / `'   abcd  '` / `'Duplicado de E-S004'` | `MOTIVO_CORTO` ×2 / `rechazado`, motivo guardado sin espacios, `aprobado_por` nulo; bitácora "Rechazar egreso" con el motivo en el detalle |
| 21 | `vincular_egreso` de un directo sin vínculo → 3884-1 | OK; bitácora "Corregir vínculo" con `detalle = 'sin vínculo → 3884-1'` y `datos.antes` / `datos.despues` |
| 22 | Cambiar a CTR-001 y después desvincular | Detalles `'3884-1 → CTR-001'` y `'CTR-001 → sin vínculo'`; columnas del vínculo coherentes con el `check` |
| 23 | Mismo vínculo dos veces | La segunda no agrega una entrada de bitácora |
| 24 | **D11:** vincular el egreso aprobado de Sep (cerrado) | OK; `monto`, `fecha`, `estado` y `subcategoria_id` intactos. Un `update egresos set monto = …` directo como migración sigue dando `MES_CERRADO` |
| 25 | **D6:** vincular el egreso de Sep con `naturaleza_cierre = 'directo'` cuya subcategoría ya es general | OK (usa la naturaleza efectiva) |
| 26 | Vincular un rechazado / un histórico / un general | `EGRESO_RECHAZADO` / `EGRESO_HISTORICO` / `EGRESO_NO_DIRECTO` |
| 27 | Interacción con EP-01: egreso aprobado vinculado a 3886 → `anular_factura(3886)`; después desvincular y anular | `FACTURA_CON_EGRESOS` (detail `'1'`) / OK |
| 28 | Atomicidad: `registrar_egreso` con un vínculo inválido | No queda el egreso ni la bitácora (`count` igual que antes) |
| 29 | `v_egresos_listado` | `vinculo = '3884-1'`, `factura_num`, `linea_n`, `linea_servicio = 'MI'`, `tipo_linea = 'HW'`, `cliente_efectivo_nombre`, `referencia`, `segmento`, naturaleza y grupo efectivos (el congelado en Sep), `registrado_por_nombre`, `aprobado_por_nombre`, `mes_cerrado` verdadero en Sep, `lote_codigo` y `directo_sin_vinculo` |
| 30 | Permisos | `anon` no ejecuta las RPC ni lee la vista; `authenticated` sigue sin insert/update/delete directo en `egresos`; `authenticated` no ejecuta los `interno.*` nuevos |
| 31 | `search_path` | Las 7 funciones nuevas tienen `proconfig` con `search_path=""` |
| 32 | Rollback | Aplicar el `.down.sql` quita la vista y las funciones; `egresos` y `bitacora` conservan sus filas; la 004 se reaplica sin errores |

---

## Riesgos, hallazgos y preguntas abiertas

### Preguntas para Gianmarco (imprescindibles)

1. **Egresos históricos «NOT approved» (D9 y la pregunta abierta 1 del OnePage).** Con D9 llegan como **Pendiente** y quedan en "Por aprobar" para siempre: HU-02.3 Esc. 4 y el plan impiden decidir un egreso histórico. Además, los que caigan en un mes abierto bloquearán su cierre (EP-07). ¿Qué opción eliges?
   - **(a)** Reabrir cada mes afectado. Además habría que permitir decidir los históricos cuando su mes esté abierto: es un cambio de una línea en las RPC, sin GATE 1.
   - **(b)** Permitir decidirlos aunque su mes esté cerrado. Exige una excepción del trigger para `estado`: **GATE 1** en una migración aparte.
   - **(c)** Cargarlos ya decididos antes de migrar. **EP-02 queda tal cual.**

   El plan se construye pensando en (c). Si eliges (a) o (b), el ajuste se hace después, sin rehacer EP-02.
2. **Quitar un vínculo.** EP-01 dice "No se puede anular: tiene N egresos vinculados. **Desvincúlalos primero**", pero el prototipo solo ofrece "Vincular a factura" o "Cambiar vínculo", siempre hacia otra factura. Sin una forma de quitar el vínculo, una factura con un costo **aprobado** vinculado nunca se puede anular. `vincular_egreso(modo 'ninguno')` ya lo permite en la BD. ¿Agrego en el detalle el botón "Quitar vínculo" (rol analista, con la bitácora "Corregir vínculo: 3884-2 → sin vínculo")? **Recomendado: sí.**

### Decisiones que toma el plan (avísame si no estás de acuerdo; no bloquean)
- El ID sigue el modelo: `E-#####`, no `E-S###` (H8). Ver "Desviación", punto 1.
- D11 se aplica en la pantalla: "Cambiar vínculo" también se ofrece en un mes cerrado, con la alerta ajustada. Ver "Desviación", punto 2.
- Los egresos de lote se pueden aprobar, rechazar y vincular, como en el prototipo.
- La aprobación automática deja `aprobado_por` nulo y el detalle lo muestra como "Aprobado automáticamente (bajo el umbral)".
- No hay edición ni borrado de egresos (ninguna HU los pide).

### Hallazgos para Data/DBA y DevOps (anotar en 03-modelo-datos.md)
- **H-E1 · `max_rows = 1000` de PostgREST (`supabase/config.jsonc`).**
  - **EP-02:** hay 6,694 egresos históricos. Sin paginar, el listado y la detección de duplicados verían solo 1,000 filas **sin avisar**. Por eso `listarEgresos` pagina con `range`.
  - **También afecta a EP-01, fuera de este alcance:** `listarFacturas` no pagina y el histórico trae 1,189 facturas, así que el listado de Facturación ya está truncado en silencio.
  - Conviene extraer el paginado a un helper común y aplicarlo en `facturas.ts`, y confirmar el `max_rows` del proyecto **remoto** (el `config.jsonc` es solo local).
- **H-E2 · El texto del prototipo contradice D11** ("cambiar el vínculo exige un mes abierto"). Se siguió D11. Queda anotado para que UX o ProductOwner alineen HU-02.4.

### Riesgos técnicos
- **Volumen del listado:** cerca de 7,000 filas de `v_egresos_listado` con sus joins (perfiles, líneas, facturas, clientes, periodos). Es aceptable con este volumen. Si en staging tarda más de 1 s, conviene filtrar por año en el servidor y pasar los duplicados a una RPC `egresos_parecidos(proveedor, monto, fecha)`.
- **Duplicados con datos viejos:** se mitiga recargando al abrir el formulario. La BD no los exige (son advertencia, A4).
- **Margen negativo:** usa `v_factura_lineas.margen`, que solo descuenta los costos **aprobados**, igual que el prototipo (`x.lc`). Un pendiente ya vinculado a la misma línea no entra en el cálculo. Es coherente con la regla 6, pero puede sorprender. No es una pregunta; solo se deja explícito.
- **`FacturaDetallePanel.spec.ts`** cambia de expectativa al existir la ruta `egresos-detalle`. Está incluido en el chunk D.

### Sugerencias fuera de alcance (no van en este plan)
- Insignia con el conteo de pendientes en el menú "Egresos" (el prototipo la tiene; corresponde a EP-09).
- En el detalle del egreso, enlazar "Línea de factura" con `facturacion-detalle`.
- Helper común de paginado y su uso en `servicios/facturas.ts` (H-E1).
- Revocar `execute` de las funciones `interno.*` antiguas (H-F2, con Auditor).
